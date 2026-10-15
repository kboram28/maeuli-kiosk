# M-AI 키오스크 프론트엔드
 
React + Vite. 백엔드는 이 폴더의 Docker로 띄우지 않고, Vite 프록시(`BACKEND_URL`)로 원격 API에 연결한다.
 
```
브라우저 ──▶ localhost:5173 (Vite, Docker 컨테이너)
               │  /api/... 요청
               ▼
          BACKEND_URL (백엔드 팀원의 터널 주소)
```
 
---
 
## 로컬 실행 방법
 
사전 준비: Docker Desktop 실행 후 `frontend/`에서 작업한다.
 
```powershell
cd C:\projects\maeuli\frontend        # 각자 저장소를 받은 경로로 바꿀 것
Copy-Item .env.docker.example .env.docker   # 최초 1회 (.env.docker 가 없을 때)
# .env.docker 의 BACKEND_URL 을 백엔드 팀원이 준 터널 주소로 수정 (/api 붙이지 말 것)
docker compose -f compose.dev.yml up -d --build
```
 
- 브라우저: http://localhost:5173
- 프록시 확인: `curl.exe -i http://localhost:5173/api/health`

## 키오스크 PC 설치

- 카메라 프로그램: `python face/camera_server.py` (라이브니스 켜기 `--liveness`) → `ws://127.0.0.1:8765/face` · 미리보기 `http://127.0.0.1:8765/preview.mjpg` (같은 PC에서 실행)
- Chrome 정책 `LocalNetworkAccessAllowedForUrls` 에 운영 도메인 추가 (설치 담당: BE — 10/13)
- 카메라 프로그램은 Origin 을 검사한다 → 카메라 PC 환경변수 `FACE_ALLOWED_ORIGINS` 에 운영 화면 주소를 넣는다(쉼표 구분). 개발 주소 `http://localhost:5173`, `http://127.0.0.1:5173` 은 기본값에 이미 들어 있다
- PC를 켜자마자는 카메라 프로그램이 늦게 뜰 수 있다. 화면은 그때 15초 동안 다시 연결한다 (10/14)
- 얼굴 다시 등록·지우기는 주민이 「내 정보」(A-09)에서 직접 한다. 서버도 번호(PIN)로 확인한 세션만 허용하고, 얼굴로 들어온 세션은 403 `PIN_REQUIRED` 이다 (10/14)
- 단말 얼굴 잠금(기본 10분 안에 10번 실패하면 10분)은 서버 `app_config` 에서 바꾼다. 현장 데이터를 보고 조정한다 (10/14)

### (a) 백엔드 연결 모드 (기본)
 
`.env.docker` 예시:
 
```env
# 호스트 주소만 적는다. 끝에 / 나 /api 를 붙이지 않는다
BACKEND_URL=https://xxxx.trycloudflare.com
# C드라이브 + Docker 볼륨에서 파일 변경을 감지하려면 폴링 사용
CHOKIDAR_USEPOLLING=true
# false → MSW 꺼짐, /api 요청이 실서버로 감
VITE_USE_MOCK=false
# 비워 둔다. client.js 가 경로에 /api 를 이미 붙인다
VITE_API_BASE=
```
 
- `VITE_USE_MOCK=false`(또는 미설정)이면 MSW가 꺼지고 `/api` 요청이 실서버로 간다.
- `VITE_API_BASE`는 비워 둔다. `client.js`가 경로에 `/api`를 이미 붙인다.
- `BACKEND_URL` 끝에 `/`를 붙이면 `//api/...`가 되어 404가 날 수 있다.
### (b) 터널이 꺼졌을 때 — MSW 모드
 
백엔드 터널이 꺼져서 화면만 작업할 때 쓴다.
 
1. `.env.docker`에서 `VITE_USE_MOCK=true`로 바꾼다.
2. 컨테이너를 다시 만든다.
```powershell
   docker compose -f compose.dev.yml up -d --force-recreate
```
3. 개발자 도구 콘솔에 `[MSW] 가짜 서버 사용 중`이 한 번 찍혀야 한다.
### (c) 터널 주소가 바뀌었을 때
 
1. `.env.docker`의 `BACKEND_URL`만 새 주소로 수정한다 (`/api` 없이).
2. 환경변수를 다시 읽도록 컨테이너를 다시 만든다.
```powershell
   docker compose -f compose.dev.yml up -d --force-recreate
```
 
나중에 백엔드가 네이버클라우드로 옮겨도 `BACKEND_URL` 한 줄만 바꾸면 된다.
 
> ⚠️ **`.env.docker`를 고친 뒤에는 반드시 `--force-recreate`를 해야 한다.**
> 컨테이너는 **만들어질 때 한 번만** `.env.docker`를 읽는다. 파일만 저장하고 재생성하지 않으면 컨테이너는 옛 값(옛 주소, `MOCK=true`)을 그대로 쓴다.
 
---
 
## 연결 확인 (3단계)
 
화면이 이상할 때는 아래 순서대로 확인하면 어디서 막혔는지 알 수 있다.
 
```powershell
# ① 컨테이너가 실제로 쓰는 값 확인 → .env.docker 와 같아야 한다
docker compose -f compose.dev.yml exec frontend printenv | Select-String "BACKEND_URL|VITE_USE_MOCK"
 
# ② 컨테이너 안에서 백엔드까지 닿는지 확인 → 200이면 연결 성공
docker compose -f compose.dev.yml exec frontend node -e "fetch(process.env.BACKEND_URL+'/api/health').then(r=>console.log(r.status)).catch(e=>console.log('실패', e.message))"
 
# ③ 브라우저 → Vite 프록시 → 백엔드 전체 경로 확인
curl.exe -i http://localhost:5173/api/health
```
 
| 결과 | 뜻 |
|---|---|
| ①의 값이 `.env.docker`와 다름 | 재생성을 안 했음 → `--force-recreate` |
| ② `200` | 백엔드 연결 정상 |
| ② `404` | 서버에는 닿았지만 없는 주소 (예: `/docs`는 없고 `/api/docs`는 있음) |
| ② `502`·`530`·`1033` | 터널이 꺼졌거나 주소가 바뀜 → 백엔드 팀원에게 확인 |
 
마지막으로 브라우저 F12에서 확인한다.
- **Console**: `[MSW] 가짜 서버 사용 중`이 **없어야** 실서버 사용 중이다.
- **Network**: `/api/...` 요청이 `200`·`201`이면 실서버 데이터가 들어오고 있다.
---
 
## 다른 컴퓨터에서 화면 열기
 
`localhost`는 "이 컴퓨터 자신"이라는 뜻이라, 다른 사람에게 `http://localhost:5173` 주소를 주면 열리지 않는다.
 
### 같은 와이파이일 때
 
1. 내 IP를 확인한다. `192.168.x.x` 주소를 쓴다 (`172.x.x.x`는 Docker·WSL 가상 주소라 쓸 수 없다).
```powershell
   ipconfig | Select-String "IPv4"
```
2. 방화벽에서 5173 포트를 연다. **관리자 PowerShell**에서 실행해야 하고, 한 번만 하면 된다. 일반 터미널에서 실행하면 "액세스가 거부되었습니다"가 나온다.
```powershell
   New-NetFirewallRule -DisplayName "Vite 5173" -Direction Inbound -Protocol TCP -LocalPort 5173 -Action Allow
```
3. 상대방에게 줄 주소: `http://192.168.x.x:5173/?screen=C-01`
> 학원 와이파이처럼 기기끼리 접속을 막는 망에서는 안 될 수 있다. 그때는 아래 터널 방식을 쓴다.
 
### 다른 네트워크일 때 (cloudflared 터널)
 
1. cloudflared를 설치한다 (최초 1회).
```powershell
   winget install --id Cloudflare.cloudflared
```
2. `vite.config.js`의 `server`에 아래 설정을 추가하고 `--force-recreate`로 컨테이너를 다시 만든다. 이 설정이 없으면 "Blocked request. This host is not allowed" 오류가 난다.
```js
   allowedHosts: ['.trycloudflare.com'], // 터널 주소로 들어오는 접속 허용
```
3. 터널을 연다. 이 창은 닫지 않는다.
```powershell
   cloudflared tunnel --url http://localhost:5173
```
4. 출력된 `https://xxxx.trycloudflare.com/?screen=C-01` 주소를 공유한다.
공유하는 동안 지켜야 할 것:
- 내 컴퓨터, Docker, 터널 창이 모두 켜져 있어야 한다.
- 백엔드 터널도 켜져 있어야 데이터가 뜬다.
- 터널 주소는 켤 때마다 바뀐다.
---
 
## 자주 막히는 곳
 
| 증상 | 원인 | 조치 |
|---|---|---|
| `/api/api/...` 404 | `BACKEND_URL` 또는 `VITE_API_BASE`에 `/api`를 붙임 | `BACKEND_URL`은 호스트만, `VITE_API_BASE`는 비움 |
| `.env.docker`를 고쳤는데 옛 주소·MSW 그대로 | 컨테이너를 재생성하지 않음 | `--force-recreate` 후 `printenv`로 확인 |
| 저장해도 화면 반영 안 됨 | Windows C드라이브 + Docker 볼륨 감시 실패 | `CHOKIDAR_USEPOLLING=true` 후 `--force-recreate` |
| health가 530·1033·502·연결 실패 | 터널 꺼짐 또는 주소 변경 | 백엔드 팀원에게 터널/새 URL 확인 후 `.env.docker` 수정 |
| health 5xx 또는 db/redis fail | 백엔드·DB 쪽 문제 | 프론트가 아니라 백엔드 팀이 확인 |
| Vite 시작 시 `BACKEND_URL` 에러 | `.env.docker`가 없거나 비어 있음, 또는 Docker 없이 `npm run dev` | `.env.docker` 작성 후 `compose.dev.yml`로 실행 |
| 본인확인을 했는데 회원 기능(품앗이 모집·함께하기)이 403 | 서버 세션이 본인확인 안 된 상태 (`IDENTITY_NOT_VERIFIED`) | Network에 `identity/verification` 요청이 실제로 200으로 갔는지 확인. 주소창 `?screen=`으로 건너뛰면 서버 본인확인이 안 된다 |
| `POST /api/sessions`가 2번 호출됨 | 개발 모드 StrictMode의 `useEffect` 이중 실행 추정 | 세션 시작은 한 번만 호출되도록 처리 (진행 중 요청 재사용) |
| 다른 PC에서 `localhost:5173`이 안 열림 | `localhost`는 자기 컴퓨터를 뜻함 | 위 「다른 컴퓨터에서 화면 열기」 참고 |
| 방화벽 명령이 "액세스가 거부되었습니다" | 관리자 권한이 아님 | 시작 버튼 우클릭 → 터미널(관리자)에서 실행 |
 
---
 
## Git 올릴 때 주의
 
- **`.env.docker`는 올리지 않는다.** 사람마다 터널 주소가 다르기 때문이다. `.gitignore`에 들어 있는지 확인한다.
- zip 백업 파일(`maeuli-web_*.zip`)도 올리지 않는다.
- `CRLF will be replaced by LF` 경고는 오류가 아니다. `.gitattributes`가 줄바꿈 방식을 LF로 통일해 주는 것이니 그대로 진행한다.
```powershell
git status                      # 올라갈 파일 확인 (.env.docker·zip 없어야 함)
git add .
git commit -m "feat(frontend): 변경 내용 요약"
git push -u origin feature/frontend_2
```
 
---
 
## 음성

speak()는 새 소리가 오면 앞 소리를 끊는다(순위 ai > normal > screen, 낮은 순위는 자막만). 화면 cleanup은 자기 토큰 소리만 끈다. 홈 인사는 announce 한 번으로 묶는다. (10/15)

## 스크립트 (컨테이너 안 / 로컬 Node)
 
- `npm run dev` — Vite 개발 서버 (5173)
- `npm run build` / `npm run preview` — 빌드·미리보기

---

## 조종 창 지우는 법

시연이 끝나면 아래만 지우면 된다. 키오스크 화면 코드는 건드리지 않는다.

1. `src/demo/` · `src/operator/` 폴더 삭제
2. `main.jsx` 에서 `VITE_DEMO` 분기 2곳(`/operator` 라우트, `DemoBridge` 불러오기) 삭제
3. `App.jsx` 에서 `DemoBridge` prop 과 `{DemoBridge ? … }` 한 줄 삭제
4. `.env.demo` 의 `VITE_DEMO` 줄 · `package.json` 의 `dev:demo` 스크립트 삭제(선택)
5. `npm test` · `npm run build` 통과 확인