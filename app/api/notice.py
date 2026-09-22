import uuid
from datetime import datetime

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_session
from app.core.kiosk import require_session
from app.models.mvp import Notice, NoticeTargetVillage, NoticeVersion

router = APIRouter()


CATEGORY_LABELS = {
    "BUS": "버스 시간",
    "WELFARE": "복지 혜택",
    "NOTICE": "공지사항",
    "LOCAL": "지역별 소식",
}


class NoticeCategory(BaseModel):
    code: str
    label: str


class NoticeItem(BaseModel):
    notice_id: uuid.UUID
    version_no: int
    category: NoticeCategory
    title: str
    publish_start: datetime
    as_of: datetime


class NoticeListOut(BaseModel):
    items: list[NoticeItem]
    next_cursor: str | None
    is_empty: bool

class NoticeDetailOut(BaseModel):
    notice_id: uuid.UUID
    version_no: int
    latest_version_no: int
    category: NoticeCategory
    title: str
    easy_description: str | None
    original_text: str | None
    provider_org: str
    as_of: datetime
    changed: bool

@router.get(
    "/notices",
    response_model=NoticeListOut,
    tags=["notice"],
    summary="API-NTC-01 유효 공지 목록",
)
async def get_notices(
    category: str | None = Query(default=None),
    limit: int = Query(default=5, ge=1, le=20),
    cursor: str | None = Query(default=None),
    state: dict = Depends(require_session),
    db: AsyncSession = Depends(get_session),
):
    village_id = uuid.UUID(state["village_id"])

    query = (
        select(Notice, NoticeVersion)
        .join(
            NoticeVersion,
            NoticeVersion.notice_id == Notice.notice_id,
        )
        .join(
            NoticeTargetVillage,
            NoticeTargetVillage.notice_id == Notice.notice_id,
        )
        .where(
            NoticeTargetVillage.village_id == village_id,
            Notice.status == "PUBLISHED",
        )
        .order_by(
            NoticeVersion.publish_start.desc(),
            NoticeVersion.version_no.desc(),
        )
    )

    if category:
        query = query.where(
            NoticeVersion.category_code == category
        )

    # 현재 cursor 규격은 v14에 구체적으로 정의되어 있지 않으므로
    # 임의의 cursor 해석은 하지 않는다.
    # limit까지만 반환한다.
    result = await db.execute(query.limit(limit + 1))
    rows = result.all()

    has_next = len(rows) > limit
    rows = rows[:limit]

    items = [
        NoticeItem(
            notice_id=notice.notice_id,
            version_no=version.version_no,
            category=NoticeCategory(
                code=version.category_code,
                label=CATEGORY_LABELS.get(
                    version.category_code,
                    version.category_code,
                ),
            ),
            title=version.title,
            publish_start=version.publish_start,
            as_of=version.as_of,
        )
        for notice, version in rows
    ]

    return NoticeListOut(
        items=items,
        next_cursor=None if not has_next else "next",
        is_empty=len(items) == 0,
    )


class NoticeDetailOut(BaseModel):
    notice_id: uuid.UUID
    version_no: int
    latest_version_no: int
    category: NoticeCategory
    title: str
    easy_description: str | None
    original_text: str | None
    provider_org: str
    as_of: datetime
    changed: bool


@router.get(
    "/notices/{noticeId}",
    response_model=NoticeDetailOut,
    tags=["notice"],
    summary="API-NTC-02 공지 상세 조회",
)
async def get_notice_detail(
    noticeId: uuid.UUID,
    version_no: int = Query(...),
    state: dict = Depends(require_session),
    db: AsyncSession = Depends(get_session),
):
    village_id = uuid.UUID(state["village_id"])

    # 해당 공지가 현재 키오스크 마을에 공개되어 있는지 확인
    notice_result = await db.execute(
        select(Notice)
        .join(
            NoticeTargetVillage,
            NoticeTargetVillage.notice_id == Notice.notice_id,
        )
        .where(
            Notice.notice_id == noticeId,
            NoticeTargetVillage.village_id == village_id,
            Notice.status == "PUBLISHED",
        )
    )
    notice = notice_result.scalar_one_or_none()

    if notice is None:
        from app.core.errors import notice_unavailable
        raise notice_unavailable()

    # 요청한 버전 조회
    version_result = await db.execute(
        select(NoticeVersion).where(
            NoticeVersion.notice_id == noticeId,
            NoticeVersion.version_no == version_no,
        )
    )
    version = version_result.scalar_one_or_none()

    if version is None:
        from app.core.errors import notice_unavailable
        raise notice_unavailable()

    # 최신 버전 번호 조회
    latest_result = await db.execute(
        select(NoticeVersion.version_no)
        .where(NoticeVersion.notice_id == noticeId)
        .order_by(NoticeVersion.version_no.desc())
        .limit(1)
    )
    latest_version_no = latest_result.scalar_one()

    return NoticeDetailOut(
        notice_id=notice.notice_id,
        version_no=version.version_no,
        latest_version_no=latest_version_no,
        category=NoticeCategory(
            code=version.category_code,
            label=CATEGORY_LABELS.get(
                version.category_code,
                version.category_code,
            ),
        ),
        title=version.title,
        easy_description=version.easy_description,
        original_text=version.original_text,
        provider_org=notice.provider_org,
        as_of=version.as_of,
        changed=version.version_no != latest_version_no,
    )


@router.get(
    "/notices/{noticeId}",
    response_model=NoticeDetailOut,
    tags=["notice"],
    summary="API-NTC-02 공지 상세 조회",
)
async def get_notice_detail(
    noticeId: uuid.UUID,
    version_no: int = Query(...),
    state: dict = Depends(require_session),
    db: AsyncSession = Depends(get_session),
):
    village_id = uuid.UUID(state["village_id"])

    # 1. 현재 키오스크 마을에서 접근 가능한 공지인지 확인
    notice_result = await db.execute(
        select(Notice)
        .join(
            NoticeTargetVillage,
            NoticeTargetVillage.notice_id == Notice.notice_id,
        )
        .where(
            Notice.notice_id == noticeId,
            NoticeTargetVillage.village_id == village_id,
            Notice.status == "PUBLISHED",
        )
    )

    notice = notice_result.scalar_one_or_none()

    if notice is None:
        from app.core.errors import notice_unavailable

        raise notice_unavailable()

    # 2. 요청한 공지 버전 조회
    version_result = await db.execute(
        select(NoticeVersion).where(
            NoticeVersion.notice_id == noticeId,
            NoticeVersion.version_no == version_no,
        )
    )

    version = version_result.scalar_one_or_none()

    if version is None:
        from app.core.errors import notice_unavailable

        raise notice_unavailable()

    # 3. 해당 공지의 최신 버전 번호 조회
    latest_result = await db.execute(
        select(NoticeVersion.version_no)
        .where(
            NoticeVersion.notice_id == noticeId,
        )
        .order_by(
            NoticeVersion.version_no.desc(),
        )
        .limit(1)
    )

    latest_version_no = latest_result.scalar_one()

    # 4. 상세 정보 반환
    return NoticeDetailOut(
        notice_id=notice.notice_id,
        version_no=version.version_no,
        latest_version_no=latest_version_no,
        category=NoticeCategory(
            code=version.category_code,
            label=CATEGORY_LABELS.get(
                version.category_code,
                version.category_code,
            ),
        ),
        title=version.title,
        easy_description=version.easy_description,
        original_text=version.original_text,
        provider_org=notice.provider_org,
        as_of=version.as_of,
        changed=version.version_no != latest_version_no,
    )