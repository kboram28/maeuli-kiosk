"""개발용 시드 데이터 (명세서 v14 기준).

실행: docker compose run --rm api python scripts/seed.py
주의: 기존 데이터를 모두 지우고 다시 넣습니다. 개발 환경에서만 사용하세요.
"""
import asyncio
import uuid
from datetime import date

from sqlalchemy import select, text  # [AI 수정] 261007

from app.core.crypto import decrypt_text, encrypt_text  # [백엔드 추가] 261019
from app.core.db import SessionLocal
from app.core.security import hash_device_key, hash_secret
from app.models.mvp import AccountVillage
from app.models import (AdminAccount, AppConfig, AuditLog, DeviceMemberLock, IdentityAttempt,
                        InfoChangeRequest, KioskDevice, KioskSession, Member, Village)

SEED_VERSION = "g3-dev-2026-09-21"

DEV_VILLAGE_ID = uuid.UUID("00000000-0000-0000-0000-00000000a001")
DEV_DEVICE_ID = uuid.UUID("00000000-0000-0000-0000-000000000001")
DEV_DEVICE_KEY = "dev-kiosk-key"   # 로컬·테스트 전용 공개 키 (개발 모드 프론트·tests/ 가 씀). 운영은 scripts/device_keys.py 로 발급하고 revoke-dev 로 막는다 [백엔드 수정] 261222

PEOPLE = [
    # [백엔드 수정] 261022 — 로그인이 전화번호로 바뀌어서(팀 결정) 전화번호를 추가함.
    ("김영수", date(1948, 3, 12), "3947", "01022223333"),
    ("박순자", date(1951, 7, 4), "5182", "01011112222"),
    ("이만석", date(1945, 11, 28), "6039", "01033334444"),
    ("김영수", date(1953, 2, 9), "8261", "01044445555"),   # 동명이인 (전화번호로 구분)
]

# 명세서 1.5: 값으로 바뀌는 규칙은 설정값에 둡니다
CONFIG = [
    ("session.ttl_minutes", "30", "세션 유지 시간(분) - 만료 계산에는 쓰지 않음"),
    ("session.server_idle_minutes", "10", "마지막 호출 후 세션 만료(분)"),
    ("identity.lock_short_count", "5", "단말 1차 잠금 실패 횟수"),
    ("identity.lock_short_minutes", "1", "단말 1차 잠금 시간(분)"),
    ("identity.lock_long_count", "10", "단말 2차 잠금 실패 횟수"),
    ("identity.lock_long_minutes", "30", "단말 2차 잠금 시간(분)"),
    ("identity.account_lock_total", "15", "계정 잠금 합계 실패 횟수"),
    ("idle.refresh_after_sec", "60", "대기 화면 갱신 간격(초)"),
    ("tts.cache_ttl_hours", "168", "같은 문장·속도의 음성 재사용 기간(시간)"),
    ("help.apply_deadline_hour", "18", "품앗이 지원 마감 시각(작업일 하루 전, KST 시)"),
    ("help.result_correction_days", "7", "결과 보고 후 정정 가능 기간(일)"),
    ("help.allow_completion_before_work_date", "false", "true 면 작업일 전에도 결과 보고 (시연 서버 전용)"),
    ("seed.version", SEED_VERSION, "시드 데이터 버전"),
]


async def main() -> None:
    # [AI 수정] 261007
    async with SessionLocal() as s:
        # 1) 정리 — CASCADE 로 이 테이블들을 참조하는 다른 시드 데이터(공지 대상 마을, 장터,
        #    품앗이 등)까지 함께 비웁니다. 재실행 시 FK 위반을 막기 위함이며, 이후 seed_* 스크립트를
        #    순서대로 다시 돌려 채웁니다.
        tables = ", ".join(m.__tablename__ for m in (
            IdentityAttempt, DeviceMemberLock, AuditLog, InfoChangeRequest, KioskSession,
            Member, KioskDevice, AppConfig, AccountVillage, AdminAccount, Village))
        await s.execute(text(f"TRUNCATE {tables} CASCADE"))
        await s.commit()

        # 2) 마을
        s.add(Village(village_id=DEV_VILLAGE_ID, village_name="가상마을",
                      sigungu_code="00000", eupmyeon_code="00000", is_virtual=True))
        await s.commit()

        # 3) 단말 · 관리자 · 설정값
        s.add(KioskDevice(device_id=DEV_DEVICE_ID, village_id=DEV_VILLAGE_ID,
                          device_key_hash=hash_device_key(DEV_DEVICE_KEY),
                          device_status="ACTIVE", install_location="가상마을 경로당"))  # [백엔드 추가] 261102
        s.add(AdminAccount(account_id=uuid.uuid4(), login_id="admin",
                           password_hash=hash_secret("admin1234"),
                           role="LOCAL_GOV", region_code="00000"))
        for key, value, desc in CONFIG:
            s.add(AppConfig(config_key=key, config_value=value, description=desc))

        # 4) 주민
        for name, birth, pin, phone in PEOPLE:
            s.add(Member(member_id=uuid.uuid4(), village_id=DEV_VILLAGE_ID, name=encrypt_text(name),
                         birth_date=birth, registration_status="REGISTERED",
                         pin_hash=hash_secret(pin), phone=encrypt_text(phone)))
        await s.commit()

        # [백엔드 수정] 261019 — name이 암호화 저장이라 DB가 직접 정렬 못 한다. 가져와서 복호화 후 정렬.
        members = (await s.execute(select(Member))).scalars().all()
        members.sort(key=lambda m: (decrypt_text(m.name), m.birth_date))
        pins = {(n, b): (p, ph) for n, b, p, ph in PEOPLE}

        print(f"시드 완료 ({SEED_VERSION})")
        print(f"  village_id  : {DEV_VILLAGE_ID}")
        print(f"  device_id   : {DEV_DEVICE_ID}")
        print(f"  X-Kiosk-Key : {DEV_DEVICE_KEY}")
        print(f"  주민 {len(members)}명")
        for m in members:
            name = decrypt_text(m.name)
            pin, phone = pins[(name, m.birth_date)]
            print(f"    - {name} / {m.birth_date} / 전화 {phone} / PIN {pin}")
        print("  관리자      : admin / admin1234")


if __name__ == "__main__":
    asyncio.run(main())