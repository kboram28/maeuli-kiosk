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

external_id(원본 글 ID)로 같은 공지인지 식별한다. 이미 있고 내용이 바뀌었으면 새 버전
(version_no+1)을 만든다. [백엔드 수정] 261103 — Data 요청으로 변경: 전에는 내용이 같아도
항상 버전을 올렸는데, 이제는 직전 버전과 항목별 내용이 전부 같으면 버전을 새로 안 만들고
건너뛴다(재적재해도 중복 버전이 안 쌓임).
모든 마을에 공개한다(seed_notices.py와 같은 방식).

기준 시각(as_of)은 [백엔드 수정] 261103 — Back이 저장을 실행한 시각이 아니라, 입력 파일의
최상위 collected_at(Data가 실제로 수집한 시각)을 쓴다. 같은 파일 안의 공지는 전부 같은
수집 배치이므로 같은 as_of를 갖는다. DB에 실제로 저장(INSERT)한 시각은 notice_version의
created_at에 따로 남아 있어 collected_at과 구분된다.

실행: docker compose exec api python -m scripts.import_yeongam_notices --file <refined json 경로>
"""
import argparse
import asyncio
import json
import uuid
from datetime import date, datetime, timezone

from sqlalchemy import select

from app.core.db import SessionLocal, engine
from app.core.embeddings import content_hash, embed_texts_batched, notice_embedding_source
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


def _parse_collected_at(value: str | None) -> datetime:
    # [백엔드 추가] 261103 — Data의 collected_at(ISO8601, 타임존 포함)을 그대로 쓴다.
    if value:
        try:
            return datetime.fromisoformat(value)
        except ValueError:
            pass
    return None


def _resolve_as_of(snapshot: dict) -> tuple[datetime, str]:
    # [백엔드 수정] 261105 — 공공데이터 CSV 변환본처럼 collected_at이 아예 null인 입력이
    # 새로 생겼다(영암군 공식 공지 CSV 181건, Data 전달). 예전처럼 null을 "지금 시각"으로
    # 조용히 채우면, Back이 저장을 실행한 시각을 "Data가 실제 수집한 시각"으로 둔갑시켜
    # 이 스크립트 설계 원칙(collected_at은 Back 실행 시각이 아니다)을 스스로 어기게 된다.
    # collected_at이 있으면 그대로 쓰고, 없으면 원본 CSV의 데이터기준일자
    # (source_snapshot.source_data_as_of, 영암군이 공식 발표한 기준일)로 대신한다 —
    # 이것도 "수집 시각"은 아니지만 적어도 입력 파일에 실제로 적힌, 근거가 있는 날짜다.
    # 그마저도 없으면 마지막 수단으로 지금 시각을 쓰되, 반드시 경고를 출력해 숨기지 않는다.
    collected_at = _parse_collected_at(snapshot.get("collected_at"))
    if collected_at is not None:
        return collected_at, f"collected_at={snapshot.get('collected_at')}(Data 실제 수집 시각)"

    as_of_dates = (snapshot.get("source_snapshot") or {}).get("source_data_as_of") or []
    if as_of_dates:
        latest = max(as_of_dates)
        try:
            return (datetime.combine(date.fromisoformat(latest), datetime.min.time(), tzinfo=timezone.utc),
                    f"source_data_as_of={latest}(수집 시각 아님, 원본 데이터기준일자로 대체)")
        except ValueError:
            pass

    now = datetime.now(timezone.utc)
    return now, f"[경고] collected_at·source_data_as_of 둘 다 없음 — 지금 시각({now.isoformat()})으로 대체, 실제 수집 시각 아님"


def _same_content(existing: NoticeVersion, fields: dict) -> bool:
    # [백엔드 추가] 261103 — 직전 버전과 항목별 내용이 전부 같은지 비교. as_of·발행일 등
    # 시각 필드는 비교 대상이 아니다(그 값만 바뀐 재적재는 "내용 변경"으로 안 침).
    return all(getattr(existing, key) == value for key, value in fields.items())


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

    collected_at, as_of_basis = _resolve_as_of(snapshot)
    print(f"[as_of 기준] {as_of_basis}")

    async with SessionLocal() as s:
        villages = (await s.execute(select(Village.village_id))).scalars().all()
        if not villages:
            raise SystemExit("마을이 없습니다. 먼저 scripts.seed 를 실행하세요.")

        # 1단계: 어느 공지가 새로 만들어지는지/새 버전이 생기는지만 먼저 정한다(DB 쓰기 없음).
        # [백엔드 추가] 261125 — AI 요청(하이브리드 검색 2단계): 내용이 바뀐 것만 모아 임베딩을
        # 한 번에 묶어 부른다(하나씩 부르면 공지 수만큼 OpenAI 왕복이 생겨 느려진다).
        plan = []
        unchanged = 0
        for item in items:
            notice = (await s.execute(
                select(Notice).where(Notice.external_id == item["notice_id"]))).scalar_one_or_none()
            new_fields = _version_fields(item)
            if notice is None:
                version_no = 1
            else:
                latest_version = (await s.execute(select(NoticeVersion).where(
                    NoticeVersion.notice_id == notice.notice_id
                ).order_by(NoticeVersion.version_no.desc()).limit(1))).scalar_one()
                if _same_content(latest_version, new_fields):
                    unchanged += 1
                    continue
                version_no = latest_version.version_no + 1
            plan.append(dict(item=item, notice=notice, new_fields=new_fields, version_no=version_no))

        embed_sources = [notice_embedding_source(
            p["new_fields"]["title"], p["new_fields"]["easy_description"], p["new_fields"]["original_text"])
            for p in plan]
        embeddings = await embed_texts_batched(embed_sources)

        # 2단계: 실제로 저장한다.
        created = versioned = 0
        for p, embed_source, embedding in zip(plan, embed_sources, embeddings):
            item, notice, new_fields, version_no = p["item"], p["notice"], p["new_fields"], p["version_no"]
            now = datetime.now(timezone.utc)
            if notice is None:
                notice = Notice(
                    notice_id=uuid.uuid4(), external_id=item["notice_id"],
                    provider_org=item.get("department") or "영암군", status="PUBLISHED",
                    source_type="LOCAL_GOV", created_at=now, updated_at=now)
                s.add(notice)
                await s.flush()
                for vid in villages:
                    s.add(NoticeTargetVillage(notice_id=notice.notice_id, village_id=vid))
                created += 1
            else:
                notice.updated_at = now
                versioned += 1

            publish_start = _parse_published_at(item.get("published_at"))
            s.add(NoticeVersion(
                notice_version_id=uuid.uuid4(), notice_id=notice.notice_id, version_no=version_no,
                publish_start=publish_start, as_of=collected_at, created_at=now,
                embedding=embedding, embedding_hash=content_hash(embed_source),
                **new_fields))

        await s.commit()
        print(f"공지 {len(items)}건 처리 — 새로 만듦 {created}건, 새 버전 추가 {versioned}건, "
              f"내용 동일(건너뜀) {unchanged}건. (as_of 기준: {as_of_basis})")
    # [백엔드 추가] 261102 — CLI로 한 번 돌리고 끝나는 스크립트라 연결을 명시적으로 닫는다
    # (app.core.db의 공용 엔진을 쓰므로, 안 닫으면 테스트에서 같은 프로세스 안에 두 번째
    # 이벤트 루프로 다시 부를 때 "Event loop is closed"로 깨짐).
    await engine.dispose()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--file", required=True)
    args = parser.parse_args()
    asyncio.run(main(args.file))
