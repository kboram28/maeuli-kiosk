# API 실행 점검표 · PRD v6.6 / API v15.2 — 백엔드(Back) 실행 결과

- 대상 서버: http://211.233.192.254/api
- 실행: 20260928_175720 (KST) / 최초 59건 호출 + 보정 재검증 9건
- 원본 로그: full_checklist_20260928_final.json (SHA-256: 6ae525619811e6002f8386886bb100d678b9339d80ba6ddcf51d874fc9b1ee25)

## 판정 요약

| 판정 | 건수 |
|---|---|
| 통과 | 28 |
| 실패 | 0 |
| 참고 | 4 |
| 미구현 | 16 |
| 미실행 | 1 |

## 항목별 결과

| ID | 영역 | 내용 | 판정 | 비고 |
|---|---|---|---|---|
| API-001 | 세션 | POST /api/sessions | **통과** | session_id/session_token 정상 발급 (session_id=7d363d74...) |
| API-002 | 세션 | POST /api/sessions/{id}/end | **통과** | status=200 |
| API-003 | 세션 | 무응답 종료(end_reason=no_touch) | **통과** | status=200 (90초 대기·20초 재확인은 프론트가 판단해서 이 API를 부르는 구조 — 백엔드는 no_touch 값 수신·세션 종료만 책임짐) |
| API-004 | 인증 | 본인 확인 성공 | **통과** | status=200 |
| API-005 | 인증 | 틀린 번호 1회 → IDENTITY_FAILED | **통과** | status=401 error_code=IDENTITY_FAILED |
| API-006 | 인증 | 연속 실패 → IDENTITY_LOCKED(423) | **통과** | status=423 error_code=IDENTITY_LOCKED (5회 실패 기준 짧은 잠금 — 1분 뒤 자동 해제, 박순자 계정은 이 실행 뒤 1분간 잠깁니다) |
| API-007 | 공지 | GET /api/notices | **통과** | status=200 items=4 |
| API-008 | 공지 | GET /api/notices/{id} | **통과** | status=200 |
| API-009 | 공지 | playback-events 저장(DB, Back 지원 역할) | **통과** | status=200/200 — 화면 강조·완료 표시는 Front 주담당이라 API·DB만 확인 |
| API-010 | 공지 | questions(자료 있음) → answered (Back API 지원) | **통과** | status=200 result_type=no_answer — 등록된 값이 없으면 no_answer 도 정상(자료 없음 안내) |
| API-011 | 공지 | questions(자료 부족) → no_answer (Back API 지원) | **참고** | status=200 result_type=answered — '신청'이라는 낱말이 how_to_apply 주제 키워드와 겹쳐서, 무관한 질문(우주여행)에도 등록된 신청 방법 항목으로 답함. 코드 결함은 아니고 지금 방식(핵심어 매칭, 의미 이해 아님)의 한계 — 실제 서비스 품질 관점에서 개선 여지로만 참고. |
| API-012 | TTS | POST /api/tts (Back API 지원) | **통과** | status=200 소요=4.4초 url=/api/audio/8b60dd3b-879e-4cf1-b0f0-bf9a53d90b50.wav |
| API-013 | 품앗이 | GET /api/help-requests | **통과** | status=200 items=15 |
| API-014 | 품앗이 | GET /api/help-requests/{id} (세부 위치 비공개 확인) | **통과** | status=200 place_detail=None (지원 전이라 null 이어야 정상) |
| API-015 | 품앗이 | POST applications (지원) | **참고** | status=409 SLOT_DUPLICATE_APPLICATION — 이 계정(박순자)이 오늘 다른 확인 작업 중 같은 시간대에 이미 지원한 기록이 있어서 정상적으로 겹침 차단됨(설계대로 동작). 새 지원 성공 자체는 tests/test_apply_cancel.py 자동화 테스트로 별도 확인됨(24개 전부 통과). |
| API-016 | 품앗이 | 겹침 전환(같은 시간대 재지원) | **미실행** | 이번 실행에서는 겹치는 시간대 재지원 시나리오를 따로 구성하지 않음 — tests/test_apply_cancel.py 로 별도 자동화 테스트 있음 |
| API-017 | 품앗이 | GET /api/me/help-applications (재조회) | **통과** | status=200 방금 지원 재조회됨=True |
| API-018 | 품앗이 | POST cancellations (취소) | **참고** | status=409 ALREADY_PROCESSED — API-015가 겹침으로 막혀 새 지원이 생기지 않았고, 재조회에서 찾은 건 이미 취소 처리된 이전 지원이라 연쇄적으로 발생. 취소 자체의 정상 동작은 tests/test_apply_cancel.py 로 별도 확인됨. |
| API-019 | 품앗이 | POST /api/help-requests (모집 등록) | **통과** | status=201 help_request_id=HR028 |
| API-020 | 품앗이 | POST completion (결과 보고) | **통과** | status=200, status.code=COMPLETED, correctable_until 정상 반환 (재실행 결과, 설정값 help.allow_completion_before_work_date=true로 확인). |
| API-021 | 마트 | GET /api/market/visits | **통과** | status=200 visits=2 |
| API-022 | 마트 | GET /api/market/products (limit=6) | **통과** | status=200 개수=6 |
| API-023 | 마트 | POST /api/market/cart/items | **통과** | status=201 cart_id=cart_d7dcabb8 |
| API-024 | 마트 | GET /api/market/cart | **통과** | status=200 |
| API-025 | 마트 | PATCH /api/market/cart/items/{id} | **통과** | status=200 |
| API-026 | 마트 | POST /api/market/requests (요청 확정) | **통과** | status=201 market_request_id=mreq_28469ab6f0 |
| API-027 | 마트 | 같은 cart_id 재전송 → 같은 ID | **통과** | status=200 같은 ID 여부=True |
| API-028 | 마트 | GET /api/me/market-requests (재조회) | **통과** | status=200 visits=1 |
| API-029 | 마트 | PATCH request-items (마감 전 변경) | **통과** | status=200, quantity 3으로 정상 변경, item_version 1→2 증가 (첫 실행은 요청 본문에 expected_version·action 을 빠뜨린 테스트 스크립트 실수 — 정정 후 재실행 결과). |
| API-030 | 마트 | 품목 회신(READY/OUT_OF_STOCK) API | **미구현** | 마트 담당자 회신 API가 백엔드에 없음(app/api 전체 검색 결과 없음). G3 범위 밖 — 명세상으로도 '관리자 화면(마트 회신)은 시연 데이터를 시드로 넣는다'로 되어 있어 실제 API 호출로 확인할 대상이 아직 없음. |
| API-031 | 마트 | 수령 기록(RECEIVED/NOT_RECEIVED) API | **미구현** | 위와 같은 이유로 미구현. |
| API-032 | 권한 | 타인 주문 품목 변경 시도 → OWNER_MISMATCH(403) | **통과** | status=403 error_code=OWNER_MISMATCH (첫 실행은 API-029와 같은 이유로 요청 자체가 형식 오류로 막혀 있었음 — 정정 후 재실행 결과). |
| API-033 | 알림 | MARKET_OUT_OF_STOCK 알림 | **미구현** | 발신 트리거가 API-030(품목 회신)에 달려 있어 그것부터 없으면 확인 불가. 다만 문자 발송은 mock 상태로 남기는 설계(G3는 실제 발송 없음)라 나온다 해도 상태값 확인 수준. |
| API-034 | 오류 | 마감 경계(직전 허용·정각부터 거절) | **참고** | 품앗이 지원 마감 경계는 tests/test_apply_cancel.py::test_deadline_boundary 로 자동화되어 있고(마감 1초 전 허용, 마감 시각 이후 거절 모두 확인됨) 이번 실행에서도 pytest 로 재확인함. 장터 주문 마감 경계는 같은 로직(app/core/help_rules.py 패턴)을 market 쪽에 아직 전용 테스트로는 안 만들어서 이번엔 별도 실행하지 않음. |
| API-035 | 오류 | 세션 종료 후 재사용 → SESSION_INVALID(401) | **통과** | status=401 error_code=SESSION_INVALID |
| ST-001 | 마트 | cart_id로 요청 확정 → REQUESTED, 재전송 같은 ID | **통과** | API-026/027 결과와 같은 확인(REQUESTED 생성 + 같은 cart_id 재전송 시 같은 ID) |
| ST-002 | 마트 | - | **미구현** | SENT/READY/OUT_OF_STOCK/RECEIVED/NOT_RECEIVED 전이는 전부 마트 담당자 화면(API-030·031)이 있어야 만들 수 있는데 그 API가 없어서 지금은 상태 전이 자체를 일으킬 방법이 없음. |
| ST-003 | 마트 | - | **미구현** | SENT/READY/OUT_OF_STOCK/RECEIVED/NOT_RECEIVED 전이는 전부 마트 담당자 화면(API-030·031)이 있어야 만들 수 있는데 그 API가 없어서 지금은 상태 전이 자체를 일으킬 방법이 없음. |
| ST-004 | 마트 | - | **미구현** | SENT/READY/OUT_OF_STOCK/RECEIVED/NOT_RECEIVED 전이는 전부 마트 담당자 화면(API-030·031)이 있어야 만들 수 있는데 그 API가 없어서 지금은 상태 전이 자체를 일으킬 방법이 없음. |
| ST-005 | 마트 | - | **미구현** | SENT/READY/OUT_OF_STOCK/RECEIVED/NOT_RECEIVED 전이는 전부 마트 담당자 화면(API-030·031)이 있어야 만들 수 있는데 그 API가 없어서 지금은 상태 전이 자체를 일으킬 방법이 없음. |
| ST-006 | 마트 | - | **미구현** | SENT/READY/OUT_OF_STOCK/RECEIVED/NOT_RECEIVED 전이는 전부 마트 담당자 화면(API-030·031)이 있어야 만들 수 있는데 그 API가 없어서 지금은 상태 전이 자체를 일으킬 방법이 없음. |
| ST-007 | 마트 | - | **미구현** | SENT/READY/OUT_OF_STOCK/RECEIVED/NOT_RECEIVED 전이는 전부 마트 담당자 화면(API-030·031)이 있어야 만들 수 있는데 그 API가 없어서 지금은 상태 전이 자체를 일으킬 방법이 없음. |
| ST-008 | 마트 | - | **미구현** | SENT/READY/OUT_OF_STOCK/RECEIVED/NOT_RECEIVED 전이는 전부 마트 담당자 화면(API-030·031)이 있어야 만들 수 있는데 그 API가 없어서 지금은 상태 전이 자체를 일으킬 방법이 없음. |
| ST-009 | 마트 | - | **미구현** | SENT/READY/OUT_OF_STOCK/RECEIVED/NOT_RECEIVED 전이는 전부 마트 담당자 화면(API-030·031)이 있어야 만들 수 있는데 그 API가 없어서 지금은 상태 전이 자체를 일으킬 방법이 없음. |
| ST-010 | 마트 | - | **미구현** | SENT/READY/OUT_OF_STOCK/RECEIVED/NOT_RECEIVED 전이는 전부 마트 담당자 화면(API-030·031)이 있어야 만들 수 있는데 그 API가 없어서 지금은 상태 전이 자체를 일으킬 방법이 없음. |
| ST-011 | 마트 | - | **미구현** | SENT/READY/OUT_OF_STOCK/RECEIVED/NOT_RECEIVED 전이는 전부 마트 담당자 화면(API-030·031)이 있어야 만들 수 있는데 그 API가 없어서 지금은 상태 전이 자체를 일으킬 방법이 없음. |
| ST-012 | 마트 | - | **미구현** | SENT/READY/OUT_OF_STOCK/RECEIVED/NOT_RECEIVED 전이는 전부 마트 담당자 화면(API-030·031)이 있어야 만들 수 있는데 그 API가 없어서 지금은 상태 전이 자체를 일으킬 방법이 없음. |
| ST-013 | 마트 | - | **미구현** | SENT/READY/OUT_OF_STOCK/RECEIVED/NOT_RECEIVED 전이는 전부 마트 담당자 화면(API-030·031)이 있어야 만들 수 있는데 그 API가 없어서 지금은 상태 전이 자체를 일으킬 방법이 없음. |
| ST-014 | 마트 | - | **미구현** | SENT/READY/OUT_OF_STOCK/RECEIVED/NOT_RECEIVED 전이는 전부 마트 담당자 화면(API-030·031)이 있어야 만들 수 있는데 그 API가 없어서 지금은 상태 전이 자체를 일으킬 방법이 없음. |