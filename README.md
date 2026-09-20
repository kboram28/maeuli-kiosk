# M-AI 마을이 백엔드

## 로컬 실행
1. Docker Desktop 실행
2. `cp .env.example .env` (Windows: 복사 후 이름 변경)
3. `.env`의 POSTGRES_PASSWORD와 DATABASE_URL 속 비밀번호를 같은 값으로 수정
4. `docker compose up --build -d`
5. `docker compose run --rm api alembic upgrade head`
6. `docker compose run --rm api python scripts/seed.py`
7. https://localhost/docs 접속

## 규칙
- 업무 API는 모두 `/api/v1/`로 시작 (`/api/health`만 예외)
- 오류 응답: `error_code` / `message` / `details`
- 성공 응답은 감싸지 않음
- 시각은 UTC 저장, 응답은 ISO 8601
- 스키마 변경 시 반드시 `alembic revision --autogenerate` 실행

## 테스트 계정
- 주민 PIN: 1234
- 관리자: admin / admin1234