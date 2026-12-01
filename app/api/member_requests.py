# ============================================================
# 회원 요청 — 명세서 v15 3.3·3.6, API-MBR-07, API-HLP-09
#   POST /api/me/info-change-requests   정보 수정 요청 접수
#   POST /api/member-feedback           이용 후기·건의 남기기
#
# 모델 담당자의 member_request 노드(info_change_request/member_feedback, [AI 추가] 261014)가
# 호출하는 API. 지자체 담당자·이장님이 보는 처리 화면(API-MBR-08·09, API-HLP-13·14)은
# 이번 범위가 아니다 — 주민이 접수하는 쪽만 먼저 만든다.
# ============================================================
import uuid
from datetime import datetime, timezone
from typing import Literal

from fastapi import APIRouter, Depends, Response
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import write_audit
from app.core.db import get_session
from app.core.errors import AppError
from app.core.kiosk import require_member
from app.models.mvp import HelpApplication, HelpRequest, InfoChangeRequest, MemberFeedback

router = APIRouter(tags=["member_requests"])

INFO_CHANGE_STATUS_LABELS = {
    "RECEIVED": "접수됨", "IN_REVIEW": "담당자 확인 중", "UPDATED": "수정 완료", "NO_CHANGE": "변경 없음",
}
FEEDBACK_STATUS_LABELS = {"RECEIVED": "접수됨", "IN_REVIEW": "확인 중", "RESOLVED": "처리 완료"}


def _confirmation_required() -> AppError:
    return AppError("CONFIRMATION_REQUIRED", 400, "사용자 확인이 필요함", "reprompt", ["확인해 주세요."])


def _status_out(code: str, labels: dict[str, str]) -> dict:
    return {"code": code, "label": labels[code]}


# ── 정보 수정 요청 접수 (API-MBR-07) ────────────────────────────
class InfoChangeRequestIn(BaseModel):
    topic: Literal["household", "income", "support", "housing", "farming", "protected", "other"]
    # [백엔드 추가] 261201 — AI 담당 요청(프롬프트 인젝션 점검 중 발견): AI 요약 기준으로 여유 있게 500자 상한.
    summary_text: str = Field(max_length=500)
    related_program_id: str | None = None
    confirmed: bool = False


@router.post("/me/info-change-requests", status_code=201,
             summary="API-MBR-07 정보 수정 요청 접수")
async def create_info_change_request(data: InfoChangeRequestIn,
                                      member: dict = Depends(require_member),
                                      db: AsyncSession = Depends(get_session)):
    if not data.confirmed:
        raise _confirmation_required()

    # [백엔드 추가] 261019 — 명세서(API-MBR-07) DUPLICATE_REQUEST: 같은 주제로 아직 처리 안 끝난
    # (담당자가 확인·반영을 마치지 않은) 요청이 있으면 새로 만들지 않고 그 요청을 가리킨다.
    existing = (await db.execute(
        select(InfoChangeRequest.info_change_request_id).where(
            InfoChangeRequest.member_id == uuid.UUID(member["member_id"]),
            InfoChangeRequest.topic == data.topic,
            InfoChangeRequest.request_status.in_(("RECEIVED", "IN_REVIEW")),
        ).limit(1))).first()
    if existing:
        raise AppError("DUPLICATE_REQUEST", 409, "같은 주제의 요청이 처리 대기 중", "none",
                       ["이미 같은 내용으로 요청하셨어요.", "담당자 확인을 기다려 주세요."],
                       details={"existing_id": str(existing[0])})

    related_program_id = None
    if data.related_program_id:
        try:
            related_program_id = uuid.UUID(data.related_program_id)
        except ValueError:
            related_program_id = None

    row = InfoChangeRequest(
        info_change_request_id=uuid.uuid4(), member_id=uuid.UUID(member["member_id"]),
        request_type="info_change", created_by_type="MEMBER", topic=data.topic,
        summary_text=data.summary_text, related_program_id=related_program_id,
        request_status="RECEIVED", created_at=datetime.now(timezone.utc),
    )
    db.add(row)
    write_audit(db, stage="SAVE", actor_type="MEMBER", result="SUCCESS",
                session_id=uuid.UUID(member["session_id"]), member_id=row.member_id,
                target_type="info_change_request", target_id=str(row.info_change_request_id))
    await db.commit()

    return {
        "info_change_request_id": str(row.info_change_request_id),
        "status": _status_out(row.request_status, INFO_CHANGE_STATUS_LABELS),
        "sentences": ["담당자가 확인하고 연락드려요."],
    }


# ── 이용 후기·건의 남기기 (API-HLP-09) ──────────────────────────
class MemberFeedbackIn(BaseModel):
    mode: Literal["preview", "submit"] = "submit"
    service_type: Literal["help", "market"]
    help_request_id: str | None = None
    market_visit_id: str | None = None
    counterpart_application_id: str | None = None
    category: Literal["no_show", "late", "tool_damage", "other"]
    # [백엔드 추가] 261201 — AI 담당 요청(프롬프트 인젝션 점검 중 발견): AI 요약 기준으로 여유 있게 500자 상한.
    summary_text: str = Field(max_length=500)
    confirmed: bool = False


async def _assert_party_to_help(db: AsyncSession, help_request_id: str, member_id: str) -> None:
    req = await db.get(HelpRequest, help_request_id)
    if req is None:
        raise AppError("RESOURCE_NOT_FOUND", 404, "품앗이 모집을 찾을 수 없음", "retry",
                       ["찾는 내용이 없어요."])
    if req.requester_member_id == member_id:
        return
    applied = (await db.execute(
        select(HelpApplication.application_id).where(
            HelpApplication.help_request_id == help_request_id,
            HelpApplication.applicant_member_id == member_id,
        ).limit(1))).first()
    if applied is None:
        raise AppError("NOT_A_PARTY", 403, "그 품앗이의 당사자가 아님", "none",
                       ["그 품앗이와 관련 없는 내용은 못 남겨요."])


@router.post("/member-feedback", response_model=None, status_code=201,
             summary="API-HLP-09 이용 후기·건의 남기기")
async def create_member_feedback(data: MemberFeedbackIn, response: Response,
                                 member: dict = Depends(require_member),
                                 db: AsyncSession = Depends(get_session)):
    if data.service_type == "help" and data.help_request_id:
        await _assert_party_to_help(db, data.help_request_id, member["member_id"])

    if data.mode == "preview":
        # 미리보기는 저장하지 않고 확인 문구만 돌려준다 (API-HLP-05와 같은 패턴)
        response.status_code = 200
        return {"mode": "preview", "confirm": {"sentences": ["이 내용으로 전달할까요?"]}}

    if not data.confirmed:
        raise _confirmation_required()

    row = MemberFeedback(
        member_feedback_id=uuid.uuid4(), member_id=uuid.UUID(member["member_id"]),
        created_by_type="MEMBER", service_type=data.service_type, category=data.category,
        summary_text=data.summary_text, help_request_id=data.help_request_id,
        market_visit_id=data.market_visit_id,
        counterpart_application_id=data.counterpart_application_id,
        feedback_status="RECEIVED", created_at=datetime.now(timezone.utc),
    )
    db.add(row)
    write_audit(db, stage="SAVE", actor_type="MEMBER", result="SUCCESS",
                session_id=uuid.UUID(member["session_id"]), member_id=row.member_id,
                target_type="member_feedback", target_id=str(row.member_feedback_id))
    await db.commit()

    return {
        "feedback_id": str(row.member_feedback_id),
        "status": _status_out(row.feedback_status, FEEDBACK_STATUS_LABELS),
        "sentences": ["이장님께 전해 드릴게요. 마을에서 함께 살펴볼게요."],
    }
