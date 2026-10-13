# ============================================================
# 복지 정보 API — 명세서 v15 MVP-17 (우선순위 B)
#   GET /api/welfare-programs               복지 정보 목록
#   GET /api/welfare-programs/{programId}   복지 정보 내용
# 원문에 적힌 대상 조건과 신청 방법을 그대로 보여준다. 개인 정보와 자동으로 비교하는 맞춤 안내(G5)는 하지 않는다.
# 비회원도 볼 수 있다(유효한 세션은 필요).
# ============================================================
import re
import uuid
from datetime import date, datetime

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_session
from app.core.errors import AppError
from app.core.kiosk import require_member, require_valid_session
from app.models.mvp import WelfareInterest, WelfareProgram

router = APIRouter(tags=["welfare"])


class WelfareItemOut(BaseModel):
    program_id: str
    title: str
    target_summary: str | None
    application_start: date | None
    application_end: date | None


class WelfareListOut(BaseModel):
    items: list[WelfareItemOut]
    next_cursor: str | None


class WelfareDetailOut(BaseModel):
    program_id: str
    title: str
    target_summary: str | None
    how_to_apply: str | None
    contact_org: str | None
    contact_phone: str | None
    contact_place: str | None
    as_of: datetime
    is_virtual: bool
    read_sentences: list[str]


def _sentences(*texts: str | None, limit: int = 30) -> list[str]:
    out: list[str] = []
    for text in texts:
        if text:
            out += [p.strip() for p in re.split(r"(?<=[.!?。])\s+|\n+", text.strip()) if p.strip()]
    return out[:limit]


async def listed_programs(db: AsyncSession) -> list[WelfareProgram]:
    """복지 정보 목록(MVP-17)에 나가는 사업들. 대기 화면의 건수(welfare_program_count)도 이 함수로 센다."""
    return (await db.execute(select(WelfareProgram).order_by(
        WelfareProgram.as_of.desc(), WelfareProgram.program_id))).scalars().all()


@router.get("/welfare-programs", response_model=WelfareListOut,
            summary="MVP-17 복지 정보 목록 (일반 안내)")
async def list_welfare_programs(limit: int = Query(default=4, ge=1, le=20),
                                cursor: str | None = None,
                                session: dict = Depends(require_valid_session),
                                db: AsyncSession = Depends(get_session)):
    rows = await listed_programs(db)
    start = int(cursor) if cursor and cursor.isdigit() else 0
    page = rows[start:start + limit]
    return WelfareListOut(
        items=[WelfareItemOut(program_id=p.program_id, title=p.title,
                              target_summary=p.target_summary,
                              application_start=p.application_start,
                              application_end=p.application_end) for p in page],
        next_cursor=str(start + limit) if start + limit < len(rows) else None)


@router.get("/welfare-programs/{program_id}", response_model=WelfareDetailOut,
            summary="MVP-17 복지 정보 내용")
async def get_welfare_program(program_id: str,
                              session: dict = Depends(require_valid_session),
                              db: AsyncSession = Depends(get_session)):
    p = await db.get(WelfareProgram, program_id)
    if p is None:
        raise AppError("RESOURCE_NOT_FOUND", 404, "복지 정보를 찾을 수 없음", "retry",
                       ["찾는 내용이 없어요."])
    return WelfareDetailOut(
        program_id=p.program_id, title=p.title, target_summary=p.target_summary,
        how_to_apply=p.how_to_apply, contact_org=p.contact_org, contact_phone=p.contact_phone,
        contact_place=p.contact_place, as_of=p.as_of, is_virtual=p.is_virtual,
        read_sentences=[p.title, *_sentences(p.target_summary, p.how_to_apply)])


# ── 관심 등록(북마크) [백엔드 추가] 261013 ──────────────────
# 복지는 신청 상태를 추적하지 않아서(주민이 기관에 직접 신청) 마이페이지에 보여줄
# "신청 현황"이 없다. 대신 "나중에 보기" 용도의 관심 등록만 둔다.
class InterestOut(BaseModel):
    program_id: str
    interested: bool


async def member_interests(db: AsyncSession, member_id: str) -> list[tuple[WelfareInterest, WelfareProgram]]:
    """이 회원이 관심 등록한 복지 정보 (my_page.py 에서도 쓴다)."""
    rows = (await db.execute(
        select(WelfareInterest, WelfareProgram)
        .join(WelfareProgram, WelfareProgram.program_id == WelfareInterest.program_id)
        .where(WelfareInterest.member_id == uuid.UUID(member_id))
        .order_by(WelfareInterest.created_at.desc()))).all()
    return rows


@router.post("/welfare-programs/{program_id}/interest", response_model=InterestOut,
             summary="복지 정보 관심 등록")
async def add_interest(program_id: str, member: dict = Depends(require_member),
                       db: AsyncSession = Depends(get_session)):
    if await db.get(WelfareProgram, program_id) is None:
        raise AppError("RESOURCE_NOT_FOUND", 404, "복지 정보를 찾을 수 없음", "retry",
                       ["찾는 내용이 없어요."])
    # 이미 등록돼 있어도 같은 결과 (두 번 눌러도 안전)
    stmt = pg_insert(WelfareInterest).values(
        member_id=uuid.UUID(member["member_id"]), program_id=program_id)
    await db.execute(stmt.on_conflict_do_nothing(
        index_elements=["member_id", "program_id"]))
    await db.commit()
    return InterestOut(program_id=program_id, interested=True)


@router.delete("/welfare-programs/{program_id}/interest", response_model=InterestOut,
               summary="복지 정보 관심 등록 취소")
async def remove_interest(program_id: str, member: dict = Depends(require_member),
                          db: AsyncSession = Depends(get_session)):
    await db.execute(delete(WelfareInterest).where(
        WelfareInterest.member_id == uuid.UUID(member["member_id"]),
        WelfareInterest.program_id == program_id))
    await db.commit()
    return InterestOut(program_id=program_id, interested=False)
