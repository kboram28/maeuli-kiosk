# M-AI 마을이 API 명세서 — v15.4 추가·변경안

내 신청 현황 통합 조회 · 복지 정보 관심 등록 | 설계안 v15.4 (초안)

농촌 고령자를 위한 음성 기반 생활서비스 연결 에이전트

| **문서 정보** |  |
| --- | --- |
| **버전** | v15.4 초안 — v15.3(2026-09-28)에 덧붙이는 추가·변경안 |
| **작성일** | 2026-10-19 |
| **작성** | 백엔드 파트 |
| **근거** | 팀 결정(2026-10-13) — 「내 신청 현황 한눈에 보기」·「복지 정보 관심 등록」 추가 · PRD v6.6 MA-FR-404 · 데이터 사전 v15.3 |
| **상태** | 설계안 — 8장 「확인 필요 항목」이 정해지면 본문(명세서 v15.4)에 합칩니다 |
| **범위** | 변경 1개(API-STS-01) · 신규 3개(API-INF-07·08·09) · 상태 코드 2종 추가(3.11·3.12) · Table 1개 추가(welfare_interest) · 설정값 키 1개 추가. 새 오류 코드 없음 |
| **전체 API 수** | 86개 → 89개 (MVP-17이 API-INF-07로 정식 등록되어 본문 API가 됨) |
| **범위 밖** | 농기계 신청 현황 — 농기계(MA-FR-208 · MA-SC-11)는 v15 결정으로 MVP 이후이며 API·Table이 없으므로 이번 통합 조회에 넣지 않습니다(1.5 #42) |

**목차**

0. 적용 방침과 원안 대비 수정 내역
1. 4장 API 목록 — 바뀌는 행
2. 3장 상태 코드 — 추가
3. 1장 공통 규칙 — 추가·변경
4. 2장 오류 코드 — 추가·변경
5. 5장 API 명세
   - 5.5 INF — API-INF-07 · API-INF-08 · API-INF-09
   - 5.7 STS — API-STS-01 (변경)
6. 데이터 사전 · 논리 데이터 모델 — 추가
7. 8장 화면 목록 · 9장 Table·CRUD — 바뀌는 행
8. 확인 필요 항목
9. v15.4 변경 목록

---

# 0. 적용 방침과 원안 대비 수정 내역

## 0.1 적용 방침

| **#** | **방침** | **이유** |
| --- | --- | --- |
| 1 | 「내 신청 현황」은 새 API(API-MBR-13)를 만들지 않고 **API-STS-01을 확장(변경)**합니다 | v15.3에 같은 기능(GET /api/me/service-status · MA-SC-02 · 주민 verified · MA-FR-404)이 이미 있습니다. 같은 기능의 API를 둘 두면 프론트·모델이 어느 쪽을 부를지 갈라지고, 상태 판정 로직도 두 벌이 됩니다. MBR 도메인은 회원 정보(등록·수정·잠금) 전용입니다 |
| 2 | 복지 관심 등록·취소는 **INF 도메인 번호를 이어 붙입니다**(API-INF-08·09) | 복지는 5.5 INF(API-INF-01~06)가 이미 맡고 있습니다. 새 접두어(WLF)를 만들면 1.2 「API ID 읽는 법」과 도메인 표가 갈라집니다 |
| 3 | MVP-17(복지 정보 목록·내용)을 **API-INF-07로 정식 등록**합니다 | MVP-17만 본문 API ID 없이 남아 있었습니다. 관심 등록 버튼 상태(my_interest)를 이 API 응답에 넣어야 하므로 이번에 같이 정리합니다 |
| 4 | 농기계는 넣지 않습니다 | API·Table이 없고 MVP 이후로 정해져 있습니다(1.5 #42). 편성되면 service_type에 equipment를 추가합니다(8장 #6) |
| 5 | 필드 이름은 데이터 사전 이름을 그대로 쓰고, 통합 조회에서만 쓰는 공통 이름은 1.7 예외표에 올립니다 | 1장 「필드 이름」 규칙 |

## 0.2 원안(2026-10-13 초안) 대비 수정 내역

| **#** | **원안** | **수정** | **사유** |
| --- | --- | --- | --- |
| 1 | API-MBR-13 GET /api/me/applications (신규) | API-STS-01 GET /api/me/service-status **확장** | 0.1 #1 |
| 2 | API-WLF-01 · API-WLF-02 (가칭) | API-INF-08 · API-INF-09 | 0.1 #2 |
| 3 | 「복지는 별도 API-ID 체계 없음」 | INF 도메인 있음. MVP-17은 API-INF-07로 정식 등록 | 사실 정정 |
| 4 | 화면 「MA-SC-09(내 정보)」 | MA-SC-02 대화·공지 (키오스크 · 내 신청 현황) | MA-SC-09는 마트 대시보드(마트 담당자 관리자 화면)입니다 |
| 5 | 화면 「복지 정보 상세」 | MA-SC-02(복지 정보) | 화면 ID는 MA-SC-01~11과 하위 상태만 씁니다(8장) |
| 6 | 근거 「팀 결정(2026-10-13)」만 | MA-FR-404 + 팀 결정(2026-10-13) | 다른 API처럼 PRD FR 번호를 함께 적습니다 |
| 7 | pumasi[] · market[] · equipment[] · welfare[] 네 배열 | items[] 한 목록 + service_type + counts[] | 키오스크 목록 공통 규칙(limit 4 + cursor) 적용. 카테고리 추가 때 응답 구조가 바뀌지 않음 |
| 8 | category: pumasi | service_type: help_application · help_request · market · welfare · info_change · feedback | 명세서 전체가 help_* 이름을 씁니다. 기존 STS-01 값과 통일 |
| 9 | equipment[] (농기계) | 삭제 | 0.1 #4 |
| 10 | 품앗이는 「지원」만 | 지원(help_application) + 내가 올린 모집(help_request) | 기존 STS-01 범위 유지. MVP-19(내가 올린 모집)도 「내 기록」에 들어가는 신청입니다 |
| 11 | 정보 수정 요청·후기·건의 없음 | 포함(info_change · feedback) | 기존 STS-01 범위 유지. 5.4.1 「주민 확인」 안내가 STS-01을 가리킵니다 |
| 12 | market[] 한 줄에 status 하나 | 요청(market_request) 단위 한 줄 + **요약 상태(3.12, 계산값)** + item_status_counts[] | MARKET_REQUEST에는 상태 값이 없고 상태는 품목 줄(3.5)에만 있습니다 |
| 13 | item_id | target_id (+ related_id) | item_id는 MARKET_REQUEST_ITEM 기본키 이름과 겹칩니다. 기존 STS-01도 target_id를 씁니다 |
| 14 | category_label · reference_date · created_at | service_label · reference_date · occurred_at — 1.7 예외표에 등록 | 데이터 사전에 없는 이름. 원래 필드(applied_at · requested_at · created_at)가 종류마다 달라 공통 이름이 필요합니다 |
| 15 | title | summary (기존 STS-01 이름 유지) | 기존 응답과 호환 |
| 16 | welfare의 reference_date 정의 없음 | application_end(신청 마감, 없으면 null) | 정의 누락 |
| 17 | total_count (뜻 불분명) | counts[{service_type, service_label, active_count}] | 탭·안내 문장에 쓰는 값을 종류별로 명확히 |
| 18 | sentences[] 없음 | sentences[] 추가 | 키오스크 개인 조회 API는 TTS 문장을 함께 줍니다(STS-01 · MBR-10) |
| 19 | 신청 내역이 없을 때 처리 없음 | 200 + result: not_found | 2.5 「오류로 보내지 않는 경우」 |
| 20 | 정렬·조회 범위 없음 | 진행 중 먼저, 끝난 건은 최근 30일(설정값) | 정의 누락 |
| 21 | 복지 상태 INTERESTED만 | INTERESTED · APPLICATION_CLOSED (3.11) | 신청 기간이 끝난 관심 사업 구분 |
| 22 | DELETE는 「이 API만의 오류 없음」 | 사업 자체가 없으면 RESOURCE_NOT_FOUND(404). 등록 안 돼 있던 것만 200 | POST와 오류 처리 일관성 |
| 23 | 관심 등록 저장소 없음 | welfare_interest Table 추가(6장). 취소는 cancelled_at으로 표시(행 삭제 안 함) | 데이터 사전 49종에 없음. 9장 「취소는 지우지 않고 상태로 남긴다」 규칙 |
| 24 | 마을 범위 검사 없음 | 우리 마을 대상(PROGRAM_TARGET_AREA)이 아닌 사업은 404 | 목록에 안 보이는 사업에 등록되는 일 방지 |
| 25 | HTTP 상태 없음 | 처음·반복 모두 200 | 같은 요청을 여러 번 보내도 결과가 같게(MKT-20과 같은 방식) |

---

# 1. 4장 API 목록 — 바뀌는 행

**INF · 맞춤 복지·마을정보** (3행 추가)

| **API ID** | **기능명** | **Method** | **Endpoint** | **화면 (누가 보는 화면인가)** | **근거** | **Table · CRUD** |
| --- | --- | --- | --- | --- | --- | --- |
| **API-INF-07** | 복지 정보 목록·내용 (= MVP-17, 신규 등록) | **GET** | /api/welfare-programs · /api/welfare-programs/{programId} | MA-SC-02(복지 정보) 대화·공지 (키오스크) | MA-FR-004, 027 · 1.5 #26 | welfare_program R · program_target_area R · village R · welfare_interest R(verified일 때 본인 것만) |
| **API-INF-08** | 복지 정보 관심 등록 (신규) | **POST** | /api/welfare-programs/{programId}/interest | MA-SC-02(복지 정보) 대화·공지 (키오스크) | MA-FR-404, 팀 결정 2026-10-13 | welfare_program R · program_target_area R · welfare_interest C/U · audit_log C |
| **API-INF-09** | 복지 정보 관심 등록 취소 (신규) | **DELETE** | /api/welfare-programs/{programId}/interest | MA-SC-02(복지 정보) · MA-SC-02(내 신청 현황) (키오스크) | MA-FR-404, 팀 결정 2026-10-13 | welfare_program R · welfare_interest U · audit_log C |

**STS · 서비스 진행 상태** (1행 변경)

| **API ID** | **기능명** | **Method** | **Endpoint** | **화면 (누가 보는 화면인가)** | **근거** | **Table · CRUD** |
| --- | --- | --- | --- | --- | --- | --- |
| **API-STS-01** | 내 신청 현황 (변경 · v15.4 확장) | **GET** | /api/me/service-status | MA-SC-02 대화·공지 (키오스크 · 내 신청 현황) | MA-FR-404, 팀 결정 2026-10-13 | help_application R · help_request R · market_request R · market_request_item R · market_visit R · market_product R(품목 이름) · welfare_interest R · welfare_program R · info_change_request R · member_feedback R |

**MVP 목록(1부 M4) 표기 변경** — 행은 그대로 두고 기능 칸만 바꿉니다.

| **API ID** | **기능** | **Method · Endpoint** | **누가** | **우선** |
| --- | --- | --- | --- | --- |
| **MVP-17** | 복지 정보 목록·내용 = API-INF-07 | GET /api/welfare-programs · /{programId} | 누구나 | B |

---

# 2. 3장 상태 코드 — 추가

## 3.11 복지 관심 (welfare_interest) 신규

관심 등록은 **신청이 아니라 「나중에 보기」 북마크**입니다. 복지 신청은 주민이 담당 기관에 직접 하므로 시스템은 신청 여부·결과를 추적하지 않습니다. 화면·음성에서 「신청됐어요」처럼 말하지 않습니다.

| **code** | **label (키오스크 표시)** | **들어오는 조건** |
| --- | --- | --- |
| **INTERESTED** | 관심 등록 | 관심 등록(API-INF-08) 뒤, 신청 마감일이 없거나 오늘이 신청 마감일 이하 |
| **APPLICATION_CLOSED** | 신청 기간 끝남 | 관심 등록된 사업의 application_end가 오늘보다 이전 (계산값 — 저장하지 않음) |

취소한 관심(API-INF-09)은 상태 코드를 두지 않고 목록에서 빠집니다. 저장은 welfare_interest.cancelled_at으로 남깁니다.

## 3.12 공동구매 요청 요약 (market_request summary) 신규 · 계산값

공동구매 요청(market_request)에는 상태 값이 없고 품목 줄(3.5)마다 상태가 있습니다. 내 신청 현황(API-STS-01)에서 요청 한 건을 한 줄로 보여줄 때만 아래 요약 상태를 **계산해서** 줍니다. 저장하지 않으며, 품목별 상태는 item_status_counts[]와 API-MKT-05로 봅니다.

| **code** | **label (키오스크 표시)** | **계산 규칙 (위에서부터 먼저 맞는 것)** |
| --- | --- | --- |
| **IN_PROGRESS** | 진행 중 | 품목 중 하나라도 REQUESTED · SENT · READY |
| **ALL_CANCELLED** | 모두 취소 | 모든 품목이 CANCELLED 또는 OUT_OF_STOCK |
| **ENDED** | 처리 끝남 | 그 밖의 경우 — 모든 품목이 끝난 상태(RECEIVED · NOT_RECEIVED · CANCELLED · OUT_OF_STOCK)이고 하나 이상 RECEIVED 또는 NOT_RECEIVED |

---

# 3. 1장 공통 규칙 — 추가·변경

## 1.7 필드 이름 — 예외표에 추가할 행

| **API에서 쓰는 이름** | **데이터 사전 속성** | **이유** |
| --- | --- | --- |
| service_type · service_label | 없음 (API-STS-01 분류 코드) | 여러 엔터티를 한 목록으로 보여주기 위한 분류. MEMBER_FEEDBACK.service_type(품앗이·공동구매)과 이름은 같지만 다른 값입니다 — 후기·건의의 원래 분류는 STS-01 응답에 넣지 않습니다 |
| target_id | application_id · help_request_id · market_request_id · program_id · info_change_request_id · feedback_id | 종류별 기본키를 하나의 이름으로. 값은 각 도메인 API가 쓰는 id 그대로입니다 |
| related_id | HELP_APPLICATION.help_request_id · MARKET_REQUEST.visit_id | 상세 API를 부를 때 필요한 상위 식별자 |
| reference_date | HELP_REQUEST.work_date · MARKET_VISIT.visit_date · WELFARE_PROGRAM.application_end | 「언제 일인지」를 나타내는 날짜를 한 이름으로 |
| occurred_at | HELP_APPLICATION.applied_at · HELP_REQUEST.created_at · MARKET_REQUEST.requested_at · WELFARE_INTEREST.interested_at · INFO_CHANGE_REQUEST.created_at · MEMBER_FEEDBACK.created_at | 「언제 신청·등록했는지」를 한 이름으로 |
| summary | 없음 (서버가 만든 표시 문장) | 목록 한 줄에 보여줄 짧은 문장(25자 이내) |
| item_status_counts | 없음 (계산 값) | 공동구매 요청의 품목 상태별 개수 |
| interested · my_interest | 없음 (WELFARE_INTEREST 행 존재 여부로 계산) | 관심 등록 여부 |

## 1장 「목록 조회」 보충

API-STS-01의 limit 기본값은 kiosk.list_limit(4)를 따르고 최댓값은 20입니다. 끝난 신청의 조회 기간은 새 설정값 status.recent_days(기본 30일)를 씁니다(6.4).

---

# 4. 2장 오류 코드 — 추가·변경

새 오류 코드는 없습니다. 아래 API에서 쓰는 코드는 모두 2.3 오류 코드표에 있습니다.

| **API** | **쓰는 오류 코드** |
| --- | --- |
| API-STS-01 | VALIDATION_FAILED · OWNER_MISMATCH + 공통(SESSION_INVALID · IDENTITY_NOT_VERIFIED · INTERNAL_ERROR) |
| API-INF-07 | VALIDATION_FAILED · RESOURCE_NOT_FOUND + 공통(SESSION_INVALID · INTERNAL_ERROR) |
| API-INF-08 | RESOURCE_NOT_FOUND + 공통(SESSION_INVALID · IDENTITY_NOT_VERIFIED · INTERNAL_ERROR) |
| API-INF-09 | RESOURCE_NOT_FOUND + 공통(SESSION_INVALID · IDENTITY_NOT_VERIFIED · INTERNAL_ERROR) |

## 2.5 오류로 보내지 않는 경우 — 바꾸거나 추가할 행

| **API** | **상황** | **HTTP** | **응답으로 알려주는 방법** |
| --- | --- | --- | --- |
| **API-STS-01** (변경) | 조회 범위 안에 신청이 없음 · target_id가 본인 기록에서 안 보임 | 200 | result = not_found, items = [], 안내 sentences |
| **API-STS-01** (변경) | service_type 없이 target_id만 왔고 같은 id가 본인 기록 두 종류 이상에서 발견됨 | 200 | result = clarify, items에 후보 종류를 담아 되묻기 |
| **API-INF-08** (추가) | 이미 관심 등록된 사업에 다시 등록 | 200 | 처음 등록 결과(interested_at)를 그대로 반환 |
| **API-INF-09** (추가) | 관심 등록이 안 돼 있거나 이미 취소된 사업을 취소 | 200 | interested = false 반환 |

---

# 5. 5장 API 명세

## 5.5 INF · 맞춤 복지·마을정보 — 추가분

5.5 머리 표에 아래 3행을 추가합니다.

| **API ID** | **기능명** | **Method** | **호출 주체** | **화면 (누가 보는 화면인가)** |
| --- | --- | --- | --- | --- |
| **API-INF-07** | 복지 정보 목록·내용 (= MVP-17) | **GET** | 키오스크(공개) · verified면 관심 여부 포함 | MA-SC-02(복지 정보) 대화·공지 (키오스크) |
| **API-INF-08** | 복지 정보 관심 등록 | **POST** | 주민(verified) | MA-SC-02(복지 정보) 대화·공지 (키오스크) |
| **API-INF-09** | 복지 정보 관심 등록 취소 | **DELETE** | 주민(verified) | MA-SC-02(복지 정보) · MA-SC-02(내 신청 현황) (키오스크) |

**사업 노출 범위 (INF-07·08·09 공통 규칙)**

세션의 마을(단말 키로 정한 village_id)을 기준으로, PROGRAM_TARGET_AREA에 아래 중 하나가 있는 사업만 「우리 마을 사업」으로 봅니다.

| **target_type** | **target_code가 맞는 조건** |
| --- | --- |
| village | 세션의 village_id |
| region | 세션 마을의 VILLAGE.sigungu_code 또는 VILLAGE.eupmyeon_code |

대상 지역이 한 줄도 없는 사업은 어느 마을에도 보여주지 않습니다(등록 누락 방지 — 8장 #3). 우리 마을 사업이 아니면 목록에 넣지 않고, 상세·관심 등록 요청에는 RESOURCE_NOT_FOUND(404)를 줍니다. 사업이 있는지 없는지를 구분해 알려주지 않기 위해서입니다.

### API-INF-07 복지 정보 목록·내용 신규 (= MVP-17)

**GET** /api/welfare-programs · **GET** /api/welfare-programs/{programId}

| 우리 마을 대상 복지 사업의 원문 대상 조건과 신청 방법을 그대로 보여줍니다. 개인 정보와 자동으로 비교하지 않습니다(G5 · API-INF-01). 본인 확인(verified)된 세션이면 관심 등록 여부(my_interest)를 함께 줘 화면이 [관심 등록]/[관심 취소] 버튼을 그립니다. 화면 MA-SC-02(복지 정보) 대화·공지 (키오스크) 호출 주체 키오스크(공개) — verified면 관심 여부 포함 근거 MA-FR-004, 027 · 1.5 #26 |
| --- |

**요청 — 목록**

| **구분** | **내용** |
| --- | --- |
| **Query** | limit(기본 4) · cursor · include_closed(선택, 기본 false — true면 신청 마감이 지난 사업도 포함) |
| **Header** | Authorization: Bearer {세션 토큰} — 본인 확인 전(unverified)에도 호출 가능 |

**요청 — 내용**

| **구분** | **내용** |
| --- | --- |
| **Path** | programId |
| **Header** | Authorization: Bearer {세션 토큰} — 본인 확인 전(unverified)에도 호출 가능 |

**응답 — 목록**

| **반환 데이터** |
| --- |
| items[{program_id, title, target_summary, application_start, application_end, application_closed, my_interest}] |
| next_cursor |

**응답 — 내용**

| **반환 데이터** |
| --- |
| program_id, title, target_summary, how_to_apply, contact_org, contact_phone, contact_place, application_start, application_end, application_closed, as_of |
| read_sentences[] — 읽어 주기용 문장(25자 이내) |
| my_interest — verified면 true/false, unverified면 null |

**오류 응답**

| **error_code** | **HTTP** | **상황** |
| --- | --- | --- |
| **VALIDATION_FAILED** | 400 | limit 범위 밖, 잘못된 cursor |
| **RESOURCE_NOT_FOUND** | 404 | 그 programId의 사업이 없거나 우리 마을 대상이 아님 |

이 밖에 SESSION_INVALID, INTERNAL_ERROR (2.4 참고)

| **메모** 목록은 기본으로 신청 마감이 지나지 않은 사업(application_end가 없거나 오늘 이후)만 신청 마감이 가까운 순으로 줍니다(마감일 없는 사업은 뒤, 그다음 as_of 최근순). 상세는 신청 마감이 지난 사업도 줍니다 — 「내 신청 현황」에서 지난 관심 사업을 눌러 열 수 있어야 하기 때문입니다. application_closed는 저장하지 않고 계산합니다(application_end < 오늘). 대기 화면의 welfare_program_count(API-SES-06)는 이 API 목록 기본 조건(include_closed=false)과 같은 건수입니다. target_summary는 원문 대상 문구를 그대로 쓰며, 자격 정보 값은 화면·음성으로 내보내지 않는다는 1장 규칙을 따릅니다. |
| --- |

| **v15.3 대비** MVP-17 요약표에만 있던 명세를 본문 API로 올렸습니다. application_closed · my_interest · include_closed와 사업 노출 범위 규칙을 추가했고, 목록 응답에 next_cursor를 명시했습니다. 엔드포인트는 그대로입니다. |
| --- |

### API-INF-08 복지 정보 관심 등록 신규

**POST** /api/welfare-programs/{programId}/interest

| 주민이 관심 있는 복지 사업을 「나중에 보기」로 담습니다. 신청이 아니라 북마크입니다 — 실제 신청은 주민이 담당 기관에 직접 하고, 시스템은 신청 여부를 추적하지 않습니다. 담은 사업은 내 신청 현황(API-STS-01, service_type = welfare)에 나옵니다. 같은 요청을 여러 번 보내도 결과가 같습니다. 화면 MA-SC-02(복지 정보) 대화·공지 (키오스크) 호출 주체 주민(verified) 근거 MA-FR-404, 팀 결정 2026-10-13 |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Path** | programId |
| **Body** | 없음 |
| **Header** | Authorization: Bearer {세션 토큰} — 서버 세션의 본인 확인 상태가 verified여야 함 |

**응답** — HTTP 200 (처음 등록·다시 등록 모두)

| **반환 데이터** |
| --- |
| program_id, interested: true, interested_at |
| status{code, label} — INTERESTED「관심 등록」 또는 APPLICATION_CLOSED「신청 기간 끝남」 (3.11) |
| sentences[] — 예: "관심 목록에 담았어요." "내 신청 현황에서 다시 볼 수 있어요." (신청 기간이 끝난 사업이면 "신청 기간이 끝난 사업이에요."를 앞에 붙임) |

**오류 응답**

| **error_code** | **HTTP** | **상황** |
| --- | --- | --- |
| **RESOURCE_NOT_FOUND** | 404 | 그 programId의 사업이 없거나 우리 마을 대상이 아님 |

이 밖에 SESSION_INVALID, IDENTITY_NOT_VERIFIED, INTERNAL_ERROR (2.4 참고)

| **처리 규칙** ① 세션·본인 확인 → ② 사업 존재·우리 마을 대상 확인(아니면 404) → ③ welfare_interest(member_id, program_id) 행을 찾아 처리합니다. 행이 없으면 새로 만들고, 취소된 행(cancelled_at 있음)이면 cancelled_at을 비우고 interested_at을 지금으로 바꿔 되살립니다. 이미 등록된 행이면 바꾸지 않고 처음 interested_at을 그대로 돌려줍니다. 기본키(member_id + program_id)가 중복을 막으므로 연속 터치에도 한 줄만 남습니다. 실제로 행이 만들어지거나 되살아났을 때만 audit_log에 남깁니다. 신청 기간이 끝난 사업도 등록을 막지 않습니다(8장 #4). 문구에 「신청」「접수」를 쓰지 않습니다. |
| --- |

### API-INF-09 복지 정보 관심 등록 취소 신규

**DELETE** /api/welfare-programs/{programId}/interest

| API-INF-08로 담은 관심을 취소합니다. 행을 지우지 않고 cancelled_at을 채워 표시합니다(9장 「취소는 지우지 않고 상태로 남김」). 같은 요청을 여러 번 보내도 결과가 같습니다. 화면 MA-SC-02(복지 정보) · MA-SC-02(내 신청 현황) (키오스크) 호출 주체 주민(verified) 근거 MA-FR-404, 팀 결정 2026-10-13 |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Path** | programId |
| **Header** | Authorization: Bearer {세션 토큰} — 서버 세션의 본인 확인 상태가 verified여야 함 |

**응답** — HTTP 200 (취소함·원래 없음 모두)

| **반환 데이터** |
| --- |
| program_id, interested: false |
| sentences[] — 예: "관심 목록에서 뺐어요." |

**오류 응답**

| **error_code** | **HTTP** | **상황** |
| --- | --- | --- |
| **RESOURCE_NOT_FOUND** | 404 | 그 programId의 사업 자체가 없음 |

이 밖에 SESSION_INVALID, IDENTITY_NOT_VERIFIED, INTERNAL_ERROR (2.4 참고)

| **처리 규칙** 사업이 없을 때만 404입니다. 우리 마을 대상 검사는 하지 않습니다 — 담은 뒤 사업의 대상 지역이 바뀌어도 주민이 자기 관심을 뺄 수 있어야 하기 때문입니다. 활성 행이 있으면 cancelled_at을 채우고 audit_log에 남깁니다. 행이 없거나 이미 취소됐으면 아무것도 바꾸지 않고 interested: false를 돌려줍니다. 화면은 「내 신청 현황」에서 이 API를 부른 뒤 해당 줄을 목록에서 뺍니다. |
| --- |

## 5.7 STS · 서비스 진행 상태 — 변경

5.7 머리 문장을 아래로 바꿉니다.

> 본인의 품앗이(지원·내가 올린 모집)·공동구매·복지 관심·정보 수정 요청·후기·건의 진행 상태를 한곳에서 조회합니다. 조회 전용입니다 — 상세 보기·취소 같은 개별 동작은 각 도메인 API를 그대로 씁니다.

| **API ID** | **기능명** | **Method** | **호출 주체** | **화면 (누가 보는 화면인가)** |
| --- | --- | --- | --- | --- |
| **API-STS-01** | 내 신청 현황 | **GET** | 주민(verified) | MA-SC-02 대화·공지 (키오스크 · 내 신청 현황) |

### API-STS-01 내 신청 현황 변경

**GET** /api/me/service-status

| "내 거 어떻게 됐어?"에 답합니다. 품앗이 지원·내가 올린 모집·마트 주문·복지 관심·정보 수정 요청·후기·건의를 한 목록으로 모아 보여주는 조회 전용 API입니다. 상태를 바꾸지 않습니다. 상세·취소는 각 도메인 API로 합니다(아래 「종류별 값」 표의 상세 API). 화면 MA-SC-02 대화·공지 (키오스크 · 내 신청 현황) 호출 주체 주민(verified) 근거 MA-FR-404, 팀 결정 2026-10-13 |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Query** | service_type(선택): help_application │ help_request │ market │ welfare │ info_change │ feedback — 없으면 전체 · target_id(선택) · limit(기본 4, 최대 20) · cursor |
| **Header** | Authorization: Bearer {세션 토큰} — 서버 세션의 본인 확인 상태가 verified여야 함 |

**응답**

| **반환 데이터** |
| --- |
| result: found │ not_found │ clarify |
| counts[{service_type, service_label, active_count}] — 6종 모두 항상 줍니다(0건 포함). service_type 필터와 상관없이 전체 기준 |
| items[{service_type, service_label, target_id, related_id, summary, status{code,label}, reference_date, occurred_at, updated_at, item_status_counts}] — item_status_counts는 market일 때만, 그 밖에는 null |
| next_cursor |
| sentences[] — 예: "신청하신 게 세 건 있어요." "두부 외 두 개는 준비됐어요." |

**종류별 값**

| **service_type** | **service_label** | **target_id** | **related_id** | **summary** | **status** | **reference_date** | **occurred_at** | **진행 중으로 보는 상태** | **상세 API** |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| help_application | 품앗이 지원 | application_id | help_request_id | 모집의 task | 3.2 | work_date | applied_at | APPLIED | API-HLP-06 (related_id) |
| help_request | 내가 올린 모집 | help_request_id | null | task | 3.1 | work_date | created_at | RECRUITING · FULL · CLOSED | API-HLP-06 · API-HLP-15 |
| market | 마트 주문 | market_request_id | visit_id | 「첫 품목 이름 외 n개」 | 3.12 (계산) | visit_date | requested_at | IN_PROGRESS | API-MKT-05 (visit_id = related_id) |
| welfare | 복지 관심 | program_id | null | 사업 title | 3.11 | application_end (없으면 null) | interested_at | INTERESTED | API-INF-07 상세 |
| info_change | 정보 수정 요청 | info_change_request_id | null | summary_text | 3.6 | null | created_at | RECEIVED · IN_REVIEW | 없음 (이 목록이 전부) |
| feedback | 후기·건의 | feedback_id | null | summary_text | 3.3 | null | created_at | RECEIVED · IN_REVIEW | 없음 (이 목록이 전부) |

info_change는 request_type = info_change인 요청만 보여줍니다. 계정 잠금 해제·번호 재설정(account_unlock · pin_reset)은 지자체 처리용이라 주민 목록에 넣지 않습니다.

**오류 응답**

| **error_code** | **HTTP** | **상황** |
| --- | --- | --- |
| **VALIDATION_FAILED** | 400 | 정의되지 않은 service_type, limit 범위 밖, 잘못된 cursor |
| **OWNER_MISMATCH** | 403 | target_id가 다른 사람의 기록 |

이 밖에 SESSION_INVALID, IDENTITY_NOT_VERIFIED, INTERNAL_ERROR (2.4 참고)

| **조회 범위·정렬** ① 진행 중인 신청은 기간 제한 없이 모두 넣습니다. ② 끝난 신청은 마지막 변경(updated_at)이 status.recent_days(기본 30일) 안인 것만 넣습니다. 복지 관심은 application_end + 30일이 지나면 뺍니다. 취소한 관심은 넣지 않습니다. ③ 정렬은 진행 중 먼저 — reference_date가 가까운 순(오늘 이후 날짜 먼저, null은 뒤), 같으면 occurred_at 최근순. 그다음 끝난 신청 — updated_at 최근순. ④ counts.active_count는 ①의 건수입니다. ⑤ updated_at은 종류마다 그 기록의 마지막 변경 시각입니다(market은 품목 줄 updated_at 중 가장 늦은 값, info_change는 processed_at이 있으면 그 값·없으면 created_at, feedback은 resolved_at이 있으면 그 값·없으면 created_at, welfare는 interested_at). |
| --- |

| **메모** 본인 것만 줍니다(세션의 member_id로만 조회). summary와 sentences는 25자 이내로 서버가 만들고, 모델은 그대로 읽습니다(1장 확인·안내 문구). 정보 수정 요청·후기·건의의 summary_text에는 주민이 확인한 문장만 들어 있지만, 공용 화면이므로 목록에서는 앞부분만 보여주고 자격 정보 값(소득·장애 등)은 넣지 않습니다(1장 화면 노출 제한). PRD MA-FR-404에 따라 G3의 「내 주문」·「내 기록」 화면은 전용 API(MVP-10·13·19)를 먼저 쓰고, 이 API는 통합 화면(내 신청 현황)용입니다. 같은 상태 판정 함수를 전용 API와 함께 써서 두 화면의 상태 문구가 어긋나지 않게 합니다. |
| --- |

**응답 예시** — service_type 없이 limit=4

```json
{
  "result": "found",
  "counts": [
    { "service_type": "help_application", "service_label": "품앗이 지원", "active_count": 1 },
    { "service_type": "help_request", "service_label": "내가 올린 모집", "active_count": 0 },
    { "service_type": "market", "service_label": "마트 주문", "active_count": 1 },
    { "service_type": "welfare", "service_label": "복지 관심", "active_count": 1 },
    { "service_type": "info_change", "service_label": "정보 수정 요청", "active_count": 0 },
    { "service_type": "feedback", "service_label": "후기·건의", "active_count": 0 }
  ],
  "items": [
    {
      "service_type": "help_application", "service_label": "품앗이 지원",
      "target_id": "app_8F1C", "related_id": "hr_31AA",
      "summary": "고추 따기",
      "status": { "code": "APPLIED", "label": "지원 완료" },
      "reference_date": "2026-10-22", "occurred_at": "2026-10-18T10:12:00+09:00",
      "updated_at": "2026-10-18T10:12:00+09:00", "item_status_counts": null
    },
    {
      "service_type": "market", "service_label": "마트 주문",
      "target_id": "mr_0F2D", "related_id": "vis_77B0",
      "summary": "두부 외 2개",
      "status": { "code": "IN_PROGRESS", "label": "진행 중" },
      "reference_date": "2026-10-24", "occurred_at": "2026-10-19T09:40:00+09:00",
      "updated_at": "2026-10-19T09:40:00+09:00",
      "item_status_counts": [ { "code": "REQUESTED", "label": "요청 접수", "count": 3 } ]
    },
    {
      "service_type": "welfare", "service_label": "복지 관심",
      "target_id": "prg_031", "related_id": null,
      "summary": "어르신 난방비 지원",
      "status": { "code": "INTERESTED", "label": "관심 등록" },
      "reference_date": "2026-11-30", "occurred_at": "2026-10-19T09:45:00+09:00",
      "updated_at": "2026-10-19T09:45:00+09:00", "item_status_counts": null
    }
  ],
  "next_cursor": null,
  "sentences": ["진행 중인 게 세 건 있어요.", "가까운 날짜부터 보여드릴게요."]
}
```

| **v15.3 대비** service_type에 welfare 추가, market의 단위를 품목 줄에서 요청(market_request) 한 건으로 바꾸고 요약 상태(3.12)·item_status_counts 추가. 응답에 counts[] · next_cursor · related_id · reference_date · occurred_at · service_label 추가, 요청에 cursor 추가. 조회 범위·정렬 규칙과 OWNER_MISMATCH 외 VALIDATION_FAILED 명시. 기존 필드(result · items[].service_type · target_id · summary · status · updated_at · sentences)는 이름과 뜻이 그대로라 기존 호출은 깨지지 않습니다. 원안의 API-MBR-13(GET /api/me/applications)은 이 변경으로 대신하고 만들지 않습니다. |
| --- |

---

# 6. 데이터 사전 · 논리 데이터 모델 — 추가

## 6.1 엔터티 시트 — 1행 추가

| **엔터티** | **이름** | **도메인** | **구분** | **조건** | **책임** | **도출 근거** | **기본키** | **저장 기준 항목** |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| WELFARE_INTEREST | 복지 관심 | 정보·공지 | 연결 | v15.4 신규 | 주민이 「나중에 보기」로 담은 복지 사업. 회원–사업 다대다를 풀어낸 연결 엔터티. 신청 여부는 저장하지 않음 | API-INF-08·09 · API-STS-01 · 팀 결정 2026-10-13 | member_id + program_id | 관심 등록 1건 = 1행. 취소는 cancelled_at으로 표시하고 다시 담으면 같은 행을 되살림 |

## 6.2 속성 시트 — 5행 추가

| **엔터티** | **도메인** | **순서** | **속성** | **논리 유형** | **키** | **NULL** | **설명** | **도출 근거** |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| WELFARE_INTEREST | 정보·공지 | 1 | member_id | id | PK,FK | N | 담은 주민 | API-INF-08 (세션의 member_id) |
| WELFARE_INTEREST | 정보·공지 | 2 | program_id | id | PK,FK | N | 담은 사업 | API-INF-08 programId |
| WELFARE_INTEREST | 정보·공지 | 3 | interested_at | datetime |  | N | 마지막으로 담은 시각(되살리면 갱신) | API-INF-08 · API-STS-01 occurred_at |
| WELFARE_INTEREST | 정보·공지 | 4 | cancelled_at | datetime |  | Y | 취소 시각. 값이 있으면 취소 상태 | API-INF-09 |
| WELFARE_INTEREST | 정보·공지 | 5 | updated_at | datetime |  | N | 마지막 변경 | API-STS-01 updated_at |

## 6.3 관계·외래키 시트 — 2행 추가

| **부모 엔터티** | **자식 엔터티** | **외래키 속성** | **카디널리티** | **유형** | **식별** | **필수** | **관계 의미** | **발견 API·기능** |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| MEMBER | WELFARE_INTEREST | member_id | 1 : 0..N | 1:N | 식별 | 필수 | 관심 등록 | API-INF-08 |
| WELFARE_PROGRAM | WELFARE_INTEREST | program_id | 1 : 0..N | 1:N | 식별 | 필수 | 관심 대상 | API-INF-08 |

## 6.4 설정값 키 시트 — 1행 추가

| **config_key** | **기본값** | **단위·형식** | **설명** | **쓰이는 곳** | **근거** | **상태** |
| --- | --- | --- | --- | --- | --- | --- |
| status.recent_days | 30 | 일 | 내 신청 현황에서 끝난 신청을 보여주는 기간(마지막 변경 기준). 복지 관심은 신청 마감 + 이 기간 | API-STS-01 조회 범위 | v15.4 · 팀 결정 2026-10-13 | v15.4 신규 |

## 6.5 요약 시트 — 바뀌는 숫자

| **도메인** | **엔터티 수** | **속성 수** | **연결 엔터티** | **이력 엔터티** |
| --- | --- | --- | --- | --- |
| 정보·공지 | 11 → **12** | 99 → **104** | 2 → **3** | 2 |
| 합계 | 49 → **50** | 431 → **436** | 5 → **6** | 14 |

외래키 96개 → **98개**.

## 6.6 논리 데이터 모델 SQL (ERDCloud) — 추가

```sql
-- v15.4 변경(2026-10-19): welfare_interest 추가 (복지 관심 등록 · API-INF-08·09 · API-STS-01)

CREATE TABLE `welfare_interest` (
  `member_id` CHAR(36) NOT NULL COMMENT '담은 주민',
  `program_id` CHAR(36) NOT NULL COMMENT '담은 사업',
  `interested_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '마지막으로 담은 시각(되살리면 갱신)',
  `cancelled_at` DATETIME NULL COMMENT '취소 시각. 값이 있으면 취소 상태',
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '마지막 변경',
  PRIMARY KEY (`member_id`, `program_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='복지 관심';

ALTER TABLE `welfare_interest` ADD CONSTRAINT `fk_welfare_interest_member_id` FOREIGN KEY (`member_id`) REFERENCES `member` (`member_id`);
ALTER TABLE `welfare_interest` ADD CONSTRAINT `fk_welfare_interest_program_id` FOREIGN KEY (`program_id`) REFERENCES `welfare_program` (`program_id`);
```

물리 설계(PostgreSQL)에서는 내 신청 현황 조회용으로 활성 행 부분 인덱스를 둡니다.

```sql
CREATE INDEX ix_welfare_interest_active ON welfare_interest (member_id, interested_at DESC) WHERE cancelled_at IS NULL;
```

SQL 머리 주석의 집계도 「테이블 50개 · 컬럼 436개 · 외래키 98개」로 바꿉니다. ER 다이어그램(draw.io)에는 MEMBER와 WELFARE_PROGRAM 사이에 WELFARE_INTEREST를 식별 관계 두 개로 넣습니다.

---

# 7. 8장 화면 목록 · 9장 Table·CRUD — 바뀌는 행

## 7.1 8장 화면 목록

| **화면 ID** | **화면 이름** | **쓰는 사람** | **무엇을 하는 화면** | **이 화면에서 부르는 API** |
| --- | --- | --- | --- | --- |
| **MA-SC-02** (변경) | 대화·공지 | 주민 (키오스크) | 인사·대화, 공지 목록/상세/읽기/질문, **복지 정보 보기·관심 등록**, 내 신청 현황, 정보 수정 요청, 이용 후기·건의 | API-SES-02~05, API-NTC-01~04, API-STS-01, API-MBR-07·10, API-CNS-01, API-INF-02, **API-INF-07~09**, API-HLP-09 |

8장 머리 문장의 하위 상태 목록에 「복지 정보 → MA-SC-02(복지 정보), 내 신청 현황 → MA-SC-02(내 신청 현황)」를 추가합니다.

## 7.2 9.1 Table 목록 — 행 추가·변경

| **Table** | **무엇을 담나** | **주요 항목** | **주로 쓰는 API** |
| --- | --- | --- | --- |
| **welfare_interest** (추가) | 복지 관심 | **주민 · 사업 · 담은 시각 · 취소 시각 — 신청 여부는 저장하지 않음** | API-INF-07·08·09, API-STS-01 |
| **welfare_program** (변경) | 사업 정보 | (그대로) | API-INF-01~09, **API-STS-01** |
| **market_request** (변경) | 공동구매 요청 | (그대로) | API-MKT-04·05·11, **API-STS-01** |

9.1 제목을 「Table 목록 (36종 — 전체 50종은 데이터 사전 v15.4)」로 바꿉니다.

## 7.3 9.2 API별 화면 · Table · CRUD

| **API ID** | **기능명** | **화면 (누가 보는 화면인가)** | **Table · 작업 (C 만들기 · R 읽기 · U 고치기 · D 지우기)** |
| --- | --- | --- | --- |
| API-INF-07 | 복지 정보 목록·내용 (= MVP-17) | MA-SC-02(복지 정보) 대화·공지 (키오스크) | welfare_program R · program_target_area R · village R · welfare_interest R |
| API-INF-08 | 복지 정보 관심 등록 | MA-SC-02(복지 정보) 대화·공지 (키오스크) | welfare_program R · program_target_area R · welfare_interest C/U · audit_log C |
| API-INF-09 | 복지 정보 관심 등록 취소 | MA-SC-02(복지 정보) · MA-SC-02(내 신청 현황) (키오스크) | welfare_program R · welfare_interest U · audit_log C |
| API-STS-01 (변경) | 내 신청 현황 | MA-SC-02 대화·공지 (키오스크 · 내 신청 현황) | help_application R · help_request R · market_request R · market_request_item R · market_visit R · market_product R(품목 이름) · welfare_interest R · welfare_program R · info_change_request R · member_feedback R |

INF-09는 HTTP DELETE지만 행을 지우지 않고 cancelled_at을 채우므로 CRUD는 U입니다(9장 「지우기(D)는 초안 정리에만」 규칙 유지).

## 7.4 6장 v1 → v2 대응표

| **v1** | **v2** | **비고** |
| --- | --- | --- |
| — | API-INF-07 | MVP-17 정식 등록 (v15.4) |
| — | API-INF-08 · API-INF-09 | 복지 관심 등록·취소 신규 (v15.4) |
| API-STS-01 | API-STS-01 | 조회 대상 종류 추가 · v15.4 복지 관심·요청 단위 요약 추가 |

---

# 8. 확인 필요 항목

7장 표에 아래 행을 추가합니다.

| **#** | **항목** | **지금 임시안** | **정해지면 바뀌는 곳** | **정할 곳** |
| --- | --- | --- | --- | --- |
| 1 | 내 신청 현황 화면을 넣는 관문 | 임시안: G4(11/2). G3 「내 주문」·「내 기록」은 전용 API(MVP-10·13·19) 유지(PRD MA-FR-404) | 1부 M4 · 프론트 화면 편성 | PM·Front |
| 2 | 복지 관심 등록의 PRD 근거 | PRD v6.6은 새 FR ID를 만들지 않는 정책. 임시로 MA-FR-404(서비스 진행상태 통합 조회)에 붙임 | PRD 5.기능요구사항 MA-FR-404 설명·완료 조건 | PM |
| 3 | 대상 지역이 없는 사업 처리 | 어느 마을에도 보여주지 않음. API-INF-03에서 대상 지역을 필수로 받을지 함께 결정 | API-INF-03 검증 · INF-07~09 노출 범위 | Data·Back |
| 4 | 신청 기간이 끝난 사업의 관심 등록 | 막지 않고 APPLICATION_CLOSED로 표시. 막기로 하면 맞는 기존 코드가 없어 409 오류 코드(예: PROGRAM_CLOSED)를 새로 만들어야 함 | API-INF-08 처리 규칙 · 2.3 오류 코드표 | PM |
| 5 | 공용 화면의 복지 관심 목록 노출 | 사업 제목(예: 장애인·저소득 대상 사업)이 큰 글씨로 보이면 개인 사정이 드러날 수 있음. 임시안: 그대로 표시, 음성에서는 사업 제목 대신 「관심 사업 ○건」만 먼저 읽음 | API-STS-01 sentences · MA-SC-02 화면 | PM·UI·UX |
| 6 | 농기계 신청 현황 | 넣지 않음. MA-FR-208 편성 시 service_type = equipment 추가(응답 구조는 바뀌지 않음) | API-STS-01 종류별 값 표 · 3장 | PM |
| 7 | 회원 탈퇴·동의 철회 때 관심 기록 처리 | 북마크는 맞춤 비교에 쓰지 않으므로 welfare_matching 동의 대상 아님. 회원 삭제 시 함께 삭제 | 데이터 보존 정책 · API-CNS-03 | PM·Data |
| 8 | 끝난 신청 조회 기간 | status.recent_days = 30일 | 설정값 | PM |

---

# 9. v15.4 변경 목록 (2026-10-19 · 팀 결정 2026-10-13 반영)

| **#** | **바꾼 곳** | **바꾼 내용** | **근거** |
| --- | --- | --- | --- |
| 1 | 문서 정보 · 4장 · 5.5 · 9.2 · 6장 대응표 | API-INF-07 복지 정보 목록·내용(= MVP-17) 본문 등록. application_closed · my_interest · include_closed, 사업 노출 범위 규칙 추가 | MVP-17 본문 ID 누락 정리 |
| 2 | 4장 · 5.5 · 9.2 · 6장 대응표 | API-INF-08 복지 정보 관심 등록, API-INF-09 관심 등록 취소 신규. 처음·반복 모두 200, 취소는 cancelled_at | 팀 결정 2026-10-13 |
| 3 | 4장 · 5.7 · 9.2 · 2.5 | API-STS-01 확장 — welfare 추가, market을 요청 단위 + 요약 상태로, counts[] · cursor · related_id · reference_date · occurred_at · service_label 추가, 조회 범위·정렬 규칙 명시, VALIDATION_FAILED 추가 | 팀 결정 2026-10-13 · MA-FR-404 |
| 4 | 3장 | 3.11 복지 관심(INTERESTED · APPLICATION_CLOSED), 3.12 공동구매 요청 요약(IN_PROGRESS · ALL_CANCELLED · ENDED, 계산값) 추가 | 원안 검토 |
| 5 | 1.7 | 필드 이름 예외에 service_type · service_label · target_id · related_id · reference_date · occurred_at · summary · item_status_counts · interested · my_interest 추가 | 1장 필드 이름 규칙 |
| 6 | 8장 · 9.1 | MA-SC-02 부르는 API에 INF-07~09 추가, 하위 상태 MA-SC-02(복지 정보)·(내 신청 현황) 추가. welfare_interest Table 추가 | 원안 검토 |
| 7 | 데이터 사전 · 논리 모델 SQL · ERD | WELFARE_INTEREST 엔터티 1 · 속성 5 · 관계 2, 설정값 status.recent_days 추가. 집계 엔터티 50 · 속성 436 · 외래키 98 | 원안 검토 |
| 8 | 7장 | 확인 필요 항목 8건 추가 | 원안 검토 |
| — | (만들지 않음) | 원안의 API-MBR-13(GET /api/me/applications)은 API-STS-01 확장으로 대신. 원안의 equipment[](농기계)는 삭제 | 기존 API 중복 · 1.5 #42 |
