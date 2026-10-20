"""API-SES-06 대기 화면 정보.

[백엔드 연동] 공지 / 다음 장날 / 모집 중인 품앗이 수를 실제 데이터로 채운다.
대기 화면은 아직 본인 확인 전이므로 비회원이 봐도 되는 정보만 담는다.
"""
from datetime import datetime, timezone

from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.notice import CATEGORY_LABELS, _village_notices
from app.api.welfare import listed_programs
from app.core.app_config import get_config_int
from app.core.db import get_session
from app.core.kiosk import get_device
from app.core.time import now_kst, to_kst_iso, weekday_label
from app.models import KioskDevice, Village
from app.models.mvp import (
    HelpRequest,
    MarketVisit,
    Notice,
    NoticeTargetVillage,
    NoticeVersion,
)

router = APIRouter()


async def _latest_notice(db: AsyncSession, village_id) -> dict | None:
    """이 마을에 공개된 공지 중 가장 최근에 시작한 공지 1건."""
    row = (await db.execute(
        select(Notice, NoticeVersion)
        .join(NoticeVersion, NoticeVersion.notice_id == Notice.notice_id)
        .join(NoticeTargetVillage, NoticeTargetVillage.notice_id == Notice.notice_id)
        .where(NoticeTargetVillage.village_id == village_id,
               Notice.status == "PUBLISHED",
               NoticeVersion.publish_start <= datetime.now(timezone.utc))
        .order_by(NoticeVersion.publish_start.desc(), NoticeVersion.version_no.desc())
        .limit(1))).first()
    if row is None:
        return None
    notice, version = row
    return {
        "notice_id": str(notice.notice_id),
        "version_no": version.version_no,
        "category": {"code": version.category_code,
                     "label": CATEGORY_LABELS.get(version.category_code, version.category_code)},
        "title": version.title,
        "publish_start": to_kst_iso(version.publish_start),
        # 대기 카드 노란 줄. 없으면 프론트가 줄을 그리지 않는다.
        "application_deadline": version.application_deadline,
    }


async def _next_visit(db: AsyncSession, village_id, today) -> dict | None:
    """이 마을의 오늘 이후 가장 가까운 장터 방문 1건."""
    visit = (await db.execute(
        select(MarketVisit)
        .where(MarketVisit.village_id == str(village_id),
               MarketVisit.visit_status == "OPEN",
               MarketVisit.visit_date >= today)
        .order_by(MarketVisit.visit_date)
        .limit(1))).scalar_one_or_none()
    if visit is None:
        return None
    return {
        "visit_date": visit.visit_date.isoformat(),
        "days_left": (visit.visit_date - today).days,
        "order_deadline_at": to_kst_iso(visit.order_deadline_at),
    }


async def _help_open_count(db: AsyncSession) -> int:
    """지금 지원할 수 있는 품앗이(모집 중, 정원 남음, 신청 기한 전) 수."""
    return (await db.execute(
        select(func.count()).select_from(HelpRequest)
        .where(HelpRequest.request_status_code == "RECRUITING",
               HelpRequest.applied_count < HelpRequest.headcount,
               HelpRequest.apply_deadline_at > datetime.now(timezone.utc)))).scalar_one()


@router.get("/idle-panel", tags=["session"], summary="API-SES-06 대기 화면 정보")
async def idle_panel(device: KioskDevice = Depends(get_device),
                     db: AsyncSession = Depends(get_session)):
    village = await db.get(Village, device.village_id)
    today = now_kst().date()
    return {
        "village_name": village.village_name,
        "today": {"date": today.isoformat(), "weekday_label": weekday_label(today)},
        "notice": await _latest_notice(db, device.village_id),
        "next_visit": await _next_visit(db, device.village_id, today),
        "help_open_count": await _help_open_count(db),
        # 공개 집계(개인 정보 없음). 공지·복지 목록 API 와 같은 조건으로 센다.
        "notice_count": len(await _village_notices(db, device.village_id, None)),
        "welfare_program_count": len(await listed_programs(db)),
        "greeting_sentences": ["화면을 누르면 시작돼요."],
        "refresh_after_sec": await get_config_int(db, "idle.refresh_after_sec"),
    }
