"""공지 시드 — 모델 담당의 Mock 공지 JSON(app/ai/mocks)을 DB 공지 테이블에 넣습니다.

[백엔드 연동] 모델이 USE_MOCK=false 로 실제 백엔드 공지 API 를 호출해도
Mock 과 같은 공지가 나오도록 하기 위한 개발용 스크립트입니다.
여러 번 실행해도 같은 결과가 되도록 notice_id 는 Mock ID(n_001 ...)에서 고정 UUID(uuid5)로 만듭니다.

실행: docker compose run --rm api python scripts/seed_notices.py
"""
import asyncio
import json
import uuid
from datetime import datetime, timezone
from pathlib import Path

from sqlalchemy import delete

from app.core.db import SessionLocal
from app.core.embeddings import content_hash, embed_texts_batched, notice_embedding_source
from app.models.mvp import Notice, NoticeEvent, NoticeQna, NoticeTargetVillage, NoticeVersion, Village

MOCK_DIR = Path(__file__).resolve().parent.parent / "app" / "ai" / "mocks"
NAMESPACE = uuid.UUID("6f1c2b8e-3d54-4c1a-9d0e-5b7a1e2f3c4d")


def to_dt(value: str | None) -> datetime:
    """'2026-08-03' 또는 '2026-08-03T09:00:00' 을 UTC 시각으로 바꿉니다."""
    if not value:
        return datetime.now(timezone.utc)
    dt = datetime.fromisoformat(value)
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def load_json(name: str):
    return json.loads((MOCK_DIR / name).read_text(encoding="utf-8"))


async def main() -> None:
    # [백엔드 수정] 260929 — 지자체 공지(MOCK_NOTICE_*)와 마을이장 공지(MOCK_VILLAGE_NOTICE_*)를
    # 같이 시드한다. 어느 파일에서 왔는지로 source_type을 정한다(파일 안에 값이 따로 있지 않음).
    gov_notices = [{**n, "source_type": "LOCAL_GOV"} for n in load_json("MOCK_NOTICE_LIST.json")]
    village_notices = [{**n, "source_type": "VILLAGE_HEAD"} for n in load_json("MOCK_VILLAGE_NOTICE_LIST.json")]
    notices = gov_notices + village_notices
    versions = {
        **load_json("MOCK_NOTICE_VERSIONS.json"),
        **load_json("MOCK_VILLAGE_NOTICE_VERSIONS.json"),
    }

    async with SessionLocal() as s:
        villages = (await s.execute(Village.__table__.select())).all()
        if not villages:
            raise SystemExit("마을이 없습니다. 먼저 scripts/seed.py 를 실행하세요.")
        village_ids = [v.village_id for v in villages]

        # 이 스크립트로 넣은 공지만 지우고 다시 넣는다 (고정 UUID 로 구분)
        ids = [uuid.uuid5(NAMESPACE, n["notice_id"]) for n in notices]
        # [백엔드 수정] 260930 — 실제로 쓰다 보면 이 공지를 읽은 기록(notice_event)·질문 기록(notice_qna)이
        # 쌓여서 그걸 참조하는 notice_version을 못 지우고 매번 외래키 오류가 났다. 개발용 시드 스크립트라
        # 이 기록들은 다시 만들면 되므로, 지우는 공지에 딸린 기록도 같이 지운다.
        await s.execute(delete(NoticeEvent).where(NoticeEvent.notice_id.in_(ids)))
        await s.execute(delete(NoticeQna).where(NoticeQna.notice_id.in_(ids)))
        await s.execute(delete(NoticeTargetVillage).where(NoticeTargetVillage.notice_id.in_(ids)))
        await s.execute(delete(NoticeVersion).where(NoticeVersion.notice_id.in_(ids)))
        await s.execute(delete(Notice).where(Notice.notice_id.in_(ids)))

        # [백엔드 추가] 261125 — AI 요청(하이브리드 검색 2단계): 뜻 검색용 임베딩. 하나씩 부르면
        # 공지 수만큼 OpenAI 왕복이 생겨 느려지므로(CI에서도 돈다), 전부 모아 한 번에 묶어 부른다.
        rows = [(n, v) for n in notices if n.get("publish_status") == "PUBLISHED"
                for v in [versions.get(n["notice_id"])] if v]
        embed_sources = [notice_embedding_source(v["title"], v.get("easy_description"), v.get("original_text"))
                          for _, v in rows]
        embeddings = await embed_texts_batched(embed_sources)

        for (n, v), embed_source, embedding in zip(rows, embed_sources, embeddings):
            nid = uuid.uuid5(NAMESPACE, n["notice_id"])
            s.add(Notice(notice_id=nid, provider_org=n["provider_org"], status="PUBLISHED",
                         source_type=n["source_type"]))
            await s.flush()
            s.add(NoticeVersion(
                notice_version_id=uuid.uuid4(), notice_id=nid,
                version_no=v.get("version_no", 1),
                category_code=n["category"], title=v["title"],
                original_text=v.get("original_text"),
                easy_description=v.get("easy_description"),
                publish_start=to_dt(n.get("publish_start")),
                as_of=to_dt(v.get("as_of")),
                # 명세 v15 fields{}: 값이 없으면 null
                event_date=v.get("event_date"), event_place=v.get("event_place"),
                application_deadline=v.get("application_deadline"),
                preparation=v.get("preparation"), cost=v.get("cost"),
                contact=v.get("contact"), operating_hours=v.get("operating_hours"),
                target_conditions=v.get("target_conditions"),
                how_to_apply=v.get("how_to_apply"), source=v.get("source"),
                info_type=v.get("info_type"),
                embedding=embedding, embedding_hash=content_hash(embed_source),
            ))
            for vid in village_ids:
                s.add(NoticeTargetVillage(notice_id=nid, village_id=vid))
        await s.commit()
        print(f"공지 {len(rows)}건을 넣었습니다. (마을 {len(village_ids)}곳에 공개)")


if __name__ == "__main__":
    asyncio.run(main())
