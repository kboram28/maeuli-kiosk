from pydantic_settings import BaseSettings, SettingsConfigDict

class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: str
    redis_url: str = "redis://redis:6379/0"
    cors_origins: list[str] = []
    api_prefix: str = "/api/v1"
    tts_url: str = "http://tts:8001"
    stt_url: str = "http://stt:8002"  # [백엔드 추가] STT(whisper-small) 서버 주소

    # [백엔드 연동 추가]
    # 모델 Mock/실제 백엔드 API 사용 여부 설정
    use_mock: bool = True

    # [백엔드 연동 추가]
    # 모델이 호출할 백엔드 API의 Base URL
    backend_base_url: str = ""

    # [백엔드 연동 추가]
    # 백엔드 API 요청 timeout 설정(초)
    backend_timeout: int = 5

    # [백엔드 수정] 병합 시 use_mock / backend_base_url / backend_timeout 가 중복 선언되어
    # 위쪽(주석이 있는) 선언만 남기고 중복 블록을 제거함


settings = Settings()