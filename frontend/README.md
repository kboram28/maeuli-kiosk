# M-AI 키오스크 프론트엔드

React + Vite. 백엔드는 이 폴더의 Docker로 띄우지 않고, Vite 프록시(`BACKEND_URL`)로 원격 API에 연결한다.

## 로컬 실행 방법

사전: Docker Desktop 실행, `frontend/` 에서 작업.

```powershell
cd C:\projects\kiosk\M-AI\frontend
Copy-Item .env.docker.example .env.docker   # 최초 1회 (.env.docker 가 없을 때)
# .env.docker 의 BACKEND_URL 을 백엔드 팀원이 준 터널 주소로 수정 (/api 붙이지 말 것)
docker compose -f compose.dev.yml up -d --build
```

브라우저: http://localhost:5173  
프록시 확인: `curl.exe -i http://localhost:5173/api/health`

### (a) 백엔드 연결 모드 (기본)

`.env.docker` 예시:

```env
BACKEND_URL=https://xxxx.trycloudflare.com
CHOKIDAR_USEPOLLING=true
VITE_USE_MOCK=false
VITE_API_BASE=
```

- `VITE_USE_MOCK=false` (또는 미설정) → MSW 꺼짐, `/api` 요청이 실서버로 감.
- `VITE_API_BASE`는 비워 둔다. `client.js`가 경로에 `/api`를 이미 붙인다.

### (b) 터널이 꺼졌을 때 — MSW 모드

백엔드 터널이 꺼져 화면만 작업할 때:

1. `.env.docker`에서 `VITE_USE_MOCK=true`
2. 컨테이너 재생성:

```powershell
docker compose -f compose.dev.yml up -d --force-recreate
```

개발자 도구 콘솔에 `[MSW] 가짜 서버 사용 중`이 한 번 찍혀야 한다.

### (c) 터널 주소가 바뀌었을 때

1. `.env.docker`의 `BACKEND_URL`만 새 주소로 수정 (`/api` 없이)
2. 환경변수를 다시 읽도록 재생성:

```powershell
docker compose -f compose.dev.yml up -d --force-recreate
```

나중에 백엔드가 네이버클라우드로 옮겨도 `BACKEND_URL` 한 줄만 바꾸면 된다.

## 자주 막히는 곳

| 증상 | 원인 | 조치 |
|------|------|------|
| `/api/api/...` 404 | `BACKEND_URL` 또는 `VITE_API_BASE`에 `/api`를 붙임 | `BACKEND_URL`은 호스트만, `VITE_API_BASE`는 비움 |
| 저장해도 화면 반영 안 됨 | Windows C드라이브 + Docker 볼륨 감시 실패 | `CHOKIDAR_USEPOLLING=true` 후 `--force-recreate` |
| health가 530·1033·연결 실패 | 터널 꺼짐 또는 주소 변경 | 백엔드 팀원에게 터널/새 URL 확인, `.env.docker` 수정 |
| health 5xx 또는 `db`/`redis` fail | 백엔드·DB 쪽 문제 | 프론트가 아니라 백엔드 팀 확인 |
| Vite 시작 시 `BACKEND_URL` 에러 | `.env.docker` 없음·비어 있음, 또는 Docker 없이 `npm run dev` | `.env.docker` 작성 후 `compose.dev.yml`로 실행 |

## 스크립트 (컨테이너 안 / 로컬 Node)

- `npm run dev` — Vite 개발 서버 (5173)
- `npm run build` / `npm run preview` — 빌드·미리보기
