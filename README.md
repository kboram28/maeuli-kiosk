# 마을이 — 얼굴·음성 인식 기반 사용자 맞춤형 마을 키오스크

농촌 마을회관·경로당에 두는 키오스크입니다. **얼굴로 누구인지 알아보고, 말로 묻고 말로 들으며, 그 사람에게 맞춘 정보를 보여 줍니다.**
화면을 누르고 글을 읽기 어려운 어르신도 혼자 쓸 수 있게 하는 것이 목표였습니다.

> **팀 프로젝트** (2026.08 ~ 2026.12, 5명 · 시작할 때는 6명) — 저는 **백엔드를 맡았고, 배포와 서버 운영도 맡았습니다.**
> 팀 프로젝트가 끝난 뒤 **혼자 보안 점검을 하고 7개 항목을 고쳤습니다** → [팀 종료 후 보안 개선](#팀-종료-후-보안-개선-개인-작업)

## 핵심 흐름
```
 ① 알아보기        ② 내 화면                ③ 말로 쓰기                    ④ 마치기
 얼굴 인식    ──>  쓸수록 쌓이는 내 정보 ──>  말하기 → 음성 인식(STT)  ──>  이용 종료 시
 (안 되면 번호)     내 신청·주문 내역          → AI 가 의도 파악(LangGraph)      세션·입력 내용
                    큰 글자·읽어 주기          → 기능 실행 → 음성으로 답(TTS)   모두 지움
```
- **얼굴 인식**: 키오스크 PC 의 카메라 프로그램이 얼굴 특징값을 뽑고(insightface, 사진·화면 위조 확인), 서버가 회원과 대조합니다. 얼굴 특징값은 암호화해 저장합니다.
- **사용자 맞춤**: 처음부터 많은 정보를 묻지 않습니다. 쓰면서 내 정보가 하나씩 쌓이고, 쌓인 정보를 바탕으로 나에게 맞는 복지를 추천합니다 ([맞춤 복지 설계](#맞춤-복지-설계)). 내가 신청한 품앗이와 공동구매 주문도 모아 보여 줍니다.
- **음성**: 모든 안내를 소리로 읽어 주고, 화면을 누르는 대신 말로 요청할 수 있습니다.

## 맞춤 복지 설계
어르신에게 처음부터 나이·소득·가구원 수를 한꺼번에 묻는 것은 부담이 크고, 본인도 정확히 모르는 경우가 많습니다. 그래서 이렇게 설계했습니다.

1. **처음에는 맞춤 안내가 없습니다.** 누구나 같은 전체 복지 목록을 봅니다.
2. **쓰면서 정보가 쌓입니다.** 동의를 받은 뒤, 필요한 정보를 한 번에 하나씩 묻습니다. "모름"으로 답해도 되고, 언제든 내 정보 화면에서 바꿀 수 있습니다.
3. **쌓인 정보로 맞춤 복지를 추천합니다.** 정보는 바뀔 수 있고 틀릴 수도 있으므로, **전체 복지와 맞춤 복지를 나눠서** 보여 줍니다. 맞춤에 안 나와도 전체 목록에서 찾을 수 있습니다.
4. **복지를 안내할 때는 항상 알립니다.** "신청은 담당 기관에서 해야 하고, 정확한 내용은 달라질 수 있어요." 키오스크의 추천은 참고용이고, 받을 수 있는지는 담당 기관이 정합니다.

## 주요 기능
| 기능 | 설명 |
|---|---|
| AI 대화 | 말이나 글로 물으면 의도를 나눠(LangGraph) 공지·복지·장보기·품앗이 기능으로 연결합니다 |
| 음성 | 음성 인식(CLOVA Speech)과 음성 합성(TTS)으로 모든 안내를 소리로도 들려줍니다 |
| 로그인 | 얼굴 인식(insightface, 위조 방지 포함) 또는 전화번호 + 4자리 번호 |
| 공지·복지 | 마을 공지와 지역 복지 사업을 읽어 줍니다. 쓰면서 쌓인 내 정보로 맞춤 복지를 추천하도록 설계했습니다 |
| 공동구매 | 마트 방문일에 맞춰 장바구니를 담고 주문합니다 |
| 품앗이 | 일손이 필요한 일을 올리고, 이웃이 지원합니다 |
| 관리자 | 지자체·이장·마트·농기계 담당자별 권한으로 회원·주문·단말을 관리합니다 |

## 기술 스택
- **백엔드**: Python, FastAPI (async), SQLAlchemy, PostgreSQL + pgvector, Redis, Alembic
- **AI**: LangGraph, OpenAI, 의도 분류 모델, 음성 인식(CLOVA Speech), 음성 합성(TTS)
- **얼굴 인식**: insightface — 키오스크 PC 에서 도는 카메라 프로그램(WebSocket)
- **프론트엔드**: React, Vite
- **인프라**: Docker Compose, Caddy (HTTPS), GitHub Actions CI, 네이버 클라우드

```
[키오스크 브라우저] ──HTTPS──> [Caddy] ──> [FastAPI] ──> PostgreSQL / Redis
        │                                     ├──> AI (LangGraph + OpenAI)
        └─ ws://127.0.0.1 ─> [카메라 프로그램]   └──> STT / TTS 서버
```

## 고도화 계획
[맞춤 복지 설계](#맞춤-복지-설계) 중 이번 버전에서 만든 것과 고도화로 넘긴 것입니다.

| 단계 | 이번 버전 | 고도화 |
|---|---|---|
| 정보 쌓기 | 동의를 받은 뒤 1인 가구·농업인 여부를 묻고 저장 ("모름" 가능, 내 정보에서 바꾸기) | 나이 외에 소득·가구원 수 등 묻는 항목 확대 |
| 맞춤 추천 | 서버에서 나이와 1인 가구·농업인 여부로 복지 사업을 비교하는 기능 | 쌓인 정보로 추천하는 화면, 전체 복지와 맞춤 복지를 나눠 보여 주기 |
| 안내 문구 | 맞춤 비교 결과에 담당 기관 안내 문구를 함께 돌려줌 | 모든 복지 안내에 "신청은 담당 기관, 내용은 달라질 수 있음"을 항상 표시 |

## 내가 한 일
### 팀 프로젝트 기간
**백엔드**
- FastAPI + PostgreSQL + Redis 백엔드 뼈대를 처음부터 세웠습니다.
- 키오스크 세션과 본인 확인(얼굴·전화번호) API, 관리자 역할별 권한 API, 감사 로그를 만들었습니다.
- 공동구매·품앗이·복지 기능 API를 만들고, AI 모델 팀의 대화 흐름이 백엔드를 부르도록 연동했습니다.

**배포**
- 네이버 클라우드 서버에 Docker Compose 로 배포하고, Caddy 로 HTTPS 와 프론트 화면을 한 주소에서 서빙했습니다 (`maeuli.kr`).
- 브랜치 병합·배포 절차를 정리하고 GitHub Actions CI 를 붙였습니다.

**서버 운영**
- 실제 데이터와 분리된 시험 환경(`test.maeuli.kr`, 합성 데이터)을 따로 띄웠습니다.
- 프론트·백엔드 로그를 요청 ID 로 이어 붙이고, 운영에서는 어르신 발화 원문이 로그에 남지 않게 했습니다.
- 복지 정보 매일 새벽 자동 갱신, 음성 합성 캐시와 서버 예열로 첫 응답 지연을 줄였습니다.

### 팀 종료 후 보안 개선 (개인 작업)
팀 프로젝트가 끝난 뒤, 공격자 입장에서 코드 전체를 다시 읽고 **실제로 뚫리는지** 점검했습니다.
기준은 하나였습니다: **화면(프론트엔드)에서 막은 건 막은 걸로 치지 않는다.** 공격자는 브라우저를 건너뛰고 서버에 바로 요청할 수 있기 때문입니다.

| 문제 | 위험 | 해결 | 커밋 |
|---|---|---|---|
| OpenAI 키가 공개 저장소에 커밋됨 | 남이 키로 요금을 쓸 수 있음 | 키 폐기·재발급, `.env.example` 은 빈 값 | — |
| 관리자 로그인에 횟수 제한이 없고, 기본 비밀번호가 README 에 공개됨 | 비밀번호 무한 대입, 전체 권한 탈취 | 5회 실패 시 15분 잠금, 시드 비밀번호 무작위 생성 | [`7d566f1`](https://github.com/kboram28/maeuli-kiosk/commit/7d566f1) |
| 서버가 화면이 보낸 얼굴 특징값을 그대로 믿음 | 남의 사진으로 만든 값으로 그 사람 행세 | 카메라 프로그램이 HMAC 서명, 서버가 검증(만료·재사용·용도 확인) | [`e82e0c0`](https://github.com/kboram28/maeuli-kiosk/commit/e82e0c0) |
| AI 대화가 로그인 없이 열려 있고, 디버그 정보가 기본으로 나감 | OpenAI 요금 남용, 프롬프트 유출, 남의 대화와 섞임 | 세션 필수, 단말별 분당 호출 제한, 디버그 기본 끔 | [`b9f937a`](https://github.com/kboram28/maeuli-kiosk/commit/b9f937a) |
| 수량·인원에 상한이 없음 | 아주 큰 값으로 서버 오류·이상한 주문 | 서버에서 수량 99, 인원 50 상한 | [`cf7a47e`](https://github.com/kboram28/maeuli-kiosk/commit/cf7a47e) |
| 음성 합성 API 에 인증이 없음 | 누구나 음성 서버 자원을 씀 | 단말 키 필수, 단말별 호출 제한 | [`254957e`](https://github.com/kboram28/maeuli-kiosk/commit/254957e) |
| 단말 키 하나가 프론트 빌드에 들어 있음 | 사이트를 연 누구나 키오스크인 척 가능 | 단말마다 키 발급·폐기, 설치 때 한 번 입력 | [`f08b049`](https://github.com/kboram28/maeuli-kiosk/commit/f08b049) |

- 고친 항목마다 **공격을 재현하는 테스트**를 먼저 붙였습니다 (예: 서명 없는 얼굴값, 위조 서명, 재사용, 등록용 서명으로 로그인).
- 전체 테스트: 백엔드 869개, 프론트엔드 1,088개 통과.
- 각 커밋 메시지에 "문제 → 수정 → 테스트"를 적어 두었습니다.

---

# 개발 문서 (팀 프로젝트 당시)
> 아래는 팀 프로젝트 때 쓰던 문서입니다. 시연 서버(`maeuli.kr`)는 프로젝트가 끝나 내려갔습니다. 로컬 실행 방법은 그대로 쓸 수 있습니다.

## 서버 링크 (네이버클라우드, 팀 공용 개발 서버)
도메인(`maeuli.kr`) 연결 뒤로 HTTPS 전용이다 — IP(`211.233.192.254`)로 직접 접속하면 인증서가 없어 연결이 끊긴다.
반드시 아래 도메인 주소를 쓴다.
| 용도 | 주소 |
|---|---|
| 키오스크 화면 (시연용, 빔/모니터로 F11 전체화면) | https://maeuli.kr/?screen=A-01 |
| 시연 조종 창 (STT 없는 동안 대사 입력용, 같은 크롬에서 열기) | https://maeuli.kr/operator |
| API 문서 (Swagger) | https://maeuli.kr/api/docs |
| 헬스 체크 | https://maeuli.kr/api/health |

## 로컬 실행 (처음부터)
1. Docker Desktop 실행
2. `.env.example` 을 복사해서 `.env` 로 만든다 (Windows: 복사 후 이름 변경). **`.env` 는 커밋하지 않는다.**
3. `.env` 수정
   - `POSTGRES_PASSWORD` 와 `DATABASE_URL` 속 비밀번호를 같은 값으로
   - `OPENAI_API_KEY` 에 본인 키 입력 (AI 대화에 필요. 키를 코드나 `.env.example` 에 적어 커밋하지 않는다)
   - `USE_MOCK=false` (모델이 실제 백엔드 API 를 호출), `BACKEND_BASE_URL=http://localhost:8000/api`
4. `docker compose up --build -d`
5. DB 만들기: `docker compose exec api alembic upgrade head`
6. 시드 데이터를 **이 순서대로** 넣는다 (`seed` 가 회원·마을·단말을 먼저 만들고, 나머지는 그 위에 얹는다)
   ```
   docker compose exec api python -m scripts.seed          # 마을, 단말, 주민(가상), 관리자 1명, 설정값
   docker compose exec api python -m scripts.seed_notices  # 공지 200건 (모델의 Mock 공지 JSON 을 DB 로)
   docker compose exec api python -m scripts.seed_market   # 상품 20개, 방문 일정 3개 (날짜는 오늘 기준으로 이동)
   docker compose exec api python -m scripts.seed_pumasi   # 품앗이 모집 5건 (날짜는 오늘 기준으로 이동)
   docker compose exec api python -m scripts.import_welfare_yeongam  # 복지 정보 (영암군 실제 복지 혜택)
   docker compose exec api python -m scripts.seed_admin --dev-passwords   # 관리자 계정 (역할별 1개 + 제작자 dev). 로컬·테스트 전용
   ```
   - `--dev-passwords` 는 저장소에 공개된 시험 비밀번호(`admin1234`, `dev1234` 등)를 쓴다. 테스트(`tests/`)가 이 값을 쓰므로 로컬에서는 붙인다.
   - **실서버에서는 `--dev-passwords` 없이** 실행한다. 계정마다 무작위 비밀번호가 만들어지고 화면에 한 번만 나오니 바로 적어 둔다.
     비밀번호를 바꿀 때: `docker compose exec api python -m scripts.set_admin_password dev`
   - 관리자 로그인은 같은 아이디로 15분 안에 5번 틀리면 15분 동안 잠긴다(`ADMIN_LOGIN_LOCKED`).
   - `seed` 를 다시 실행하면 앞선 데이터가 지워지므로, 다시 실행했다면 나머지 시드도 이어서 다시 실행한다.
   - 시연 날짜가 지나면 `seed_pumasi`, `seed_market` 을 다시 실행해 날짜를 오늘 기준으로 맞춘다.
   - 이미 떠 있던 환경에서 pull 만 받은 경우에도, 새 컬럼 반영(`alembic upgrade head`) 뒤
     `scripts.import_welfare_yeongam` 을 한 번 실행해야 실제 복지 혜택 데이터가 들어간다 — 커밋된
     스냅샷(`scripts/data/yeongam_benefits.structured.json`)을 읽어 바로 넣으므로 API 키나 재수집은
     필요 없다.
7. 확인: http://localhost:8000/api/health , API 문서: http://localhost:8000/api/docs

## 명세서 ↔ API 대조 점검
명세서를 고치거나 API 를 추가한 뒤에 돌려서, 명세에는 있는데 아직 없는 API(MVP 우선순위 A/B 순서), 방식이 다른 API,
서버에만 있는 API 를 찾는다. 경로·방식·우선순위만 비교하고 응답 필드는 사람이 확인한다.
```
# 명세서 파일(.docx/.md)을 프로젝트 폴더에 복사한 뒤
docker compose exec api python -m scripts.check_spec 명세서.docx
docker compose exec api python -m scripts.check_spec 명세서.docx --md report.md   # 보고서 저장
docker compose exec api python -m scripts.check_spec 명세서.docx --strict          # MVP A 미구현이면 종료 코드 1
```

### 시연 시나리오 스모크 테스트
공지·품앗이(지원·취소·모집 등록·취소)·장터(장바구니·주문)와 회원/비회원 구분을 실제 API 로 한 번씩 호출해 본다.
병합 뒤나 시연 전에 돌리고, 만든 자료는 마지막에 되돌리므로 여러 번 돌려도 된다. 하나라도 실패하면 종료 코드 1.
```
docker compose exec api python -m scripts.smoke_test
```

## 브랜치 규칙
- 모든 작업의 기준은 `develop`(버전2 작업은 `develop_v2`, 아래 참고). **작업을 다시 시작할 때마다** 가장 먼저
  통합 브랜치를 받는다 (`git fetch && git merge origin/develop` 또는 `origin/develop_v2`) — 며칠 쉬었다 오면 꼭 먼저 받는다.
- `app/ai` 는 모델 담당, `app/api` `app/core` `app/models` `alembic` `scripts` 는 백엔드 담당, `frontend/` 는 프론트 담당.
  **다른 담당자 영역의 파일은 직접 고치지 않는다.** 그 영역에서 뭔가 바뀌어야 할 것 같으면, 코드로 고치지 말고
  "이런 동작이 필요하다"를 설명해서 그 담당자(또는 백엔드)에게 요청한다. 특히 API의 동작 규칙(마감·권한 등)을
  바꾸는 결정은 백엔드/팀 논의 없이 코드로 먼저 바꾸지 않는다.
  정말 같은 파일을 건드려야만 하는 상황이면 `# [백엔드 수정]`처럼 눈에 띄는 주석으로 표시한다.
- DB 스키마 변경(`alembic`)은 백엔드에서만 만든다 (마이그레이션 순서를 하나로 유지).
- 음성·대화 경로의 초안 API(`PUT /api/sessions/{id}/drafts/...`)는 모델이 slots 만 넘기면 백엔드가 검사·확인 문구를 만든다.
  확정은 `POST /api/help-requests`, `POST /api/market/requests` 에 `draft_id` + `confirmed:true`.
- 새로 추가한 API 는 명세서 v15 (`app/ai/api_specification/`) 와 다르지 않은지 확인한다.

### 푸시·병합·풀 타이밍
- **푸시**: 기능 하나(또는 버그 수정 하나)가 끝나면 그 단위로 바로 푸시한다. 며칠치를 모아서 한 번에 올리지 않는다 —
  쌓아둘수록 백엔드가 확인·병합할 때 충돌·회귀를 찾기 어려워진다.
- **병합**: 푸시한다고 바로 `develop`에 반영되는 게 아니다. 백엔드가 라이브 테스트를 거쳐 병합하고, 끝나면 알려준다.
  급하게 필요한 변경이면 미리 말해서 먼저 봐달라고 요청한다.
- **풀**: 병합됐다는 연락을 받으면, 하던 작업 브랜치에 `develop`(`develop_v2`)을 받아서 미리 충돌을 없앤다.
  연락받기 전까지는 그 변경이 아직 반영 안 된 것으로 보고 작업한다.
- **서버를 며칠 쉬었다 다시 쓸 때**: 테스트/시연 데이터(방문 일정·품앗이 모집 날짜 등)는 날짜가 지나 있을 수 있다.
  아래로 다시 채운다:
  ```
  docker compose exec api python scripts/seed_market.py
  docker compose exec api python scripts/seed_pumasi.py
  ```

### 병합·배포 절차
- 각자 기능 브랜치(`feature/model`, `feature/frontend_2`, `feature/backend` 등. 버전2는 `_ver2` 접미사)에 푸시한다.
  `develop`/`develop_v2`에 직접 푸시하지 않는다.
- 병합은 백엔드가 진행한다: 올라온 변경을 실제 API로 라이브 테스트(세션 발급 → 본인 확인 → 실제 대화·주문 흐름) → 문제 없으면 `git merge --no-ff`로 병합.
  라이브 테스트에서 문제(특히 회귀, 또는 담당 영역을 벗어난 수정)가 발견되면 병합을 보류하고, 원인·수정 방향을 정리해서 해당 담당자에게 돌려준다.
- 병합 전후로 항상 통과시킨다 (순서: 로컬 → 클라우드):
  ```
  docker compose exec api python -m pytest
  python scripts/smoke_test.py                              # 로컬
  python scripts/smoke_test.py --base https://maeuli.kr/api        # 클라우드
  ```
- 배포(백엔드 변경 시): 클라우드 서버에서 `git pull origin develop_v2` → `docker compose up -d --build api` → 위 smoke_test 재확인.
- 배포(프론트 변경 시): 위 배포에 더해 `bash scripts/build_frontend.sh` → `docker compose up -d --force-recreate caddy`.
- 같은 파일을 서로 건드려서 병합 충돌이 나면, 한쪽을 버리지 않고 두 변경의 의미를 모두 살려서 합친다.
- **(2026-10-19부터) 운영 중인 시연 서버(`maeuli.kr`, 211.233.192.254)는 `develop_v2` 상태다.** MVP 시연이 끝나고
  버전2로 전환했다 — `develop`(MVP)은 이제 그 서버에 떠 있지 않다.

### 버전2(MVP 이후) 브랜치 전략
- MVP 시연(2026-10-01) 상태는 태그 `v1.0-mvp`로 남겨뒀다. 되돌아갈 필요가 있으면 이 태그를 기준으로 삼는다.
- `develop`은 MVP 라인 코드로 계속 유지하지만, 2026-10-19부터 운영 서버는 `develop_v2`를 바라본다(위 참고).
  버전2 작업은 **별도 통합 브랜치 `develop_v2`**에서 진행한다.
- 새 기능 브랜치는 `_ver2` 접미사로 구분해서 `develop_v2`에 병합한다: `feature/model_ver2`, `feature/frontend_ver2`, `feature/backend_ver2`.
  (기존 `feature/model`, `feature/frontend_2` 등 MVP용 브랜치는 더 이상 운영 서버에 반영되지 않는다 — 새 작업은 `_ver2` 브랜치로)
- 병합·배포 절차는 위 "병합·배포 절차"와 동일하게 적용한다.

## API 규칙 (명세서 v15)
- 모든 경로는 `/api/...` 로 시작한다.
- 키오스크 API 는 `X-Kiosk-Key` (단말 키) 와 `Authorization: Bearer {세션 토큰}` 을 함께 보낸다.
  세션은 마지막 호출 + 10분 뒤 만료되고, 세션을 만든 단말이 아닌 곳에서 쓰면 `SESSION_INVALID` 이다.
- 비회원(본인 확인 전)은 공지, 품앗이 목록, 장터 상품·방문 일정을 볼 수 있다. 지원, 모집 등록, 장바구니, 주문은 회원만 (`IDENTITY_NOT_VERIFIED`).
- 오류 응답: `error_code` / `message` / `next_action` / `user_sentences` (어르신께 읽어 줄 문장)
- 성공 응답은 감싸지 않는다. 시각은 UTC 로 저장하고 응답은 ISO 8601.

## 복지 정보 자동 갱신 (영암군)
`scripts/collect_yeongam_benefits.py`(데이터 담당)가 복지로·정부24 공식 API에서 받아오고,
`scripts/structure_welfare_eligibility.py`(데이터 담당)가 지원대상·선정기준 원문에서 연령·거주·
가구·소득·주거·농업·별도보호대상·타지원제외 8개 조건을 구조화해 덧붙인다(`scripts/README_eligibility.md`
참고 — null은 "조건 없음"이 아니라 "원문에 없거나 확정 못함"). `scripts/import_welfare_yeongam.py`가
그 결과를 `welfare_program`에 들여온다(`source`+`external_id`로 같은 사업 식별, 다시 돌려도 같은
결과이며 구조화 파일이 있으면 우선 씀). 수동 1회 실행:
```
docker compose exec api python scripts/collect_yeongam_benefits.py --source both
docker compose exec api python scripts/structure_welfare_eligibility.py
docker compose exec api python -m scripts.import_welfare_yeongam
```
배포 서버에서 매일 자동으로 돌리려면 `scripts/refresh_welfare_yeongam.sh`를 호스트 crontab에 등록한다
(`.env`에 `DATA_GO_KR_SERVICE_KEY` 필요 — 자세한 건 `scripts/README_welfare_api.md`):
```
0 4 * * * /절대경로/M-AI/scripts/refresh_welfare_yeongam.sh >> /var/log/welfare_refresh.log 2>&1
```
수집이 실패하면(인증 오류 등) 기존 DB 자료를 그대로 두고 멈춘다 — 빈 자료로 덮어쓰지 않는다.

## 이동장터 방문 일정 자동 갱신 (개발용 가상 자료)
`scripts/seed_market.py`는 돌릴 때마다 가장 이른 방문을 "내일"로 옮기는 방식이라, 시연·개발 날짜가
지나면 방문 일정이 다 지난 일로 남아 주문이 막힌다(`VISIT_NOT_OPEN`). 이동장터가 2주에 한 번
온다고 가정하고, 그 주기로 자동 갱신한다. 수동 1회 실행:
```
docker compose exec api python -m scripts.seed_market
```
배포 서버에서 2주마다 자동으로 돌리려면 `scripts/refresh_market_visits.sh`를 호스트 crontab에
등록한다(매달 1일·15일, 2주 간격과 비슷하게):
```
0 4 1,15 * * /절대경로/M-AI/scripts/refresh_market_visits.sh >> /var/log/market_refresh.log 2>&1
```
상품·방문 일정을 지우고 다시 넣는 방식이지만 `product_id`·`visit_id`가 그대로라 그 사이 들어온
실제 장바구니·주문에는 영향 없다.

## 로그성 데이터 보관기간 (261020)
`audit_log`(행동 기록)·`identity_attempt`(본인확인 시도)·`stt_transcript`(음성 인식 결과)·
`notice_event`(공지 재생 기록)는 1년(팀 결정, 명세서 member_feedback의 retention_until 기준과
동일)이 지나면 지운다. 회원 본체·신청 내역(품앗이·장터 등)은 대상이 아니다(탈퇴는
`POST /api/sessions/{id}/identity/withdrawal`로 별도 처리). 수동 1회 실행(지우기 전 개수만
보려면 `--dry-run` 추가):
```
docker compose exec api python -m scripts.purge_old_logs
```
배포 서버에서 매달 자동으로 돌리려면 `scripts/purge_old_logs.sh`를 호스트 crontab에 등록한다:
```
0 5 1 * * /절대경로/M-AI/scripts/purge_old_logs.sh >> /var/log/purge_logs.log 2>&1
```

## 테스트 계정 (개발용 가상 자료)
- 주민 (생년월일 / 번호): 박순자 1951-07-04 / 5182 · 이만석 1945-11-28 / 6039 · 김영수 1948-03-12 / 3947 · 김영수 1953-02-09 / 8261
- 단말 키: `dev-kiosk-key` (로컬·테스트 DB 전용. 운영 빌드에는 키가 없고, 키오스크마다 아래「키오스크 단말 키」대로 발급해 넣는다)
- 관리자: `admin / admin1234` (지자체) · `head / head1234` (이장님) · `mart / mart1234` (마트)

## 키오스크 단말 키 (보안 점검 3, 261222)
단말 키는 프론트 빌드에 넣지 않는다 (예전 `dev-kiosk-key` 는 누구나 화면 코드에서 꺼낼 수 있었다). 단말마다 키를 발급하고, 설치할 때 한 번 입력한다.
```
docker compose exec api python -m scripts.device_keys list                           # 단말 목록
docker compose exec api python -m scripts.device_keys issue --location "마을회관 1층"  # 새 키 (한 번만 보임)
docker compose exec api python -m scripts.device_keys revoke <device_id>             # 잃어버린 단말 막기
docker compose exec api python -m scripts.device_keys revoke-dev                     # 운영 서버: 공개된 dev-kiosk-key 막기
```
- 설치: 키오스크 브라우저에서 `https://maeuli.kr/?setup` 을 열고 발급한 키를 입력한다. 서버가 확인한 키만 이 브라우저(localStorage)에 저장된다.
- 저장된 키가 없으면 키오스크 첫 화면 대신 설치 화면이 뜬다. 키를 바꿀 때도 `?setup` 을 연다.
- 로컬 개발(`npm run dev`)·vitest 는 저장된 키가 없으면 `dev-kiosk-key` 를 쓴다. 시험 서버 빌드(`build_frontend_test.sh` 등)는 지금처럼 `VITE_KIOSK_KEY` 를 넣는다.

### 자동 테스트 (pytest)
떠 있는 서버와 DB 를 실제로 쓰는 통합 테스트. 컨테이너 안에서 실행한다. 테스트가 만든 자료는 스스로 되돌린다.
```
docker compose exec api python -m pytest
docker compose exec api python -m pytest tests/test_completion.py    # 파일 하나만
```

### 결과 보고 시연 (10/1)
`seed_pumasi` 가 시연 모집 1건(HR-DEMO01: 김영수가 올림, 작업일 9/30, 지원자 박순자·이만석)을 함께 넣는다.
리허설 뒤 결과 보고 전 상태로 되돌리려면(여러 번 돌려도 같은 결과):
```
docker compose exec api python -m scripts.reset_demo_completion
```
작업일 전에는 결과 보고가 거절된다(명세). 시연 서버에서만 열려면:
```
docker compose exec api python -m scripts.set_config help.allow_completion_before_work_date true
docker compose exec api python -m scripts.set_config help.allow_completion_before_work_date false   # 운영 기본값
docker compose exec api python -m scripts.set_config                                                # 설정값 보기
```
