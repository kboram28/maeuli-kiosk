"""설정값(app_config) 읽기. 명세서 1.5: 값으로 바뀌는 규칙은 설정값에 둡니다."""
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import AppConfig

# DB에 값이 없을 때 쓰는 기본값
DEFAULTS: dict[str, str] = {
    "session.ttl_minutes": "30",            # (더 이상 만료 계산에 쓰지 않음. 하위 호환용)
    "session.server_idle_minutes": "10",    # 마지막 호출 + 10분이 지나면 세션 만료 (키오스크 꺼짐/연결 끊김 안전망)
    "identity.lock_short_count": "5",       # 같은 단말 5회 → 1분
    "identity.lock_short_minutes": "1",
    "identity.lock_long_count": "10",       # 같은 단말 10회 → 30분
    "identity.lock_long_minutes": "30",
    "identity.account_lock_total": "15",    # 30분 잠금 이후 합계 15회 이상 → 계정 잠금
    "idle.refresh_after_sec": "60",
    "tts.cache_ttl_hours": "168",           # 같은 문장·속도의 음성 재사용 기간(시간). 기본 7일
    "help.apply_deadline_hour": "18",       # 지원 마감: 작업일 하루 전 이 시각(KST, 시)
    "help.result_correction_days": "7",     # 결과 보고 후 이 기간(일) 안에만 정정할 수 있다
    "help.allow_completion_before_work_date": "false",   # true 면 작업일 전에도 결과 보고 (시연 서버 전용)
    "seed.version": "unknown",
    # [백엔드 추가] 261012, 261012 수정 — 얼굴 대조: 코사인 거리가 이 값 이하면 같은 사람으로 본다.
    # 모델 담당자가 보낸 실제 InsightFace buffalo_m 샘플(4명×3장)로 검증한 값.
    # 같은 사람 거리 0.139~0.356, 다른 사람 거리 0.820~1.017로 간격이 커서 0.55로 둔다.
    "identity.face_match_max_distance": "0.55",
    # [백엔드 추가] 261014 — 얼굴 대조는 PIN과 달리 회원 단위로 실패를 셀 수 없어(누군지 모르니까)
    # 단말 단위로 센다. 이 창(window) 시간 안에 이 횟수만큼 실패하면, 그 단말의 얼굴 대조를
    # 이 시간(lock_minutes)만큼 막는다 — 잠긴 동안은 그냥 평소와 같은 FACE_FAILED로 응답해서
    # 프론트는 손 안 대도 된다(세션을 새로 열어도 단말 기준이라 우회가 안 됨).
    "identity.face_fail_lock_window_minutes": "10",
    "identity.face_fail_lock_count": "10",
    "identity.face_fail_lock_minutes": "10",
    # [백엔드 추가] 261027 — 프론트 VITE_MARKET_EXTRA_ON과 짝. PM 결정으로 지금은 공동구매
    # 목록에 없는 물건(별도 물품) 요청을 막아 두되, 코드는 지우지 않고 값만 바꿔 다시 켤 수 있게 둔다.
    "market.free_text_on": "true",
    # [백엔드 추가] 261105 — BE-060: 복지 혜택 자동 갱신 스케줄러(welfare_refresher.py) 주기.
    # false로 두면 서버는 그대로 뜨되 자동 갱신만 멈춘다(수동 실행은 그대로 가능).
    "welfare.refresh_enabled": "true",
    "welfare.refresh_interval_hours": "24",
}


async def get_config(db: AsyncSession, key: str) -> str:
    row = await db.get(AppConfig, key)
    return row.config_value if row else DEFAULTS[key]


async def get_config_int(db: AsyncSession, key: str) -> int:
    try:
        return int(await get_config(db, key))
    except ValueError:
        return int(DEFAULTS[key])


async def get_config_bool(db: AsyncSession, key: str) -> bool:
    return (await get_config(db, key)).strip().lower() in ("true", "1", "yes", "y")


async def get_config_float(db: AsyncSession, key: str) -> float:  # [백엔드 추가] 261012
    try:
        return float(await get_config(db, key))
    except ValueError:
        return float(DEFAULTS[key])
