"""농기계 시드 — 가상 사업소·기종을 넣는다 (PRD MA-FR-208).

아직 모델 담당 쪽 Mock 데이터가 없어서(새 기능이라 아직 모델이 안 씀) 여기 직접 적어 둔다.
eqstaff 계정(scripts/seed_admin.py)의 소속 사업소와 EQ-SITE-001 로 맞춰져 있다.
여러 번 실행해도 같은 결과입니다.

실행: docker compose run --rm api python -m scripts.seed_equipment
"""
import asyncio

from sqlalchemy import delete

from app.core.db import SessionLocal
from app.models.mvp import EquipmentModel, EquipmentRequest, EquipmentSite

SITES = [
    {"site_id": "EQ-SITE-001", "site_name": "영암군 농업기술센터", "contact": "061-000-0001"},
    {"site_id": "EQ-SITE-002", "site_name": "영암군 농기계 임대사업소", "contact": "061-000-0002"},
]

MODELS = [
    {"model_id": "eqm_001", "site_id": "EQ-SITE-001", "model_name": "트랙터", "owned_count": 3},
    {"model_id": "eqm_002", "site_id": "EQ-SITE-001", "model_name": "경운기", "owned_count": 5},
    {"model_id": "eqm_003", "site_id": "EQ-SITE-001", "model_name": "예초기", "owned_count": 10},
    {"model_id": "eqm_004", "site_id": "EQ-SITE-002", "model_name": "콤바인", "owned_count": 2},
    {"model_id": "eqm_005", "site_id": "EQ-SITE-002", "model_name": "방제기", "owned_count": 4},
]


async def main() -> None:
    async with SessionLocal() as s:
        await s.execute(delete(EquipmentRequest))  # 사업소·기종이 바뀌면 옛 신청은 참조가 깨지므로 같이 비움
        await s.execute(delete(EquipmentModel))
        await s.execute(delete(EquipmentSite))
        for site in SITES:
            s.add(EquipmentSite(**site, is_active=True))
        await s.flush()  # 사업소를 먼저 넣어야 기종의 외래키가 걸림
        for model in MODELS:
            s.add(EquipmentModel(**model, is_active=True))
        await s.commit()
        print(f"농기계 사업소 {len(SITES)}곳, 기종 {len(MODELS)}건을 넣었습니다.")


if __name__ == "__main__":
    asyncio.run(main())
