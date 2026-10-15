"""복지 정보 가져오기 — 데이터 담당이 수집한 영암군 복지 혜택 스냅샷을 welfare_program 에 넣는다.

scripts/collect_yeongam_benefits.py 가 만든 scripts/data/yeongam_benefits.json 을 읽어
복지로·정부24에서 받은 실제 복지 정보를 WelfareProgram 으로 들여온다. (source, external_id)
로 같은 사업인지 식별해 다시 돌려도 같은 결과(덮어쓰기)이며, 실제 자료가 들어오면
scripts/seed_welfare.py 가 넣어둔 가상(is_virtual=true) 자료는 더 이상 필요 없으므로 지운다.

eligibility_conditions(지원대상·선정기준을 구조화한 필드)는 데이터 담당이 JSON에 채워주면
그대로 옮긴다. 아직 없으면 비워 둔다 — G5 맞춤 추천에서 쓸 자리다.

실행: docker compose exec api python -m scripts.import_welfare_yeongam
      docker compose exec api python -m scripts.import_welfare_yeongam --file scripts/data/yeongam_benefits.json
"""
import argparse
import asyncio
import json
from datetime import date, datetime

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert as pg_insert

from app.core.db import SessionLocal
from app.models.mvp import WelfareProgram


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
        eligibility_conditions=record.get("eligibility_conditions"),
        as_of=_parse_as_of(record.get("source_updated_at"), record["collected_at"]),
        is_virtual=False,
    )


async def main(path: str) -> None:
    with open(path, encoding="utf-8") as f:
        snapshot = json.load(f)
    records = snapshot["records"]

    async with SessionLocal() as s:
        for record in records:
            row = _row(record)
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
            print(f"가상(seed_welfare) 자료 {result.rowcount}건 지움 — 실제 자료로 대체됨.")

        await s.commit()
        print(f"복지 정보 {len(records)}건을 들여왔습니다. "
              f"(영암군, 수집 시각 {snapshot['collected_at']}, 출처 {len(snapshot['source_summaries'])}곳)")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--file", default="scripts/data/yeongam_benefits.json")
    args = parser.parse_args()
    asyncio.run(main(args.file))
