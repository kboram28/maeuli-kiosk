# ============================================================
# 마이페이지 — 내 신청 현황 한눈에 보기 [백엔드 추가] 261013
#   GET /api/me/applications   품앗이 지원·마트 주문·농기계 신청 + 복지 관심 등록을
#                               카테고리별로 모아 보여준다
#   GET /api/me/profile        본인확인·서비스 이용 최소 프로필 (API-MBR-10) [백엔드 추가] 261015
#
# 복지 혜택은 "신청 현황"이 없다 — 지금 시스템은 복지 정보를 보여주기만 하고
# (WelfareProgram), 신청 자체를 받거나 상태를 추적하지 않는다(주민이 기관에 직접
# 신청). 그래서 대신 "관심 등록"(WelfareInterest, 북마크)을 보여준다 — status는
# 고정값(INTERESTED)이고 실제 신청 여부와는 무관하다.
#
# 각 항목의 상세·변경(취소 등)은 그 도메인 API(품앗이/마트/농기계/복지)를 그대로
# 쓴다 — 이 API는 "모아서 보여주기"만 하는 조회 전용 API다.
# ============================================================
import uuid
from datetime import date, datetime

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.equipment import STATUS_LABELS as EQUIPMENT_STATUS_LABELS
from app.api.market_request import _item_status
from app.api.notice import member_notice_interests
from app.api.pumasi import application_status_out
from app.api.welfare import member_interests
from app.core.crypto import decrypt_text  # [백엔드 추가] 261019
from app.core.db import get_session
from app.core.kiosk import require_member
from app.models.mvp import (
    EquipmentModel,
    EquipmentRequest,
    HelpApplication,
    HelpRequest,
    Member,
    MarketRequest,
    MarketRequestItem,
    MarketVisit,
    Village,
)

router = APIRouter(tags=["my_page"])

CATEGORY_LABELS = {"PUMASI": "품앗이 지원", "MARKET": "마트 주문", "EQUIPMENT": "농기계 신청",
                   "WELFARE": "복지 관심 등록", "NOTICE": "공지 관심 등록"}  # [백엔드 추가] 261125


# 세 도메인(pumasi/market/equipment)이 각자 StatusOut 모양의 클래스를 따로 두고 있어서
# (code, label 모양은 같아도 클래스가 달라 pydantic이 서로 안 바꿔 줌) 여기서 쓸 공통 모양을 둔다.
class StatusOut(BaseModel):
    code: str
    label: str


class MyApplicationOut(BaseModel):
    category: str          # PUMASI | MARKET | EQUIPMENT
    category_label: str
    item_id: str            # 상세 화면 이동용 — 그 도메인 API가 쓰는 id 그대로
    title: str
    status: StatusOut
    reference_date: date | None   # 품앗이 작업일 · 마트 방문일 · 농기계 희망일
    created_at: datetime           # 정렬용 (지원·주문·신청 시각)
    # [백엔드 추가] 261125 — FE 요청: 공지 상세(GET /notices/{id})는 version_no가 꼭 있어야
    # 열려서, [보기] 때 한 번 더 묻지 않고 바로 열 수 있게 최신 버전 번호를 함께 준다.
    # NOTICE만 값이 있고, 다른 카테고리는 버전 개념이 없어 null.
    version_no: int | None = None


class MyApplicationsOut(BaseModel):
    pumasi: list[MyApplicationOut]
    market: list[MyApplicationOut]
    equipment: list[MyApplicationOut]
    welfare: list[MyApplicationOut]
    notice: list[MyApplicationOut]  # [백엔드 추가] 261125 — 공지 관심 등록(NoticeInterest), 복지와 같은 모양
    total_count: int


def _sorted(items: list[MyApplicationOut]) -> list[MyApplicationOut]:
    return sorted(items, key=lambda x: x.created_at, reverse=True)


def _clean_event_date(event_date: str | None) -> date | None:
    """공지 event_date는 자유 문구(Text)라서 "YYYY-MM-DD"로 깔끔할 때만 날짜로 쓴다
    (app/api/notice.py의 _event_date_passed와 같은 기준 — 모호한 표기는 단정하지 않는다)."""
    if not event_date:
        return None
    try:
        return date.fromisoformat(event_date.strip())
    except ValueError:
        return None


@router.get("/me/applications", response_model=MyApplicationsOut,
            summary="내 신청 현황 한눈에 보기 (품앗이 지원·마트 주문·농기계 신청, 카테고리별)")
async def my_applications(member: dict = Depends(require_member),
                          db: AsyncSession = Depends(get_session)):
    member_id = member["member_id"]

    # 품앗이 — 내가 지원한 것 (모집한 것은 "내가 올린 글"이라 다른 성격이라 뺐다)
    pumasi_rows = (await db.execute(
        select(HelpApplication, HelpRequest)
        .join(HelpRequest, HelpRequest.help_request_id == HelpApplication.help_request_id)
        .where(HelpApplication.applicant_member_id == member_id)
    )).all()
    pumasi = [MyApplicationOut(
        category="PUMASI", category_label=CATEGORY_LABELS["PUMASI"],
        item_id=a.application_id, title=r.task,
        status=StatusOut(**application_status_out(a.application_status).model_dump()),
        reference_date=r.work_date, created_at=a.applied_at)
        for a, r in pumasi_rows]

    # 마트 주문 — 품목 단위 (품목마다 상태가 다를 수 있어서 주문 단위로 묶지 않는다)
    market_rows = (await db.execute(
        select(MarketRequestItem, MarketRequest, MarketVisit)
        .join(MarketRequest, MarketRequest.request_id == MarketRequestItem.request_id)
        .outerjoin(MarketVisit, MarketVisit.visit_id == MarketRequest.visit_id)
        .where(MarketRequest.member_id == member_id)
    )).all()
    # [백엔드 수정] 261115 — 방문(visit)이 지워져 없어진 주문 품목은 reference_date가 없어
    # 화면에서 상세 팝업을 띄울 방문을 못 찾아 빈 팝업만 뜬다(FE-F13과 별개로 보고된 문제).
    # 방문이 남아 있는 품목만 보여준다.
    market = [MyApplicationOut(
        category="MARKET", category_label=CATEGORY_LABELS["MARKET"],
        item_id=item.request_item_id,
        title=f"{item.product_name or item.requested_name or '주문 품목'} x{item.quantity}",
        status=StatusOut(**_item_status(item, visit).model_dump()),
        reference_date=visit.visit_date, created_at=req.submitted_at)
        for item, req, visit in market_rows if visit is not None]

    # 농기계 신청
    equipment_rows = (await db.execute(
        select(EquipmentRequest, EquipmentModel)
        .join(EquipmentModel, EquipmentModel.model_id == EquipmentRequest.model_id)
        .where(EquipmentRequest.member_id == member_id)
    )).all()
    equipment = [MyApplicationOut(
        category="EQUIPMENT", category_label=CATEGORY_LABELS["EQUIPMENT"],
        item_id=req.request_id, title=model.model_name,
        status=StatusOut(code=req.status, label=EQUIPMENT_STATUS_LABELS.get(req.status, req.status)),
        reference_date=req.desired_date, created_at=req.created_at)
        for req, model in equipment_rows]

    # 복지 — 관심 등록(북마크). status는 고정값이고 실제 신청 여부는 추적하지 않는다
    welfare_rows = await member_interests(db, member_id)
    welfare = [MyApplicationOut(
        category="WELFARE", category_label=CATEGORY_LABELS["WELFARE"],
        item_id=program.program_id, title=program.title,
        status=StatusOut(code="INTERESTED", label="관심 등록"),
        reference_date=program.application_end, created_at=interest.created_at)
        for interest, program in welfare_rows]

    # 공지 — 관심 등록(북마크). [백엔드 추가] 261125 — 복지와 같은 모양. reference_date는
    # event_date가 "YYYY-MM-DD"로 깔끔할 때만 쓴다(notice.py의 날짜 판단 기준과 동일, 모호한
    # 표기는 날짜로 단정하지 않는다).
    notice_rows = await member_notice_interests(db, member_id)
    notice = [MyApplicationOut(
        category="NOTICE", category_label=CATEGORY_LABELS["NOTICE"],
        item_id=str(n.notice_id), title=v.title,
        status=StatusOut(code="INTERESTED", label="관심 등록"),
        reference_date=_clean_event_date(v.event_date), created_at=interest.created_at,
        version_no=v.version_no)  # [백엔드 추가] 261125 — FE 요청: [보기] 때 바로 열 수 있게
        for interest, n, v in notice_rows]

    pumasi, market, equipment, welfare, notice = (
        _sorted(pumasi), _sorted(market), _sorted(equipment), _sorted(welfare), _sorted(notice))
    return MyApplicationsOut(pumasi=pumasi, market=market, equipment=equipment, welfare=welfare, notice=notice,
                             total_count=len(pumasi) + len(market) + len(equipment) + len(welfare) + len(notice))


# ── 본인확인·서비스 이용 최소 프로필 (API-MBR-10) [백엔드 추가] 261015 ──
# 명세 3.x: 11종 분류(member_category_value)는 G5라 이번 범위 밖 — "자격 정보 값은
# 보여주지 않습니다"와도 맞는다. interests[]는 그 11종의 "관심·이용 설정" 분류 대신
# 이미 만들어 둔 복지 관심 등록(WelfareInterest)을 보여준다. last_confirmed_at도
# member_category_value가 없어 그 분류별 확인일을 못 구하므로, 등록일(created_at)로 갈음한다.
REGISTRATION_STATUS_LABELS = {"REGISTERED": "등록됨", "WITHDRAWN": "탈퇴함"}  # [백엔드 추가] 261020


class ProfileOut(BaseModel):
    display_name: str
    village_name: str
    registration_status: StatusOut
    interests: list[str]
    last_confirmed_at: datetime
    sentences: list[str]


@router.get("/me/profile", response_model=ProfileOut,
            summary="API-MBR-10 내 정보 확인 (본인확인·서비스 이용 최소 프로필)")
async def my_profile(member: dict = Depends(require_member),
                     db: AsyncSession = Depends(get_session)):
    member_id = member["member_id"]
    row = await db.get(Member, uuid.UUID(member_id))
    village = await db.get(Village, row.village_id)

    welfare_rows = await member_interests(db, member_id)
    interests = [program.title for _interest, program in welfare_rows]

    return ProfileOut(
        display_name=decrypt_text(row.name), village_name=village.village_name,
        registration_status=StatusOut(
            code=row.registration_status,
            label=REGISTRATION_STATUS_LABELS.get(row.registration_status, row.registration_status)),
        interests=interests, last_confirmed_at=row.created_at,
        sentences=["바뀐 게 있으면 말씀해 주세요."])
