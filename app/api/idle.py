"""API-SES-06 대기 화면 정보 (명세서 v14 5.2). 세션 없이 단말 키만으로 부릅니다.

개인 정보는 하나도 담지 않습니다. 남은 시간·카운트다운도 돌려주지 않습니다.
notice · next_visit · help_open_count는 공지·방문 일정·품앗이 테이블을 만들면 채웁니다.
"""
from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.app_config import get_config_int
from app.core.db import get_session
from app.core.kiosk import get_device
from app.core.time import now_kst, weekday_label
from app.models import KioskDevice, Village

router = APIRouter()


@router.get("/idle-panel", tags=["session"], summary="API-SES-06 대기 화면 정보")
async def idle_panel(device: KioskDevice = Depends(get_device),
                     db: AsyncSession = Depends(get_session)):
    village = await db.get(Village, device.village_id)
    today = now_kst().date()
    return {
        "village_name": village.village_name,
        "today": {"date": today.isoformat(), "weekday_label": weekday_label(today)},
        "notice": None,          # {notice_id, version_no, category{code,label}, title, publish_start}
        "next_visit": None,      # {visit_date, days_left, order_deadline_at}
        "help_open_count": 0,
        "greeting_sentences": ["화면을 누르면 시작돼요."],
        "refresh_after_sec": await get_config_int(db, "idle.refresh_after_sec"),
    }