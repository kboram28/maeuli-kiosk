# M-AI 마을이 — 논리 데이터 모델 데이터 사전 v15.4

엔터티 · 속성 · 관계 · 설정값 · 검토 기록 | 설계안 v15.4

농촌 고령자를 위한 음성 기반 생활서비스 연결 에이전트

| **문서 정보** |   |
| --- | --- |
| 버전 | v15.4 (API 명세서 v15.4 추가·변경안 반영) |
| 기준 | API 명세서 v15 · 팀 결정 최종 정리 · PRD v6.3(v6.6 대조) · 작성 2026-09-17 · 수정 2026-09-24 · v15.2 수정 2026-09-27 · v15.3 수정 2026-09-28(PM 검토 반영) · **v15.4 수정 2026-10-20(복지 관심 등록·내 신청 현황 — 팀 결정 2026-10-13)** · 설계안(물리 설계·DB 코드 미포함) |
| 작성 | 백엔드 파트 |
| 규모 | 엔터티 50 · 속성 436 · 관계(외래키) 98 · 설정값 키 18 |
| 원본 | M-AI_데이터사전_v15_3_2026-09-28.xlsx — 시트 9개를 같은 순서로 옮김 |
| 변경 표시 | v15.4에서 추가·변경한 행은 첫 칸을 굵게 하거나 해당 칸에 **[v15.4]**를 붙였습니다. 전체 목록은 맨 뒤 「v15.4 변경 목록」 |

**목차**

1. 요약
2. 엔터티
3. 속성
4. 설정값 키
5. 관계·외래키
6. N:M 관계 검토
7. 정규화
8. 후보 추출
9. 결정 필요
10. v15.4 변경 목록

---

# 1. 요약

| **도메인** | **엔터티 수** | **속성 수** | **연결 엔터티** | **이력 엔터티** |
| --- | --- | --- | --- | --- |
| 조직·기준 | 8 | 39 | 2 | 1 |
| 회원 | 10 | 91 | 0 | 3 |
| 세션·대화 | 4 | 40 | 0 | 2 |
| 정보·공지 | 11 → **12** | 99 → **104** | 2 → **3** | 2 |
| 품앗이 | 5 | 60 | 1 | 2 |
| 공동구매 | 9 | 79 | 0 | 2 |
| 알림·로그 | 2 | 23 | 0 | 2 |
| 합계 | 49 → **50** | 431 → **436** | 5 → **6** | 14 |

관계(외래키) 96 → **98** · 설정값 키 17 → **18**

| **항목** | **내용** |
| --- | --- |
| 키 표기 | PK 기본키 · FK 외래키 · UK 대체키(유일). PK,FK = 식별 관계 |
| 엔터티 구분 | 핵심 · 연결(N:M 해소) · 이력(발생 사실) · 참조(기준 자료) |
| 출처 | FR = PRD 기능 · API = API 설계서 · S = PRD Flow 상세 · NFR = 비기능 요구 · 팀 결정 = 2026-09-16 기술 결정 |
| ERD | Word 문서 9장 그림, Mermaid 전체 코드는 M-AI_논리데이터모델_ERD.mmd |

---

# 2. 엔터티

한 행 = 엔터티 하나

| **엔터티** | **이름** | **도메인** | **구분** | **조건** | **책임** | **도출 근거** | **기본키** | **저장 기준 항목** |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| VILLAGE | 마을 | 조직·기준 | 참조 | 신규 제안 | 마을 단위로 나뉘는 모든 업무(공지 게시, 방문 일정, 품앗이, 권한)의 기준. v6 Table 목록에 없어 새로 제안. | 전 도메인 village_id / API-SES-01, API-MBR-01, API-MKT-07, 1장 권한 검사 · **[v15.4]** API-INF-07·08 사업 노출 범위(sigungu_code·eupmyeon_code) | village_id | v6 9.1에 없음 — village_id 참조로 도출 |
| MART | 마트 | 조직·기준 | 참조 | 신규 제안 | 공동구매 트럭을 운영하는 마트. 마트 담당 계정의 소속이자 방문 일정의 주체. v6 Table 목록에 없어 새로 제안. | admin_account 소속 마트 / API-MKT-07·08·14, 1.3 역할별 범위 | mart_id | v6 9.1에 없음 — 소속 마트·방문 일정으로 도출 |
| KIOSK_DEVICE | 키오스크 단말 | 조직·기준 | 참조 | 신규 제안 | 단말 키(X-Kiosk-Key)로 단말을 확인하고 어느 마을 단말인지 정한다. 키는 해시로만 보관. | 1장 단말 인증 규칙 / API-SES-01, API-SES-06 | device_id | v6 9.1에 없음 — 1장 단말 인증 규칙에서 도출 |
| ADMIN_ACCOUNT | 관리자 계정 | 조직·기준 | 핵심 |  | 3개 역할(지자체 담당자·이장님·마트 담당자)의 계정과 담당 범위. 모든 관리자 API 권한 검사의 기준. | v6 9.1 admin_account / API-ACC-01·02, 1.3 역할별 호출 범위 | account_id | v6 9.1 admin_account |
| ACCOUNT_VILLAGE | 계정 담당 마을 | 조직·기준 | 연결 |  | 계정이 볼 수 있는 마을 목록. 다중값을 분리한 연결 엔터티. | 1장 권한 검사(역할 × 담당 마을) / API-ACC-02 | account_id + village_id | admin_account의 담당 마을 다중값 |
| ACCOUNT_PERMISSION | 계정 행위 권한 | 조직·기준 | 연결 |  | 계정이 할 수 있는 동작(공지 작성·검토·게시, 회차 관리, 공급 회신, 대행 등). 다중값을 분리한 연결 엔터티. | v11 1.3 역할별 호출 범위 / API-ACC-02, 관리자 API 권한 검사 | account_id + permission_code | v11 9.1 account_permission |
| ADMIN_SESSION | 관리자 토큰 | 조직·기준 | 이력 |  | 로그인으로 발급된 관리자 토큰과 유효 기간. | v6 9.1 admin_session / API-ACC-01·02 | admin_session_id | v6 9.1 admin_session |
| APP_CONFIG | 설정값 | 조직·기준 | 참조 |  | 코드 수정 없이 바꾸는 운영값(지원 마감 시각, 요청 마감 규칙, 목록 기본 개수 등). | v6 9.1 app_config / API-SES-01·04, API-HLP-01, API-MKT-07 | config_key | v6 9.1 app_config |
| MEMBER | 회원 | 회원 | 핵심 |  | 주민의 기본 신원과 본인 확인 정보. 품앗이·공동구매·정보 수정 요청의 주체. | v6 9.1 member / API-MBR-01·04·05·10, API-ACC-03 · **[v15.4]** API-INF-08 관심 등록 주체 | member_id | v6 9.1 member |
| MEMBER_CONTACT | 회원 연락처 | 회원 | 핵심 |  | 문자 발송용 전화번호. 역할에 따라 원본·가린 값이 달라 따로 둔다. | v6 9.1 member_contact / API-MBR-01·03·04, API-NTF-01 | member_id | v6 9.1 member_contact |
| MEMBER_CATEGORY_VALUE | 회원 정보 값 | 회원 | 핵심 |  | 11개 분류의 항목별 값과 값 상태·출처·확인일. 맞춤 안내 조건 비교의 입력. | v6 9.1 member_category_value / 회원 정보 데이터 구조(11분류), API-MBR-01·03·04·10, API-INF-01 · **[추가]** API-INF-10(읽기·채우기) | member_id + category_code + field_code | v6 9.1 member_category_value |
| MEMBER_HISTORY | 회원 정보 변경 이력 | 회원 | 이력 |  | 어떤 항목이 언제, 누구에 의해, 왜 바뀌었는지. | v6 9.1 member_history / API-MBR-04·05·06 | history_id | v6 9.1 member_history |
| MEMBER_REGISTRATION | 현장 등록 신청 | 회원 | 핵심 |  | 어르신이 키오스크에서 직접 낸 회원 신청. 담당자가 확인해 회원으로 만든다. 얼굴은 특징값만 보관. | v6 9.1 member_registration / API-MBR-11·12, 3.9 상태 | registration_id | v6 9.1 member_registration |
| CONSENT | 목적별 동의 | 회원 | 핵심 |  | 맞춤 안내·문자 수신·별도 보호 정보·얼굴 특징값에 대한 동의와 철회 시각. | v6 9.1 consent / API-MBR-01·11, API-CNS-01·03, API-INF-01, 문자 발송 판단 | consent_id | v6 9.1 consent |
| CONSENT_WITHDRAWAL | 동의 철회 요청·처리 | 회원 | 이력 |  | 주민이 낸 철회 요청과 담당자 처리 결과. 요청과 처리 주체·시점이 달라 분리. | v6 9.1 consent_withdrawal / API-CNS-01·02·03 | withdrawal_id | v6 9.1 consent_withdrawal |
| INFO_CHANGE_REQUEST | 정보 수정 요청 | 회원 | 핵심 |  | 지자체가 처리해야 하는 주민 요청을 한곳에 모은다 — 정보 수정, 계정 잠금 해제, 번호 재설정. 잠금 해제는 서버가 자동으로 만든다. | v6 9.1 info_change_request / API-MBR-07·08·09, API-STS-01, 3.6 상태 | info_change_request_id | v6 9.1 info_change_request |
| KIOSK_SESSION | 키오스크 세션 | 세션·대화 | 핵심 |  | 화면 터치로 시작된 한 번의 사용(G3). 본인 확인 상태와 연결된 회원을 들고 있다. | v6 9.1 kiosk_session / API-SES-01·05, API-ACC-03, 개인 API 전체 | session_id | v6 9.1 kiosk_session |
| SESSION_TURN | 대화 턴 | 세션·대화 | 이력 | 실패한 턴만 원문 저장 | 한 번의 발화와 그 처리 결과. 인식·처리에 실패한 턴만 발화 원문을 남긴다(팀 결정 2026-09-18). | v11 9.1 session_turn / API-SES-02, 1.5 확정 운영 규칙(14번) | turn_id | v6 9.1 session_turn |
| DRAFT | 초안 | 세션·대화 | 핵심 |  | 확정 전에 채우는 값. DB에 저장하고 만료 시각으로 정리한다(팀 결정 2026-09-18). 저장 결과 확인(API-SES-07)의 기준이기도 하다. | v11 1.1 초안 흐름 · 9.1 draft / API-HLP-01·02, API-MKT-03·04, API-SES-07 | draft_id | v11 9.1 draft |
| WELFARE_PROGRAM | 사업 정보 | 정보·공지 | 핵심 |  | 복지·지원 사업의 원문과 신청 기간·문의처. 맞춤 안내와 공개 질문의 근거. | v6 9.1 welfare_program / API-INF-01·02·03·04·05 · **[v15.4]** API-INF-07(= MVP-17)·08·09, API-STS-01(welfare) | program_id | v6 9.1 welfare_program |
| PROGRAM_CONDITION | 사업 조건 | 정보·공지 | 핵심 |  | 사업의 대상 조건과 제외 조건을 항목별로 나눠 저장(협의 D-1 규격). | v6 9.1 program_condition / API-INF-01·03·04, 사업 조건 구조 | condition_id | v6 9.1 program_condition |
| PROGRAM_TARGET_AREA | 사업 대상 지역 | 정보·공지 | 연결 |  | 사업이 적용되는 시군·읍면 코드와 대상 마을(다중값 분리). | API-INF-03 target_region_codes[]·target_village_ids[] · **[v15.4]** API-INF-07·08 사업 노출 범위 판정 | program_id + target_type + target_code | API-INF-03 요청의 다중값 |
| **WELFARE_INTEREST** | 복지 관심 | 정보·공지 | 연결 | v15.4 신규 | 주민이 「나중에 보기」로 담은 복지 사업. 회원–사업 다대다를 푼 연결 엔터티. 신청 여부·결과는 저장하지 않는다(주민이 기관에 직접 신청). | API-INF-08·09, API-INF-07 my_interest, API-STS-01(welfare), 3.11 상태 · 팀 결정 2026-10-13 | member_id + program_id | 관심 1건 = 1행. 취소는 cancelled_at으로 표시하고 다시 담으면 같은 행을 되살림 |
| PROGRAM_INDEX | 검색 색인 | 정보·공지 | 참조 | 파생 자료(재생성 가능) | 공개 질문 검색에 쓰는 파생 자료. 원문이 아니라 재색인으로 다시 만들 수 있다. | v6 9.1 program_index / API-INF-02·06 | index_id | v6 9.1 program_index |
| INFO_ANSWER_LOG | 안내 기록 | 정보·공지 | 이력 |  | 맞춤 안내·공개 질문에 무엇을 근거로 답했는지 남긴 기록. | v6 9.1 info_answer_log / API-INF-01·02 | answer_log_id | v6 9.1 info_answer_log |
| NOTICE | 공지 | 정보·공지 | 핵심 |  | 공지 한 건의 종류·대상·게시 상태. 내용은 버전에 둔다. | v6 9.1 notice / API-NTC-01·05~10, 3.8 공지 종류 | notice_id | v6 9.1 notice |
| NOTICE_TARGET_VILLAGE | 공지 대상 마을 | 정보·공지 | 연결 |  | 공지를 보여줄 마을(공지–마을 다대다 분리). | API-NTC-06 target_village_ids / API-NTC-01 마을별 조회 | notice_id + village_id | notice의 대상 마을 다중값 |
| NOTICE_VERSION | 공지 버전 | 정보·공지 | 핵심 |  | 특정 시점의 공지 내용(원문·쉬운 설명·항목)과 검토 상태. | v6 9.1 notice_version / API-NTC-02·03·04·06·07·08 | notice_id + version_no | v6 9.1 notice_version |
| NOTICE_QNA | 검토된 질문답변 | 정보·공지 | 핵심 |  | 공지 버전에 딸린 질문·답. 검토된 것만 공지 질문의 근거가 된다. | v6 9.1 notice_qna / API-NTC-04·08 | qna_id | v6 9.1 notice_qna |
| NOTICE_EVENT | 공지 이력 | 정보·공지 | 이력 |  | 작성·검토·게시·중단과 조회·재생·질문을 한곳에 남긴 기록. | v6 9.1 notice_event / API-NTC-01·02·03·04·06~11 | notice_event_id | v6 9.1 notice_event |
| HELP_REQUEST | 품앗이 모집 | 품앗이 | 핵심 |  | 주민이 올린 일손 모집. 작업 조건과 모집 상태를 가진다. | v6 9.1 help_request / API-HLP-01·02·03·08·10·11·12·15, 3.1 상태 · **[v15.4]** API-STS-01(help_request · help_application의 작업일) | help_request_id | v6 9.1 help_request |
| HELP_APPLICATION | 품앗이 지원 | 품앗이 | 연결 |  | 한 주민이 한 모집에 지원한 관계. 지원 즉시 확정 인원에 반영되고, 취소는 지원자 본인이, 참석·불참 기록은 요청자가 한다. 이장님은 관여하지 않는다. | v6 9.1 help_application / API-HLP-05·06·07·11·12·15, 3.2 상태 · **[v15.4]** API-STS-01(help_application) | application_id | v6 9.1 help_application |
| MARKET_VISIT | 마트 방문 일정 | 공동구매 | 핵심 |  | 마을에 트럭이 오는 날과 요청 마감. 요청을 받는 창구가 열리고 닫히는 기준. | v6 9.1 market_visit / API-MKT-01·07·08·13, 3.4 상태 · **[v15.4]** API-STS-01(market의 방문일) | visit_id | v6 9.1 market_visit |
| MARKET_PRODUCT | 자주 찾는 품목 | 공동구매 | 참조 |  | 마트가 관리하는 품목 목록과 규격·사진·예상 단가. 예상 단가는 준비할 금액을 가늠하도록 보여주며 실제 가격과 다를 수 있다(팀 결정 2026-09-20). | v6 9.1 market_product / API-MKT-02·03·09·14 · **[v15.4]** API-STS-01(market 요약 문장의 품목 이름) | product_id | v6 9.1 market_product |
| MARKET_PRODUCT_ALIAS | 품목 부르는 이름 | 공동구매 | 참조 | 신규 제안 | 주민이 말하는 이름과 정식 품목의 연결. 매칭 후보를 만드는 근거. | API-MKT-03 상품 매칭(협의 M-3) | alias_id | v6 9.1에 없음 — 상품 매칭에서 도출 |
| MARKET_REQUEST | 공동구매 요청 | 공동구매 | 핵심 |  | 한 주민이 한 방문 일정에 낸 요청 묶음. | v6 9.1 market_request / API-MKT-04·05·10 · **[v15.4]** API-STS-01(market — 요청 한 건 = 한 줄, 요약 상태 3.12는 계산) | market_request_id | v6 9.1 market_request |
| MARKET_REQUEST_ITEM | 요청 품목 | 공동구매 | 핵심 |  | 요청 한 줄. 마트 회신과 수령 결과가 이 줄에 쌓인다. | v6 9.1 market_request_item / API-MKT-04·06·09·11·12, 3.5 상태 · **[v15.4]** API-STS-01(품목 상태별 개수·요약 상태 계산) | item_id | v6 9.1 market_request_item |
| NOTIFICATION | 문자 발송 기록 | 알림·로그 | 이력 |  | 어떤 일로 누구에게 문자가 갔는지와 실패·건너뜀 사유. G3는 실제 발송 없이 기록만 남긴다. | v6 9.1 notification / API-NTF-01, 문자 발송 규칙 | notification_id | v6 9.1 notification |
| AUDIT_LOG | 실행·오류 로그 | 알림·로그 | 이력 |  | 저장이 일어나는 모든 API의 단계·주체·결과. 대상은 종류와 식별자로 가리킨다. | v6 9.1 audit_log / API-LOG-01, 저장 API 전체 | audit_log_id | v6 9.1 audit_log |
| HELP_REQUEST_EVENT | 품앗이 모집 이력 | 품앗이 | 이력 |  | 모집의 상태 변화와 누가 왜 바꿨는지. 지원 이력과 대상이 달라 표를 나눴다(팀 결정 2026-09-18). | v11 9.1 help_request_event / API-HLP-02·08·11·12, 3.1 상태 | help_request_event_id | v11 9.1 help_request_event |
| HELP_APPLICATION_EVENT | 품앗이 지원 이력 | 품앗이 | 이력 |  | 지원의 상태 변화(지원·취소·전환·참석 기록)를 남긴다. | v11 9.1 help_application_event / API-HLP-05·07·12, 3.2 상태 | help_application_event_id | v11 9.1 help_application_event |
| MEMBER_FEEDBACK | 이용 후기·건의 | 품앗이 | 핵심 |  | 품앗이나 공동구매를 이용한 뒤 남기는 후기와 고쳤으면 하는 점. 이장님이 읽고 마을 사람들과 조정한다. 처리 완료일로부터 1년 보존. | v11 9.1 member_feedback / API-HLP-09·13·14, 3.3 상태 · **[v15.4]** API-STS-01(feedback) | feedback_id | v11 9.1 member_feedback |
| MARKET_VISIT_EVENT | 방문 일정 이력 | 공동구매 | 이력 |  | 방문 일정의 상태 변화(열림·마감·취소·완료)를 남긴다. | v11 9.1 market_visit_event / API-MKT-07·13, 3.4 상태 | market_visit_event_id | v11 9.1 market_visit_event |
| MARKET_REQUEST_EVENT | 요청·품목 이력 | 공동구매 | 이력 |  | 요청과 품목 줄의 상태 변화(요청·전달·준비·품절·취소·수령)를 남긴다. | v11 9.1 market_request_event / API-MKT-04·06·11·12, 3.5 상태 | market_request_event_id | v11 9.1 market_request_event |
| MARKET_CART | 장바구니 | 공동구매 | 핵심 |  | 확정 전에 담아 두는 묶음. 주민 한 명은 방문 일정 하나에 제출 전 장바구니를 하나만 가진다. 신청하면 닫히고 이후 담기는 새 장바구니에 들어간다. | API-MKT-16·17·18·20, 5.9.1 / 팀 결정 2026-09-18·09-24 | cart_id | 장바구니(신규) |
| MARKET_CART_ITEM | 장바구니 줄 | 공동구매 | 핵심 |  | 장바구니에 담긴 품목 한 줄. 목록에 없는 물건은 주민이 말한 이름으로 담는다. | API-MKT-16·17·18, 5.9.2 | cart_item_id | 장바구니(신규) |
| IDENTITY_ATTEMPT | 본인 확인 시도 | 회원 | 이력 |  | 생년월일 + 번호 4자리 확인의 성공·실패 기록. 단말 단위 잠금과 단말 제한을 판단하는 근거. | API-ACC-03·04, 1.5 확정 운영 규칙(S2·S3) / 팀 결정 2026-09-18 | attempt_id | 본인 확인 잠금(신규) |
| DEVICE_MEMBER_LOCK | 단말 잠금 | 회원 | 핵심 |  | 한 단말에서 한 회원에게 걸린 잠금 상태(1분·30분). 계정 잠금과 달리 그 단말에서만 막는다. | API-ACC-03, 1.5 S2 / 팀 결정 2026-09-18 | device_id + member_id | 본인 확인 잠금(신규) |
| PENDING_SAVE | 저장 확인 대기 | 세션·대화 | 이력 |  | 저장 결과를 끝내 확인하지 못한 건. 서버가 복구된 뒤 다시 확인하고, 남은 것만 관리자가 처리한다. | API-SES-07, API-SYS-02, 5.2.2 / 팀 결정 2026-09-18 | pending_id | 저장 확인(신규) |
| COLLECTED_SOURCE | 수집 자료 | 정보·공지 | 참조 | 10월 1일 이후 | 크롤링이나 문서 올리기로 들어온 원본. 검토를 거쳐야 공지·복지 초안이 된다. 10월 1일 이후 일정. | 부록 C / API-SRC-01~04 | collected_id | 자료 수집(부록 C) |

---

# 3. 속성

한 행 = 속성 하나. 원본 시트는 한 표이지만 읽기 쉽게 도메인 → 엔터티 순서로 나눴습니다(엔터티 순서는 원본 그대로).

## 3.1 조직·기준

### VILLAGE — 마을

| **순서** | **속성** | **논리 유형** | **키** | **NULL** | **설명** | **도출 근거** |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | village_id | id | PK | N | 마을 식별자 | API-SES-01 village_id |
| 2 | village_name | string |  | N | 마을 이름(대기 화면 표시) | API-SES-06 대기 화면 |
| 3 | sigungu_code | code |  | N | 시군 코드 | 회원 거주 정보·사업 지역 조건 · **[v15.4]** API-INF-07~09 사업 노출 범위(target_type=region) |
| 4 | eupmyeon_code | code |  | N | 읍면 코드 | 회원 거주 정보 · **[v15.4]** API-INF-07~09 사업 노출 범위(target_type=region) |
| 5 | is_virtual | boolean |  | N | G3 가상 마을 여부 | 제안서 3.2 가상 마을 |

### MART — 마트

| **순서** | **속성** | **논리 유형** | **키** | **NULL** | **설명** | **도출 근거** |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | mart_id | id | PK | N | 마트 식별자 | admin_account 소속 마트 |
| 2 | mart_name | string |  | N | 마트 이름 | API-MKT-01 방문 일정 안내 |
| 3 | contact_phone | string |  | Y | 연락처 | API-MKT-07 운영 연락 |
| 4 | is_active | boolean |  | N | 거래 중 여부 | API-MKT-14 품목 관리 |

### KIOSK_DEVICE — 키오스크 단말

| **순서** | **속성** | **논리 유형** | **키** | **NULL** | **설명** | **도출 근거** |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | device_id | id | PK | N | 단말 식별자 | 1장 단말 ID만 기록 |
| 2 | village_id | id | FK | N | 설치 마을 | 1장 키로 village_id를 정함 |
| 3 | device_key_hash | string |  | N | 단말 키 해시(원본 저장 금지) | 1장 단말 인증 |
| 4 | device_status | code |  | N | 사용·폐기 | 1장 키 분실 시 폐기 후 재발급 |
| 5 | issued_at | datetime |  | N | 발급 시각 | 1장 단말 인증 |
| 6 | revoked_at | datetime |  | Y | 폐기 시각 | DEVICE_UNAUTHORIZED 판단 |

### ADMIN_ACCOUNT — 관리자 계정

| **순서** | **속성** | **논리 유형** | **키** | **NULL** | **설명** | **도출 근거** |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | account_id | id | PK | N | 계정 식별자 | API-ACC-01 |
| 2 | login_id | string | UK | N | 아이디 | API-ACC-01 아이디·비밀번호 로그인 |
| 3 | password_hash | string |  | N | 비밀번호 해시 | API-ACC-01 |
| 4 | role | code |  | N | LOCAL_GOV·VILLAGE_HEAD·MART_STAFF | 1장 역할 |
| 5 | region_code | code |  | Y | 담당 지역(지자체 담당자) | 1장 권한 검사 |
| 6 | mart_id | id | FK | Y | 소속 마트(마트 담당자) | 1장 권한 검사 |
| 7 | is_active | boolean |  | N | 사용 여부 | ACCOUNT_DISABLED 판단 |
| 8 | created_at | datetime |  | N | 생성 시각 | API-ACC-01 |

### ACCOUNT_VILLAGE — 계정 담당 마을

| **순서** | **속성** | **논리 유형** | **키** | **NULL** | **설명** | **도출 근거** |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | account_id | id | PK,FK | N | 계정 | 1장 권한 검사 |
| 2 | village_id | id | PK,FK | N | 담당 마을 | 1장 권한 검사 |
| 3 | granted_at | datetime |  | N | 부여 시각 | API-ACC-02 허용 범위 |

### ACCOUNT_PERMISSION — 계정 행위 권한

| **순서** | **속성** | **논리 유형** | **키** | **NULL** | **설명** | **도출 근거** |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | account_id | id | PK,FK | N | 운영 계정 | API-ACC-02 |
| 2 | permission_code | code | PK | N | 행위 권한 코드 | v11 1.3 · API-ACC-02 |
| 3 | granted_at | datetime |  | N | 부여 시각 | API-ACC-01 |

### ADMIN_SESSION — 관리자 토큰

| **순서** | **속성** | **논리 유형** | **키** | **NULL** | **설명** | **도출 근거** |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | admin_session_id | id | PK | N | 토큰 식별자 | API-ACC-01 |
| 2 | account_id | id | FK | N | 계정 | API-ACC-02 권한 조회 |
| 3 | issued_at | datetime |  | N | 발급 시각 | API-ACC-01 |
| 4 | expires_at | datetime |  | N | 만료 시각 | ADMIN_TOKEN_EXPIRED 판단 |
| 5 | revoked_at | datetime |  | Y | 회수 시각 | 계정 폐기 시 차단 |

### APP_CONFIG — 설정값

| **순서** | **속성** | **논리 유형** | **키** | **NULL** | **설명** | **도출 근거** |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | config_key | code | PK | N | 설정 이름(help.apply_deadline_time 등 — 키 목록은 「설정값 키」 시트) | API-HLP-01 마감 시각 |
| 2 | config_value | string |  | N | 값 | API-MKT-07 order_deadline_rule |
| 3 | description | string |  | Y | 설명 | 7장 확인 필요 항목 |
| 4 | updated_by_account_id | id | FK | Y | 바꾼 계정 | 운영 변경 추적 |
| 5 | updated_at | datetime |  | N | 변경 시각 | 운영 변경 추적 |

## 3.2 회원

### MEMBER — 회원

| **순서** | **속성** | **논리 유형** | **키** | **NULL** | **설명** | **도출 근거** |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | member_id | id | PK | N | 회원 식별자 | API-MBR-01 |
| 2 | village_id | id | FK | N | 소속 마을 | 회원 기본 정보(4.4) |
| 3 | name | string |  | N | 이름 | API-MBR-01 basic.name |
| 4 | birth_date | date |  | N | 생년월일(동명이인 확인·나이 계산 기준) | v11 5.1.1 · 나이는 저장하지 않음 |
| 5 | gender | code |  | Y | 성별(필요한 사업이 있을 때) | 회원 정보 연령·성별 분류 |
| 6 | registration_status | code |  | N | 등록 상태 | API-MBR-01 basic.registration_status |
| 7 | pin_hash | string |  | N | 비밀번호 4자리 해시 | API-ACC-03, API-MBR-05 |
| 8 | pin_failed_total | int |  | N | 모든 단말 합계 실패 횟수(성공 시 0) | v11 1.5 S2 · API-ACC-03 |
| 9 | account_locked_at | datetime |  | Y | 계정 잠금 시각(모든 단말 합계 15회 이상). 지자체 담당자만 해제 | v15 1.5 #2 · IDENTITY_LOCKED · API-MBR-05 |
| 10 | registration_id | id | FK | Y | 현장 등록 신청에서 이어받은 건 | API-MBR-01 registration_id |
| 11 | profile_version | int |  | N | 정보 버전(동시 수정 검사) | API-MBR-04 expected_profile_version |
| 12 | created_at | datetime |  | N | 등록 시각 | API-MBR-01 |
| 13 | updated_at | datetime |  | N | 마지막 변경 시각 | API-MBR-04 |

### MEMBER_CONTACT — 회원 연락처

| **순서** | **속성** | **논리 유형** | **키** | **NULL** | **설명** | **도출 근거** |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | member_id | id | PK,FK | N | 회원(1:1) | API-MBR-01 contact |
| 2 | phone | string |  | N | 전화번호 원본(지자체 담당자만 조회) | 1장 화면 노출 제한 |
| 3 | source | code |  | N | 정보 출처 | 회원 정보 분류별 source |
| 4 | last_confirmed_at | datetime |  | Y | 마지막 확인일 | 회원 정보 분류별 확인일 |
| 5 | updated_at | datetime |  | N | 변경 시각 | API-MBR-04 |

### MEMBER_CATEGORY_VALUE — 회원 정보 값

| **순서** | **속성** | **논리 유형** | **키** | **NULL** | **설명** | **도출 근거** |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | member_id | id | PK,FK | N | 회원 | API-MBR-04 changes[].member |
| 2 | category_code | code | PK | N | 분류(가구·경제·주거·농업·별도 보호 등 11종) | 회원 정보 데이터 구조 |
| 3 | field_code | code | PK | N | 항목(lives_alone, incomes 등) | 회원 정보 데이터 구조 |
| 4 | value | string |  | Y | 값(구조가 필요한 항목은 구조값) | API-MBR-04 changes[].value |
| 5 | value_status | code |  | N | KNOWN·UNKNOWN·NOT_ENTERED·DECLINED·NOT_APPLICABLE | 3.7 값 상태 |
| 6 | source | code |  | N | 기관 자료·주민 진술·담당자 확인 | API-MBR-04 source |
| 7 | last_confirmed_at | datetime |  | Y | 마지막 확인일 | API-MBR-04 confirmed_at |
| 8 | is_protected | boolean |  | N | 별도 보호 정보 여부(동의·권한 필요) | 1장 화면 노출 제한 |

### MEMBER_HISTORY — 회원 정보 변경 이력

| **순서** | **속성** | **논리 유형** | **키** | **NULL** | **설명** | **도출 근거** |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | history_id | id | PK | N | 이력 식별자 | API-MBR-06 |
| 2 | member_id | id | FK | N | 회원 | API-MBR-06 |
| 3 | profile_version | int |  | N | 이 변경으로 생긴 버전 | API-MBR-04 |
| 4 | category_code | code |  | Y | 분류 | API-MBR-04 changes[] |
| 5 | field_code | code |  | Y | 바뀐 항목 | API-MBR-04 changes[] |
| 6 | old_value | string |  | Y | 이전 값 | v6 9.1 member_history |
| 7 | new_value | string |  | Y | 새 값 | v6 9.1 member_history |
| 8 | change_type | code |  | N | 정보 수정·비밀번호 초기화·잠금 해제 | API-MBR-05 |
| 9 | reason | string |  | Y | 사유 | v6 9.1 member_history |
| 10 | info_change_request_id | id | FK | Y | 연결된 수정 요청 | API-MBR-04 info_change_request_id |
| 11 | changed_by_account_id | id | FK | N | 바꾼 계정 | API-MBR-04 |
| 12 | changed_at | datetime |  | N | 변경 시각 | API-MBR-06 |

### MEMBER_REGISTRATION — 현장 등록 신청

| **순서** | **속성** | **논리 유형** | **키** | **NULL** | **설명** | **도출 근거** |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | registration_id | id | PK | N | 신청 식별자 | API-MBR-11 |
| 2 | village_id | id | FK | N | 신청 마을(단말 키로 결정) | API-MBR-11 |
| 3 | name | string |  | N | 이름 | API-MBR-11 |
| 4 | birth_date | date |  | N | 생년월일 | API-MBR-11 |
| 5 | face_embedding | vector |  | Y | 얼굴 특징값(사진 원본 저장 금지). G3는 비어 있음(얼굴 등록·확인은 G4 이후). 값이 있으면 CONSENT(purpose=biometric, agreed=true)가 반드시 함께 있어야 함 — 애플리케이션에서 강제 | API-MBR-11 ★ · v15.3 PM 검토(NULL 허용) |
| 6 | registration_status | code |  | N | PENDING·FILLING·REGISTERED·REJECTED | 3.9 상태 |
| 7 | applied_at | datetime |  | N | 신청 시각 | API-MBR-11 |
| 8 | processed_by_account_id | id | FK | Y | 처리 담당자 | API-MBR-12 |
| 9 | processed_at | datetime |  | Y | 처리 시각 | API-MBR-12 |
| 10 | reject_reason | string |  | Y | 반려 사유 | API-MBR-12 reject |

### CONSENT — 목적별 동의

| **순서** | **속성** | **논리 유형** | **키** | **NULL** | **설명** | **도출 근거** |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | consent_id | id | PK | N | 동의 식별자 | API-CNS-01 |
| 2 | member_id | id | FK | Y | 회원(등록 완료 후). registration_id와 둘 중 정확히 하나만 값이 있음 — CHECK((member_id IS NOT NULL) <> (registration_id IS NOT NULL)) | API-MBR-01 consents[] |
| 3 | registration_id | id | FK | Y | 현장 신청 단계의 동의. member_id와 둘 중 정확히 하나만 값이 있음(위 CHECK) | API-MBR-11 consents[] |
| 4 | purpose | code |  | N | welfare_matching·sms·protected_info·biometric | 5.3 동의 목적 |
| 5 | agreed | boolean |  | N | 동의 여부 | API-MBR-01 consents[].agreed |
| 6 | agreed_at | datetime |  | Y | 동의 시각. 기본값 없음 — agreed=true가 될 때만 애플리케이션이 채움(agreed=false면 NULL) | v6 9.1 consent · v15.3 PM 검토 |
| 7 | withdrawn_at | datetime |  | Y | 철회 시각 | API-CNS-03 |
| 8 | source | code |  | N | 동의 받은 경로 | API-MBR-01 consents[].source |

### CONSENT_WITHDRAWAL — 동의 철회 요청·처리

| **순서** | **속성** | **논리 유형** | **키** | **NULL** | **설명** | **도출 근거** |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | withdrawal_id | id | PK | N | 철회 요청 식별자 | API-CNS-01 |
| 2 | consent_id | id | FK | N | 철회 대상 동의 | API-CNS-01 |
| 3 | member_id | id | FK | N | 요청 주민 | API-CNS-02 목록 |
| 4 | purpose | code |  | N | 철회 대상 목적 | API-CNS-01 purpose |
| 5 | requested_at | datetime |  | N | 요청 시각 | API-CNS-01 |
| 6 | processing_status | code |  | N | 대기·완료 | API-CNS-02 대기 목록 |
| 7 | processed_by_account_id | id | FK | Y | 처리 담당자 | API-CNS-03 |
| 8 | processed_at | datetime |  | Y | 처리 시각 | API-CNS-03 |
| 9 | result_note | string |  | Y | 처리 결과 메모 | API-CNS-03 |

### INFO_CHANGE_REQUEST — 정보 수정 요청

| **순서** | **속성** | **논리 유형** | **키** | **NULL** | **설명** | **도출 근거** |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | info_change_request_id | id | PK | N | 요청 식별자 | API-MBR-07 |
| 2 | member_id | id | FK | N | 요청 주민 | API-MBR-07 |
| 3 | request_type | code |  | N | info_change·account_unlock·pin_reset | v11 5.4.1 · 팀 결정 2026-09-18 |
| 4 | created_by_type | code |  | N | 주민·대행 계정·시스템(잠금 자동 생성) | v11 5.4.1 |
| 5 | topic | code |  | Y | household·income·support·housing·farming·protected·other(정보 수정일 때) | API-MBR-07 topic |
| 6 | summary_text | text |  | N | 주민이 확인한 요약 문장(발화 원문 저장 안 함) | API-MBR-07 summary_text |
| 7 | related_program_id | id | FK | Y | 신청하고 싶은 사업 | API-MBR-07 related_program_id |
| 8 | request_status | code |  | N | RECEIVED·IN_REVIEW·UPDATED·NO_CHANGE | 3.6 상태 |
| 9 | contacted_at | datetime |  | Y | 주민 연락 시각(상태와 별도) | 3.6 비고 |
| 10 | proxy_account_id | id | FK | Y | 대신 접수한 이장님 | API-MBR-07 호출 주체 |
| 11 | processed_by_account_id | id | FK | Y | 처리 담당자 | API-MBR-09 |
| 12 | processed_at | datetime |  | Y | 처리 시각 | API-MBR-09 |
| 13 | created_at | datetime |  | N | 접수 시각 | API-MBR-07 |

### IDENTITY_ATTEMPT — 본인 확인 시도

| **순서** | **속성** | **논리 유형** | **키** | **NULL** | **설명** | **도출 근거** |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | attempt_id | id | PK | N | 시도 식별자 | API-ACC-03 |
| 2 | device_id | id | FK | N | 시도한 단말 | 1.5 S2 |
| 3 | member_id | id | FK | Y | 고른 회원(명단에 없으면 없음) | API-ACC-04 |
| 4 | session_id | id | FK | Y | 키오스크 세션 | API-ACC-03 |
| 5 | result | code |  | N | 성공·실패 | API-ACC-03 |
| 6 | attempted_at | datetime |  | N | 시도 시각 | 1.5 S3 |

### DEVICE_MEMBER_LOCK — 단말 잠금

| **순서** | **속성** | **논리 유형** | **키** | **NULL** | **설명** | **도출 근거** |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | device_id | id | PK,FK | N | 단말 | 1.5 S2 |
| 2 | member_id | id | PK,FK | N | 회원 | 1.5 S2 |
| 3 | failed_count | int |  | N | 이 단말에서의 연속 실패 수 | API-ACC-03 |
| 4 | lock_level | code |  | Y | 1min · 30min | API-ACC-03 details.lock_level |
| 5 | locked_until | datetime |  | Y | 잠금이 풀리는 시각 | API-ACC-03 |
| 6 | total_failed_count | int |  | N | 모든 단말 합계(계정 잠금 판단용) | 1.5 S2 |
| 7 | updated_at | datetime |  | N | 마지막 변경 | API-ACC-03 |

## 3.3 세션·대화

### KIOSK_SESSION — 키오스크 세션

| **순서** | **속성** | **논리 유형** | **키** | **NULL** | **설명** | **도출 근거** |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | session_id | id | PK | N | 세션 식별자 | API-SES-01 |
| 2 | device_id | id | FK | N | 단말 | 1장 단말 인증 |
| 3 | village_id | id | FK | N | 마을(단말 키로 결정) | API-SES-01 village_id |
| 4 | member_id | id | FK | Y | 본인 확인된 회원 | API-ACC-03 |
| 5 | identity_status | code |  | N | unverified·verified·locked | 1장 인증 |
| 6 | trigger | code |  | N | touch(MVP 기본)·seat_detected·face_detected(최종) | v14 API-SES-01 trigger |
| 7 | identity_method | code |  | Y | 본인 확인 방식 PIN(생년월일+4자리, MVP)·FACE(얼굴 인식, 최종) | v14 1.6 입력 방식 · API-ACC-03 |
| 8 | input_mode | code |  | N | 진행 방식 TOUCH(MVP 기본)·VOICE(최종 기본). 음성·얼굴 인식에 실패하면 TOUCH로 바뀜 | v14 1.6 입력 방식 · API-SES-01 |
| 9 | fallback_reason | code |  | Y | 터치로 바꾼 이유 FACE_FAILED·STT_FAILED·LOW_CONFIDENCE·NO_RESPONSE (MVP처럼 처음부터 터치면 없음) | v14 1.6 입력 방식 |
| 10 | started_at | datetime |  | N | 시작 시각 | API-SES-01 |
| 11 | ended_at | datetime |  | Y | 종료 시각 | API-SES-05 |
| 12 | end_reason | code |  | Y | button(종료 버튼)·speech(종료 발화)·no_response(대답 없음)·no_touch(터치 없음)·leave(이탈 — 음성·얼굴 모두 없음) | v15 API-SES-05 · 5.2.3 |
| 13 | ~~last_activity_at~~ | ~~datetime~~ |  |  | [백엔드 수정] 261102 — 실제 코드에는 이 컬럼이 없음. 마지막 요청 시각·만료는 DB가 아니라 Redis 세션 키의 TTL(session.server_idle_minutes, 슬라이딩)로 관리하고, 1분마다 session_reaper가 만료된 세션만 찾아 ended_at·end_reason을 채운다(app/core/kiosk.py·app/core/session_reaper.py). 1.1절 「세션 만료」도 같이 수정함 | v15 1장 세션 만료 · 5.2.3 ④ |

### SESSION_TURN — 대화 턴

| **순서** | **속성** | **논리 유형** | **키** | **NULL** | **설명** | **도출 근거** |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | turn_id | id | PK | N | 턴 식별자 | API-SES-02 |
| 2 | session_id | id | FK | N | 세션 | API-SES-02 |
| 3 | input_channel | code |  | N | 입력 경로 TOUCH(화면 입력)·VOICE(발화). 기본값 TOUCH — KIOSK_SESSION.input_mode와 같음(G3는 전부 터치) | v14 API-SES-02 input_channel · v15.3 PM 검토 |
| 4 | utterance_text | text |  | Y | 발화 원문 — 실패한 턴만 저장 | v11 1.5 14번 |
| 5 | failure_reason | code |  | Y | 인식 실패·의도 없음 등 실패 사유 | v11 1.5 14번 |
| 6 | intent | code |  | Y | 1.4 intent 목록 중 하나 | API-SES-02 intent |
| 7 | slots | string |  | Y | 뽑아낸 값 | API-SES-02 slots |
| 8 | confidence | decimal |  | Y | 인식 신뢰도 | v6 9.1 session_turn |
| 9 | response_text | text |  | Y | 응답 문장 | API-SES-02 |
| 10 | created_at | datetime |  | N | 처리 시각 | API-SES-02 |

### DRAFT — 초안

| **순서** | **속성** | **논리 유형** | **키** | **NULL** | **설명** | **도출 근거** |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | draft_id | id | PK | N | 초안 식별자(중복방지키 역할) | 1장 중복 방지 |
| 2 | session_id | id | FK | N | 세션 | API-HLP-01 |
| 3 | draft_type | code |  | N | help_request·market_request | API-MKT-03 |
| 4 | payload | string |  | N | 채워진 값 | 1.1 초안 공통 형식 |
| 5 | draft_version | int |  | N | 초안 버전 | 1.1 draft_version |
| 6 | is_complete | boolean |  | N | 필수값이 다 찼는지 | 1.1 complete |
| 7 | submitted_ref | string |  | Y | 확정으로 만들어진 기록(재확정 시 같은 결과 반환) | 1장 중복 방지 |
| 8 | expires_at | datetime |  | N | 만료 시각(설정값, 기본 30분) | v11 1.5 · API-SES-07 |
| 9 | created_at | datetime |  | N | 생성 시각 | API-HLP-01 |

### PENDING_SAVE — 저장 확인 대기

| **순서** | **속성** | **논리 유형** | **키** | **NULL** | **설명** | **도출 근거** |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | pending_id | id | PK | N | 대기 식별자 | API-SYS-02 |
| 2 | draft_id | id | FK | N | 확정하려던 초안 | API-SES-07 |
| 3 | member_id | id | FK | N | 주민 | API-SYS-02 |
| 4 | request_type | code |  | N | 품앗이 모집·품앗이 지원·공동구매 요청 | 5.2.2 |
| 5 | failed_at | datetime |  | N | 실패 시각 | 5.2.2 |
| 6 | last_checked_at | datetime |  | Y | 마지막 확인 시각 | 5.2.2 |
| 7 | pending_status | code |  | N | 확인 중·해결됨·확인 필요 | API-SYS-02 |
| 8 | resolved_ref | string |  | Y | 확인된 저장 기록 | API-SES-07 |

## 3.4 정보·공지

### WELFARE_PROGRAM — 사업 정보

| **순서** | **속성** | **논리 유형** | **키** | **NULL** | **설명** | **도출 근거** |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | program_id | id | PK | N | 사업 식별자 | API-INF-03 |
| 2 | title | string |  | N | 사업 이름 | API-INF-03 title · **[v15.4]** API-STS-01 welfare summary |
| 3 | original_text | text |  | N | 원문 | API-INF-03 original_text |
| 4 | source_org | string |  | N | 제공 기관 | API-INF-03 source.org |
| 5 | source_ref | string |  | Y | 원문 주소·문서 | API-INF-03 source.url_or_doc |
| 6 | as_of | date |  | N | 기준일 | API-INF-03 as_of |
| 7 | application_start | date |  | Y | 신청 시작 | API-INF-03 |
| 8 | application_end | date |  | Y | 신청 마감 | API-INF-03 · **[v15.4]** API-INF-07 application_closed 계산 · API-STS-01 reference_date · 3.11 APPLICATION_CLOSED 판정 |
| 9 | contact_org | string |  | Y | 문의 기관 | API-INF-03 contact |
| 10 | contact_phone | string |  | Y | 문의 전화 | API-INF-03 contact |
| 11 | contact_place | string |  | Y | 신청 접수 장소 | API-INF-03 contact · **[v15.5]** 261112 Back 확인: 수집 코드(`scripts/import_welfare_yeongam.py`)가 실제로는 원문의 "접수기관명/접수기관"(신청을 받는 기관)을 넣음 — "문의 장소"가 아니라 "신청 접수 장소"로 이름 정정 |
| 12 | how_to_apply | string |  | Y | 신청 방법(원문 그대로) | **[v15.4]** API-INF-07(= MVP-17) how_to_apply · v13 9.1 welfare_program 신청 방법 |
| 13 | created_by_account_id | id | FK | N | 등록 계정 | API-INF-03 |
| 14 | program_version | int |  | N | 사업 정보 버전(동시 수정 검사) | API-INF-03·04·05 version |
| 15 | updated_at | datetime |  | N | 마지막 수정 | API-INF-04 |

### PROGRAM_CONDITION — 사업 조건

| **순서** | **속성** | **논리 유형** | **키** | **NULL** | **설명** | **도출 근거** |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | condition_id | id | PK | N | 조건 식별자 | API-INF-03 conditions |
| 2 | program_id | id | FK | N | 사업 | API-INF-03 |
| 3 | condition_type | code |  | N | age·gender·region·residence·household·income·support·housing·farming·protected | 사업 조건 구조 |
| 4 | is_exclusion | boolean |  | N | 제외 조건 여부 | API-INF-03 exclusions[] |
| 5 | spec | string |  | N | 조건 값 구조(min·max·codes 등) | 사업 조건 구조 |
| 6 | definition_text | string |  | Y | 원문이 정한 정의(예: 1인 가구) | 사업 조건 구조 household |

### PROGRAM_TARGET_AREA — 사업 대상 지역

| **순서** | **속성** | **논리 유형** | **키** | **NULL** | **설명** | **도출 근거** |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | program_id | id | PK,FK | N | 사업 | API-INF-03 |
| 2 | target_type | code | PK | N | region·village | API-INF-03 |
| 3 | target_code | code | PK | N | 지역 코드 또는 마을 식별자 | API-INF-03 · **[v15.4]** API-INF-07~09 사업 노출 범위 — village는 세션 village_id, region은 마을의 시군·읍면 코드와 비교 |

### WELFARE_INTEREST — 복지 관심 (v15.4 신규)

| **순서** | **속성** | **논리 유형** | **키** | **NULL** | **설명** | **도출 근거** |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | member_id | id | PK,FK | N | 담은 주민 | **[v15.4]** API-INF-08 (세션의 member_id) |
| 2 | program_id | id | PK,FK | N | 담은 사업 | **[v15.4]** API-INF-08 programId |
| 3 | interested_at | datetime |  | N | 마지막으로 담은 시각(취소 뒤 다시 담으면 갱신) | **[v15.4]** API-INF-08 · API-STS-01 occurred_at |
| 4 | cancelled_at | datetime |  | Y | 취소 시각. 값이 있으면 취소 상태(행은 지우지 않음) | **[v15.4]** API-INF-09 |
| 5 | updated_at | datetime |  | N | 마지막 변경 | **[v15.4]** API-STS-01 updated_at |

### PROGRAM_INDEX — 검색 색인

| **순서** | **속성** | **논리 유형** | **키** | **NULL** | **설명** | **도출 근거** |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | index_id | id | PK | N | 색인 식별자 | API-INF-06 |
| 2 | program_id | id | FK | N | 사업 | API-INF-06 |
| 3 | index_version | int |  | N | 색인 버전 | v6 9.1 program_index |
| 4 | index_payload | string |  | N | 검색용 파생 자료 | API-INF-02 |
| 5 | indexed_at | datetime |  | N | 갱신 시각 | API-INF-06 |

### INFO_ANSWER_LOG — 안내 기록

| **순서** | **속성** | **논리 유형** | **키** | **NULL** | **설명** | **도출 근거** |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | answer_log_id | id | PK | N | 기록 식별자 | API-INF-02 |
| 2 | session_id | id | FK | Y | 세션 | API-INF-02 |
| 3 | member_id | id | FK | Y | 맞춤 안내를 받은 회원 | API-INF-01 |
| 4 | question_text | text |  | Y | 질문 | v6 9.1 info_answer_log |
| 5 | program_id | id | FK | Y | 답의 근거 사업 | API-INF-01 doc_ref |
| 6 | match_level | code |  | N | 일치·추가 확인 필요 등 | API-INF-01 match_level |
| 7 | as_of | date |  | Y | 근거 자료 기준일 | API-INF-02 |
| 8 | answered_at | datetime |  | N | 응답 시각 | API-INF-02 |

### NOTICE — 공지

| **순서** | **속성** | **논리 유형** | **키** | **NULL** | **설명** | **도출 근거** |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | notice_id | id | PK | N | 공지 식별자 | API-NTC-06 |
| 2 | category | code |  | N | BUS·WELFARE·NOTICE·LOCAL | 3.8 공지 종류 |
| 3 | provider_org | string |  | Y | 제공 기관 | API-NTC-06 provider_org_id |
| 4 | publish_status | code |  | N | 초안·검토·게시·중단 | API-NTC-09·10 |
| 5 | current_version_no | int |  | N | 최신 버전(동시 수정 검사) | API-NTC-07 |
| 6 | published_version_no | int |  | Y | 게시 중인 버전 | API-NTC-09 |
| 7 | publish_start | datetime |  | Y | 게시 시작 | API-NTC-06 |
| 8 | publish_end | datetime |  | Y | 게시 종료 | API-NTC-06 |
| 9 | entry_mode | code |  | N | 직접·대행 | API-NTC-06 entry_mode |
| 10 | created_by_account_id | id | FK | N | 작성 계정 | API-NTC-06 |
| 11 | updated_at | datetime |  | N | 마지막 변경 | API-NTC-07 |

### NOTICE_TARGET_VILLAGE — 공지 대상 마을

| **순서** | **속성** | **논리 유형** | **키** | **NULL** | **설명** | **도출 근거** |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | notice_id | id | PK,FK | N | 공지 | API-NTC-06 |
| 2 | village_id | id | PK,FK | N | 대상 마을 | API-NTC-01 |

### NOTICE_VERSION — 공지 버전

| **순서** | **속성** | **논리 유형** | **키** | **NULL** | **설명** | **도출 근거** |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | notice_id | id | PK,FK | N | 공지 | API-NTC-07 |
| 2 | version_no | int | PK | N | 버전 번호 | API-NTC-07 |
| 3 | title | string |  | N | 제목 | API-NTC-06 |
| 4 | original_text | text |  | N | 원문 | API-NTC-06 |
| 5 | easy_description | text |  | Y | 쉬운 설명 | API-NTC-02 |
| 6 | info_type | code |  | Y | 정보 종류 | API-NTC-06 |
| 7 | source | string |  | Y | 출처 | API-NTC-06 |
| 8 | as_of | date |  | N | 기준일 | API-NTC-06 |
| 9 | event_date | date |  | Y | 행사일 | API-NTC-06 |
| 10 | event_place | string |  | Y | 장소 | API-NTC-02 |
| 11 | application_deadline | datetime |  | Y | 신청 마감 | API-NTC-06 |
| 12 | preparation | string |  | Y | 준비물 | API-NTC-02 |
| 13 | cost | string |  | Y | 비용 | API-NTC-02 |
| 14 | contact | string |  | Y | 문의 방법 | API-NTC-06 |
| 15 | operating_hours | string |  | Y | 운영시간 | API-NTC-06 |
| 16 | target_conditions | text |  | Y | 대상 조건(원문에 있을 때) | API-NTC-06 |
| 17 | how_to_apply | string |  | Y | 신청 방법 | MVP-04 · MVP-06 topic how_to_apply |
| 18 | review_status | code |  | N | 검토 전·검토 완료·보완 필요 | API-NTC-08 |
| 19 | reviewed_by_account_id | id | FK | Y | 검토자 | API-NTC-08 |
| 20 | reviewed_at | datetime |  | Y | 검토 시각. 기본값 없음 — 검토가 끝났을 때만 채움(검토 전 초안이면 NULL) | API-NTC-08 · v15.3 PM 검토 |
| 21 | created_at | datetime |  | N | 작성 시각 | API-NTC-07 |

### NOTICE_QNA — 검토된 질문답변

| **순서** | **속성** | **논리 유형** | **키** | **NULL** | **설명** | **도출 근거** |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | qna_id | id | PK | N | 질문답변 식별자 | API-NTC-04 |
| 2 | notice_id | id | FK | N | 공지 | API-NTC-04 |
| 3 | version_no | int | FK | N | 버전 | API-NTC-08 |
| 4 | question | text |  | N | 질문 | API-NTC-04 |
| 5 | answer | text |  | N | 답 | API-NTC-04 |
| 6 | is_ai_draft | boolean |  | N | AI 초안 여부 | API-NTC-08 검토 대상 |
| 7 | reviewed_by_account_id | id | FK | Y | 검토자 | API-NTC-08 |

### NOTICE_EVENT — 공지 이력

| **순서** | **속성** | **논리 유형** | **키** | **NULL** | **설명** | **도출 근거** |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | notice_event_id | id | PK | N | 이벤트 식별자 | API-NTC-11 |
| 2 | notice_id | id | FK | Y | 공지(목록 조회는 없음) | API-NTC-11 |
| 3 | version_no | int |  | Y | 버전 | API-NTC-03 |
| 4 | session_id | id | FK | Y | 키오스크 세션(최소 세션키) | API-NTC-01 |
| 5 | account_id | id | FK | Y | 관리자 계정 | API-NTC-06 |
| 6 | event_type | code |  | N | 작성·검토·게시·중단·조회·재생·질문 | v6 9.1 notice_event |
| 7 | result | code |  | N | 결과 | API-NTC-11 |
| 8 | error_code | code |  | Y | 오류 코드 | API-NTC-11 |
| 9 | occurred_at | datetime |  | N | 시각 | API-NTC-11 |

### COLLECTED_SOURCE — 수집 자료

| **순서** | **속성** | **논리 유형** | **키** | **NULL** | **설명** | **도출 근거** |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | collected_id | id | PK | N | 수집본 식별자 | API-SRC-02 |
| 2 | source_type | code |  | N | 크롤링·문서 파일·직접 입력 | 부록 C |
| 3 | source_ref | string |  | N | 출처 주소 또는 파일 위치 | 부록 C |
| 4 | external_key | string |  | Y | 출처의 원본 식별값(중복 방지) | 부록 C |
| 5 | title | string |  | Y | 제목 | API-SRC-03 |
| 6 | body_text | text |  | Y | 뽑아낸 원문 | API-SRC-03 |
| 7 | as_of | date |  | Y | 기준일 | 부록 C |
| 8 | fetched_at | datetime |  | N | 가져온 시각 | API-SRC-01 |
| 9 | review_status | code |  | N | 새 자료·검토됨·버림 | API-SRC-02 |
| 10 | converted_notice_id | id | FK | Y | 옮긴 공지(converted_version_no와 함께 NOTICE_VERSION 참조). CHECK((converted_notice_id IS NULL OR converted_program_id IS NULL) AND (converted_notice_id IS NULL) = (converted_version_no IS NULL)) — 공지·복지 사업 중 하나만, 아직 안 옮겼으면 모두 NULL | API-SRC-04 · v15.3 PM 검토(converted_ref 대체) |
| 11 | converted_version_no | int | FK | Y | 옮긴 공지 버전(converted_notice_id와 함께 NOTICE_VERSION 참조, 위 CHECK) | API-SRC-04 · v15.3 PM 검토(converted_ref 대체) |
| 12 | converted_program_id | id | FK | Y | 옮긴 복지 사업(WELFARE_PROGRAM 참조, 위 CHECK) | API-SRC-04 · v15.3 PM 검토(converted_ref 대체) |

## 3.5 품앗이

### HELP_REQUEST — 품앗이 모집

| **순서** | **속성** | **논리 유형** | **키** | **NULL** | **설명** | **도출 근거** |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | help_request_id | id | PK | N | 모집 식별자 | API-HLP-02 |
| 2 | requester_member_id | id | FK | N | 요청자 | API-HLP-02 |
| 3 | village_id | id | FK | N | 마을(이장님 담당 범위 기준) | API-HLP-10 |
| 4 | task | string |  | N | 할 일 | API-HLP-01 task |
| 5 | task_type | code |  | Y | FARM_WORK·HARVEST·CARRY·HOUSEWORK·ETC | v13 5.8 · API-HLP-01 |
| 6 | work_date | date |  | N | 신청날짜(작업일, 내일 이후) | API-HLP-01 |
| 7 | time_slot | code |  | N | MORNING·AFTERNOON·ALL_DAY 중 하나. 모집 1건에 시간대 1개 | v13 5.8 · 3.10 시간대 |
| 8 | place | string |  | N | 공개 장소(비회원도 보는 값) | v13 5.8 · API-HLP-01 |
| 9 | place_detail | string |  | Y | 세부 위치(본인 확인한 지원자에게만) | v13 5.8 · API-HLP-03 |
| 10 | headcount | int |  | N | 모집 인원(1 이상) | API-HLP-01 |
| 11 | equipment | string |  | Y | 필요 장비(없으면 "없음") | API-HLP-01 |
| 12 | other_notes | string |  | Y | 기타 내용 | API-HLP-01 |
| 13 | apply_deadline_at | datetime |  | N | 지원 마감(작업일 −1일 + 설정 시각) | API-HLP-01, app_config |
| 14 | request_status | code |  | N | RECRUITING·FULL·CLOSED·CANCELLED·COMPLETED | 3.1 상태 |
| 15 | underfilled | boolean |  | N | 인원 부족 마감 여부 | 3.1 CLOSED |
| 16 | request_version | int |  | N | 동시 변경 검사 버전 | API-HLP-05 request_version |
| 17 | cancel_reason | string |  | Y | 취소 사유 | API-HLP-08·11 |
| 18 | created_at | datetime |  | N | 확정 시각 | API-HLP-02 |
| 19 | updated_at | datetime |  | N | 마지막 변경 | API-HLP-11 |

### HELP_APPLICATION — 품앗이 지원

| **순서** | **속성** | **논리 유형** | **키** | **NULL** | **설명** | **도출 근거** |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | application_id | id | PK | N | 지원 식별자 | API-HLP-05 |
| 2 | help_request_id | id | FK,UK | N | 모집 | API-HLP-05 |
| 3 | applicant_member_id | id | FK,UK | N | 지원자(같은 모집 중복 지원 금지) | API-HLP-05 |
| 4 | applied_request_version | int |  | N | 지원 당시 모집 버전 | API-HLP-05 request_version |
| 5 | application_status | code |  | N | APPLIED·CANCELLED·ATTENDED·NO_SHOW | 3.2 상태 |
| 6 | note | string |  | Y | 짧은 메모 | API-HLP-05 note |
| 7 | replaced_application_id | id | FK | Y | 같은 시간대 지원을 바꾼 경우 원래 지원 | API-HLP-05 replace_application_id |
| 8 | cancelled_at | datetime |  | Y | 지원자가 취소한 시각 | v11 API-HLP-07 |
| 9 | applied_at | datetime |  | N | 지원 시각 | API-HLP-05 |
| 10 | updated_at | datetime |  | N | 마지막 변경 | API-HLP-12 |

### HELP_REQUEST_EVENT — 품앗이 모집 이력

| **순서** | **속성** | **논리 유형** | **키** | **NULL** | **설명** | **도출 근거** |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | help_request_event_id | id | PK | N | 이력 식별자 | v11 9.1 |
| 2 | help_request_id | id | FK | N | 대상 모집 | API-HLP-11 |
| 3 | from_status | code |  | Y | 이전 상태 | 3.1 상태 |
| 4 | to_status | code |  | N | 바뀐 상태 | 3.1 상태 |
| 5 | change_type | code |  | N | 등록·내용 수정·취소·마감·결과 보고 | API-HLP-02·08·11·12 |
| 6 | changed_by_member_id | id | FK | Y | 바꾼 주민(요청자) | API-HLP-11 |
| 7 | changed_by_system | boolean |  | N | 자동 마감 여부 | API-HLP-15 |
| 8 | reason | string |  | Y | 사유 | API-HLP-08 |
| 9 | occurred_at | datetime |  | N | 시각 | API-HLP-06 |

### HELP_APPLICATION_EVENT — 품앗이 지원 이력

| **순서** | **속성** | **논리 유형** | **키** | **NULL** | **설명** | **도출 근거** |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | help_application_event_id | id | PK | N | 이력 식별자 | v11 9.1 |
| 2 | application_id | id | FK | N | 대상 지원 | API-HLP-07 |
| 3 | from_status | code |  | Y | 이전 상태 | 3.2 상태 |
| 4 | to_status | code |  | N | 바뀐 상태 | 3.2 상태 |
| 5 | change_type | code |  | N | 지원·취소·겹침 전환·모집 취소로 함께 취소·인원 감소 취소(늦게 지원한 순)·참석·불참·결과 정정 | API-HLP-05·07·08 · v15 API-HLP-11·12 |
| 6 | changed_by_member_id | id | FK | Y | 바꾼 주민 | API-HLP-05 |
| 7 | reason | string |  | Y | 사유 | API-HLP-07 |
| 8 | occurred_at | datetime |  | N | 시각 | API-HLP-06 |

### MEMBER_FEEDBACK — 이용 후기·건의

| **순서** | **속성** | **논리 유형** | **키** | **NULL** | **설명** | **도출 근거** |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | feedback_id | id | PK | N | 후기·건의 식별자 | API-HLP-09 |
| 2 | author_member_id | id | FK | N | 작성 주민 | API-HLP-09 |
| 3 | proxy_account_id | id | FK | Y | 대신 입력한 이장님 | API-HLP-09 |
| 4 | service_type | code |  | N | 품앗이·공동구매 | 팀 결정 2026-09-18 |
| 5 | help_request_id | id | FK | Y | 관련 품앗이 모집 | API-HLP-09 |
| 6 | market_visit_id | id | FK | Y | 관련 마트 방문 | 팀 결정 2026-09-18 |
| 7 | counterpart_application_id | id | FK | Y | 후기에서 가리키는 상대 지원 | API-HLP-09 |
| 8 | category | code |  | N | 불참·늦음·도구 손상·상품 구성·기타 | API-HLP-09 |
| 9 | summary_text | text |  | N | 주민이 확인한 요약 문장 | API-HLP-09 |
| 10 | feedback_status | code |  | N | 접수·확인 중·처리 완료 | 3.3 상태 |
| 11 | handled_by_account_id | id | FK | Y | 처리한 이장님 | API-HLP-14 |
| 12 | resolved_at | datetime |  | Y | 처리 완료 시각(보존 기준일) | 3.3 상태 |
| 13 | retention_until | date |  | Y | 보존 만료일(완료 +1년) | API-HLP-09 |
| 14 | created_at | datetime |  | N | 접수 시각 | API-HLP-09 |

## 3.6 공동구매

### MARKET_VISIT — 마트 방문 일정

| **순서** | **속성** | **논리 유형** | **키** | **NULL** | **설명** | **도출 근거** |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | visit_id | id | PK | N | 방문 일정 식별자 | API-MKT-07 |
| 2 | mart_id | id | FK | N | 마트 | API-MKT-07 호출 주체 |
| 3 | village_id | id | FK | N | 거래 마을 | API-MKT-07 village_id |
| 4 | visit_date | date |  | N | 방문일 | API-MKT-07 |
| 5 | arrival_time_text | string |  | Y | 도착 시간 안내(문구) | API-MKT-07 |
| 6 | order_deadline_at | datetime |  | N | 요청 마감(기본 방문일 −3일 18:00). 마감 뒤 주민 변경·취소 불가 | API-MKT-07 · v15 1.5 #35 · app_config |
| 7 | visit_status | code |  | N | OPEN·CLOSED·DONE·CANCELLED | 3.4 상태 |
| 8 | cancel_reason | string |  | Y | 취소 사유 | API-MKT-13 |
| 9 | created_by_account_id | id | FK | N | 등록 계정 | API-MKT-07 |
| 10 | created_at | datetime |  | N | 등록 시각 | API-MKT-07 |

### MARKET_PRODUCT — 자주 찾는 품목

| **순서** | **속성** | **논리 유형** | **키** | **NULL** | **설명** | **도출 근거** |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | product_id | id | PK | N | 품목 식별자 | API-MKT-02 |
| 2 | mart_id | id | FK | N | 마트 | API-MKT-14 |
| 3 | product_name | string |  | N | 품목 이름 | API-MKT-02 |
| 4 | spec_capacity | string |  | Y | 규격 — 용량 | 협의 D-2 규격 4항목 |
| 5 | spec_package | string |  | Y | 규격 — 포장 단위 | 협의 D-2 |
| 6 | spec_count | string |  | Y | 규격 — 수량 표기 | 협의 D-2 |
| 7 | spec_note | string |  | Y | 규격 — 기타 | 협의 D-2 |
| 8 | category | code |  | Y | 품목 분류 | API-MKT-02 · API-MKT-14 category |
| 9 | image_key | string |  | Y | 사진 파일 이름(상품 코드와 같음, 프론트 정적 자산) | API-MKT-02 · API-MKT-14 image_key (F-6) |
| 10 | expected_unit_price | int |  | Y | 예상 단가(원). 실제 가격과 다를 수 있음 | 팀 결정 2026-09-20 예상 가격 표시 |
| 11 | expected_price_as_of | date |  | Y | 예상 단가 기준일 | 팀 결정 2026-09-20 예상 가격 표시 |
| 12 | is_virtual | boolean |  | N | G3 가상 자료 여부 | MVP-11 is_virtual · 1부 M1 데이터 |
| 13 | is_active | boolean |  | N | 사용 여부 | API-MKT-14 |
| 14 | updated_by_account_id | id | FK | Y | 마지막 수정 계정 | API-MKT-14 |

### MARKET_PRODUCT_ALIAS — 품목 부르는 이름

| **순서** | **속성** | **논리 유형** | **키** | **NULL** | **설명** | **도출 근거** |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | alias_id | id | PK | N | 별칭 식별자 | API-MKT-03 |
| 2 | product_id | id | FK | N | 정식 품목 | API-MKT-03 |
| 3 | alias_text | string |  | N | 부르는 이름 | API-MKT-03 spoken_name |

### MARKET_REQUEST — 공동구매 요청

| **순서** | **속성** | **논리 유형** | **키** | **NULL** | **설명** | **도출 근거** |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | market_request_id | id | PK | N | 요청 식별자 | API-MKT-04 |
| 2 | member_id | id | FK | N | 요청 주민 | API-MKT-04 |
| 3 | visit_id | id | FK | N | 방문 일정 | API-MKT-03 visit_id |
| 4 | memo | string |  | Y | 요청사항 | API-MKT-03 memo |
| 5 | requested_at | datetime |  | N | 요청 시각 | API-MKT-04 |

### MARKET_REQUEST_ITEM — 요청 품목

| **순서** | **속성** | **논리 유형** | **키** | **NULL** | **설명** | **도출 근거** |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | item_id | id | PK | N | 품목 줄 식별자 | API-MKT-04 |
| 2 | market_request_id | id | FK | N | 요청 | API-MKT-04 |
| 3 | product_id | id | FK | Y | 정식 품목(목록에 없는 요청이면 없음) | API-MKT-03 match |
| 4 | requested_name | string |  | Y | 목록에 없는 물건의 요청 이름 | API-MKT-03 free_text |
| 5 | quantity | int |  | N | 수량 | API-MKT-04 |
| 6 | package_unit | string |  | Y | 포장 단위 | API-MKT-04 |
| 7 | capacity_text | string |  | Y | 용량 표기 | API-MKT-03 |
| 8 | expected_unit_price | int |  | Y | 요청 당시 예상 단가(원) 스냅샷. 목록에 없는 물건이면 없음 | 팀 결정 2026-09-20 예상 가격 표시 |
| 9 | line_key | string |  | N | 취합표에서 같은 줄로 묶는 키 | API-MKT-11 line_key |
| 10 | item_status | code |  | N | REQUESTED·SENT·READY·OUT_OF_STOCK·CANCELLED·RECEIVED·NOT_RECEIVED | 3.5 상태 |
| 11 | mart_note | string |  | Y | 마트 회신 메모 | API-MKT-11 mart_note |
| 12 | received_quantity | int |  | Y | 실제 받은 수량 | API-MKT-12 |
| 13 | receipt_note | string |  | Y | 수령 메모 | API-MKT-12 |
| 14 | item_version | int |  | N | 품목 줄 버전(수량 변경·취소 동시 수정 검사) | API-MKT-05·06 version |
| 15 | updated_at | datetime |  | N | 마지막 변경 | API-MKT-06 |

### MARKET_VISIT_EVENT — 방문 일정 이력

| **순서** | **속성** | **논리 유형** | **키** | **NULL** | **설명** | **도출 근거** |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | market_visit_event_id | id | PK | N | 이력 식별자 | v11 9.1 |
| 2 | visit_id | id | FK | N | 대상 방문 일정 | API-MKT-13 |
| 3 | from_status | code |  | Y | 이전 상태 | 3.4 상태 |
| 4 | to_status | code |  | N | 바뀐 상태 | 3.4 상태 |
| 5 | changed_by_account_id | id | FK | Y | 바꾼 계정 | API-MKT-13 |
| 6 | changed_by_system | boolean |  | N | 자동 마감 여부 | API-MKT-07 |
| 7 | reason | string |  | Y | 사유 | API-MKT-13 |
| 8 | occurred_at | datetime |  | N | 시각 | API-MKT-13 |

### MARKET_REQUEST_EVENT — 요청·품목 이력

| **순서** | **속성** | **논리 유형** | **키** | **NULL** | **설명** | **도출 근거** |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | market_request_event_id | id | PK | N | 이력 식별자 | v11 9.1 |
| 2 | market_request_id | id | FK | Y | 대상 요청 | API-MKT-04 |
| 3 | item_id | id | FK | Y | 대상 품목 줄 | API-MKT-11 |
| 4 | from_status | code |  | Y | 이전 상태 | 3.5 상태 |
| 5 | to_status | code |  | N | 바뀐 상태 | 3.5 상태 |
| 6 | changed_by_member_id | id | FK | Y | 바꾼 주민 | API-MKT-06 |
| 7 | changed_by_account_id | id | FK | Y | 바꾼 마트 담당자 | API-MKT-11 |
| 8 | reason | string |  | Y | 사유(품절 메모 등) | API-MKT-11 |
| 9 | occurred_at | datetime |  | N | 시각 | API-MKT-12 |

### MARKET_CART — 장바구니

| **순서** | **속성** | **논리 유형** | **키** | **NULL** | **설명** | **도출 근거** |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | cart_id | id | PK | N | 장바구니 식별자 — 모든 장바구니 API 응답에 포함, 주문 신청 때 이 번호만 보냄 | API-MKT-17 |
| 2 | member_id | id | FK | N | 주민 | API-MKT-16 |
| 3 | visit_id | id | FK | N | 방문 일정(제출 전 장바구니는 주민·방문일당 하나 — 닫힌 장바구니는 기록으로 남음) | API-MKT-16 |
| 4 | expires_at | datetime |  | N | 요청 마감 시각까지만 유지 | 5.9.1 |
| 5 | submitted_request_id | id | FK,UK | Y | 확정으로 만들어진 요청. 비어 있으면 제출 전(열린) 장바구니, 채워지면 닫힌 장바구니. 같은 cart_id 재확정 시 이 요청을 그대로 돌려줌(중복 방지) | v15 MVP-12 · API-MKT-04 cart_id |
| 6 | created_at | datetime |  | N | 생성 시각 | API-MKT-16 |
| 7 | updated_at | datetime |  | N | 마지막 변경 | API-MKT-18 |

### MARKET_CART_ITEM — 장바구니 줄

| **순서** | **속성** | **논리 유형** | **키** | **NULL** | **설명** | **도출 근거** |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | cart_item_id | id | PK | N | 줄 식별자 | API-MKT-18 |
| 2 | cart_id | id | FK | N | 장바구니 | API-MKT-17 |
| 3 | product_id | id | FK | Y | 정식 품목(목록에 있을 때) | API-MKT-16 |
| 4 | requested_name | string |  | Y | 목록에 없는 물건의 이름 | 5.9.2 |
| 5 | quantity | int |  | N | 수량 | API-MKT-16 |
| 6 | unit_note | string |  | Y | 포장·용량 메모 | API-MKT-16 |
| 7 | memo | string |  | Y | 요청 메모 | 5.9.2 |
| 8 | added_at | datetime |  | N | 담은 시각 | API-MKT-16 |

## 3.7 알림·로그

### NOTIFICATION — 문자 발송 기록

| **순서** | **속성** | **논리 유형** | **키** | **NULL** | **설명** | **도출 근거** |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | notification_id | id | PK | N | 발송 기록 식별자 | API-NTF-01 |
| 2 | event_type | code |  | N | HELP_CLOSED·HELP_ADJUSTED·MARKET_OUT_OF_STOCK 등 | 문자 종류 표 |
| 3 | recipient_member_id | id | FK | N | 받는 사람 | API-NTF-01 |
| 4 | template_code | code |  | N | 문구 template | API-NTF-01 |
| 5 | related_type | code |  | N | 연결 기록 종류 | API-NTF-01 related_type |
| 6 | related_id | string |  | N | 연결 기록 식별자 | API-NTF-01 related_id |
| 7 | notification_status | code |  | N | queued·sent·failed·skipped_no_consent·mock | API-NTF-01 status |
| 8 | scheduled_at | datetime |  | Y | 예약 시각 | API-NTF-01 |
| 9 | sent_at | datetime |  | Y | 발송 시각 | API-NTF-01 |
| 10 | failure_reason | string |  | Y | 실패 사유 | API-NTF-01 |

### AUDIT_LOG — 실행·오류 로그

| **순서** | **속성** | **논리 유형** | **키** | **NULL** | **설명** | **도출 근거** |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | audit_log_id | id | PK | N | 로그 식별자 | API-LOG-01 |
| 2 | stage | code |  | N | 초안·확인·저장·외부 회신·권한 거부·오류 | API-LOG-01 |
| 3 | actor_type | code |  | N | 주민·관리자·시스템 | API-LOG-01 |
| 4 | account_id | id | FK | Y | 관리자 계정 | API-LOG-01 |
| 5 | member_id | id | FK | Y | 주민 | API-LOG-01 |
| 6 | session_id | id | FK | Y | 키오스크 세션 | API-LOG-01 |
| 7 | role_snapshot | code |  | Y | 실행 당시 역할 | 1장 권한 검사 |
| 8 | scope_snapshot | string |  | Y | 실행 당시 담당 범위 | 1장 권한 검사 |
| 9 | target_type | code |  | Y | 대상 종류(외래키 없음) | API-LOG-01 |
| 10 | target_id | string |  | Y | 대상 식별자 | API-LOG-01 |
| 11 | result | code |  | N | 성공·실패 | API-LOG-01 |
| 12 | error_code | code |  | Y | 오류 코드 | 2장 오류 코드 |
| 13 | detail | string |  | Y | [백엔드 추가] 261102 — PM 결정(변경 이력): 주민이 스스로 고친 값의 "이전 값 → 새 값" 등 자유 서술. 바뀐 값이 있을 때만 채움 | API-INF-10 PUT 변경 이력 |
| 14 | occurred_at | datetime |  | N | 시각 | API-LOG-01 |

---

# 4. 설정값 키

APP_CONFIG에 넣을 운영값 · 한 행 = config_key 하나 · 값은 코드 수정 없이 바꿉니다. 키 이름은 API 명세서 v15 기준 제안이며 구현 때 확정합니다

| **config_key** | **기본값** | **단위·형식** | **설명** | **쓰이는 곳** | **근거** | **상태** |
| --- | --- | --- | --- | --- | --- | --- |
| help.apply_deadline_time | 18:00 | HH:mm | 품앗이 지원 마감 시각. 마감일 = 작업일 −1일 | HELP_REQUEST.apply_deadline_at | API 1.5 #7 | 기존 |
| help.result_correction_days | 7 | 일 | 요청자가 결과 보고를 정정할 수 있는 기간(보고 시각부터) | HELP_APPLICATION_EVENT(결과 정정) | API 1.5 #39 · API-HLP-12 | v15 신규 |
| market.order_deadline_rule | visit_date − 3일 | 날짜 규칙 | 공동구매 요청 마감일 | MARKET_VISIT.order_deadline_at | API-MKT-07 | 기존 |
| market.order_deadline_time | 18:00 | HH:mm | 공동구매 요청 마감 시각 | MARKET_VISIT.order_deadline_at | API 1.5 #35 · API-MKT-07 | v15 확정 |
| identity.device_lock_1_fail_count | 5 | 회 | 이 횟수만큼 틀리면 그 단말에서 1차 잠금 | DEVICE_MEMBER_LOCK.failed_count·lock_level | API 1.5 #2 | v15 확정 |
| identity.device_lock_1_minutes | 1 | 분 | 1차 단말 잠금 시간(자동 해제) | DEVICE_MEMBER_LOCK.locked_until | API 1.5 #2 | v15 확정 |
| identity.device_lock_2_fail_count | 10 | 회 | 이 횟수만큼 틀리면 그 단말에서 2차 잠금 | DEVICE_MEMBER_LOCK.failed_count·lock_level | API 1.5 #2 | v15 확정 |
| identity.device_lock_2_minutes | 30 | 분 | 2차 단말 잠금 시간(자동 해제) | DEVICE_MEMBER_LOCK.locked_until | API 1.5 #2 | v15 확정 |
| identity.account_lock_total_fail_count | 15 | 회(이상) | 모든 단말 합계가 이 횟수 이상이면 계정 잠금. 지자체 담당자만 해제 | MEMBER.pin_failed_total·account_locked_at | API 1.5 #2 · API-MBR-05 | v15 확정 |
| session.idle_prompt_seconds | 90 | 초 | 질문 안내가 끝난 뒤 대답·터치가 없으면 「계속 이용하시겠어요?」를 묻기까지의 시간 | KIOSK_SESSION.end_reason(no_response·no_touch) | API 5.2.3 규칙 A·B | v15 신규 |
| session.continue_wait_seconds | 20 | 초(최소 20) | 「계속 이용하시겠어요?」 뒤 응답을 기다리는 시간. 말하기·터치가 시작되면 보류 | KIOSK_SESSION.end_reason(no_response·no_touch) | API 5.2.3 규칙 A·B | v15 신규 |
| session.face_absent_seconds | 10 | 초 | 얼굴이 사라진 뒤 개인 정보를 가린 채 재확인하는 시간 | KIOSK_SESSION.end_reason(leave) | API 5.2.3 규칙 C | v15 신규 |
| session.server_idle_minutes | 10 | 분 | 키오스크 호출이 끊긴 세션을 서버가 끝내는 시간(안전망) | KIOSK_SESSION.ended_at·end_reason(no_response) | API 5.2.3 ④ | v15 신규 |
| draft.ttl_minutes | 30 | 분 | 대화 초안 만료 시간 | DRAFT.expires_at | 데이터 사전 DRAFT.expires_at | 기존 |
| kiosk.list_limit | 4 | 개 | 키오스크 목록 한 화면 개수(선택지 4개 이하) | API 공통 목록 조회 | API 1장 · PRD MA-FR-411·NFR-017 | v15 변경(5→4) |
| admin.list_limit | 20 | 개 | 관리자 목록 기본 개수 | API 공통 목록 조회 | API 1장 | 기존 |
| help.allow_completion_before_work_date | false | true/false | 작업일 전 결과 보고 허용 여부. 운영은 false. 시연은 작업일이 지난 시드 모집으로 하고, 이 값은 시연 서버의 예비 수단으로만 true (키오스크는 작업일 지난 모집에만 결과 보고 버튼을 그림) | API-HLP-12 · MVP-16 VALIDATION_FAILED(작업일 전) | API 명세서 v15 API-HLP-12 | v15 신규 · v15.2 설명 정리 |
| **status.recent_days** | 30 | 일 | 내 신청 현황에서 끝난 신청을 보여주는 기간(마지막 변경 기준). 복지 관심은 신청 마감 + 이 기간이 지나면 뺌 | API-STS-01 조회 범위(WELFARE_INTEREST · HELP_* · MARKET_* · INFO_CHANGE_REQUEST · MEMBER_FEEDBACK) | API 명세서 v15.4 API-STS-01 · 팀 결정 2026-10-13 | v15.4 신규 |

---

# 5. 관계·외래키

부모 → 자식 · 실선=식별, 점선=비식별

| **부모 엔터티** | **자식 엔터티** | **외래키 속성** | **카디널리티** | **유형** | **식별** | **필수** | **관계 의미** | **발견 API·기능** |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| VILLAGE | ACCOUNT_VILLAGE | village_id | 1 : 0..N | 1:N | 식별 | 필수 | 담당 | 1장 권한 검사 |
| ADMIN_ACCOUNT | ACCOUNT_VILLAGE | account_id | 1 : 0..N | 1:N | 식별 | 필수 | 담당 마을 | API-ACC-02 |
| MART | ADMIN_ACCOUNT | mart_id | 0..1 : 0..N | 1:N | 비식별 | 선택 | 소속 | 1장 권한 검사 |
| ADMIN_ACCOUNT | ADMIN_SESSION | account_id | 1 : 0..N | 1:N | 비식별 | 필수 | 로그인 | API-ACC-01 |
| ADMIN_ACCOUNT | ACCOUNT_PERMISSION | account_id | 1 : 0..N | 1:N | 식별 | 필수 | 행위 권한 | API-ACC-02 |
| ADMIN_ACCOUNT | APP_CONFIG | updated_by_account_id | 0..1 : 0..N | 1:N | 비식별 | 선택 | 변경 | 운영값 변경 |
| VILLAGE | KIOSK_DEVICE | village_id | 1 : 0..N | 1:N | 비식별 | 필수 | 설치 | 1장 단말 인증 |
| VILLAGE | MEMBER | village_id | 1 : 0..N | 1:N | 비식별 | 필수 | 소속 | API-MBR-01 |
| MEMBER_REGISTRATION | MEMBER | registration_id | 0..1 : 0..1 | 1:1(선택) | 비식별 | 선택 | 등록 확정 | API-MBR-01 registration_id |
| MEMBER | MEMBER_CONTACT | member_id | 1 : 0..1 | 1:1(선택) | 식별 | 필수 | 연락처 | API-MBR-01 contact |
| MEMBER | MEMBER_CATEGORY_VALUE | member_id | 1 : 0..N | 1:N | 식별 | 필수 | 정보 값 | API-MBR-04 |
| MEMBER | MEMBER_HISTORY | member_id | 1 : 0..N | 1:N | 비식별 | 필수 | 변경 이력 | API-MBR-06 |
| ADMIN_ACCOUNT | MEMBER_HISTORY | changed_by_account_id | 1 : 0..N | 1:N | 비식별 | 필수 | 변경 | API-MBR-04 |
| INFO_CHANGE_REQUEST | MEMBER_HISTORY | info_change_request_id | 0..1 : 0..N | 1:N | 비식별 | 선택 | 연결 처리 | API-MBR-04·09 |
| VILLAGE | MEMBER_REGISTRATION | village_id | 1 : 0..N | 1:N | 비식별 | 필수 | 신청 마을 | API-MBR-11 |
| ADMIN_ACCOUNT | MEMBER_REGISTRATION | processed_by_account_id | 0..1 : 0..N | 1:N | 비식별 | 선택 | 처리 | API-MBR-12 |
| MEMBER | CONSENT | member_id | 0..1 : 0..N | 1:N | 비식별 | 선택 | 동의 | API-MBR-01 |
| MEMBER_REGISTRATION | CONSENT | registration_id | 0..1 : 0..N | 1:N | 비식별 | 선택 | 신청 단계 동의 | API-MBR-11 |
| CONSENT | CONSENT_WITHDRAWAL | consent_id | 1 : 0..N | 1:N | 비식별 | 필수 | 철회 | API-CNS-01 |
| MEMBER | CONSENT_WITHDRAWAL | member_id | 1 : 0..N | 1:N | 비식별 | 필수 | 요청 | API-CNS-02 |
| ADMIN_ACCOUNT | CONSENT_WITHDRAWAL | processed_by_account_id | 0..1 : 0..N | 1:N | 비식별 | 선택 | 처리 | API-CNS-03 |
| MEMBER | INFO_CHANGE_REQUEST | member_id | 1 : 0..N | 1:N | 비식별 | 필수 | 요청 | API-MBR-07 |
| ADMIN_ACCOUNT | INFO_CHANGE_REQUEST | proxy_account_id | 0..1 : 0..N | 1:N | 비식별 | 선택 | 대신 접수 | API-MBR-07 |
| ADMIN_ACCOUNT | INFO_CHANGE_REQUEST | processed_by_account_id | 0..1 : 0..N | 1:N | 비식별 | 선택 | 처리 | API-MBR-09 |
| WELFARE_PROGRAM | INFO_CHANGE_REQUEST | related_program_id | 0..1 : 0..N | 1:N | 비식별 | 선택 | 관련 사업 | API-MBR-07 |
| KIOSK_DEVICE | KIOSK_SESSION | device_id | 1 : 0..N | 1:N | 비식별 | 필수 | 단말 | API-SES-01 |
| VILLAGE | KIOSK_SESSION | village_id | 1 : 0..N | 1:N | 비식별 | 필수 | 마을 | API-SES-01 |
| MEMBER | KIOSK_SESSION | member_id | 0..1 : 0..N | 1:N | 비식별 | 선택 | 본인 확인 | API-ACC-03 |
| KIOSK_SESSION | SESSION_TURN | session_id | 1 : 0..N | 1:N | 비식별 | 필수 | 대화 | API-SES-02 |
| KIOSK_SESSION | DRAFT | session_id | 1 : 0..N | 1:N | 비식별 | 필수 | 초안 | API-HLP-01 |
| ADMIN_ACCOUNT | WELFARE_PROGRAM | created_by_account_id | 1 : 0..N | 1:N | 비식별 | 필수 | 등록 | API-INF-03 |
| WELFARE_PROGRAM | PROGRAM_CONDITION | program_id | 1 : 0..N | 1:N | 비식별 | 필수 | 조건 | API-INF-03 |
| WELFARE_PROGRAM | PROGRAM_TARGET_AREA | program_id | 1 : 0..N | 1:N | 식별 | 필수 | 대상 지역 | API-INF-03 |
| WELFARE_PROGRAM | PROGRAM_INDEX | program_id | 1 : 0..N | 1:N | 비식별 | 필수 | 색인 | API-INF-06 |
| WELFARE_PROGRAM | INFO_ANSWER_LOG | program_id | 0..1 : 0..N | 1:N | 비식별 | 선택 | 근거 | API-INF-01 |
| KIOSK_SESSION | INFO_ANSWER_LOG | session_id | 0..1 : 0..N | 1:N | 비식별 | 선택 | 질문 | API-INF-02 |
| MEMBER | INFO_ANSWER_LOG | member_id | 0..1 : 0..N | 1:N | 비식별 | 선택 | 맞춤 안내 | API-INF-01 |
| ADMIN_ACCOUNT | NOTICE | created_by_account_id | 1 : 0..N | 1:N | 비식별 | 필수 | 작성 | API-NTC-06 |
| NOTICE | NOTICE_TARGET_VILLAGE | notice_id | 1 : 1..N | 1:N | 식별 | 필수 | 대상 | API-NTC-06 |
| VILLAGE | NOTICE_TARGET_VILLAGE | village_id | 1 : 0..N | 1:N | 식별 | 필수 | 대상 | API-NTC-01 |
| NOTICE | NOTICE_VERSION | notice_id | 1 : 1..N | 1:N | 식별 | 필수 | 버전 | API-NTC-07 |
| ADMIN_ACCOUNT | NOTICE_VERSION | reviewed_by_account_id | 0..1 : 0..N | 1:N | 비식별 | 선택 | 검토 | API-NTC-08 |
| NOTICE_VERSION | NOTICE_QNA | notice_id, version_no | 1 : 0..N | 1:N | 비식별 | 필수 | 질문답변 | API-NTC-04 |
| ADMIN_ACCOUNT | NOTICE_QNA | reviewed_by_account_id | 0..1 : 0..N | 1:N | 비식별 | 선택 | 검토 | API-NTC-08 |
| NOTICE | NOTICE_EVENT | notice_id | 0..1 : 0..N | 1:N | 비식별 | 선택 | 이력 | API-NTC-11 |
| KIOSK_SESSION | NOTICE_EVENT | session_id | 0..1 : 0..N | 1:N | 비식별 | 선택 | 조회·재생 | API-NTC-01·03 |
| ADMIN_ACCOUNT | NOTICE_EVENT | account_id | 0..1 : 0..N | 1:N | 비식별 | 선택 | 관리 작업 | API-NTC-06 |
| MEMBER | HELP_REQUEST | requester_member_id | 1 : 0..N | 1:N | 비식별 | 필수 | 모집 | API-HLP-02 |
| VILLAGE | HELP_REQUEST | village_id | 1 : 0..N | 1:N | 비식별 | 필수 | 마을 | API-HLP-10 |
| HELP_REQUEST | HELP_APPLICATION | help_request_id | 1 : 0..N | 1:N | 비식별 | 필수 | 지원 | API-HLP-05 |
| MEMBER | HELP_APPLICATION | applicant_member_id | 1 : 0..N | 1:N | 비식별 | 필수 | 지원 | API-HLP-05 |
| HELP_APPLICATION | HELP_APPLICATION | replaced_application_id | 0..1 : 0..1 | 자기 참조 | 비식별 | 선택 | 대체 | API-HLP-05 replace |
| HELP_REQUEST | HELP_REQUEST_EVENT | help_request_id | 1 : 0..N | 1:N | 비식별 | 필수 | 이력 | API-HLP-11 |
| MEMBER | HELP_REQUEST_EVENT | changed_by_member_id | 0..1 : 0..N | 1:N | 비식별 | 선택 | 변경 | API-HLP-11 |
| HELP_APPLICATION | HELP_APPLICATION_EVENT | application_id | 1 : 0..N | 1:N | 비식별 | 필수 | 이력 | API-HLP-07 |
| MEMBER | HELP_APPLICATION_EVENT | changed_by_member_id | 0..1 : 0..N | 1:N | 비식별 | 선택 | 변경 | API-HLP-05 |
| MEMBER | MEMBER_FEEDBACK | author_member_id | 1 : 0..N | 1:N | 비식별 | 필수 | 작성 | API-HLP-09 |
| ADMIN_ACCOUNT | MEMBER_FEEDBACK | proxy_account_id | 0..1 : 0..N | 1:N | 비식별 | 선택 | 대신 입력 | API-HLP-09 |
| HELP_REQUEST | MEMBER_FEEDBACK | help_request_id | 0..1 : 0..N | 1:N | 비식별 | 선택 | 관련 품앗이 | API-HLP-09 |
| HELP_APPLICATION | MEMBER_FEEDBACK | counterpart_application_id | 0..1 : 0..N | 1:N | 비식별 | 선택 | 상대 지원 | API-HLP-09 |
| ADMIN_ACCOUNT | MEMBER_FEEDBACK | handled_by_account_id | 0..1 : 0..N | 1:N | 비식별 | 선택 | 처리 | API-HLP-14 |
| MART | MARKET_VISIT | mart_id | 1 : 0..N | 1:N | 비식별 | 필수 | 방문 | API-MKT-07 |
| VILLAGE | MARKET_VISIT | village_id | 1 : 0..N | 1:N | 비식별 | 필수 | 거래 마을 | API-MKT-07 |
| ADMIN_ACCOUNT | MARKET_VISIT | created_by_account_id | 1 : 0..N | 1:N | 비식별 | 필수 | 등록 | API-MKT-07 |
| MART | MARKET_PRODUCT | mart_id | 1 : 0..N | 1:N | 비식별 | 필수 | 취급 | API-MKT-14 |
| ADMIN_ACCOUNT | MARKET_PRODUCT | updated_by_account_id | 0..1 : 0..N | 1:N | 비식별 | 선택 | 관리 | API-MKT-14 |
| MARKET_PRODUCT | MARKET_PRODUCT_ALIAS | product_id | 1 : 0..N | 1:N | 비식별 | 필수 | 부르는 이름 | API-MKT-03 |
| MEMBER | MARKET_REQUEST | member_id | 1 : 0..N | 1:N | 비식별 | 필수 | 요청 | API-MKT-04 |
| MARKET_VISIT | MARKET_REQUEST | visit_id | 1 : 0..N | 1:N | 비식별 | 필수 | 방문일 요청 | API-MKT-04 |
| MARKET_REQUEST | MARKET_REQUEST_ITEM | market_request_id | 1 : 1..N | 1:N | 비식별 | 필수 | 품목 | API-MKT-04 |
| MARKET_PRODUCT | MARKET_REQUEST_ITEM | product_id | 0..1 : 0..N | 1:N | 비식별 | 선택 | 매칭 품목 | API-MKT-03 |
| MARKET_VISIT | MARKET_VISIT_EVENT | visit_id | 1 : 0..N | 1:N | 비식별 | 필수 | 이력 | API-MKT-13 |
| ADMIN_ACCOUNT | MARKET_VISIT_EVENT | changed_by_account_id | 0..1 : 0..N | 1:N | 비식별 | 선택 | 변경 | API-MKT-13 |
| MARKET_REQUEST | MARKET_REQUEST_EVENT | market_request_id | 0..1 : 0..N | 1:N | 비식별 | 선택 | 이력 | API-MKT-04 |
| MARKET_REQUEST_ITEM | MARKET_REQUEST_EVENT | item_id | 0..1 : 0..N | 1:N | 비식별 | 선택 | 이력 | API-MKT-11 |
| MEMBER | MARKET_REQUEST_EVENT | changed_by_member_id | 0..1 : 0..N | 1:N | 비식별 | 선택 | 변경 | API-MKT-06 |
| ADMIN_ACCOUNT | MARKET_REQUEST_EVENT | changed_by_account_id | 0..1 : 0..N | 1:N | 비식별 | 선택 | 변경 | API-MKT-11 |
| MEMBER | NOTIFICATION | recipient_member_id | 1 : 0..N | 1:N | 비식별 | 필수 | 수신 | API-NTF-01 |
| ADMIN_ACCOUNT | AUDIT_LOG | account_id | 0..1 : 0..N | 1:N | 비식별 | 선택 | 실행 | API-LOG-01 |
| MEMBER | AUDIT_LOG | member_id | 0..1 : 0..N | 1:N | 비식별 | 선택 | 실행 | API-LOG-01 |
| KIOSK_SESSION | AUDIT_LOG | session_id | 0..1 : 0..N | 1:N | 비식별 | 선택 | 실행 | API-LOG-01 |
| MARKET_VISIT | MEMBER_FEEDBACK | market_visit_id | 0..1 : 0..N | 1:N | 비식별 | 선택 | 관련 방문 | 팀 결정 2026-09-18 |
| MEMBER | MARKET_CART | member_id | 1 : 0..N | 1:N | 비식별 | 필수 | 장바구니 | API-MKT-16 |
| MARKET_VISIT | MARKET_CART | visit_id | 1 : 0..N | 1:N | 비식별 | 필수 | 방문일 장바구니 | API-MKT-16 |
| MARKET_REQUEST | MARKET_CART | submitted_request_id | 0..1 : 0..1 | 1:1(선택) | 비식별 | 선택 | 확정 결과 | API-MKT-04 |
| MARKET_CART | MARKET_CART_ITEM | cart_id | 1 : 0..N | 1:N | 식별 | 필수 | 담긴 줄 | API-MKT-17 |
| MARKET_PRODUCT | MARKET_CART_ITEM | product_id | 0..1 : 0..N | 1:N | 비식별 | 선택 | 정식 품목 | API-MKT-16 |
| KIOSK_DEVICE | IDENTITY_ATTEMPT | device_id | 1 : 0..N | 1:N | 비식별 | 필수 | 시도 단말 | 1.5 S3 |
| MEMBER | IDENTITY_ATTEMPT | member_id | 0..1 : 0..N | 1:N | 비식별 | 선택 | 대상 회원 | API-ACC-04 |
| KIOSK_SESSION | IDENTITY_ATTEMPT | session_id | 0..1 : 0..N | 1:N | 비식별 | 선택 | 세션 | API-ACC-03 |
| KIOSK_DEVICE | DEVICE_MEMBER_LOCK | device_id | 1 : 0..N | 1:N | 식별 | 필수 | 단말 잠금 | 1.5 S2 |
| MEMBER | DEVICE_MEMBER_LOCK | member_id | 1 : 0..N | 1:N | 식별 | 필수 | 대상 회원 | 1.5 S2 |
| DRAFT | PENDING_SAVE | draft_id | 1 : 0..N | 1:N | 비식별 | 필수 | 확인 대기 | API-SES-07 |
| MEMBER | PENDING_SAVE | member_id | 1 : 0..N | 1:N | 비식별 | 필수 | 주민 | API-SYS-02 |
| NOTICE_VERSION | COLLECTED_SOURCE | converted_notice_id, converted_version_no | 0..1 : 0..N | 1:N | 비식별 | 선택 | 공지로 옮김 | API-SRC-04 · v15.3 |
| WELFARE_PROGRAM | COLLECTED_SOURCE | converted_program_id | 0..1 : 0..N | 1:N | 비식별 | 선택 | 사업으로 옮김 | API-SRC-04 · v15.3 |
| **MEMBER** | WELFARE_INTEREST | member_id | 1 : 0..N | 1:N | 식별 | 필수 | 관심 등록 | **[v15.4]** API-INF-08 |
| **WELFARE_PROGRAM** | WELFARE_INTEREST | program_id | 1 : 0..N | 1:N | 식별 | 필수 | 관심 대상 | **[v15.4]** API-INF-08 |

---

# 6. N:M 관계 검토

| **N:M 관계** | **발견 API** | **중간 엔터티** | **필요 여부** | **검토 내용** |
| --- | --- | --- | --- | --- |
| 관리자 계정 ↔ 마을 | 1장 권한 검사, API-ACC-02 | ACCOUNT_VILLAGE | 필요 | 한 계정이 여러 마을, 한 마을에 여러 계정을 담당합니다. |
| 공지 ↔ 마을 | API-NTC-06 target_village_ids, API-NTC-01 | NOTICE_TARGET_VILLAGE | 필요 | 공지 하나를 여러 마을에 게시합니다. |
| 사업 ↔ 지역·마을 | API-INF-03 target_region_codes[]·target_village_ids[] | PROGRAM_TARGET_AREA | 필요 | 지역 코드와 마을을 같은 구조로 담습니다. |
| 품앗이 모집 ↔ 주민(지원자) | API-HLP-05·07·12 | HELP_APPLICATION | 필요 → 독립 엔터티 | 지원 상태·참석 여부·겹침 전환을 가지며 이용 후기·건의가 참조합니다. |
| 방문 일정 ↔ 주민(요청자) | API-MKT-04·10 | MARKET_REQUEST | 필요 → 독립 엔터티 | 요청 시각·메모를 가지고 품목이 딸립니다. |
| 요청 ↔ 품목 | API-MKT-04·11·12 | MARKET_REQUEST_ITEM | 필요 | 수량·규격·상태·회신·수령 결과가 줄 단위로 붙습니다. |
| 회원 ↔ 정보 항목(11분류) | API-MBR-01·04, API-INF-01 | MEMBER_CATEGORY_VALUE | 필요 | 항목마다 값 상태·출처·확인일이 달라 행으로 나눕니다. |
| 단말 ↔ 회원(잠금) | API-ACC-03, 1.5 S2 | DEVICE_MEMBER_LOCK | 필요 | 한 단말에서 한 회원에게만 걸리는 잠금이라 두 키의 조합이 필요합니다. |
| 방문 일정 ↔ 주민(장바구니) | API-MKT-16·17 | MARKET_CART | 필요 → 독립 엔터티 | 주민·방문일당 제출 전 장바구니는 하나이고, 신청하면 닫힌 뒤 새 장바구니가 생깁니다. 담긴 줄과 만료 시각을 가집니다. |
| 품목 ↔ 부르는 이름 | API-MKT-03 상품 매칭 | MARKET_PRODUCT_ALIAS | 필요(1:N) | 한 품목을 여러 이름으로 부르므로 별칭을 행으로 둡니다. |
| **주민 ↔ 복지 사업(관심)** | API-INF-08·09, API-STS-01 | WELFARE_INTEREST | 필요 (v15.4) | 한 주민이 여러 사업을, 한 사업을 여러 주민이 담습니다. 담은 시각·취소 시각이 붙어 연결 엔터티로 둡니다. 두 키의 조합이 곧 기본키라 대리키를 두지 않습니다. |

---

# 7. 정규화

| **검토 대상** | **유형** | **결정** | **이유** |
| --- | --- | --- | --- |
| 품목 예상 단가(expected_unit_price) | 표시하기로 변경(2026-09-20) | MARKET_PRODUCT와 MARKET_REQUEST_ITEM에 저장 | 물품마다 예상 단가를 보여주고 합계는 「예상 가격」으로 표시합니다. 가격이 바뀔 수 있어 요청 당시 단가를 품목 줄에 스냅샷으로 남깁니다. 결제는 그대로 방문일 현장 처리입니다. |
| 장바구니와 요청 품목 | 비슷해 보이는 두 구조 | 둘 다 유지 | 장바구니는 확정 전이라 마감 뒤 지워지고, 요청 품목은 마트 회신·수령이 쌓이는 기록입니다. 생명주기가 다릅니다. |
| 본인 확인 실패 횟수 | 단말별 · 계정 합계 두 가지 | 둘 다 저장 | 단말 잠금은 DEVICE_MEMBER_LOCK, 계정 잠금은 MEMBER.pin_failed_total로 판단합니다. 하나로 합치면 공용 단말에서 남의 계정을 잠글 수 있습니다. |
| 목록에 없던 요청 품목 집계 | 파생 | 저장하지 않음 | 요청 기록에서 이름별로 세어 계산합니다(API-MKT-19). |
| 대시보드 숫자 | 파생 | 저장하지 않음 | 모집·지원·방문·후기 기록에서 계산합니다(API-DSH-01). |
| 나이 | 파생 | 저장하지 않음 — birth_date와 사업 기준일로 계산 | v6 회원 정보 데이터 구조가 명시한 규칙입니다. |
| 지원 인원·남은 자리(applied_count) | 파생 | 저장하지 않음 — APPLIED 지원 수를 세어 계산 | 정원 검사는 모집 행을 잠그고 같은 트랜잭션에서 셉니다(API-HLP-05). |
| 품앗이 기록(받은 도움·준 도움) | 파생 | 저장하지 않음 — ATTENDED 지원을 집계 | 팀결정 4.3의 계산식을 그대로 씁니다(API-HLP-04). |
| 품목별 취합표 | 파생 | 저장하지 않음 — line_key로 묶어 합산 | API-MKT-09는 조회 시 계산합니다. |
| 전화번호 가린 값(phone_masked) | 파생 | 저장하지 않음 — 원본에서 만들어 응답 | API-NTF-01은 가린 값만 내보냅니다. |
| 결제·환불 상태 | 해당 없음 | 두지 않음 | 결제는 방문일 현장 처리라 시스템 밖입니다(3.5). |
| 대체품 상태 | 해당 없음 | 두지 않음 | 품절이면 그 품목만 취소합니다(v3 결정). |
| 검색 색인(program_index) | 파생 | 저장하되 원본과 분리 — 재색인으로 다시 만들 수 있음 | 원문은 welfare_program, 색인은 API-INF-06이 갱신합니다. |
| 지원 마감 시각·요청 마감 시각 | 설정값에서 계산 | 계산 결과를 각 모집·방문에 저장(스냅샷) | 설정값이 바뀌어도 이미 올라간 모집·방문의 마감은 그대로여야 합니다. |
| underfilled(인원 부족 마감) | 파생처럼 보이지만 시점 사실 | 마감 시점 값을 저장 | 마감 뒤 지원 취소가 생겨도 '그때 부족했다'는 사실은 바뀌지 않습니다. |
| 현재 버전 번호(notice.current_version_no, member.profile_version, help_request.request_version) | 파생(최대 버전) | 유지 | 동시 수정 검사(expected_version)의 기준값입니다. |
| 회원 정보 11분류 | EAV 구조 | 분류·항목을 키로 유지 | 항목 목록이 회원 등록 내용 문서에 있고 팀 확정 전이라, 컬럼 고정 대신 행으로 둡니다. |
| 동의 대상(member / registration) | 배타적 외래키 | 두 참조를 유지하되 둘 중 하나만 채움 | 현장 신청 단계에서 받은 동의를 등록 확정 뒤 회원에 이어 붙입니다(API-MBR-01). |
| 이력 엔터티의 대상(help_event·market_event) | 배타적 외래키 | target_type과 대상별 외래키를 함께 유지 | 한 표에서 모집·지원·방문·요청·품목 이력을 함께 보기 위한 선택입니다. |
| audit_log의 대상 | 다형 참조 | 외래키를 두지 않고 target_type·target_id로 기록 | 저장이 일어나는 모든 API가 대상이라 참조 무결성을 걸 수 없습니다. |
| 초안(draft) | 임시처럼 보이지만 확정 필요 | DB에 저장하고 만료 시각으로 정리 | 저장 실패 뒤 결과를 다시 확인하려면(API-SES-07) 초안이 남아 있어야 합니다(팀 결정 2026-09-18). |
| 대화 턴(session_turn)의 발화 원문 | 개인정보 | 실패한 턴만 원문을 남김 | 성공한 대화의 말은 남기지 않습니다(팀 결정 2026-09-18). |
| 상태 이력 | 한 표에 여러 대상 | 대상별로 넷으로 나눔 | 모집·지원·방문·요청이 각각 다른 상태 코드를 쓰고 빈 칸이 생겨 나눴습니다(팀 결정 2026-09-18). |
| 장바구니·요청의 예상 합계 | 파생 | 저장하지 않음 — 예상 단가 × 수량으로 계산 | 조회할 때 계산해 「예상 가격」으로 표시합니다. 목록에 없는 물건은 단가가 없어 합계에서 빠지고, 빠진 개수를 함께 알려줍니다. |
| 목록에 없던 요청 품목 집계 | 파생 | 저장하지 않음 — 요청 기록에서 계산 | API-MKT-19는 조회할 때 셉니다. |
| 마을 대시보드 숫자 | 파생 | 저장하지 않음 — 모집·지원·요청에서 계산 | API-DSH-01은 저장된 값을 세어 보여줍니다. |
| **복지 관심 취소** | 삭제 vs 상태 표시 (v15.4) | 행을 지우지 않고 cancelled_at으로 표시, 다시 담으면 같은 행을 되살림 | 9장 「취소·철회는 지우지 않고 상태로 남긴다」 규칙. 기본키(member_id + program_id)가 같아 되살리면 중복이 생기지 않습니다. API-INF-09는 HTTP DELETE지만 CRUD는 U입니다. |
| **복지 관심 상태(INTERESTED · APPLICATION_CLOSED)** | 파생 (v15.4) | 저장하지 않음 — WELFARE_PROGRAM.application_end와 오늘 날짜로 계산 | 신청 마감이 지나면 저절로 바뀌는 값이라 저장하면 매일 갱신해야 합니다(3.11). |
| **관심 여부(my_interest · interested)** | 파생 (v15.4) | 저장하지 않음 — WELFARE_INTEREST 활성 행(cancelled_at 없음)이 있는지로 계산 | API-INF-07 응답의 버튼 상태용입니다. |
| **공동구매 요청 요약 상태(3.12)** | 파생 (v15.4) | 저장하지 않음 — 품목 줄 item_status로 계산(IN_PROGRESS · ALL_CANCELLED · ENDED) | MARKET_REQUEST에는 상태가 없고 상태는 품목 줄에만 있습니다. 요청 단위 상태를 저장하면 품목 상태와 어긋날 수 있습니다(API-STS-01). |
| **내 신청 현황 건수·정렬(counts · item_status_counts)** | 파생 (v15.4) | 저장하지 않음 — 조회할 때 계산 | API-STS-01은 조회 전용이며 각 도메인 기록을 읽어 모읍니다. 통합 신청 테이블을 따로 두지 않습니다. |

---

# 8. 후보 추출

데이터 저장 기준 항목 → 엔터티·속성·제외

| **번호** | **저장 기준 항목** | **유형** | **엔터티 / 속성** | **판정** |
| --- | --- | --- | --- | --- |
| member | 회원 기본 | MEMBER | 엔터티 |  |
| member_contact | 회원 연락처 | MEMBER_CONTACT | 엔터티(1:0..1로 분리 유지 — 역할별 노출 범위가 다름) |  |
| member_category_value | 회원 정보 분류별 값 | MEMBER_CATEGORY_VALUE | 엔터티(분류·항목 단위 키) |  |
| member_history | 회원 정보 변경 이력 | MEMBER_HISTORY | 엔터티 |  |
| member_registration | 키오스크 현장 등록 신청 | MEMBER_REGISTRATION | 엔터티 |  |
| info_change_request | 정보 수정 요청 | INFO_CHANGE_REQUEST | 엔터티 |  |
| consent | 목적별 동의 | CONSENT | 엔터티 |  |
| consent_withdrawal | 동의 철회 요청·처리 | CONSENT_WITHDRAWAL | 엔터티 |  |
| admin_account | 관리자 계정 | ADMIN_ACCOUNT + ACCOUNT_VILLAGE | 담당 마을 다중값을 연결 엔터티로 분리 |  |
| admin_session | 관리자 토큰 | ADMIN_SESSION | 엔터티 |  |
| kiosk_session | 키오스크 세션 | KIOSK_SESSION | 엔터티 |  |
| session_turn | 대화 턴 | SESSION_TURN | 엔터티 — 인식·처리에 실패한 턴만 원문 저장(팀 결정 2026-09-18) |  |
| draft | 초안 | DRAFT | 엔터티 — DB에 저장하고 만료 시각으로 정리(팀 결정 2026-09-18) |  |
| welfare_program | 사업 정보 | WELFARE_PROGRAM + PROGRAM_TARGET_AREA | 대상 지역·마을 다중값 분리 |  |
| program_condition | 사업 조건 | PROGRAM_CONDITION | 엔터티(조건 종류별 행, 제외 조건 포함) |  |
| program_index | 검색 색인 | PROGRAM_INDEX | 파생 자료 — 재색인으로 다시 만들 수 있음 |  |
| info_answer_log | 안내 기록 | INFO_ANSWER_LOG | 엔터티 |  |
| notice | 공지 | NOTICE + NOTICE_TARGET_VILLAGE | 대상 마을 다중값 분리 |  |
| notice_version | 공지 버전 | NOTICE_VERSION | 엔터티 |  |
| notice_qna | 검토된 Q&A | NOTICE_QNA | 엔터티 |  |
| notice_event | 공지 이력 | NOTICE_EVENT | 엔터티 |  |
| help_request | 품앗이 모집 | HELP_REQUEST | 엔터티 |  |
| help_application | 품앗이 지원 | HELP_APPLICATION | 연결 엔터티(모집 ↔ 주민) — 상태를 가져 대리키로 승격 |  |
| help_request_event | 품앗이 모집 이력 | HELP_REQUEST_EVENT | 엔터티 — 대상별로 나눔(팀 결정 2026-09-18) |  |
| help_application_event | 품앗이 지원 이력 | HELP_APPLICATION_EVENT | 엔터티 — 대상별로 나눔 |  |
| member_feedback | 이용 후기·건의 | MEMBER_FEEDBACK | 엔터티 — 품앗이·공동구매 후기와 건의를 함께 담음 |  |
| market_visit | 마트 방문 일정 | MARKET_VISIT | 엔터티 |  |
| market_product | 자주 찾는 품목 | MARKET_PRODUCT (+ MARKET_PRODUCT_ALIAS 제안) | 규격 4항목을 컬럼으로 분리, 부르는 이름은 별도 엔터티 제안 |  |
| market_request | 공동구매 요청 | MARKET_REQUEST | 엔터티 |  |
| market_request_item | 요청 품목 | MARKET_REQUEST_ITEM | 엔터티 |  |
| market_visit_event | 방문 일정 이력 | MARKET_VISIT_EVENT | 엔터티 — 대상별로 나눔 |  |
| market_request_event | 요청·품목 이력 | MARKET_REQUEST_EVENT | 엔터티 — 대상별로 나눔 |  |
| notification | 문자 발송 기록 | NOTIFICATION | 엔터티 |  |
| audit_log | 실행·오류 로그 | AUDIT_LOG | 엔터티 |  |
| app_config | 설정값 | APP_CONFIG | 엔터티 |  |
| (없음) | 장바구니 — 확정 전 담아 두는 묶음 | MARKET_CART + MARKET_CART_ITEM | 신규(v11 5.9.1): 확정 전 상태라 요청과 분리 |  |
| (없음) | 본인 확인 시도·단말 잠금 | IDENTITY_ATTEMPT + DEVICE_MEMBER_LOCK | 신규(v11 1.5 S2·S3): 단말 단위 잠금과 단말 제한의 근거 |  |
| (없음) | 저장 확인 대기 | PENDING_SAVE | 신규(v11 5.2.2): 저장 결과를 끝내 확인하지 못한 건 |  |
| help_event | 품앗이 이력 | HELP_REQUEST_EVENT + HELP_APPLICATION_EVENT | 대상별로 나눔(팀 결정 2026-09-18) |  |
| market_event | 공동구매 이력 | MARKET_VISIT_EVENT + MARKET_REQUEST_EVENT | 대상별로 나눔(팀 결정 2026-09-18) |  |
| help_complaint | 불만 메모 | MEMBER_FEEDBACK | 이용 후기·건의로 다시 정의. 품앗이와 공동구매 모두 대상 |  |
| (부록 C) | 크롤링·문서 수집 자료 | COLLECTED_SOURCE | 10월 1일 이후 일정이라 이번 ERD에서는 조건부로만 둠 |  |
| (없음) | 마을 — village_id를 모든 도메인이 참조 | VILLAGE | 신규 제안: 참조 대상이 없으면 마을 이름·지역 코드를 둘 곳이 없음 |  |
| (없음) | 마트 — 계정 소속·방문 일정 주체 | MART | 신규 제안: admin_account의 소속 마트와 market_visit이 가리킬 대상 |  |
| (없음) | 키오스크 단말 — 단말 키 해시·마을 | KIOSK_DEVICE | 신규 제안: 1장 단말 인증 규칙(X-Kiosk-Key)을 저장할 곳 |  |
| (없음) | 품목 부르는 이름 | MARKET_PRODUCT_ALIAS | 신규 제안: API-MKT-03 상품 매칭의 근거 자료 |  |
| (없음) | 장바구니와 담긴 줄 | MARKET_CART · MARKET_CART_ITEM | 신규: 확정 전 담아 두는 묶음(5.9.1). 목록에 없는 물건도 여기에 담김(5.9.2) |  |
| (없음) | 본인 확인 시도와 단말 잠금 | IDENTITY_ATTEMPT · DEVICE_MEMBER_LOCK | 신규: 단말 단위 잠금(1.5 S2)과 단말 제한(1.5 S3)을 판단할 근거 |  |
| (없음) | 저장 확인 대기 | PENDING_SAVE | 신규: 저장 결과를 끝내 확인 못 한 건(5.2.2 · API-SYS-02) |  |
| (없음) | 수집 자료 | COLLECTED_SOURCE | 조건부: 크롤링·문서 올리기(부록 C, 10월 1일 이후) |  |
| (없음) | **복지 관심 — 「나중에 보기」로 담은 사업** | WELFARE_INTEREST | 신규(v15.4 · 팀 결정 2026-10-13): 회원–사업 연결 엔터티. 신청 여부는 담지 않음 |  |
| (없음) | **내 신청 현황 — 여러 신청을 한 목록으로** | (엔터티 아님) | 제외(v15.4): 각 도메인 기록에서 조회할 때 모음(API-STS-01). 별도 통합 신청 테이블을 두지 않음 |  |

---

# 9. 결정 필요

모델에 넣지 않은 것과 결정 필요

| **항목** | **현재 상태** | **확정되면** | **결정 결과** | **담당** |
| --- | --- | --- | --- | --- |
| 이름 목록 노출 범위 | v11 5.1.1 — 지자체 확인 전 | 전체 이름 노출 대신 두 글자 입력 방식으로 갈 경우 MEMBER.name_search_key 사용 방식이 달라집니다 | 폐기 — 본인 확인을 생년월일 + 4자리로 확정(2026-09-24). MEMBER.name_search_key 삭제 확정(2026-09-28, PM 검토) — 운영 DB 마이그레이션 a1b2c3d4e5f6로 삭제 완료 |  |
| 단말 제한 기준값 | 기본 10분에 5명(v11 1.5 S3) | IDENTITY_ATTEMPT 집계 기준과 APP_CONFIG 키로 확정합니다 |  |  |
| 크롤링·문서 수집 | 10월 1일 이후(부록 C) | COLLECTED_SOURCE와 수집 로그·문서 저장 위치를 그때 확정합니다 | 공지 출처를 지자체 등록·크롤링 두 가지로 확정(2026-09-24). 수집 구현은 10월 1일 이후 |  |
| 이름 목록 노출 | 지자체 확인 전 — 화면에 마을 회원 이름을 보여주는 방식 | 확인되면 API-ACC-04의 응답 범위(첫 글자 목록 · 두 글자 검색)가 정해집니다 | 폐기 — 위와 같음(API-ACC-04 삭제) |  |
| 로그 보존기간·조회 권한 | 7장 — 미결정 | AUDIT_LOG·NOTICE_EVENT의 보존·삭제 정책으로 반영합니다 |  |  |
| 상태 코드 확정 | 3장은 백엔드 초안 | 각 엔터티의 상태 속성 값 목록이 확정됩니다 |  |  |
| 잠금 기준값 | 단말 5회 1분 · 10회 30분 · 합계 15회 계정 잠금(1.5 S2) | 값이 바뀌면 DEVICE_MEMBER_LOCK 판정 기준과 설정값이 바뀝니다 | 확정(2026-09-24): 단말 5회 1분·10회 30분(자동 해제), 합계 15회 이상 계정 잠금(지자체 해제). 「설정값 키」 시트 |  |
| 얼굴 특징값 보관 기간·동의 문안 | 7장 ★ | MEMBER_REGISTRATION.face_embedding의 보존·삭제 시점이 정해집니다 |  |  |
| 별도 보호 정보 조회 권한자 | 7장 — 권한 부여 방식 미정 | MEMBER_CATEGORY_VALUE.is_protected 접근 규칙으로 반영합니다 |  |  |
| 공동구매 운영값 | 7장 — 마감 규칙·시각 | APP_CONFIG 키 목록으로 확정합니다 | 확정(2026-09-24): 방문일 3일 전 18:00 마감, 마감 뒤 변경·취소 불가, 결제는 방문일 현장 |  |
| 품앗이 기록 단위 | 요청자가 결과 보고, 종일 1일·오전/오후 0.5일로 합산(1.5 3번) | 시간 단위 기준이 바뀌면 계산식만 바뀝니다 |  |  |
| 수집 자료 도입 시점 | 부록 C — 10월 1일 이후 | COLLECTED_SOURCE와 수집 로그를 그때 적용합니다 |  |  |
| 마을·마트·단말 기준 자료 | 이 모델에서 신규 제안 | VILLAGE·MART·KIOSK_DEVICE를 v6 Table 목록에 추가할지 확정합니다 |  |  |
| 터치 전환 기준값 | v14 1.6 — 얼굴 인식 실패 횟수·음성 인식 신뢰도 기준 미정 | KIOSK_SESSION.fallback_reason 판정 기준과 APP_CONFIG 키로 확정합니다 |  |  |
| 예상 단가 갱신 주기 | v14 — 마트 담당자가 품목 관리(API-MKT-14)에서 입력 | expected_price_as_of가 오래된 품목을 어떻게 표시할지(숨김·안내 문구) 정합니다 |  |  |
| 얼굴 인식 로그인 API | G3 이후 — 도입 관문 미정 | KIOSK_SESSION.identity_method = FACE 경로와 IDENTITY_ATTEMPT 기록 방식을 정합니다 |  |  |
| 무응답·이탈 종료 기준값 | v15 5.2.3 신규 | KIOSK_SESSION.end_reason(no_response·no_touch·leave) 판정 기준 | 확정(2026-09-24): 질문 뒤 90초 → 「계속 이용하시겠어요?」 → 20초 이상 대기, 얼굴 사라짐 10초, 서버 안전망 10분 |  |
| 이장님 공지 검토를 게시 조건으로 둘지 | v15 7장 — 임시안: 선택 | NOTICE_VERSION.review_status·reviewed_by_account_id 게시 조건이 달라집니다 |  |  |
| MARKET_REQUEST.request_key | v15 — cart_id 방식으로 쓰지 않게 됨 | 삭제하면 속성 수는 그대로(KIOSK_SESSION.last_activity_at 추가와 상쇄) | 삭제(2026-09-24). 터치 주문 중복 방지는 MARKET_CART.submitted_request_id(UK), 음성 주문은 DRAFT.submitted_ref가 맡음 |  |
| 세션 만료 시각 저장 위치 | v15 1장 세션 만료 — 마지막 호출 + 10분 | KIOSK_SESSION에 속성 추가 여부 | DB에 둠(2026-09-24) 결정이었으나, [백엔드 수정] 261102 — 실제 구현은 Redis 세션 키 TTL(슬라이딩)로 바뀜. KIOSK_SESSION.last_activity_at 컬럼은 추가되지 않았고, 1분마다 도는 session_reaper가 Redis 키가 사라진 세션만 DB에서 정리한다. 이 결정의 "세션 만료용 Redis는 두지 않음"은 더 이상 유효하지 않음 — 1장·3.3절도 코드에 맞춰 함께 고침 |  |
| MARKET_CART 유일 제약 | v15 — 제출 뒤 새 장바구니 생성 | 주민·방문일 유일 제약을 없애고 「제출 전 장바구니는 하나」를 규칙으로 관리 | 확정(2026-09-24): uk(member_id, visit_id) 삭제. 물리 설계(PostgreSQL)는 부분 유일 인덱스 (member_id, visit_id) WHERE submitted_request_id IS NULL로 강제(v15.2 — open_flag 생성 컬럼 대신) |  |
| 지원 취소 마감 | v15 — API-HLP-07 설명(마감 뒤 취소는 문자 알림)과 오류표(마감 이후 409)가 서로 다름 | HELP_APPLICATION 취소 판정 · HELP_APPLICATION_EVENT(취소) | 확정(2026-09-27, 팀 결정 2026-09-24 재확인): 지원 마감(HELP_REQUEST.apply_deadline_at, 정각 포함) 뒤 취소 불가 — HELP_DEADLINE_PASSED, next_action none. 다시 허용할지는 10/1 이후 검토 |  |
| 결과 보고 정정 기한 표시 | v15 — correctable_until이 결과 보고 응답에만 있음 | 내 기록 목록(MVP-19)·상세(API-HLP-06) 응답 | 확정(2026-09-27): 속성 추가 없이 계산 — HELP_REQUEST_EVENT(change_type=결과 보고)의 가장 이른 occurred_at + help.result_correction_days. MVP-16·MVP-19·API-HLP-06 공통 |  |
| SESSION_TURN.input_channel 기본값 | v15.2 — 기본값 VOICE(KIOSK_SESSION.input_mode는 TOUCH) | 두 입력 방식 기본값이 같아짐 | 확정(2026-09-28, PM 검토): 기본값 TOUCH. G3(10/1 시연)는 전부 터치 | 백엔드 |
| MEMBER_REGISTRATION.face_embedding 필수 여부 | v15.2 — NOT NULL(G3 회원 등록이 막힘) | G3는 얼굴 없이 등록 | 확정(2026-09-28, PM 검토): NULL 허용. 값이 있으면 CONSENT(purpose=biometric, agreed=true) 필수 — 애플리케이션에서 강제 | 백엔드 |
| CONSENT 연결 대상·동의 시각 | v15.2 — member_id·registration_id 동시 NULL/동시 값 가능, agreed_at 기본값 현재 시각 | 동의 행의 주인이 하나로 고정되고, 동의하지 않은 행에는 시각이 없음 | 확정(2026-09-28, PM 검토): CHECK((member_id IS NOT NULL) <> (registration_id IS NOT NULL)) 추가, agreed_at 기본값 삭제(agreed=true일 때 애플리케이션이 채움) | 백엔드 |
| NOTICE_VERSION.reviewed_at 기본값 | v15.2 — 기본값 현재 시각(검토 전 초안에도 찍힘) | 검토 완료 시각만 남음 | 확정(2026-09-28, PM 검토): 기본값 삭제. 검토가 끝났을 때만 채움 | 백엔드 |
| COLLECTED_SOURCE 변환 결과 | v15.2 — converted_ref 자유 문자열(외래키 없음) | 수집 자료와 공지·복지 사업이 외래키로 연결됨 | 확정(2026-09-28, PM 검토): converted_ref 삭제 → converted_notice_id·converted_version_no(NOTICE_VERSION 복합 외래키)·converted_program_id(WELFARE_PROGRAM 외래키) + CHECK(둘 중 하나만, 공지 id·버전은 함께) | 백엔드 |
| **복지 관심 저장 위치** | v15.4 — 원안(2026-10-13)에 저장소 없음 | 관심 등록·취소와 내 신청 현황(welfare)이 읽을 곳이 생김 | 확정(2026-10-20, v15.4): WELFARE_INTEREST 신규(PK member_id + program_id), 취소는 cancelled_at | 백엔드 |
| **내 신청 현황 통합 저장 여부** | v15.4 — 원안은 새 API(API-MBR-13) | 통합 신청 테이블을 둘지 | 확정(2026-10-20, v15.4): 두지 않음. API-STS-01이 도메인 기록을 조회할 때 모음 | 백엔드 |
| **대상 지역이 없는 사업** | v15.4 임시안 — 어느 마을에도 보여주지 않음 | PROGRAM_TARGET_AREA를 사업 등록(API-INF-03) 때 필수로 받을지 정해짐 |  | Data·백엔드 |
| **신청 기간이 끝난 사업의 관심 등록** | v15.4 임시안 — 막지 않고 APPLICATION_CLOSED로 표시 | 막으면 API-INF-08에 409 오류 코드 신설(속성 변화 없음) |  | PM |
| **회원 삭제·동의 철회 때 관심 기록** | v15.4 임시안 — 맞춤 비교에 쓰지 않으므로 welfare_matching 동의 대상 아님, 회원 삭제 시 함께 삭제 | WELFARE_INTEREST 보존·삭제 정책 |  | PM·Data |
| **끝난 신청 조회 기간** | v15.4 임시안 — status.recent_days = 30일 | 설정값 확정 |  | PM |
| **공용 화면의 복지 관심 노출** | v15.4 임시안 — 제목은 표시, 음성은 「관심 사업 ○건」만 먼저 | WELFARE_INTEREST는 그대로. API-STS-01 문장 규칙만 바뀜 |  | PM·UI·UX |

---

# 10. v15.4 변경 목록 (2026-10-20 · API 명세서 v15.4 반영)

| **#** | **시트** | **바꾼 내용** | **근거** |
| --- | --- | --- | --- |
| 1 | 엔터티 | WELFARE_INTEREST(복지 관심, 정보·공지, 연결) 추가 — PROGRAM_TARGET_AREA 다음 행 | API-INF-08·09 · 팀 결정 2026-10-13 |
| 2 | 속성 | WELFARE_INTEREST 속성 5개 추가(member_id · program_id · interested_at · cancelled_at · updated_at) | API-INF-08·09 · API-STS-01 |
| 3 | 관계·외래키 | MEMBER → WELFARE_INTEREST, WELFARE_PROGRAM → WELFARE_INTEREST 식별 관계 2개 추가 | API-INF-08 |
| 4 | 설정값 키 | status.recent_days(기본 30일) 추가 | API-STS-01 조회 범위 |
| 5 | 엔터티 도출 근거 | VILLAGE · MEMBER · WELFARE_PROGRAM · PROGRAM_TARGET_AREA · HELP_REQUEST · HELP_APPLICATION · MEMBER_FEEDBACK · MARKET_VISIT · MARKET_PRODUCT · MARKET_REQUEST · MARKET_REQUEST_ITEM에 API-INF-07~09 · API-STS-01 근거 추가 | API 명세서 v15.4 9.2 CRUD |
| 6 | 속성 도출 근거 | WELFARE_PROGRAM.how_to_apply(MVP-17 → API-INF-07), application_end · title, VILLAGE.sigungu_code · eupmyeon_code, PROGRAM_TARGET_AREA.target_code에 v15.4 사용처 추가 | API-INF-07 노출 범위 · API-STS-01 |
| 7 | N:M 관계 검토 | 주민 ↔ 복지 사업(관심) 추가 | WELFARE_INTEREST |
| 8 | 정규화 | 복지 관심 취소(상태 표시) · 관심 상태(파생) · 관심 여부(파생) · 공동구매 요청 요약 상태(파생) · 내 신청 현황 건수(파생) 5행 추가 | API 명세서 v15.4 3.11 · 3.12 · API-STS-01 |
| 9 | 후보 추출 | 복지 관심(채택) · 내 신청 현황 통합 테이블(제외) 2행 추가 | API 명세서 v15.4 0.1 |
| 10 | 결정 필요 | 확정 2건(복지 관심 저장 위치 · 통합 저장 안 함) + 미결 5건 추가 | API 명세서 v15.4 8장 |
| 11 | 요약 | 정보·공지 엔터티 11 → 12 · 속성 99 → 104 · 연결 2 → 3, 합계 엔터티 49 → 50 · 속성 431 → 436 · 연결 5 → 6, 외래키 96 → 98 | 위 1~3 |
| — | (변경 없음) | 기존 엔터티의 속성 추가·삭제·이름 변경 없음. MARKET_REQUEST에 상태 속성을 추가하지 않음(요약 상태는 계산) | 정규화 시트 |

**함께 고칠 산출물**

- 논리 데이터 모델 SQL(ERDCloud) — welfare_interest CREATE TABLE · 외래키 2개 추가, 머리 주석 집계를 「테이블 50개 · 컬럼 436개 · 외래키 98개」로 변경 (API 명세서 v15.4 6.6에 SQL 있음)
- ER 다이어그램(draw.io) — MEMBER와 WELFARE_PROGRAM 사이에 WELFARE_INTEREST, 식별 관계 2개
- 데이터베이스 요구사항 분석서 — 엔터티 수·속성 수·관계 수, 정보·공지 도메인 설명
- 운영 DB — Alembic 마이그레이션으로 welfare_interest 생성 + 부분 인덱스 ix_welfare_interest_active (member_id, interested_at DESC) WHERE cancelled_at IS NULL
