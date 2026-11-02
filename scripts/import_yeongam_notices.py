"""공지 가져오기 — 데이터 담당이 수집·정리한 영암군 공지를 notice·notice_version 에 넣는다.
[백엔드 추가] 261102 — BE-054: scripts/collect_yeongam_notices_trial.py +
scripts/refine_yeongam_notices_trial.py 가 만든 "...refined...json"(원문 보존, 항목별로
쪼갠 결과)을 읽어 들인다. (복지의 collect_yeongam_benefits.py → import_welfare_yeongam.py와
같은 2단계 구조.)

**중요 — 아직 운영에 그대로 쓰면 안 됨**: 입력 파일 자체가 "is_sample": true,
"production_ready": false 로 표시돼 있고, 항목마다 review_reasons(원문 대조 필요·
수정삭제 반영 미검증 등)가 남아 있다. 일부 글은 공공누리 "상업적 이용금지" 표시가
있어 그대로 노출해도 되는지 별도 확인이 필요하다. 이 스크립트는 "저장하는 방법"만
만든 것이고, 데이터 담당의 검토·재이용 허가 확인이 끝난 파일을 넣기 전까지는
개발 환경 확인 용도로만 쓴다.

원문(content)은 그대로 보존(original_text)하고, 항목별 텍스트(*_text 배열)는 줄바꿈으로
이어붙여 명세서 필드(event_date·event_place·application_deadline 등)에 그대로 넣는다 —
날짜를 자동으로 확정하지 않는다는 데이터 담당의 원칙을 그대로 따른다(원문 그대로를
문자열로 저장 — notice.py의 "YYYY-MM-DD로 깔끔한 경우만 만료 판단" 규칙과 맞음).

external_id(원본 글 ID)로 같은 공지인지 식별한다. 이미 있으면 새 버전(version_no+1)을
만든다(같은 내용이라도 — 재검토로 내용이 바뀌는 경우가 있어 항상 버전을 올린다).
모든 마을에 공개한다(seed_notices.py와 같은 방식).

실행: docker compose exec api python -m scripts.import_yeongam_notices --file <refined json 경로>
"""
import argparse
import asyncio
import json
import uuid
from datetime import date, datetime, timezone

from sqlalchemy import select

from app.core.db import SessionLocal, engine
from app.models.mvp import Notice, NoticeTargetVillage, NoticeVersion, Village

CATEGORY_DEFAULT = "NOTICE"


def _joined(lines: list[str] | None) -> str | None:
    if not lines:
        return None
    text = "\n".join(line.strip() for line in lines if line and line.strip())
    return text or None


def _parse_published_at(value: str | None) -> datetime:
    if value:
        try:
            return datetime.combine(date.fromisoformat(value), datetime.min.time(), tzinfo=timezone.utc)
        except ValueError:
            pass
    return datetime.now(timezone.utc)


def _version_fields(item: dict) -> dict:
    return dict(
        category_code=CATEGORY_DEFAULT,
        title=item["title"],
        original_text=item.get("content"),
        easy_description=None,  # [백엔드 추가] 261102 — 쉬운 설명은 아직 데이터 담당 산출물에 없음(원문만 있음)
        event_date=_joined(item.get("event_schedule_text")),
        event_place=_joined(item.get("place_text")),
        application_deadline=_joined(item.get("application_period_text")),
        preparation=_joined(item.get("preparation_text")),
        cost=_joined(item.get("cost_text")),
        contact=_joined(item.get("contact_text")) or _joined(item.get("phone_numbers")),
        operating_hours=_joined(item.get("operating_hours_text")),
        target_conditions=_joined(item.get("target_text")),
        how_to_apply=_joined(item.get("application_method_text")),
        source=item.get("source_url") or item.get("source"),
        info_type=None,
    )


async def main(path: str) -> None:
    with open(path, encoding="utf-8") as f:
        snapshot = json.load(f)
    items = snapshot["items"]
    if snapshot.get("production_ready") is False:
        print("[주의] 입력 파일이 production_ready=false(미검토 샘플)로 표시돼 있습니다 — "
              "개발 환경 확인 용도로만 쓰세요.")

    async with SessionLocal() as s:
        villages = (await s.execute(select(Village.village_id))).scalars().all()
        if not villages:
            raise SystemExit("마을이 없습니다. 먼저 scripts.seed 를 실행하세요.")

        created, versioned = 0, 0
        for item in items:
            external_id = item["notice_id"]
            notice = (await s.execute(
                select(Notice).where(Notice.external_id == external_id))).scalar_one_or_none()
            now = datetime.now(timezone.utc)
            if notice is None:
                notice = Notice(
                    notice_id=uuid.uuid4(), external_id=external_id,
                    provider_org=item.get("department") or "영암군", status="PUBLISHED",
                    source_type="LOCAL_GOV", created_at=now, updated_at=now)
                s.add(notice)
                await s.flush()
                for vid in villages:
                    s.add(NoticeTargetVillage(notice_id=notice.notice_id, village_id=vid))
                version_no = 1
                created += 1
            else:
                notice.updated_at = now
                latest = (await s.execute(select(NoticeVersion.version_no).where(
                    NoticeVersion.notice_id == notice.notice_id
                ).order_by(NoticeVersion.version_no.desc()).limit(1))).scalar_one()
                version_no = latest + 1
                versioned += 1

            publish_start = _parse_published_at(item.get("published_at"))
            s.add(NoticeVersion(
                notice_version_id=uuid.uuid4(), notice_id=notice.notice_id, version_no=version_no,
                publish_start=publish_start, as_of=now, created_at=now,
                **_version_fields(item)))

        await s.commit()
        print(f"공지 {len(items)}건 처리 — 새로 만듦 {created}건, 새 버전 추가 {versioned}건. "
              f"(수집 시각 {snapshot.get('collected_at', '모름')})")
    # [백엔드 추가] 261102 — CLI로 한 번 돌리고 끝나는 스크립트라 연결을 명시적으로 닫는다
    # (app.core.db의 공용 엔진을 쓰므로, 안 닫으면 테스트에서 같은 프로세스 안에 두 번째
    # 이벤트 루프로 다시 부를 때 "Event loop is closed"로 깨짐).
    await engine.dispose()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--file", required=True)
    args = parser.parse_args()
    asyncio.run(main(args.file))
