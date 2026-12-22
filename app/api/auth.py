"""키오스크 세션·본인 확인 API.

6단계까지 반영:
- API-SES-01 세션 시작: X-Kiosk-Key로 단말·마을 판별, session_token 발급, 이어 쓰기, audit_log
- API-ACC-03 본인 확인: 전화번호 + 비밀번호 4자리, 잠금 규칙(명세서 1.5-2·6, 5.4.2)
  [백엔드 수정] 261022 — 팀 결정: 생년월일 대신 전화번호로 확인(회원가입은 그대로 생년월일도 받음)
- 세션 토큰(Authorization: Bearer) 검사, 오류 형식 명세서 2장

잠금 규칙
- 실패 횟수는 입력한 전화번호에 해당하는 회원 기준. 성공하면 0으로 되돌림
- 같은 단말 5회 → 1분, 10회 → 30분 (device_member_lock)
- 30분 잠금 이후 다른 단말 포함 합계 15회 이상 → 계정 잠금 + 잠금 해제 요청 자동 생성
- 잠긴 동안에는 번호를 확인하지 않음
- 없는 전화번호도 같은 모양으로 응답 (회원 존재 여부를 숨김)
"""
import json  # [AI 추가] 261105 X-Face-Timing 헤더
import logging  # [AI 추가] 261105 얼굴 대조 시간을 docker 로그에
import secrets
import time  # [AI 추가] 261105
import uuid
from datetime import timedelta
from typing import Literal

from fastapi import APIRouter, Depends, Header, Response
from pydantic import BaseModel, Field
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai.turn_log import write_turn  # [AI 추가] 261106 얼굴 대조 시간을 logs/ai/ai_turns_*.jsonl 에
from app.core.app_config import get_config_float, get_config_int
from app.core.audit import write_audit
from app.core.crypto import (cosine_distance, decrypt_embedding, decrypt_text,  # [백엔드 추가] 261019
                             encrypt_embedding, encrypt_text)
from app.core.db import get_session
from app.core.errors import AppError, validation_failed
from app.core.face_proof import check_face_proof  # [백엔드 추가] 261222 — 보안 점검 B

logger = logging.getLogger(__name__)  # [백엔드 추가] 261222 — 얼굴 서명 거절 기록
SOURCE = "app/api/auth.py"
from app.core.kiosk import get_device, parse_bearer, require_session, session_key, token_key
from app.core.member_rules import normalize_phone  # [백엔드 추가] 261022
from app.core.redis_client import redis_client
from app.core.security import hash_secret, verify_secret
from app.core.time import to_kst_iso, utcnow
from app.models import (DeviceMemberLock, IdentityAttempt, InfoChangeRequest, KioskDevice,
                        KioskSession, Member, Village)
from app.models.mvp import FACE_EMBEDDING_DIM  # [백엔드 추가] 261012
from app.models.mvp import Consent  # [백엔드 추가] 261112 탈퇴 시 동의 기록 삭제용
from app.models.mvp import AuditLog  # [백엔드 추가] 261130 탈퇴 시 소득·가구 등 변경 이력(감사 기록) 삭제용

router = APIRouter()


# ── 요청·응답 모양 ─────────────────────────────────────────
class SessionStartIn(BaseModel):
    # 확인용. 마을은 단말 키로 정합니다(명세서 SES-01) — 선택 항목이라 비워 둬도 됨.
    # [백엔드 수정] 261023 — Swagger 기본 예시가 "string"이라 그대로 호출하면
    # VALIDATION_FAILED가 나서(PM 테스트 중 발견) null을 기본 예시로 보여주게 함.
    village_id: str | None = Field(default=None, examples=[None])
    trigger: Literal["touch", "seat_detected", "face_detected"] = "touch"


class SessionEndIn(BaseModel):
    # 명세 v15 API-SES-05: button · speech · no_response · no_touch · leave
    end_reason: Literal["button", "speech", "no_response", "no_touch", "leave"] = "button"
    confirmed: bool = False   # 저장 안 된 초안이 있을 때 종료 재확인 결과


class SessionStartOut(BaseModel):
    session_id: uuid.UUID
    session_token: str
    started_at: str
    identity_status: str
    input_mode: str
    is_new_session: bool


class VerifyIn(BaseModel):
    # [백엔드 수정] 261022 — 팀 결정: 로그인 입력을 생년월일에서 전화번호로 바꿈(회원가입은 그대로
    # 생년월일을 받음). '010-1234-5678'·'01012345678' 둘 다 받아서 숫자만 비교한다.
    # (생년월일 임시 병행 지원은 프론트 전환 완료 확인 후 제거함 — 261022)
    phone: str = Field(min_length=9, max_length=20, description="전화번호(숫자만 또는 010-1234-5678)")
    pin: str = Field(pattern=r"^\d{4}$", description="4자리 숫자")


# [백엔드 추가] 261012 — 얼굴 등록·대조. 특징값(임베딩)은 모델 쪽 별도 프로그램이
# 카메라로 뽑아서 보내준다(사진 원본은 안 받음).
class FaceProofIn(BaseModel):
    """[백엔드 추가] 261222 — 보안 점검 B: 카메라 프로그램이 붙인 서명 (app/core/face_proof.py). 화면은 그대로 넘긴다."""
    ts: int
    nonce: str = Field(pattern=r"^[0-9a-f]{16,64}$")
    sig: str = Field(pattern=r"^[0-9a-f]{64}$")


class FaceEmbeddingIn(BaseModel):
    embedding: list[float] = Field(min_length=FACE_EMBEDDING_DIM, max_length=FACE_EMBEDDING_DIM)
    proof: FaceProofIn | None = None  # [백엔드 추가] 261222 — 보안 점검 B


class FaceRegisterIn(FaceEmbeddingIn):
    # 생체정보(얼굴 특징값) 동의. 명세 v15: biometric 동의는 face_embedding을 보낼 때만 필수.
    consent: bool = False


class FaceRegisterOut(BaseModel):
    registered: bool


class MemberBrief(BaseModel):
    member_id: uuid.UUID
    display_name: str
    village_name: str


class VerifyOut(BaseModel):
    identity_status: str
    identity_method: str
    member: MemberBrief
    personal_access: bool
    sentences: list[str]
    # [백엔드 추가] 261013 — 얼굴 등록 여부. 프론트가 PIN 로그인 때마다 "얼굴로 등록할까요?"를
    # 물을지 말지 판단하는 데 쓴다(이미 등록돼 있으면 다시 안 물어도 됨).
    face_registered: bool = False


def _start_out(s: KioskSession, token: str, is_new: bool) -> SessionStartOut:
    return SessionStartOut(session_id=s.session_id, session_token=token,
                           started_at=to_kst_iso(s.started_at),
                           identity_status=s.identity_status,
                           input_mode=s.input_mode, is_new_session=is_new)


# [백엔드 추가] 261222 — 보안 점검 3: 단말 키를 프론트 빌드에서 뺐다. 키오스크를 설치할 때 설정 화면(?setup)에
# 키를 한 번 입력하면, 화면이 이 API 로 "등록된 단말 키가 맞는지" 확인한 뒤 브라우저에 저장한다.
# 키는 무작위 256비트라 이 API 로 키를 맞혀 보는 것은 현실적으로 불가능하다.
class DeviceMeOut(BaseModel):
    device_id: uuid.UUID
    village_name: str
    install_location: str | None


@router.get("/devices/me", response_model=DeviceMeOut, tags=["session"],
            summary="단말 키 확인 (키오스크 설치용)")
async def device_me(device: KioskDevice = Depends(get_device),
                    db: AsyncSession = Depends(get_session)):
    village = await db.get(Village, device.village_id)
    return DeviceMeOut(device_id=device.device_id,
                       village_name=village.village_name if village else "",
                       install_location=device.install_location)


# ── API-SES-01 세션 시작 ───────────────────────────────────
@router.post("/sessions", response_model=SessionStartOut, status_code=201,
             tags=["session"], summary="API-SES-01 세션 시작")
async def start_session(body: SessionStartIn,
                        response: Response,
                        authorization: str | None = Header(default=None),
                        device: KioskDevice = Depends(get_device),
                        db: AsyncSession = Depends(get_session)):
    if body.village_id is not None and body.village_id != str(device.village_id):
        raise validation_failed([{"field": "village_id", "reason": "unregistered_village"}],
                                "등록되지 않은 village_id")

    old_token = parse_bearer(authorization)
    if old_token:
        old_sid = await redis_client.get(token_key(old_token))
        if old_sid:
            state = await redis_client.hgetall(session_key(old_sid))
            if state and state.get("device_id") == str(device.device_id):
                existing = await db.get(KioskSession, uuid.UUID(old_sid))
                if existing and existing.ended_at is None:
                    response.status_code = 200
                    return _start_out(existing, old_token, is_new=False)

    session = KioskSession(
        session_id=uuid.uuid4(), device_id=device.device_id,
        village_id=device.village_id, identity_status="unverified",
        trigger=body.trigger, input_mode="TOUCH", started_at=utcnow(),
    )
    db.add(session)
    await db.flush()   # 세션 행을 먼저 넣어야 audit_log가 참조할 수 있습니다
    write_audit(db, stage="SAVE", actor_type="SYSTEM", result="SUCCESS",
                session_id=session.session_id, target_type="kiosk_session",
                target_id=str(session.session_id))
    await db.commit()

    ttl = await get_config_int(db, "session.server_idle_minutes") * 60
    token = secrets.token_urlsafe(32)
    skey = session_key(session.session_id)
    await redis_client.hset(skey, mapping={
        "token": token,
        "device_id": str(device.device_id),
        "village_id": str(device.village_id),
        "identity_status": "unverified",
        # [인증 강화] 사용할 때마다 만료 시간을 이 값만큼 다시 늘리기 위해 저장
        "ttl_sec": str(ttl),
        # [인증 강화] 이 세션을 시작한 단말의 키 해시. 다른 단말의 키로는 이 세션을 쓸 수 없게 한다
        "device_key_hash": device.device_key_hash,
    })
    await redis_client.expire(skey, ttl)
    await redis_client.set(token_key(token), str(session.session_id), ex=ttl)

    return _start_out(session, token, is_new=True)


# ── API-ACC-03 본인 확인 — 오류 문장 (명세서 5.4.2) ─────────
def _failed(remaining: int) -> AppError:
    return AppError("IDENTITY_FAILED", 401, "일치하는 회원 없음", "reprompt",
                    ["확인이 안 돼요.", f"다시 눌러 주세요. (남은 횟수 {remaining}번)"],
                    details={"remaining_attempts": remaining})


def _locked(level: str, locked_until=None) -> AppError:
    if level == "account":
        return AppError("IDENTITY_LOCKED", 423, "계정 잠금(합계 실패 초과)", "connect_operator",
                        ["담당자에게 접수했어요.", "면사무소에서 연락드릴 거예요."],
                        details={"lock_level": "account", "unlock_by": "LOCAL_GOV"})
    if level == "30min":
        return AppError("IDENTITY_LOCKED", 423, "단말 잠금 30분", "none",
                        ["여러 번 맞지 않아 30분 동안 잠겼어요."],
                        details={"lock_level": "30min", "locked_until": to_kst_iso(locked_until)})
    return AppError("IDENTITY_LOCKED", 423, "단말 잠금 1분", "none",
                    ["잠시 뒤에 다시 해 주세요.", "1분 뒤에 열려요."],
                    details={"lock_level": "1min", "locked_until": to_kst_iso(locked_until)})


_LEVEL_RANK = {"account": 3, "30min": 2, "1min": 1}


# ── API-ACC-03 본인 확인 ───────────────────────────────────
@router.post("/sessions/{session_id}/identity/verification", response_model=VerifyOut,
             tags=["identity"], summary="API-ACC-03 본인 확인")
async def verify_identity(session_id: uuid.UUID, body: VerifyIn,
                          state: dict = Depends(require_session),
                          db: AsyncSession = Depends(get_session)):
    # [보안 E-25] 이미 본인확인이 끝난 세션에서 다시 확인하면 세션의 회원이 바뀌는 문제를 막는다.
    # 회원을 바꾸려면 대화를 종료하고 새 세션을 시작해야 한다.
    if state.get("identity_status") == "verified":
        raise AppError("ALREADY_VERIFIED", 409, "이미 본인 확인이 끝난 세션", "none",
                       ["이미 확인이 끝났어요."])

    now = utcnow()
    device_id = uuid.UUID(state["device_id"])
    village_id = uuid.UUID(state["village_id"])

    short_n = await get_config_int(db, "identity.lock_short_count")
    short_min = await get_config_int(db, "identity.lock_short_minutes")
    long_n = await get_config_int(db, "identity.lock_long_count")
    long_min = await get_config_int(db, "identity.lock_long_minutes")
    account_n = await get_config_int(db, "identity.account_lock_total")

    # 1) 같은 마을에서 입력한 전화번호에 해당하는 회원 — [백엔드 수정] 261022 생년월일 대신 전화번호.
    # phone은 암호화 저장이라(app/core/crypto) DB에서 바로 비교 못 하고, 마을 회원을 가져와
    # 복호화해서 숫자만 비교한다(이름 중복 확인과 같은 패턴 — app/core/member_rules.py).
    lookup_key = normalize_phone(body.phone)
    village_members = (await db.execute(
        select(Member).where(
            Member.village_id == village_id,
            Member.registration_status == "REGISTERED",
        ).with_for_update()
    )).scalars().all()
    candidates = [m for m in village_members if m.phone and normalize_phone(decrypt_text(m.phone)) == lookup_key]

    # 2) 회원마다 이 단말의 잠금 행 (없으면 새로 만듦)
    locks: dict[uuid.UUID, DeviceMemberLock] = {}
    for m in candidates:
        row = (await db.execute(
            select(DeviceMemberLock).where(
                DeviceMemberLock.device_id == device_id,
                DeviceMemberLock.member_id == m.member_id,
            ).with_for_update()
        )).scalar_one_or_none()
        if row is None:
            row = DeviceMemberLock(device_id=device_id, member_id=m.member_id,
                                   failed_count=0, total_failed_count=0)
            db.add(row)
        locks[m.member_id] = row

    def active_lock(m: Member) -> str | None:
        if m.account_locked_at is not None:
            return "account"
        row = locks[m.member_id]
        if row.locked_until and row.locked_until > now:
            return row.lock_level
        return None

    # 3) 잠겨 있는 회원은 번호를 확인하지 않습니다
    open_cands = [m for m in candidates if active_lock(m) is None]
    if candidates and not open_cands:
        worst = max(candidates, key=lambda m: _LEVEL_RANK.get(active_lock(m) or "", 0))
        level = active_lock(worst)
        db.add(IdentityAttempt(attempt_id=uuid.uuid4(), device_id=device_id,
                               member_id=worst.member_id, session_id=session_id,
                               result="FAILURE", attempted_at=now))
        write_audit(db, stage="DENIED", actor_type="SYSTEM", result="FAILURE",
                    session_id=session_id, member_id=worst.member_id,
                    target_type="kiosk_session", target_id=str(session_id),
                    error_code="IDENTITY_LOCKED")
        await db.commit()
        raise _locked(level, locks[worst.member_id].locked_until)

    matched = [m for m in open_cands if verify_secret(body.pin, m.pin_hash)]

    # [백엔드 추가] 261013 [백엔드 수정] 261022(생년월일→전화번호) — 전화번호·비밀번호(PIN)까지
    # 같은 두 사람 이상이 매칭되면 "누구인지" 가릴 방법이 없다. 이건 원래 등록 때(API-MBR-01,
    # 아직 미구현) 막아야 하는 데이터 문제라, 다시 눌러도 똑같이 안 되는데 "틀렸다"고 재시도를
    # 유도하면 안 된다. 담당자 확인으로 보낸다.
    if len(matched) > 1:
        write_audit(db, stage="ERROR", actor_type="SYSTEM", result="FAILURE",
                    session_id=session_id, target_type="kiosk_session",
                    target_id=str(session_id), error_code="IDENTITY_AMBIGUOUS")
        await db.commit()
        raise AppError("IDENTITY_AMBIGUOUS", 409, "전화번호·비밀번호가 같은 회원이 2명 이상",
                       "connect_operator",
                       ["확인이 더 필요해요.", "담당자에게 말씀해 주세요."],
                       details={"candidate_count": len(matched)})

    # 4) 성공
    if len(matched) == 1:
        member = matched[0]
        row = locks[member.member_id]
        row.failed_count = 0
        row.lock_level = None
        row.locked_until = None
        row.total_failed_count = 0
        member.pin_failed_total = 0

        session = await db.get(KioskSession, session_id)
        session.member_id = member.member_id
        session.identity_status = "verified"
        session.identity_method = "PIN"

        db.add(IdentityAttempt(attempt_id=uuid.uuid4(), device_id=device_id,
                               member_id=member.member_id, session_id=session_id,
                               result="SUCCESS", attempted_at=now))
        write_audit(db, stage="SAVE", actor_type="MEMBER", result="SUCCESS",
                    session_id=session_id, member_id=member.member_id,
                    target_type="kiosk_session", target_id=str(session_id))
        village = await db.get(Village, village_id)
        await db.commit()

        ttl = await get_config_int(db, "session.server_idle_minutes") * 60
        skey = session_key(session_id)
        await redis_client.hset(skey, mapping={"identity_status": "verified",
                                               "member_id": str(member.member_id),
                                               "identity_method": "PIN"})  # [백엔드 추가] 261014
        await redis_client.expire(skey, ttl)
        await redis_client.expire(token_key(state["token"]), ttl)

        return VerifyOut(
            identity_status="verified",
            identity_method="PIN",
            member=MemberBrief(member_id=member.member_id, display_name=decrypt_text(member.name),
                               village_name=village.village_name),
            personal_access=True,
            sentences=[f"{decrypt_text(member.name)} 님, 반가워요."],
            face_registered=member.face_embedding is not None,
        )

    # 5) 실패 — 없는 전화번호: 같은 모양으로 응답 (회원 존재 여부를 숨김)
    if not candidates:
        fake_key = f"identity_fail:{device_id}:{lookup_key}"
        lock_key = f"{fake_key}:lock"
        if await redis_client.exists(lock_key):
            ttl_left = await redis_client.ttl(lock_key)
            level = "30min" if ttl_left > short_min * 60 else "1min"
            raise _locked(level, now + timedelta(seconds=max(ttl_left, 0)))
        n = await redis_client.incr(fake_key)
        await redis_client.expire(fake_key, long_min * 60 * 2)
        db.add(IdentityAttempt(attempt_id=uuid.uuid4(), device_id=device_id, member_id=None,
                               session_id=session_id, result="FAILURE", attempted_at=now))
        write_audit(db, stage="ERROR", actor_type="SYSTEM", result="FAILURE",
                    session_id=session_id, target_type="kiosk_session",
                    target_id=str(session_id), error_code="IDENTITY_FAILED")
        await db.commit()
        if n >= long_n:
            await redis_client.set(lock_key, "30min", ex=long_min * 60)
            raise _locked("30min", now + timedelta(minutes=long_min))
        if n == short_n:
            await redis_client.set(lock_key, "1min", ex=short_min * 60)
            raise _locked("1min", now + timedelta(minutes=short_min))
        raise _failed(short_n - n if n < short_n else long_n - n)

    # 6) 실패 — 해당 전화번호의 (잠기지 않은) 회원마다 누적
    outcomes: list[tuple[Member, str | None, int]] = []   # (회원, 새 잠금 단계, 남은 횟수)
    for m in open_cands:
        row = locks[m.member_id]
        row.failed_count += 1
        row.total_failed_count += 1
        m.pin_failed_total += 1

        new_level = None
        if row.failed_count >= long_n:
            row.lock_level, row.locked_until = "30min", now + timedelta(minutes=long_min)
            new_level = "30min"
        elif row.failed_count == short_n:
            row.lock_level, row.locked_until = "1min", now + timedelta(minutes=short_min)
            new_level = "1min"

        # 계정 잠금: 30분 잠금을 한 번이라도 거친 뒤 합계 15회 이상
        if m.pin_failed_total >= account_n:
            had_long_lock = (row.lock_level == "30min") or bool((await db.execute(
                select(DeviceMemberLock.device_id).where(
                    DeviceMemberLock.member_id == m.member_id,
                    DeviceMemberLock.lock_level == "30min",
                ).limit(1)
            )).first())
            if had_long_lock:
                m.account_locked_at = now
                new_level = "account"
                open_req = (await db.execute(
                    select(InfoChangeRequest.info_change_request_id).where(
                        InfoChangeRequest.member_id == m.member_id,
                        InfoChangeRequest.request_type == "account_unlock",
                        InfoChangeRequest.request_status.in_(["RECEIVED", "IN_REVIEW"]),
                    ).limit(1)
                )).first()
                if not open_req:
                    db.add(InfoChangeRequest(
                        info_change_request_id=uuid.uuid4(), member_id=m.member_id,
                        request_type="account_unlock", created_by_type="SYSTEM",
                        summary_text="비밀번호를 여러 번 틀려 계정이 잠겼습니다.",
                        request_status="RECEIVED",
                    ))

        remaining = (short_n - row.failed_count if row.failed_count < short_n
                     else long_n - row.failed_count if row.failed_count < long_n else 0)
        outcomes.append((m, new_level, remaining))

    rep_member, rep_level, rep_remaining = max(
        outcomes, key=lambda o: (_LEVEL_RANK.get(o[1] or "", 0), -o[2]))
    single = len(candidates) == 1

    db.add(IdentityAttempt(attempt_id=uuid.uuid4(), device_id=device_id,
                           member_id=rep_member.member_id if single else None,
                           session_id=session_id, result="FAILURE", attempted_at=now))
    write_audit(db, stage="ERROR", actor_type="SYSTEM", result="FAILURE",
                session_id=session_id, member_id=rep_member.member_id if single else None,
                target_type="kiosk_session", target_id=str(session_id),
                error_code="IDENTITY_LOCKED" if rep_level else "IDENTITY_FAILED")
    await db.commit()

    if rep_level:
        raise _locked(rep_level, locks[rep_member.member_id].locked_until)
    raise _failed(rep_remaining)


# [백엔드 추가] 261014 — 얼굴 등록·삭제는 PIN으로 본인 확인한 세션에서만 허용한다.
# 그냥 "본인 확인 됐나"만 보면, 얼굴로(심지어 사진 등으로 속여서) 한 번 들어온 세션에서도
# 자기 얼굴로 등록 API를 또 불러서 그 계정의 얼굴을 자기 것으로 바꿔버릴 수 있다(모델 담당자
# 지적). 등록·삭제처럼 생체정보를 바꾸는 작업은 그보다 강한 확인(PIN)을 다시 거치게 한다.
async def _require_pin_verified(db: AsyncSession, session_id: uuid.UUID, state: dict) -> None:
    # [백엔드 추가] 261019 — 생체정보를 바꾸려는 시도는 실패해도(본인 확인 전·PIN 세션 아님)
    # 누가 언제 시도했는지 기록에 남긴다(성공만 남기면 공격·오작동 시도를 놓침).
    # write_audit만으론 안 남는다 — 예외가 올라가면 세션이 그대로 닫히며 커밋 안 된 변경은
    # 롤백되므로(app/core/db.py get_session), raise 전에 반드시 commit한다(다른 실패 기록과 같은 패턴).
    member_id = state.get("member_id")
    member_uuid = uuid.UUID(member_id) if member_id else None
    if state.get("identity_status") != "verified" or not member_id:
        write_audit(db, stage="DENIED", actor_type="MEMBER", result="FAILURE",
                    session_id=session_id, member_id=member_uuid,
                    target_type="member", target_id=member_id, error_code="IDENTITY_REQUIRED")
        await db.commit()
        raise AppError("IDENTITY_REQUIRED", 401, "본인 확인 전", "none",
                       ["먼저 본인 확인을 해 주세요."])
    if state.get("identity_method") != "PIN":
        write_audit(db, stage="DENIED", actor_type="MEMBER", result="FAILURE",
                    session_id=session_id, member_id=member_uuid,
                    target_type="member", target_id=member_id, error_code="PIN_REQUIRED")
        await db.commit()
        raise AppError("PIN_REQUIRED", 403, "PIN으로 확인한 세션이 아님", "none",
                       ["번호로 다시 확인해 주세요."])


# ── 얼굴 등록 [백엔드 추가] 261012 ──────────────────────────
# 특징값(임베딩)은 모델 쪽 별도 프로그램이 카메라로 뽑아서 보내준다 — 백엔드는 사진을
# 받지 않고 받은 값을 비교·저장만 한다. 지금은 PIN으로 본인 확인을 끝낸 세션에서만
# "다음부터는 얼굴로"를 등록할 수 있다(얼굴만으로 가입·등록하는 흐름은 아직 없음).
@router.post("/sessions/{session_id}/identity/face-registration", response_model=FaceRegisterOut,
             tags=["identity"], summary="얼굴 특징값 등록")
async def register_face(session_id: uuid.UUID, body: FaceRegisterIn,
                        state: dict = Depends(require_session),
                        db: AsyncSession = Depends(get_session)):
    await _require_pin_verified(db, session_id, state)  # [백엔드 수정] 261014, 261019 — await·실패 기록 추가
    # 명세 v15: biometric(얼굴 특징값) 동의는 face_embedding을 보낼 때만 필수
    if not body.consent:
        write_audit(db, stage="DENIED", actor_type="MEMBER", result="FAILURE",  # [백엔드 추가] 261019
                    session_id=session_id, member_id=uuid.UUID(state["member_id"]),
                    target_type="member", target_id=state["member_id"], error_code="CONSENT_REQUIRED")
        await db.commit()
        raise AppError("CONSENT_REQUIRED", 400, "생체정보 동의 없음", "none",
                       ["얼굴 정보를 등록하려면 동의가 필요해요."])

    # [백엔드 추가] 261222 — 보안 점검 B: 카메라 프로그램이 찍은 얼굴만 등록한다 (사진으로 만든 값을 막음)
    proof_error = await check_face_proof(body.proof, "register", body.embedding)
    if proof_error:
        logger.warning("[face] register_proof_rejected reason=%s session_id=%s (%s)", proof_error, session_id, SOURCE)
        write_audit(db, stage="DENIED", actor_type="MEMBER", result="FAILURE",
                    session_id=session_id, member_id=uuid.UUID(state["member_id"]),
                    target_type="member", target_id=state["member_id"], error_code="FACE_PROOF_INVALID")
        await db.commit()
        raise AppError("FACE_PROOF_INVALID", 400, f"카메라 서명 확인 실패({proof_error})", "retry",
                       ["얼굴을 다시 찍어 주세요."])

    member = await db.get(Member, uuid.UUID(state["member_id"]))
    member.face_embedding = encrypt_embedding(body.embedding)  # [백엔드 수정] 261019 암호화 저장
    member.face_consent_at = utcnow()  # [백엔드 추가] 261014 — 동의했다는 사실·시점을 실제로 남긴다
    write_audit(db, stage="SAVE", actor_type="MEMBER", result="SUCCESS",
                session_id=session_id, member_id=member.member_id,
                target_type="member", target_id=str(member.member_id))
    await db.commit()
    return FaceRegisterOut(registered=True)


# ── 얼굴 등록 삭제(동의 철회) [백엔드 추가] 261013 ───────────
# 동의 화면에서 "동의 안 해도 PIN으로 다 쓸 수 있다"고 안내하는 것과 짝이 되는 API.
# 보관 기간 문구("얼굴 등록을 지우실 때까지")가 뜻대로 동작하려면 지우는 방법이 있어야 한다.
@router.delete("/sessions/{session_id}/identity/face-registration", response_model=FaceRegisterOut,
               tags=["identity"], summary="얼굴 특징값 삭제(동의 철회)")
async def delete_face(session_id: uuid.UUID,
                      state: dict = Depends(require_session),
                      db: AsyncSession = Depends(get_session)):
    await _require_pin_verified(db, session_id, state)  # [백엔드 수정] 261014, 261019 — await·실패 기록 추가

    member = await db.get(Member, uuid.UUID(state["member_id"]))
    member.face_embedding = None
    member.face_consent_at = None  # [백엔드 추가] 261014
    write_audit(db, stage="SAVE", actor_type="MEMBER", result="SUCCESS",
                session_id=session_id, member_id=member.member_id,
                target_type="member", target_id=str(member.member_id))
    await db.commit()
    return FaceRegisterOut(registered=False)


# ── 회원 탈퇴(개인정보 전체 삭제) [백엔드 추가] 261020 ───────
# 지금까지 생체정보(얼굴)만 지울 수 있었다 — 이름·연락처·PIN 등 나머지 개인정보는
# 지울 방법이 없었다. "보관·삭제·권한 최소 구현" 중 삭제 부분. 얼굴 삭제와 같은 이유로
# PIN으로 다시 확인한 세션에서만 허용한다(생체정보보다도 더 되돌릴 수 없는 작업이라서).
#
# 회원 행(row) 자체는 지우지 않는다 — 다른 회원의 기록(예: 내가 모집한 품앗이에 다른
# 사람이 지원한 내역)이 이 member_id를 참조하고 있어서, 행을 통째로 지우면 그 기록들이
# 깨진다. 대신 식별 가능한 정보(이름·연락처·얼굴·PIN)를 전부 지우거나 알아볼 수 없게
# 바꾸고 registration_status를 WITHDRAWN으로 바꾼다 — 로그인 조회(verify_identity,
# verify_identity_face)는 이미 registration_status=="REGISTERED"만 찾으므로, 탈퇴한
# 회원은 별도 코드 변경 없이 자동으로 로그인 후보에서 빠진다.
# audit_log는 원래도 회원 ID(UUID)·행동 종류만 남기고 개인정보 자체는 안 남기므로,
# 탈퇴 기록(누가 언제 탈퇴했는지)은 그대로 남아 추적 가능하다.
class WithdrawalIn(BaseModel):
    confirmed: bool = False


class WithdrawalOut(BaseModel):
    withdrawn: bool
    sentences: list[str]


@router.post("/sessions/{session_id}/identity/withdrawal", response_model=WithdrawalOut,
             tags=["identity"], summary="회원 탈퇴(개인정보 전체 삭제)")
async def withdraw_member(session_id: uuid.UUID, data: WithdrawalIn,
                          state: dict = Depends(require_session),
                          db: AsyncSession = Depends(get_session)):
    await _require_pin_verified(db, session_id, state)
    if not data.confirmed:
        raise AppError("CONFIRMATION_REQUIRED", 400, "사용자 확인이 필요함", "reprompt",
                       ["정말 탈퇴하시겠어요?", "확인해 주세요."])

    member = await db.get(Member, uuid.UUID(state["member_id"]))
    member.name = encrypt_text("(탈퇴한 회원)")
    member.phone = None
    member.face_embedding = None
    member.face_consent_at = None
    member.pin_hash = hash_secret(uuid.uuid4().hex)  # 아무도 알 수 없는 값으로 — 이 PIN으로는 로그인 불가
    member.registration_status = "WITHDRAWN"
    # [백엔드 추가] 261112 — PM·Data 결정: 탈퇴 시 Consent(동의 기록)·DeviceMemberLock(로그인 실패 기록)도
    # 완전히 삭제한다(BE-053에서 발견한 공백). 신청 내역 등 member_id를 참조하는 다른 기록은 그대로 둔다.
    await db.execute(delete(Consent).where(Consent.member_id == member.member_id))
    await db.execute(delete(DeviceMemberLock).where(DeviceMemberLock.member_id == member.member_id))
    # [백엔드 추가] 261130 — PM 확정(BE-G5-02): 맞춤 안내용 회원 정보(11종 분류) 변경 이력은
    # audit_log.detail에 소득·가구 등 실제 값(이전값→새값)이 평문으로 남아 있어, 다른 audit_log와
    # 달리 탈퇴 시 같이 삭제한다. 그 외 로그인·세션 등 일반 audit_log(개인정보 없음)는 그대로 둔다.
    await db.execute(delete(AuditLog).where(AuditLog.member_id == member.member_id,
                                            AuditLog.target_type == "member_category_value"))
    write_audit(db, stage="SAVE", actor_type="MEMBER", result="SUCCESS",
                session_id=session_id, member_id=member.member_id,
                target_type="member", target_id=str(member.member_id))
    await db.commit()
    return WithdrawalOut(withdrawn=True, sentences=["탈퇴 처리됐어요.", "그동안 이용해 주셔서 감사해요."])


# ── 얼굴 대조(본인 확인) [백엔드 추가] 261012 ────────────────
# PIN 확인(verify_identity)과 같은 자리지만, 후보를 전화번호로 좁히는 대신([백엔드 수정] 261022
# 생년월일→전화번호) 같은 마을에서 얼굴 특징값이 등록된 회원 중 가장 가까운 한 명을 코사인
# 거리로 찾는다. 임계값을 넘으면 "일치 없음"으로 처리해 PIN으로 넘어가게 한다(명세 1.6:
# fallback_reason=FACE_FAILED). PIN 쪽의 단계별 잠금(1분/30분/계정)은 전화번호 입력 횟수를
# 기준으로 하는 규칙이라 얼굴 대조에는 그대로 적용하지 않았다 — 반복 실패 시 잠그는 규칙이
# 필요하면 추가로 정해야 함.
timing_logger = logging.getLogger("uvicorn.error")  # [AI 추가] 261105 app/api/ai.py 의 [ai/chat timing] 과 같은 로거


_FACE_TIMING_NUMBERS = ("total_ms", "before_hold_ms", "hold_ms", "first_face_ms", "restarts", "frames",
                        "embed_frames", "detect_avg_ms", "embed_avg_ms", "to_verify_ms")


def _parse_face_timing(raw: str | None) -> dict | None:
    """[AI 추가] 261105 화면이 보낸 카메라 촬영 시간(X-Face-Timing). 측정용이라 숫자 필드만 받고, 이상하면 버린다."""
    if not raw or len(raw) > 1000:
        return None
    try:
        data = json.loads(raw)
    except ValueError:
        return None
    if not isinstance(data, dict):
        return None
    return {k: data[k] for k in _FACE_TIMING_NUMBERS
            if isinstance(data.get(k), (int, float)) and not isinstance(data.get(k), bool)}


def _log_face_camera(cam: dict) -> None:
    """[AI 추가] 261105 카메라 서버가 잰 촬영 시간(face/camera_server.py [face timing] 과 같은 값)을 docker 로그에."""
    sec = lambda k: f"{cam[k] / 1000:.2f}s" if k in cam else "-"
    ms = lambda k: f"{cam[k]:.0f}ms" if k in cam else "-"
    timing_logger.info(
        "[face camera] total=%s before_hold=%s hold=%s first_face=%s restarts=%s frames=%s detect_avg=%s embed_avg=%s "
        "embed_frames=%s to_verify=%s",  # [백엔드 수정] 261106 로그에 한글을 남기지 않는다
        sec("total_ms"), sec("before_hold_ms"), sec("hold_ms"), sec("first_face_ms"), cam.get("restarts", "-"),
        cam.get("frames", "-"), ms("detect_avg_ms"), ms("embed_avg_ms"), cam.get("embed_frames", "-"), ms("to_verify_ms"),
    )


def _log_face_verify(t0: float, session_id, result: str, *, camera: dict | None = None, candidates: int | None = None,
                     query_ms: float | None = None, compare_ms: float | None = None, best_dist: float | None = None,
                     max_distance: float | None = None) -> None:
    """얼굴 대조 API 한 번의 시간을 docker 로그에 한 줄로 (회원 이름·ID 는 남기지 않는다).
    total = 요청 처리 전체, query = 같은 마을 후보 조회, compare = 후보 복호화 + 거리 계산.
    camera_to_verify = 촬영 시작 → 대조 응답 직전 (카메라 total + 화면 to_verify + 대조 total, 화면 전환은 제외).
    [AI 추가] 261106 같은 값을 logs/ai/ai_turns_*.jsonl 에 kind=face 로도 남긴다 (회원 이름·ID·얼굴 값은 남기지 않는다)."""
    ms = lambda v: f"{v:.0f}ms" if isinstance(v, (int, float)) else "-"
    total_ms = (time.perf_counter() - t0) * 1000
    login = None
    login_ms = None
    if camera and "total_ms" in camera:
        login_ms = camera["total_ms"] + camera.get("to_verify_ms", 0) + total_ms
        login = f"{login_ms / 1000:.2f}s"
    r = lambda v: round(v) if isinstance(v, (int, float)) else None
    write_turn("face", session_id=str(session_id), result=result, ms=r(total_ms), query_ms=r(query_ms),
               compare_ms=r(compare_ms), candidates=candidates,
               best_dist=round(best_dist, 3) if best_dist is not None else None,
               threshold=round(max_distance, 3) if max_distance is not None else None,
               camera_to_verify_ms=r(login_ms), camera=camera)
    timing_logger.info(
        "[face verify] result=%s total=%s query=%s compare=%s candidates=%s best_dist=%s threshold=%s camera_to_verify=%s",
        result, ms(total_ms), ms(query_ms), ms(compare_ms),
        candidates if candidates is not None else "-",
        f"{best_dist:.3f}" if best_dist is not None else "-",
        f"{max_distance:.3f}" if max_distance is not None else "-",
        login or "-",
    )


def _face_failed() -> AppError:
    return AppError("IDENTITY_FAILED", 401, "얼굴 일치 없음", "reprompt",
                    ["확인이 안 돼요.", "번호로 다시 확인해 주세요."],
                    details={"fallback_reason": "FACE_FAILED"})


# [백엔드 추가] 261014 — 단말 단위 얼굴 실패 제한. 프론트는 세션당 3번이면 PIN으로 넘기지만
# 새 세션을 열면 다시 셀 수 있어서(모델 담당자 지적), 세션과 상관없이 단말 기준으로 서버에서도 센다.
def _face_fail_key(device_id: uuid.UUID) -> str:
    return f"face_fail:{device_id}"


def _face_lock_key(device_id: uuid.UUID) -> str:
    return f"face_fail_lock:{device_id}"


async def _face_device_locked(device_id: uuid.UUID) -> bool:
    return bool(await redis_client.exists(_face_lock_key(device_id)))


async def _record_face_failure(db: AsyncSession, device_id: uuid.UUID) -> None:
    window_min = await get_config_int(db, "identity.face_fail_lock_window_minutes")
    limit_n = await get_config_int(db, "identity.face_fail_lock_count")
    lock_min = await get_config_int(db, "identity.face_fail_lock_minutes")
    key = _face_fail_key(device_id)
    n = await redis_client.incr(key)
    if n == 1:
        await redis_client.expire(key, window_min * 60)
    if n >= limit_n:
        await redis_client.set(_face_lock_key(device_id), "1", ex=lock_min * 60)
        await redis_client.delete(key)


@router.post("/sessions/{session_id}/identity/verification/face", response_model=VerifyOut,
             tags=["identity"], summary="얼굴로 본인 확인")
async def verify_identity_face(session_id: uuid.UUID, body: FaceEmbeddingIn,
                               state: dict = Depends(require_session),
                               db: AsyncSession = Depends(get_session),
                               x_face_timing: str | None = Header(default=None)):  # [AI 추가] 261105 측정용
    t0 = time.perf_counter()  # [AI 추가] 261105
    camera = _parse_face_timing(x_face_timing)  # [AI 추가] 261105
    if camera:
        _log_face_camera(camera)
    if state.get("identity_status") == "verified":
        _log_face_verify(t0, session_id, "ALREADY_VERIFIED", camera=camera)  # [AI 추가] 261105
        raise AppError("ALREADY_VERIFIED", 409, "이미 본인 확인이 끝난 세션", "none",
                       ["이미 확인이 끝났어요."])

    now = utcnow()
    device_id = uuid.UUID(state["device_id"])
    village_id = uuid.UUID(state["village_id"])

    # 잠긴 단말이면 매칭 자체를 해보지도 않고 평소와 같은 실패 응답 — 프론트는 그대로 PIN으로 넘긴다
    if await _face_device_locked(device_id):
        _log_face_verify(t0, session_id, "DEVICE_LOCKED", camera=camera)  # [AI 추가] 261105
        raise _face_failed()

    # [백엔드 추가] 261222 — 보안 점검 B: 카메라 프로그램이 서명한 결과만 대조한다. 실패는 평소 얼굴 실패와 같은
    # 응답(→ 화면은 PIN 으로 넘어감)이고, 단말 실패 횟수에도 넣어 반복 시도를 막는다.
    proof_error = await check_face_proof(body.proof, "verify", body.embedding)
    if proof_error:
        logger.warning("[face] verify_proof_rejected reason=%s session_id=%s (%s)", proof_error, session_id, SOURCE)
        write_audit(db, stage="DENIED", actor_type="SYSTEM", result="FAILURE",
                    session_id=session_id, target_type="kiosk_session",
                    target_id=str(session_id), error_code="FACE_PROOF_INVALID")
        await db.commit()
        await _record_face_failure(db, device_id)
        _log_face_verify(t0, session_id, "PROOF_INVALID", camera=camera)
        raise _face_failed()

    max_distance = await get_config_float(db, "identity.face_match_max_distance")
    t_query = time.perf_counter()  # [AI 추가] 261105
    # [백엔드 수정] 261019 — face_embedding이 암호화 저장으로 바뀌면서 DB(cosine_distance)가
    # 더 이상 직접 비교할 수 없다. 같은 마을의 후보를 가져와 앱에서 복호화 후 가장 가까운
    # 얼굴을 찾는다(마을 단위라 후보가 적어 원래도 인덱스 없이 전체 비교하던 것과 성능 차이 없음).
    candidates = (await db.execute(
        select(Member)
        .where(
            Member.village_id == village_id,
            Member.registration_status == "REGISTERED",
            Member.account_locked_at.is_(None),
            Member.face_embedding.is_not(None),
        )
    )).scalars().all()
    query_ms = (time.perf_counter() - t_query) * 1000  # [AI 추가] 261105

    t_compare = time.perf_counter()  # [AI 추가] 261105
    best_member, best_dist = None, None
    for candidate in candidates:
        dist = cosine_distance(decrypt_embedding(candidate.face_embedding), body.embedding)
        if best_dist is None or dist < best_dist:
            best_member, best_dist = candidate, dist
    compare_ms = (time.perf_counter() - t_compare) * 1000  # [AI 추가] 261105
    face_timing = dict(camera=camera, candidates=len(candidates), query_ms=query_ms, compare_ms=compare_ms, best_dist=best_dist, max_distance=max_distance)  # [AI 수정] 261105

    if best_member is None or best_dist > max_distance:
        db.add(IdentityAttempt(attempt_id=uuid.uuid4(), device_id=device_id, member_id=None,
                               session_id=session_id, result="FAILURE", attempted_at=now))
        write_audit(db, stage="ERROR", actor_type="SYSTEM", result="FAILURE",
                    session_id=session_id, target_type="kiosk_session",
                    target_id=str(session_id), error_code="IDENTITY_FAILED")
        await db.commit()
        await _record_face_failure(db, device_id)  # [백엔드 추가] 261014
        _log_face_verify(t0, session_id, "FAILURE", **face_timing)  # [AI 추가] 261105
        raise _face_failed()

    member = best_member

    session = await db.get(KioskSession, session_id)
    session.member_id = member.member_id
    session.identity_status = "verified"
    session.identity_method = "FACE"

    db.add(IdentityAttempt(attempt_id=uuid.uuid4(), device_id=device_id,
                           member_id=member.member_id, session_id=session_id,
                           result="SUCCESS", attempted_at=now))
    write_audit(db, stage="SAVE", actor_type="MEMBER", result="SUCCESS",
                session_id=session_id, member_id=member.member_id,
                target_type="kiosk_session", target_id=str(session_id))
    village = await db.get(Village, village_id)
    await db.commit()

    await redis_client.delete(_face_fail_key(device_id))  # [백엔드 추가] 261014 — 성공했으니 실패 횟수 리셋

    ttl = await get_config_int(db, "session.server_idle_minutes") * 60
    skey = session_key(session_id)
    await redis_client.hset(skey, mapping={"identity_status": "verified",
                                           "member_id": str(member.member_id),
                                           "identity_method": "FACE"})  # [백엔드 추가] 261014
    await redis_client.expire(skey, ttl)
    await redis_client.expire(token_key(state["token"]), ttl)

    _log_face_verify(t0, session_id, "SUCCESS", **face_timing)  # [AI 추가] 261105
    return VerifyOut(
        identity_status="verified",
        identity_method="FACE",
        member=MemberBrief(member_id=member.member_id, display_name=decrypt_text(member.name),
                           village_name=village.village_name),
        personal_access=True,
        sentences=[f"{decrypt_text(member.name)} 님, 반가워요."],
        face_registered=True,   # 얼굴로 들어왔다는 것 자체가 이미 등록돼 있다는 뜻
    )


# ── API-SES-05 대화 종료 ───────────────────────────────────
@router.post("/sessions/{session_id}/end", tags=["session"], summary="API-SES-05 대화 종료")
async def end_session(session_id: uuid.UUID,
                      body: SessionEndIn | None = None,
                      state: dict = Depends(require_session),
                      db: AsyncSession = Depends(get_session)):
    """저장된 것과 저장되지 않은 것을 알려준 뒤 세션을 끝내고 개인 화면·초안을 지웁니다."""
    body = body or SessionEndIn()

    # 저장하지 않은 초안이 있는데 종료 버튼(button·speech)을 눌렀고 재확인(confirmed)이 없으면 400 CONFIRMATION_REQUIRED.
    # no_response · no_touch · leave 는 키오스크가 재확인 없이 보내며, 저장 안 된 초안은 버린다.
    from app.core.drafts import delete_session_drafts, list_drafts
    drafts = await list_drafts(session_id)
    unsaved = [{"draft_id": d["draft_id"], "type": d["type"]} for d in drafts
               if d["status"] != "submitted"]
    saved = [d["result"] for d in drafts if d["status"] == "submitted" and d.get("result")]
    if unsaved and body.end_reason in ("button", "speech") and not body.confirmed:
        raise AppError("CONFIRMATION_REQUIRED", 400, "저장하지 않은 초안이 있음", "reprompt",
                       ["저장하지 않은 내용이 있어요.", "그래도 끝낼까요?"],
                       details={"unsaved_drafts": unsaved})

    member_id = uuid.UUID(state["member_id"]) if state.get("member_id") else None

    session = await db.get(KioskSession, session_id)
    session.ended_at = utcnow()
    session.end_reason = body.end_reason
    write_audit(db, stage="SAVE", actor_type="MEMBER" if member_id else "SYSTEM",
                result="SUCCESS", session_id=session_id, member_id=member_id,
                target_type="kiosk_session", target_id=str(session_id))
    await db.commit()

    # 세션 저장소와 토큰을 지워서 다음 사람이 앞 사람 내역을 볼 수 없게 합니다
    await redis_client.delete(session_key(session_id), token_key(state["token"]))
    await delete_session_drafts(session_id)   # 초안은 세션과 함께 지운다

    # 모델(AI)이 기억하던 이 세션의 대화 기록도 함께 지우고, 그 결과를 audit_log 에 남긴다 (PM-018 261116)
    from app.ai.runtime import clear_session_threads_and_audit
    await clear_session_threads_and_audit(db, session_id, member_id)

    return {
        "status": "END",
        "saved_items": saved,          # 이번 사용에서 확정되어 저장된 것 (품앗이 모집·공동구매 요청)
        "unsaved_drafts": unsaved,     # 확정하지 않아 버린 초안
        "sentences": ["이용해 주셔서 고마워요."],
    }