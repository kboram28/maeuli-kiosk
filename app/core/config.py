from pydantic_settings import BaseSettings, SettingsConfigDict

class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: str
    redis_url: str = "redis://redis:6379/0"
    cors_origins: list[str] = []
    api_prefix: str = "/api/v1"
    tts_url: str = "http://tts:8001"
    stt_url: str = "http://stt:8002"  # [백엔드 추가] STT(whisper-large-v3-turbo) 서버 주소 [AI 수정] 261016

    # [백엔드 연동 추가]
    # 모델 Mock/실제 백엔드 API 사용 여부 설정
    use_mock: bool = True

    # [백엔드 연동 추가]
    # 모델이 호출할 백엔드 API의 Base URL
    backend_base_url: str = ""

    # [백엔드 연동 추가]
    # 백엔드 API 요청 timeout 설정(초)
    backend_timeout: int = 5

    # [AI 추가] 261012 /ai/chat 에 debug_trace=true 를 보내면 그 턴의 실행 기록(노드·Jev·GPT·토큰)을 응답에 실어 준다.
    # 프롬프트 내용이 응답에 담기므로, 시연 서버처럼 외부에 열린 곳에서는 AI_DEBUG_TRACE=false 로 끈다.
    # [백엔드 수정] 261222 — 보안 점검 C: 기본값을 False 로. 켜져 있으면 누구나 debug_trace=true 로 프롬프트·GPT 입력을 받아 갈 수 있었다.
    # 시나리오 시험(app/ai/test_ai_scenarios.py)으로 실행 기록을 볼 때만 로컬 .env 에 AI_DEBUG_TRACE=true 를 넣는다.
    ai_debug_trace: bool = False

    # [AI 추가] 261021 화면에서 쓴 대화(음성 인식 → 라우팅 → 응답 → 음성 합성)를 logs/ai_turns_*.jsonl 에 남긴다 (app/ai/turn_log.py).
    # 시연 서버(maeuli.kr)에서 시험한 대화도 팀원이 보도록 켜 둔다. 실제 주민이 쓰는 운영 단계에서는 AI_TURN_LOG=false 로 끈다.
    ai_turn_log: bool = True
    # [AI 추가] 261021 /api/dev/ai-turns 에서 위 기록을 볼 때 쓰는 키 (팀원끼리 공유). 비워 두면 보기 페이지·API 가 꺼진다.
    ai_turn_log_key: str = ""
    # [AI 추가] 261027 AI-029 처리시간 계측(app/ai/perf_log.py). 측정할 때만 PERF_LOG=true 로 켠다.
    perf_log: bool = False

    # [AI 추가] 261106 시험 기록용 (app/core/run_info.py). 시작할 때 docker 로그 한 줄과 logs/ai/ai_turns_*.jsonl 모든 기록에 남는다.
    # TEST_RUN_ID: 시험 회차 (예: AI-037-R1). 회차·재시험·소음 조건을 바꿀 때 바꾸고 api 를 재시작한다. 비우면 기록하지 않음
    # TEST_ENV:    돌린 곳 (예: local, server-demo). CPU/GPU 는 [tts timing] device 로 따로 남는다
    # APP_VERSION: 적용 버전. 비우면 .git 의 현재 커밋을 읽는다 (.git 이 없는 시연 이미지는 빌드한 커밋을 여기에 넣는다)
    test_run_id: str = ""
    test_env: str = ""
    app_version: str = ""

    # [백엔드 수정] 병합 시 use_mock / backend_base_url / backend_timeout 가 중복 선언되어
    # 위쪽(주석이 있는) 선언만 남기고 중복 블록을 제거함

    # [백엔드 추가] 261019 — member.face_embedding 암호화 키 (Fernet, base64).
    # 생성: python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
    # 이 키를 잃어버리면 이미 저장된 얼굴 데이터는 복호화할 수 없다(다시 등록해야 함).
    face_embedding_enc_key: str

    # [백엔드 추가] 261222 — 보안 점검 B: 카메라 프로그램(face/camera_server.py)이 얼굴 결과에 붙이는 서명의 키.
    # 서버와 키오스크 PC 의 카메라 프로그램에 같은 값을 둔다. 비어 있으면 얼굴 로그인·등록이 모두 실패한다(PIN 은 그대로 된다).
    # 생성: python -c "import secrets; print(secrets.token_hex(32))"
    face_camera_secret: str = ""
    # 가짜 카메라(VITE_CAMERA_MOCK)로 화면만 시험하는 로컬에서만 false. 운영에서는 끄지 않는다 (app/core/face_proof.py)
    face_proof_required: bool = True


settings = Settings()