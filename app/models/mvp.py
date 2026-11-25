"""MVP 테이블 — 컬럼 이름은 데이터 사전 v14 / 논리 데이터 모델 v14 그대로."""
import uuid
from datetime import date, datetime, time

from pgvector.sqlalchemy import Vector
from sqlalchemy import (Boolean, Date, DateTime, Float, ForeignKey, Integer, LargeBinary, String,
                        Text, Time, UniqueConstraint)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, ts_column, utcnow

FACE_EMBEDDING_DIM = 512  # [백엔드 추가] 261012 — 명세(ERD) 기준 벡터 차원(암호화 전 길이)
# [백엔드 추가] 261125 — AI 요청(하이브리드 검색 2단계): OpenAI text-embedding-3-small 차원
SEARCH_EMBEDDING_DIM = 1536


def pk():
    return mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)


def fk(target: str, nullable: bool = False):
    return mapped_column(UUID(as_uuid=True), ForeignKey(target), nullable=nullable)


# ── 조직·기준 ─────────────────────────────────────────────
class Village(Base):
    __tablename__ = "village"
    village_id: Mapped[uuid.UUID] = pk()
    village_name: Mapped[str] = mapped_column(String(60))
    sigungu_code: Mapped[str] = mapped_column(String(30))
    eupmyeon_code: Mapped[str] = mapped_column(String(30))
    is_virtual: Mapped[bool] = mapped_column(Boolean, default=False)


class KioskDevice(Base):
    __tablename__ = "kiosk_device"
    device_id: Mapped[uuid.UUID] = pk()
    village_id: Mapped[uuid.UUID] = fk("village.village_id")
    device_key_hash: Mapped[str] = mapped_column(String(255), index=True)
    device_status: Mapped[str] = mapped_column(String(30), default="ACTIVE")
    issued_at: Mapped[datetime] = ts_column(default=utcnow)
    revoked_at: Mapped[datetime | None] = ts_column(nullable=True)
    # [백엔드 추가] 261102 — FE 요청: 단말 목록 화면에 이름·설치 장소 표시용 (지금까지 DB에 칸이 없었다)
    install_location: Mapped[str | None] = mapped_column(String(100), nullable=True)


class AdminAccount(Base):
    __tablename__ = "admin_account"
    account_id: Mapped[uuid.UUID] = pk()
    login_id: Mapped[str] = mapped_column(String(100), unique=True)
    password_hash: Mapped[str] = mapped_column(String(255))
    role: Mapped[str] = mapped_column(String(30))
    region_code: Mapped[str | None] = mapped_column(String(30), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = ts_column(default=utcnow)
    display_name: Mapped[str | None] = mapped_column(String(60), nullable=True)
    mart_id: Mapped[str | None] = mapped_column(String(30), nullable=True)   # 마트 담당자의 소속 마트
    # [백엔드 추가] 261012 — 농기계 담당자의 소속 사업소 (mart_id와 같은 역할)
    equipment_site_id: Mapped[str | None] = mapped_column(String(30), nullable=True)


class AccountVillage(Base):
    """이장님·마트 담당자에게 부여된 담당(거래) 마을 (명세 v15 ACCOUNT_VILLAGE)."""
    __tablename__ = "account_village"
    account_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("admin_account.account_id"), primary_key=True)
    village_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("village.village_id"), primary_key=True)


class AppConfig(Base):
    __tablename__ = "app_config"
    config_key: Mapped[str] = mapped_column(String(120), primary_key=True)
    config_value: Mapped[str] = mapped_column(String(100))
    description: Mapped[str | None] = mapped_column(String(100), nullable=True)
    updated_by_account_id: Mapped[uuid.UUID | None] = fk("admin_account.account_id", nullable=True)
    updated_at: Mapped[datetime] = ts_column(default=utcnow, onupdate=utcnow)


# ── 회원 ──────────────────────────────────────────────────
class Member(Base):
    __tablename__ = "member"
    member_id: Mapped[uuid.UUID] = pk()
    village_id: Mapped[uuid.UUID] = fk("village.village_id")
    # [백엔드 수정] 261019 — 평문 저장에서 암호화 저장(app.core.crypto)으로 변경.
    # 이름으로 조회·정렬·검색하던 자리(app/api/member_admin.py)는 더 이상 DB가 직접
    # 못 하므로, 마을(또는 담당 지역) 범위의 후보를 가져와 앱에서 복호화 후 처리한다.
    name: Mapped[bytes] = mapped_column(LargeBinary)
    birth_date: Mapped[date] = mapped_column(Date, index=True)
    gender: Mapped[str | None] = mapped_column(String(30), nullable=True)
    # [백엔드 추가] 261020 — 키오스크 셀프 등록 때 받는 연락처(품앗이·공동구매 문자용,
    # 명세서 "연락처(추가)" 항목). name과 같은 이유로 암호화 저장.
    phone: Mapped[bytes | None] = mapped_column(LargeBinary, nullable=True)
    registration_status: Mapped[str] = mapped_column(String(30), default="REGISTERED")
    pin_hash: Mapped[str] = mapped_column(String(255))
    pin_failed_total: Mapped[int] = mapped_column(Integer, default=0)
    account_locked_at: Mapped[datetime | None] = ts_column(nullable=True)
    # [백엔드 추가] 261012 — 얼굴 특징값(사진 원본 저장 금지). 값이 있으면 생체정보 동의가
    # 있어야 함(애플리케이션에서 강제). G3는 비어 있음 — 얼굴인식 도입 때부터 값이 생김.
    # [백엔드 수정] 261019 — 평문 pgvector 저장에서 암호화 저장(app.core.crypto)으로 변경.
    # DB가 아니라 앱에서 암호화·복호화하므로 컬럼은 암호화된 바이트 그대로 담는다.
    face_embedding: Mapped[bytes | None] = mapped_column(LargeBinary, nullable=True)
    # [백엔드 추가] 261014 — 생체정보(얼굴) 동의를 실제로 언제 했는지 남긴다(모델 담당자 지적:
    # 전엔 등록 요청의 consent=true를 그 순간 검사만 하고 기록은 안 남겼음). 삭제(동의 철회)하면 null로.
    face_consent_at: Mapped[datetime | None] = ts_column(nullable=True)
    # [백엔드 수정] name_search_key 삭제(PM 검토): v15 에서 이름 고르기 화면이 빠지면서 이 컬럼을
    # 쓰는 코드가 전혀 없었다(세팅도 조회도 안 함). 죽은 컬럼이라 컬럼 자체를 지웠다(마이그레이션 a1b2c3d4e5f6).
    profile_version: Mapped[int] = mapped_column(Integer, default=1)
    created_at: Mapped[datetime] = ts_column(default=utcnow)
    updated_at: Mapped[datetime] = ts_column(default=utcnow, onupdate=utcnow)


class IdentityAttempt(Base):
    __tablename__ = "identity_attempt"
    attempt_id: Mapped[uuid.UUID] = pk()
    device_id: Mapped[uuid.UUID] = fk("kiosk_device.device_id")
    member_id: Mapped[uuid.UUID | None] = fk("member.member_id", nullable=True)
    session_id: Mapped[uuid.UUID | None] = fk("kiosk_session.session_id", nullable=True)
    result: Mapped[str] = mapped_column(String(30))          # SUCCESS · FAILURE
    attempted_at: Mapped[datetime] = ts_column(default=utcnow)


class DeviceMemberLock(Base):
    __tablename__ = "device_member_lock"
    device_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("kiosk_device.device_id"), primary_key=True)
    member_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("member.member_id"), primary_key=True)
    failed_count: Mapped[int] = mapped_column(Integer, default=0)
    lock_level: Mapped[str | None] = mapped_column(String(30), nullable=True)   # 1min · 30min
    locked_until: Mapped[datetime | None] = ts_column(nullable=True)
    total_failed_count: Mapped[int] = mapped_column(Integer, default=0)
    updated_at: Mapped[datetime] = ts_column(default=utcnow, onupdate=utcnow)


class InfoChangeRequest(Base):
    __tablename__ = "info_change_request"
    info_change_request_id: Mapped[uuid.UUID] = pk()
    member_id: Mapped[uuid.UUID] = fk("member.member_id")
    request_type: Mapped[str] = mapped_column(String(30))     # info_change · account_unlock · pin_reset
    created_by_type: Mapped[str] = mapped_column(String(30))  # MEMBER · PROXY · SYSTEM
    topic: Mapped[str | None] = mapped_column(String(30), nullable=True)
    summary_text: Mapped[str] = mapped_column(Text)
    # welfare_program 테이블을 만들 때 ForeignKey를 붙입니다 (지금은 값만 보관)
    related_program_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)
    request_status: Mapped[str] = mapped_column(String(30), default="RECEIVED")
    contacted_at: Mapped[datetime | None] = ts_column(nullable=True)
    proxy_account_id: Mapped[uuid.UUID | None] = fk("admin_account.account_id", nullable=True)
    processed_by_account_id: Mapped[uuid.UUID | None] = fk("admin_account.account_id", nullable=True)
    processed_at: Mapped[datetime | None] = ts_column(nullable=True)
    created_at: Mapped[datetime] = ts_column(default=utcnow)


class MemberFeedback(Base):
    """이용 후기·건의 (명세서 3.3 · API-HLP-09·13·14). 1년 보존은 운영 작업으로 별도 처리."""
    __tablename__ = "member_feedback"
    member_feedback_id: Mapped[uuid.UUID] = pk()
    member_id: Mapped[uuid.UUID] = fk("member.member_id")
    created_by_type: Mapped[str] = mapped_column(String(30), default="MEMBER")  # MEMBER · PROXY
    service_type: Mapped[str] = mapped_column(String(30))        # help · market
    category: Mapped[str] = mapped_column(String(30))            # no_show · late · tool_damage · other
    summary_text: Mapped[str] = mapped_column(Text)
    help_request_id: Mapped[str | None] = mapped_column(
        String(30), ForeignKey("help_request.help_request_id"), nullable=True)
    market_visit_id: Mapped[str | None] = mapped_column(String(30), nullable=True)
    counterpart_application_id: Mapped[str | None] = mapped_column(String(30), nullable=True)
    feedback_status: Mapped[str] = mapped_column(String(30), default="RECEIVED")
    processed_by_account_id: Mapped[uuid.UUID | None] = fk("admin_account.account_id", nullable=True)
    processed_at: Mapped[datetime | None] = ts_column(nullable=True)
    created_at: Mapped[datetime] = ts_column(default=utcnow)


# ── 세션·로그 ─────────────────────────────────────────────
class KioskSession(Base):
    __tablename__ = "kiosk_session"
    session_id: Mapped[uuid.UUID] = pk()
    device_id: Mapped[uuid.UUID] = fk("kiosk_device.device_id")
    village_id: Mapped[uuid.UUID] = fk("village.village_id")
    member_id: Mapped[uuid.UUID | None] = fk("member.member_id", nullable=True)
    identity_status: Mapped[str] = mapped_column(String(30), default="unverified")
    trigger: Mapped[str] = mapped_column(String(30), default="touch")
    identity_method: Mapped[str | None] = mapped_column(String(30), nullable=True)
    input_mode: Mapped[str] = mapped_column(String(30), default="TOUCH")
    fallback_reason: Mapped[str | None] = mapped_column(String(30), nullable=True)
    started_at: Mapped[datetime] = ts_column(default=utcnow)
    ended_at: Mapped[datetime | None] = ts_column(nullable=True)
    end_reason: Mapped[str | None] = mapped_column(String(30), nullable=True)


class AuditLog(Base):
    __tablename__ = "audit_log"
    audit_log_id: Mapped[uuid.UUID] = pk()
    stage: Mapped[str] = mapped_column(String(30))            # SAVE · ERROR · DENIED …
    actor_type: Mapped[str] = mapped_column(String(30))       # MEMBER · ADMIN · SYSTEM
    account_id: Mapped[uuid.UUID | None] = fk("admin_account.account_id", nullable=True)
    member_id: Mapped[uuid.UUID | None] = fk("member.member_id", nullable=True)
    session_id: Mapped[uuid.UUID | None] = fk("kiosk_session.session_id", nullable=True)
    role_snapshot: Mapped[str | None] = mapped_column(String(30), nullable=True)
    scope_snapshot: Mapped[str | None] = mapped_column(String(100), nullable=True)
    target_type: Mapped[str | None] = mapped_column(String(30), nullable=True)
    target_id: Mapped[str | None] = mapped_column(String(100), nullable=True)
    result: Mapped[str] = mapped_column(String(30))           # SUCCESS · FAILURE
    error_code: Mapped[str | None] = mapped_column(String(30), nullable=True)
    # [백엔드 추가] 261102 — PM 결정: 주민이 스스로 고친 값(예: 소득·가구)의 "이전 값 → 새 값"을
    # 남겨 담당자가 나중에 확인할 수 있게 함. 바뀐 값이 있을 때만 채움(없으면 null).
    detail: Mapped[str | None] = mapped_column(Text, nullable=True)
    occurred_at: Mapped[datetime] = ts_column(default=utcnow)


# [백엔드 추가] 261020 — STT 인식 결과 저장(음성·얼굴 연동 작업 중 "STT 결과 저장" 부분).
# 정확도(신뢰도) 기반 재확인은 CLOVA가 점수를 실제로 주는지부터 모델 담당자 확인이 필요해서
# 이번 범위에서 뺐다 — 여기는 결과 텍스트를 세션과 묶어 남기는 것까지만 한다.
class SttTranscript(Base):
    __tablename__ = "stt_transcript"
    stt_transcript_id: Mapped[uuid.UUID] = pk()
    session_id: Mapped[uuid.UUID | None] = fk("kiosk_session.session_id", nullable=True)
    text: Mapped[str] = mapped_column(Text)
    language: Mapped[str | None] = mapped_column(String(20), nullable=True)
    duration_sec: Mapped[float | None] = mapped_column(Float, nullable=True)
    # [백엔드 추가] 261023 — STT 서버(CLOVA)가 준 인식 신뢰도(조각별 최솟값, 0~1)를 저장한다.
    # [백엔드 수정] 261111 — Front 지적: 옛 주석("항상 null")이 그대로 남아있었음.
    # 261102부터 server_clova.py가 실제로 값을 꺼내 보내고 있어 null이 아닌 값도 들어온다
    # (조각마다 confidence가 전부 null일 때만 null — app/api/stt.py 참고).
    confidence: Mapped[float | None] = mapped_column(Float, nullable=True)
    created_at: Mapped[datetime] = ts_column(default=utcnow)


# 공지사항
class Notice(Base):
    __tablename__ = "notice"

    notice_id: Mapped[uuid.UUID] = pk()
    provider_org: Mapped[str] = mapped_column(String(120))
    status: Mapped[str] = mapped_column(String(30), default="PUBLISHED")
    # [백엔드 추가] 260929 — 누가 올린 공지인지(LOCAL_GOV=지자체, VILLAGE_HEAD=이장님).
    # 지금은 전부 지자체가 올리고, 이장님이 직접 올리는 기능은 아직 없다(나중에 만들 예정).
    # 그동안은 목데이터에 이 값만 몇 건 VILLAGE_HEAD로 표시해서 "마을이장 공지" 화면 자리를 채운다.
    source_type: Mapped[str] = mapped_column(String(30), default="LOCAL_GOV")
    # [백엔드 추가] 261102 — BE-054: 실제 공지 수집(scripts/import_yeongam_notices.py)을
    # 다시 돌려도 같은 공지를 또 만들지 않게, 원본 사이트의 글 ID를 저장해 식별 키로 쓴다.
    # 목데이터(scripts/seed_notices.py)로 만든 공지는 null — 실제 수집 공지만 값이 있다.
    external_id: Mapped[str | None] = mapped_column(String(120), unique=True, nullable=True)
    created_at: Mapped[datetime] = ts_column(default=utcnow)
    updated_at: Mapped[datetime] = ts_column(default=utcnow, onupdate=utcnow)


class NoticeVersion(Base):
    __tablename__ = "notice_version"

    notice_version_id: Mapped[uuid.UUID] = pk()
    notice_id: Mapped[uuid.UUID] = fk("notice.notice_id")
    version_no: Mapped[int] = mapped_column(Integer)
    category_code: Mapped[str] = mapped_column(String(30))
    title: Mapped[str] = mapped_column(String(300))
    original_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    easy_description: Mapped[str | None] = mapped_column(Text, nullable=True)
    publish_start: Mapped[datetime] = ts_column(default=utcnow)
    as_of: Mapped[datetime] = ts_column(default=utcnow)
    created_at: Mapped[datetime] = ts_column(default=utcnow)
    # 명세 v15 API-NTC-02 fields{}: 공지 원문에 적힌 항목. 값이 없으면 null (화면이 '안내 없음'으로 표시)
    # [백엔드 수정] 261102 — BE-054 실제 공지 수집 중 발견: 목데이터는 짧았지만 실제 공지는
    # 운영일정·신청방법 등이 여러 줄짜리 문장이라 String(100~200)을 넘는 경우가 바로 나왔다
    # (예: "2026년 신중년 마음충전 건강밥상 참여자 모집" 운영일정 2회차 전체). Text로 넓힘.
    event_date: Mapped[str | None] = mapped_column(Text, nullable=True)
    event_place: Mapped[str | None] = mapped_column(Text, nullable=True)
    application_deadline: Mapped[str | None] = mapped_column(Text, nullable=True)
    preparation: Mapped[str | None] = mapped_column(Text, nullable=True)
    cost: Mapped[str | None] = mapped_column(Text, nullable=True)
    contact: Mapped[str | None] = mapped_column(Text, nullable=True)
    operating_hours: Mapped[str | None] = mapped_column(Text, nullable=True)
    target_conditions: Mapped[str | None] = mapped_column(Text, nullable=True)
    how_to_apply: Mapped[str | None] = mapped_column(Text, nullable=True)
    source: Mapped[str | None] = mapped_column(String(300), nullable=True)
    info_type: Mapped[str | None] = mapped_column(String(60), nullable=True)
    # [백엔드 추가] 261125 — AI 요청(하이브리드 검색 2단계): 뜻 검색(의미 검색)용. 버전마다 글이
    # 다르므로 버전마다 저장한다. embedding_hash는 임베딩을 만든 글의 sha256 — 글이 그대로면
    # 다시 만들지 않는 데 쓴다(app/core/embeddings.py). 둘 다 null 허용(생성 실패 시 null로 둠).
    embedding: Mapped[list[float] | None] = mapped_column(Vector(SEARCH_EMBEDDING_DIM), nullable=True)
    embedding_hash: Mapped[str | None] = mapped_column(String(64), nullable=True)


class NoticeTargetVillage(Base):
    __tablename__ = "notice_target_village"

    notice_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("notice.notice_id"),
        primary_key=True,
    )
    village_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("village.village_id"),
        primary_key=True,
    )


class NoticeQna(Base):
    __tablename__ = "notice_qna"

    notice_qna_id: Mapped[uuid.UUID] = pk()
    notice_id: Mapped[uuid.UUID] = fk("notice.notice_id")
    notice_version_id: Mapped[uuid.UUID] = fk("notice_version.notice_version_id")
    question: Mapped[str] = mapped_column(Text)
    answer: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = ts_column(default=utcnow)


class NoticeEvent(Base):
    __tablename__ = "notice_event"

    notice_event_id: Mapped[uuid.UUID] = pk()
    notice_id: Mapped[uuid.UUID] = fk("notice.notice_id")
    notice_version_id: Mapped[uuid.UUID | None] = fk(
        "notice_version.notice_version_id",
        nullable=True,
    )
    session_id: Mapped[uuid.UUID | None] = fk(
        "kiosk_session.session_id",
        nullable=True,
    )
    event_type: Mapped[str] = mapped_column(String(30))
    sentence_index: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_at: Mapped[datetime] = ts_column(default=utcnow)


# [백엔드 연동 추가]
# 품앗이 모집 정보를 PostgreSQL에 저장하기 위한 모델
class HelpRequest(Base):
    __tablename__ = "help_request"

    help_request_id: Mapped[str] = mapped_column(String(30), primary_key=True)
    request_version: Mapped[int] = mapped_column(Integer, default=1)
    work_date: Mapped[date] = mapped_column(Date)

    time_slot_code: Mapped[str] = mapped_column(String(30))
    time_slot_label: Mapped[str] = mapped_column(String(30))
    # [백엔드 추가] 261112 — Front 재요청(v4): 시작·끝 시간("HH:MM"에 해당하는 시각만, 날짜 없음).
    # 비어도 됨(nullable) — 옛 모집 글은 이 칸 없이 time_slot만 있다.
    start_time: Mapped[time | None] = mapped_column(Time, nullable=True)
    end_time: Mapped[time | None] = mapped_column(Time, nullable=True)

    place: Mapped[str] = mapped_column(String(200))
    task: Mapped[str] = mapped_column(Text)
    task_type: Mapped[str] = mapped_column(String(30))
    equipment: Mapped[str | None] = mapped_column(String(200), nullable=True)

    headcount: Mapped[int] = mapped_column(Integer)
    applied_count: Mapped[int] = mapped_column(Integer, default=0)

    request_status_code: Mapped[str] = mapped_column(String(30))
    request_status_label: Mapped[str] = mapped_column(String(30))

    apply_deadline_at: Mapped[datetime] = ts_column()
    # 모집을 등록한 회원. 세부 장소(place_detail)를 요청자 본인에게 보여주기 위해 저장 (시드 데이터는 없음)
    requester_member_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    # place 는 누구나 보는 '공개 장소', place_detail 은 요청자 본인과 지원한 본인만 보는 '세부 위치' (명세 v15 MVP-08)
    place_detail: Mapped[str | None] = mapped_column(String(200), nullable=True)
    other_notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    # 결과 보고(완료 처리)한 시각. 보고 후 7일 안에만 정정할 수 있다 (명세 API-HLP-12)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # 이 모집이 올라온 마을 (이장님이 담당 마을의 모집·지원 현황을 볼 때 쓴다)
    village_id: Mapped[str | None] = mapped_column(String(60), nullable=True, index=True)
    # 지원·취소·수정·완료로 마지막으로 바뀐 시각 (현황 화면이 다시 그릴지 판단할 때 쓴다)
    updated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

class HelpApplication(Base):
    """품앗이 지원 내역. 신청자 ID는 모델(AI)·회원 ID 형식 차이를 허용하기 위해 문자열로 저장한다."""
    __tablename__ = "help_application"

    application_id: Mapped[str] = mapped_column(String(30), primary_key=True)
    help_request_id: Mapped[str] = mapped_column(
        String(30), ForeignKey("help_request.help_request_id"))
    applicant_member_id: Mapped[str] = mapped_column(String(64), index=True)
    applied_request_version: Mapped[int] = mapped_column(Integer, default=1)
    application_status: Mapped[str] = mapped_column(String(30), default="CONFIRMED")
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    replaced_application_id: Mapped[str | None] = mapped_column(String(30), nullable=True)
    cancelled_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True)
    applied_at: Mapped[datetime] = ts_column()
    updated_at: Mapped[datetime] = ts_column()


# ── 장터 (모델의 market_service 가 호출하는 API 용) ─────────────
class MarketProduct(Base):
    __tablename__ = "market_product"

    product_id: Mapped[str] = mapped_column(String(30), primary_key=True)
    mart_id: Mapped[str | None] = mapped_column(String(30), nullable=True)
    product_name: Mapped[str] = mapped_column(String(200))
    spec_capacity: Mapped[str | None] = mapped_column(String(60), nullable=True)
    spec_package: Mapped[str | None] = mapped_column(String(60), nullable=True)
    spec_count: Mapped[str | None] = mapped_column(String(60), nullable=True)
    spec_note: Mapped[str | None] = mapped_column(String(200), nullable=True)
    price_hint: Mapped[int | None] = mapped_column(Integer, nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    updated_by_account_id: Mapped[str | None] = mapped_column(String(60), nullable=True)
    # 명세 v15 API-MKT-02 응답 필드
    category: Mapped[str | None] = mapped_column(String(60), nullable=True)
    # [백엔드 추가] 261021 — 진열 순서(데이터 담당자 요청). 숫자가 작을수록 먼저 나옴.
    sort_order: Mapped[int | None] = mapped_column(Integer, nullable=True)
    image_key: Mapped[str | None] = mapped_column(String(60), nullable=True)   # 상품 코드와 같은 파일명
    expected_price_as_of: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    is_virtual: Mapped[bool] = mapped_column(Boolean, default=True)            # 가상 자료 표시


class MarketVisit(Base):
    __tablename__ = "market_visit"

    visit_id: Mapped[str] = mapped_column(String(30), primary_key=True)
    mart_id: Mapped[str | None] = mapped_column(String(30), nullable=True)
    mart_name: Mapped[str | None] = mapped_column(String(100), nullable=True)
    village_id: Mapped[str | None] = mapped_column(String(60), nullable=True)
    visit_date: Mapped[date] = mapped_column(Date)
    arrival_time_text: Mapped[str | None] = mapped_column(String(200), nullable=True)
    # [백엔드 추가] 261109 — FE 요청: 받는 곳(물건 수령 장소)을 arrival_time_text(시간 문구)와
    # 분리. 기존 칸은 그대로 두고 칸만 더한다 — 비어도 됨(값이 없으면 Front가 시간 문구만 보여줌).
    pickup_place: Mapped[str | None] = mapped_column(String(100), nullable=True)
    order_deadline_at: Mapped[datetime] = ts_column()
    visit_status: Mapped[str] = mapped_column(String(30), default="OPEN")
    cancel_reason: Mapped[str | None] = mapped_column(String(200), nullable=True)
    created_by_account_id: Mapped[str | None] = mapped_column(String(60), nullable=True)
    created_at: Mapped[datetime] = ts_column()


class MarketCart(Base):
    __tablename__ = "market_cart"

    cart_id: Mapped[str] = mapped_column(String(40), primary_key=True)
    member_id: Mapped[str] = mapped_column(String(64), index=True)
    visit_id: Mapped[str | None] = mapped_column(String(30), nullable=True)
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    submitted_request_id: Mapped[str | None] = mapped_column(String(40), nullable=True)
    created_at: Mapped[datetime] = ts_column()
    updated_at: Mapped[datetime] = ts_column()


class MarketCartItem(Base):
    __tablename__ = "market_cart_item"

    cart_item_id: Mapped[str] = mapped_column(String(40), primary_key=True)
    cart_id: Mapped[str] = mapped_column(String(40), ForeignKey("market_cart.cart_id"), index=True)
    product_id: Mapped[str | None] = mapped_column(String(30), nullable=True)
    requested_name: Mapped[str | None] = mapped_column(String(200), nullable=True)
    quantity: Mapped[int] = mapped_column(Integer)
    unit_note: Mapped[str | None] = mapped_column(String(200), nullable=True)
    memo: Mapped[str | None] = mapped_column(Text, nullable=True)
    added_at: Mapped[datetime] = ts_column()


# ── 장터 주문 (장바구니를 주문으로 확정한 결과) ─────────────────
class MarketRequest(Base):
    __tablename__ = "market_request"

    request_id: Mapped[str] = mapped_column(String(40), primary_key=True)
    member_id: Mapped[str] = mapped_column(String(64), index=True)
    visit_id: Mapped[str | None] = mapped_column(String(30), nullable=True)
    # 같은 장바구니는 한 번만 주문으로 만들기 위해 유일하게 둔다 (중복 제출 방지)
    cart_id: Mapped[str] = mapped_column(String(40), unique=True)
    request_status: Mapped[str] = mapped_column(String(30), default="SUBMITTED")
    submitted_at: Mapped[datetime] = ts_column()


class MarketRequestItem(Base):
    __tablename__ = "market_request_item"

    request_item_id: Mapped[str] = mapped_column(String(40), primary_key=True)
    request_id: Mapped[str] = mapped_column(
        String(40), ForeignKey("market_request.request_id"), index=True)
    product_id: Mapped[str | None] = mapped_column(String(30), nullable=True)
    product_name: Mapped[str | None] = mapped_column(String(200), nullable=True)
    requested_name: Mapped[str | None] = mapped_column(String(200), nullable=True)
    quantity: Mapped[int] = mapped_column(Integer)
    unit_note: Mapped[str | None] = mapped_column(String(200), nullable=True)
    memo: Mapped[str | None] = mapped_column(Text, nullable=True)
    # 주문한 시점의 예상 단가 (이후 가격이 바뀌어도 주문 내역은 그대로)
    unit_price_hint: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # 명세 v15 3.5: REQUESTED(요청 접수) · SENT · READY · OUT_OF_STOCK · CANCELLED · RECEIVED · NOT_RECEIVED
    item_status: Mapped[str] = mapped_column(String(30), default="REQUESTED")
    item_version: Mapped[int] = mapped_column(Integer, default=1)   # 수량 변경 등 동시 수정 확인용
    mart_note: Mapped[str | None] = mapped_column(Text, nullable=True)


# ── 농기계 (PRD MA-FR-208. 명세서 v15에는 범위 밖으로 빠져 있었으나,
# PRD는 Must/G3 최소 요구로 유지 — 범위 충돌을 "진행"으로 결정하고 추가함) [백엔드 추가] 261012
class EquipmentSite(Base):
    """공개 농기계 사업소. 보유 대수는 총 보유 수일 뿐 실시간 가능 수량이 아니다(PRD 예외 처리)."""
    __tablename__ = "equipment_site"

    site_id: Mapped[str] = mapped_column(String(30), primary_key=True)
    site_name: Mapped[str] = mapped_column(String(100))
    contact: Mapped[str | None] = mapped_column(String(100), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)


class EquipmentModel(Base):
    """사업소가 보유한 농기계 기종."""
    __tablename__ = "equipment_model"

    model_id: Mapped[str] = mapped_column(String(30), primary_key=True)
    site_id: Mapped[str] = mapped_column(String(30), ForeignKey("equipment_site.site_id"))
    model_name: Mapped[str] = mapped_column(String(100))
    owned_count: Mapped[int] = mapped_column(Integer)  # 총 보유 대수 (가능 수량 아님)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)


class EquipmentRequest(Base):
    """신청은 바로 확정되지 않고 사업소 담당자 회신을 기다린다(PRD: 관리자 확인 대기 → 가능/불가)."""
    __tablename__ = "equipment_request"

    request_id: Mapped[str] = mapped_column(String(40), primary_key=True)
    member_id: Mapped[str] = mapped_column(String(64), index=True)
    site_id: Mapped[str] = mapped_column(String(30), ForeignKey("equipment_site.site_id"))
    model_id: Mapped[str] = mapped_column(String(30), ForeignKey("equipment_model.model_id"))
    desired_date: Mapped[date] = mapped_column(Date)
    desired_time_text: Mapped[str | None] = mapped_column(String(100), nullable=True)
    # 운용/수령 조건 등 신청자가 남긴 메모 (PRD: 신청자·운용/수령 조건 재확인)
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    # PENDING(관리자 확인 대기) · CONFIRMED(가능) · REJECTED(불가)
    status: Mapped[str] = mapped_column(String(30), default="PENDING")
    reply_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    reply_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    replied_by_account_id: Mapped[str | None] = mapped_column(String(60), nullable=True)
    created_at: Mapped[datetime] = ts_column(default=utcnow)


# ── 복지 정보 (명세서 v15 MVP-17) ─────────────────────────────
class WelfareProgram(Base):
    """일반적인 대상 조건과 신청 방법 안내. 개인 조건과 자동 비교하는 맞춤 안내(G5)는 MVP 밖이다."""
    __tablename__ = "welfare_program"
    __table_args__ = (UniqueConstraint("source", "external_id", name="uq_welfare_program_source_external_id"),)

    program_id: Mapped[str] = mapped_column(String(40), primary_key=True)
    title: Mapped[str] = mapped_column(String(300))
    target_summary: Mapped[str | None] = mapped_column(Text, nullable=True)   # 원문에 적힌 대상 조건
    how_to_apply: Mapped[str | None] = mapped_column(Text, nullable=True)
    application_start: Mapped[date | None] = mapped_column(Date, nullable=True)
    application_end: Mapped[date | None] = mapped_column(Date, nullable=True)
    contact_org: Mapped[str | None] = mapped_column(String(120), nullable=True)
    contact_phone: Mapped[str | None] = mapped_column(String(60), nullable=True)
    # [백엔드 수정] 261112 — 이름은 "문의 장소"지만 실제로 들어가는 값은 원문의 "접수기관명/접수기관"
    # (신청을 받는 기관/장소)이다 — 데이터사전 v15.4도 "신청 접수 장소"로 이름 정정함.
    contact_place: Mapped[str | None] = mapped_column(String(200), nullable=True)
    as_of: Mapped[datetime] = ts_column()
    is_virtual: Mapped[bool] = mapped_column(Boolean, default=True)
    # [백엔드 추가] 261110 — 신청 기간이 오래 지난 혜택을 지우지 않고 ARCHIVED로만 분리해서
    # 목록에서 완전히 뺀다(scripts/archive_old_content.py). ACTIVE · ARCHIVED.
    status: Mapped[str] = mapped_column(String(20), default="ACTIVE")
    # [백엔드 추가] 261015 — 데이터 담당 수집(scripts/import_welfare_yeongam.py)으로 들어오는
    # 실제 복지 정보. source+external_id로 재수집 때 같은 사업인지 식별(덮어쓰기), 원문 그대로
    # 둘 안내용 필드 보존. eligibility_conditions는 데이터 담당이 지원대상·선정기준 원문에서
    # 구조화해 주면 채워지는 자리(아직 비어 있을 수 있음 — G5 맞춤 추천 연결용).
    source: Mapped[str | None] = mapped_column(String(20), nullable=True)
    external_id: Mapped[str | None] = mapped_column(String(60), nullable=True)
    selection_criteria: Mapped[str | None] = mapped_column(Text, nullable=True)   # 원문에 적힌 선정기준
    required_documents: Mapped[str | None] = mapped_column(Text, nullable=True)
    application_period_text: Mapped[str | None] = mapped_column(Text, nullable=True)   # 시작·종료일로 못 나눈 신청기한 원문
    source_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    eligibility_conditions: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
    # [백엔드 추가] 261125 — AI 요청(하이브리드 검색 2단계): 뜻 검색(의미 검색)용. NoticeVersion과 같은 규칙.
    embedding: Mapped[list[float] | None] = mapped_column(Vector(SEARCH_EMBEDDING_DIM), nullable=True)
    embedding_hash: Mapped[str | None] = mapped_column(String(64), nullable=True)


class WelfareInterest(Base):
    """주민이 복지 정보에 "관심 등록"한 기록. [백엔드 추가] 261013 — 복지는 신청 상태를
    추적하지 않아서(주민이 기관에 직접 신청) 대신 "나중에 보기" 북마크만 마이페이지에 보여준다."""
    __tablename__ = "welfare_interest"

    member_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("member.member_id"), primary_key=True)
    program_id: Mapped[str] = mapped_column(
        String(40), ForeignKey("welfare_program.program_id"), primary_key=True)
    created_at: Mapped[datetime] = ts_column(default=utcnow)


class NoticeInterest(Base):
    """주민이 공지에 "관심 등록"한 기록. [백엔드 추가] 261125 — 사용자 요청: 공지도 복지
    (WelfareInterest)와 같은 "나중에 보기" 북마크가 필요함. notice_id로 두어(버전별이 아님)
    공지가 새 버전으로 바뀌어도 저장은 그대로 유지된다(보여줄 때는 최신 버전을 쓴다)."""
    __tablename__ = "notice_interest"

    member_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("member.member_id"), primary_key=True)
    notice_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("notice.notice_id"), primary_key=True)
    created_at: Mapped[datetime] = ts_column(default=utcnow)


# ── 목적별 동의 [백엔드 추가] 261022 — 명세 5.3 CNS, ERD consent ────────
class Consent(Base):
    """목적별 동의. 명세는 member_id/registration_id 둘 중 하나만 쓰게 돼 있는데(현장 등록 신청
    단계), 우리는 그 단계가 없이 바로 가입이 끝나므로(member_registration.py) member_id만 쓴다."""
    __tablename__ = "consent"

    consent_id: Mapped[uuid.UUID] = pk()
    member_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("member.member_id"), index=True)
    purpose: Mapped[str] = mapped_column(String(30))  # welfare_matching · sms · protected_info · biometric
    agreed: Mapped[bool] = mapped_column(Boolean, default=False)
    agreed_at: Mapped[datetime | None] = ts_column(nullable=True)
    withdrawn_at: Mapped[datetime | None] = ts_column(nullable=True)
    source: Mapped[str] = mapped_column(String(30))  # 동의 받은 경로(키오스크 등)


# ── 회원 정보 값(11종 분류) [백엔드 추가] 261022 — 명세 3.7·ERD member_category_value
# 미리 다 받는 입력 화면이 아니라, 복지 맞춤 안내(app/api/welfare.py)가 사업 조건을 보다가
# 모르는 항목이 생기면(unknown_conditions) 그때 물어서 하나씩 이 테이블에 채운다(팀 결정 261022).
class MemberCategoryValue(Base):
    __tablename__ = "member_category_value"

    member_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("member.member_id"), primary_key=True)
    category_code: Mapped[str] = mapped_column(String(30), primary_key=True)  # household · income · housing · farming · ...
    field_code: Mapped[str] = mapped_column(String(30), primary_key=True)     # lives_alone · is_farmer 등
    value: Mapped[str | None] = mapped_column(String(100), nullable=True)
    value_status: Mapped[str] = mapped_column(String(30), default="KNOWN")  # KNOWN·UNKNOWN·NOT_ENTERED·DECLINED·NOT_APPLICABLE
    source: Mapped[str] = mapped_column(String(30))  # 기관 자료 · 주민 진술 · 담당자 확인
    last_confirmed_at: Mapped[datetime | None] = ts_column(nullable=True)
    is_protected: Mapped[bool] = mapped_column(Boolean, default=False)  # 장애·장기요양 등(protected_info 동의 필요)


class HelpRequestEvent(Base):
    """모집 변경 이력 (명세 v15 HELP_REQUEST_EVENT). 내 품앗이 상세의 change_history 로 본다."""
    __tablename__ = "help_request_event"

    event_id: Mapped[str] = mapped_column(String(40), primary_key=True)
    help_request_id: Mapped[str] = mapped_column(
        String(30), ForeignKey("help_request.help_request_id"), index=True)
    occurred_at: Mapped[datetime] = ts_column()
    # CREATED · CHANGED · HEADCOUNT_REDUCED · CANCELLED · COMPLETED · CORRECTED
    change_type: Mapped[str] = mapped_column(String(40))
    changed_by_member_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    detail: Mapped[str | None] = mapped_column(Text, nullable=True)   # 바뀐 항목(JSON 문자열)


# ── AI 키워드 사전 [백엔드 추가] 261123 — app/ai/keywords.py에 하드코딩돼 있던 사전들을
# DB로 옮긴다. 목적은 두 가지: ① [맞아요] 확인 창이 사용자 말을 더 잘 알아듣게, ② 장터·품앗이·
# 공지에서 이 사전으로 뜻이 정해지는 말은 LLM을 부르지 않아 AI 워크플로우를 빠르게 하는 것(AI
# 요청). 새 표현은 배포 없이 이 표에 추가해서 바로 반영한다(지금은 Back이 SQL로 직접 넣고 뺀다).
class KeywordTerm(Base):
    """surface(띄어쓰기 뺀 표현) -> canonical(이 표현이 가리키는 값). canonical이 없으면
    표현 자체를 값으로 쓴다(예: entity·place는 지금처럼 말 그대로). domain은 참고용 범위
    표시(MARKET·PUMASI·NOTICE)로, 비워 두면 범위에 상관없이 쓰는 말이다.
    term_type: domain · notice_category · entity · place · date_range · time · task"""
    __tablename__ = "keyword_term"
    __table_args__ = (UniqueConstraint("term_type", "surface", name="uq_keyword_term_type_surface"),)

    term_id: Mapped[uuid.UUID] = pk()
    term_type: Mapped[str] = mapped_column(String(20))
    surface: Mapped[str] = mapped_column(String(60))
    canonical: Mapped[str | None] = mapped_column(String(60), nullable=True)
    domain: Mapped[str | None] = mapped_column(String(20), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = ts_column(default=utcnow)
