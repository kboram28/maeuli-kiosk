"""복지 정보 가져오기 — 데이터 담당이 수집한 영암군 복지 혜택 스냅샷을 welfare_program 에 넣는다.

scripts/collect_yeongam_benefits.py 가 만든 원본 스냅샷, 또는 그 위에
scripts/structure_welfare_eligibility.py 가 지원대상·선정기준을 구조화해 덧붙인
scripts/data/yeongam_benefits.structured.json 을 읽어 WelfareProgram 으로 들여온다.
구조화 파일이 있으면 그쪽을 우선 쓴다(원본 필드는 그대로 두고 조건 8개만 추가된 상위
호환 형식). (source, external_id)로 같은 사업인지 식별해 다시 돌려도 같은 결과
(덮어쓰기)이며, 실제 자료가 들어오면 개발 중에 넣어둔 가상(is_virtual=true) 자료는
더 이상 필요 없으므로 지운다. [백엔드 수정] 261029 — 그 가상 자료를 만들던
scripts/seed_welfare.py는 지웠다(공지의 WELFARE 분류가 실제로 안 쓰여서 같이 뺐다).

eligibility_conditions(연령·거주·가구·소득·주거·농업·별도보호대상·타지원제외 8개 조건)는
구조화 파일의 해당 필드 + 추출 근거(eligibility_extraction)를 그대로 JSONB 로 저장한다.
null 은 "조건 없음"이 아니라 "원문에 없거나 확정 못함"이라는 데이터 담당의 표기를 그대로
따른다 — 이 컬럼을 읽는 쪽(AI 등)도 null 을 임의로 조건 없음으로 해석하면 안 된다.

실행: docker compose exec api python -m scripts.import_welfare_yeongam
      docker compose exec api python -m scripts.import_welfare_yeongam --file scripts/data/yeongam_benefits.json
"""
import argparse
import asyncio
import json
import os
from datetime import date, datetime

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert as pg_insert

from app.core.db import SessionLocal
from app.core.embeddings import content_hash, embed_texts_batched, welfare_embedding_source
from app.models.mvp import WelfareProgram

STRUCTURED_FILE = "scripts/data/yeongam_benefits.structured.json"
PLAIN_FILE = "scripts/data/yeongam_benefits.json"
ELIGIBILITY_FIELDS = (
    "age", "residency", "household", "income",
    "housing", "farming", "special_protection", "existing_support_exclusion",
)


def _eligibility_conditions(record: dict) -> dict | None:
    if not any(f in record for f in ELIGIBILITY_FIELDS):
        return None
    conditions = {f: record[f] for f in ELIGIBILITY_FIELDS if f in record}
    conditions["extraction"] = record.get("eligibility_extraction")
    return conditions


def _parse_date(text: str | None) -> date | None:
    """application_start_date·application_end_date — 명확한 날짜 범위만 분리된 값이라 그대로 믿는다."""
    if not text:
        return None
    try:
        return date.fromisoformat(text)
    except ValueError:
        return None


def _parse_as_of(source_updated_at: str | None, collected_at: str) -> datetime:
    """원본 갱신일 표기가 기관마다 달라서(YYYYMMDD 또는 YYYY-MM-DD) 둘 다 시도하고,
    둘 다 안 되면 우리가 수집한 시각을 쓴다."""
    for fmt in ("%Y-%m-%d", "%Y%m%d"):
        if source_updated_at:
            try:
                return datetime.strptime(source_updated_at, fmt)
            except ValueError:
                continue
    return datetime.fromisoformat(collected_at)


def _contact_org(record: dict) -> str | None:
    agency = record.get("responsible_agency")
    dept = record.get("responsible_department")
    if agency and dept and dept not in agency:
        return f"{agency} {dept}"
    return agency or dept


def _row(record: dict) -> dict:
    return dict(
        program_id=f"{record['source']}_{record['external_id']}",
        source=record["source"],
        external_id=record["external_id"],
        title=record["title"],
        target_summary=record.get("eligibility_summary"),
        selection_criteria=record.get("selection_criteria"),
        how_to_apply=record.get("application_method"),
        required_documents=record.get("required_documents"),
        application_period_text=record.get("application_period_text"),
        application_start=_parse_date(record.get("application_start_date")),
        application_end=_parse_date(record.get("application_end_date")),
        contact_org=_contact_org(record),
        contact_phone=record.get("contact"),
        contact_place=record.get("application_place"),
        source_url=record.get("source_url"),
        eligibility_conditions=_eligibility_conditions(record),
        as_of=_parse_as_of(record.get("source_updated_at"), record["collected_at"]),
        is_virtual=False,
    )


async def main(path: str) -> None:
    with open(path, encoding="utf-8") as f:
        snapshot = json.load(f)
    records = snapshot["records"]

    async with SessionLocal() as s:
        # [백엔드 추가] 261125 — AI 요청(하이브리드 검색 2단계): 뜻 검색용 임베딩.
        # 재수집으로 글이 그대로면(해시가 같으면) OpenAI를 다시 부르지 않는다 — 기존 embedding_hash를
        # 미리 받아 둔다(program_id = f"{source}_{external_id}", _row()와 같은 규칙). 바뀐 것만 모아
        # 한 번에 묶어 부른다(하나씩 부르면 레코드 수만큼 OpenAI 왕복이 생겨 느려진다 — CI에서도 돈다).
        existing_hashes = dict((await s.execute(
            select(WelfareProgram.program_id, WelfareProgram.embedding_hash))).all())

        rows = [_row(record) for record in records]
        embed_sources = [welfare_embedding_source(row["title"], row["target_summary"], row["selection_criteria"])
                          for row in rows]
        new_hashes = [content_hash(text) for text in embed_sources]
        changed = [i for i, row in enumerate(rows) if new_hashes[i] != existing_hashes.get(row["program_id"])]
        changed_embeddings = await embed_texts_batched([embed_sources[i] for i in changed])
        for i, embedding in zip(changed, changed_embeddings):
            rows[i]["embedding"] = embedding
            rows[i]["embedding_hash"] = new_hashes[i]

        for row in rows:
            stmt = pg_insert(WelfareProgram).values(**row)
            update_cols = {k: v for k, v in row.items() if k not in ("program_id", "source", "external_id")}
            stmt = stmt.on_conflict_do_update(
                index_elements=["source", "external_id"], set_=update_cols)
            await s.execute(stmt)

        virtual_still_present = (await s.execute(
            select(WelfareProgram.program_id).where(WelfareProgram.is_virtual.is_(True)).limit(1)
        )).first()
        if virtual_still_present:
            from sqlalchemy import delete
            result = await s.execute(delete(WelfareProgram).where(WelfareProgram.is_virtual.is_(True)))
            # [백엔드 수정] 261106 서버의 복지 자동 갱신(app/core/welfare_refresher.py)에서도 돌아 docker 로그에 찍히므로 영어로 쓴다
            print(f"[welfare_refresh] import_removed_virtual count={result.rowcount}", flush=True)

        await s.commit()
        print(f"[welfare_refresh] import_done records={len(records)} region=yeongam "
              f"collected_at={snapshot['collected_at']} sources={len(snapshot['source_summaries'])}", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    default_file = STRUCTURED_FILE if os.path.exists(STRUCTURED_FILE) else PLAIN_FILE
    parser.add_argument("--file", default=default_file)
    args = parser.parse_args()
    asyncio.run(main(args.file))
