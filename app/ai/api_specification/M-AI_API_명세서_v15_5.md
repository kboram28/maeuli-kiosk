# M-AI 마을이 API 명세서

엔드포인트 · 요청 · 응답 · 오류 코드 | 설계안 v15

농촌 고령자를 위한 음성 기반 생활서비스 연결 에이전트

| **문서 정보** |  |
| --- | --- |
| **버전** | v15.5 (2026-10-29 · v15.4 본문 통합 + API-INF-10 등록) — 기준판 v15 (PRD v6.3 대조 · 2026-09-24 팀 결정 반영: 본인 확인 확정, 역할 3종 정리, 품앗이 변경·감원·결과 정정, 공동구매 마감 18:00·마트명·전체 주문 건수, 무응답·이탈 종료 규칙(5.2.3), 주문 제출 cart_id 방식·담당 마을 목록(ACC-05)·품앗이 상세(HLP-17)·방문 일정/상품 분리·내가 올린 모집(HLP-18)·상태 {code,label} 통일·공지 질문/결과 보고 응답 통일·장바구니 전체 비우기(MKT-20)·ALREADY_VERIFIED·세션 만료 연장·단말 일치 검사, 화면 ID를 PRD MA-SC로 통일) |
| **작성일** | 2026-09-18 (수정 2026-09-24 · v15.2 수정 2026-09-27 · v15.3 수정 2026-09-28 · v15.4 추가·변경안 2026-10-19 · v15.5 수정 2026-10-29) |
| **작성** | 백엔드 파트 · 2026-09-18 팀 결정 반영 |
| **상태** | 설계안 — 확인이 필요한 항목과 결정 이력은 「확인·결정 사항 관리대장」에서 관리합니다 |
| **범위** | MVP API 20개(1부, MVP-00~19) · 전체 API 90개(v15.3 86개 + v15.4 3개 + v15.5 1개) · 화면 11종(PRD MA-SC-01~11, 하위 상태 포함) · Table 50종(데이터 사전 v15.5) · 역할 3종(지자체·이장님·마트 담당자) |
| **기준 문서** | M-AI_팀결정_최종정리 MAI-BE-AGR-001 파트 간 협의 항목 (7절 기본값 적용) 회원 등록 내용 정리 (정보 분류 11종) AI마을이 프로젝트 제안서 v8 AI 마을이 PRD v6.3 (2026-09-18) |
| **v15.2 (2026-09-27)** | 프론트 대조 회신 반영 — 읽어 주기(TTS) MVP 사용·경로 유지(M4 보조 경로), 지원 취소는 마감 전까지(마감 뒤 불가 확정), HELP_DEADLINE_PASSED 안내 정리(next_action none), 결과 보고 응답·오류 정리(OWNER_MISMATCH 통일·correctable_until), 내 지원 내역 apply_deadline_at, 내가 올린 모집·내 품앗이 상세 correctable_until, 대기 화면 공개 집계(notice_count·welfare_program_count), 장바구니 기록 문장 정리. 자세한 목록은 맨 뒤 「v15.2 변경 목록」 |
| **v15.3 (2026-09-28)** | PM 데이터 모델 검토 반영 — API-SES-02 input_channel 생략 시 TOUCH, API-MBR-11 얼굴 특징값 선택(G3는 얼굴 인식 없음, 값이 있을 때만 생체정보 동의 필수), 9.1 Table 목록 정리. 엔드포인트·오류 코드 추가·삭제 없음. 자세한 목록은 맨 뒤 「v15.3 변경 목록」 |
| **v15.4 (2026-10-19)** | 팀 결정 2026-10-13 반영 — 내 신청 현황 API-STS-01 확장(복지 관심·요청 단위 요약), 복지 정보 API-INF-07(= MVP-17) 본문 등록, 관심 등록·취소 API-INF-08·09 신규, 상태 3.11·3.12, welfare_interest Table. 새 오류 코드 없음. 추가·변경안으로 따로 있다가 v15.5에서 본문에 합침. 자세한 목록은 맨 뒤 「v15.4 변경 목록」 |
| **v15.5 (2026-10-29)** | v15.4 본문 통합 + API-INF-10 맞춤 안내 조건 값 읽기·채우기 등록(GET 신규 · PUT 소급). 새 오류 코드 없음(기존 PROTECTED_FIELD_DENIED 사용). 자세한 목록은 맨 뒤 「v15.5 변경 목록」 |
| **범위 밖** | 결제·환불(마트 현장 처리), 대체품 협의(v3 삭제 — 품절이면 취소), 농기계 조회·요청(MA-FR-208, MVP 이후로 이동), 이동 플랫폼(G4) |

**목차**

**1부 M1. MVP 범위와 전제**

**1부 M2. 시연 흐름 세 가지**

**M2.1 공지 확인 (본인 확인 없이)**

**M2.2 품앗이 지원 (본인 확인 후)**

**M2.3 마트 주문 신청 (본인 확인 후)**

**1부 M3. 비회원과 회원이 쓰는 범위**

**1부 M4. MVP API 목록**

**1부 M5. MVP API 명세**

**1부 M6. MVP에서 빼는 것과 확인할 점**

**8. 화면 목록**

**9. Table 목록과 API별 화면·CRUD**

**1. 공통 규칙**

**1.1 초안 → 확인 → 확정 흐름**

**1.2 API ID 읽는 법**

**1.3 역할별 호출 범위**

**1.4 intent 목록 (모델 ↔ 백엔드 계약)**

**1.5 확정된 운영 규칙**

**1.6 입력 방식 (터치·음성·얼굴)**

**1.7 필드 이름 — 데이터 사전 기준**

**2. 오류 코드**

**2.1 오류 응답 형식**

**2.2 HTTP 상태 사용 원칙**

**2.3 오류 코드표**

**2.4 모든 API에 공통으로 생길 수 있는 오류**

**2.5 오류로 보내지 않는 경우**

**3. 상태 코드와 화면 문구**

**3.1 품앗이 모집 (help_request)**

**3.2 품앗이 지원 (help_application)**

**3.3 이용 후기·건의 (member_feedback)**

**3.4 공동구매 방문 일정 (market_visit)**

**3.5 공동구매 요청 품목 (market_request_item)**

**3.6 정보 수정 요청 (info_change_request)**

**3.7 회원 정보 값 상태 (value_status)**

**3.8 공지 종류 (notice category) 신규**

**3.9 회원 등록 신청 상태 (member_registration) 신규**

**3.10 품앗이 시간대 (time_slot) 신규**

**3.11 복지 관심 (welfare_interest) 신규**

**3.12 공동구매 요청 요약 (market_request summary) 신규**

**5. API 명세**

**5.1 ACC · 인증·본인 확인**

**5.1.1 본인 확인 — 번호 4자리 설정 규칙**

**5.2 SES · 키오스크 세션·대화**

**5.2.1 API-SES-07 저장 결과 확인**

**5.2.2 저장 확인 3단계**

**5.2.3 무응답·이탈 종료 규칙**

**5.3 CNS · 동의**

**5.4 MBR · 회원 정보**

**5.4.1 지자체로 넘기는 요청(정보 수정·잠금 해제·번호 재설정)**

**5.4.2 본인 확인 오류 문장**

**5.5 INF · 맞춤 복지·마을정보**

**5.6 NTC · 공지**

**5.7 STS · 서비스 진행 상태**

**5.8 HLP · 품앗이**

**5.8.1 겹침 지원 — 미리보기와 제출**

**5.9 MKT · 공동구매**

**5.9.1 장바구니**

**5.9.2 목록에 없는 물건 요청**

**5.9.3 장바구니·주문 확인 화면**

**5.10 NTF · 문자 알림**

**5.11 LOG · SYS · 실행 로그·상태 점검**

**5.12 관리자 화면 — 대시보드와 권한**

**5.12.1 역할별 권한**

**6. v1 → v2 API 대응표**

**7. 확인 필요 항목**

**부록 C. 10월 1일 이후로 옮긴 것 — 공지·복지 자료 수집**

**8. 화면 목록**

**9. Table 목록과 API별 화면·CRUD**

**9.1 Table 목록 (36종 — 전체 50종은 데이터 사전 v15.5)**

**9.2 API별 화면 · Table · CRUD**

# 1부 M1. MVP 범위와 전제

G3 시나리오 초안(2026-09-18)을 따릅니다. 시연 기본안은 공지 확인 · 품앗이 지원 · 마트 주문 신청 세 가지이고, 각 흐름은 따로 시작해서 따로 끝냅니다.

| **전제** | **내용** |
| --- | --- |
| **입력** | 모두 터치입니다(input_mode = TOUCH). 얼굴 인식과 음성 인식은 MVP에 없습니다. 최종은 얼굴 인식 로그인 + 음성 대화이고, 인식에 실패할 때만 터치로 바꿉니다(1.6). |
| **본인 확인** | 생년월일과 개인 설정 4자리 번호를 터치로 입력합니다(identity_method = PIN, MVP-01). 공지 확인은 본인 확인 없이 이용합니다. |
| **출력** | 화면 글자와 함께 TTS로 읽어 줍니다. 읽기는 일시정지·이어듣기·다시듣기가 됩니다. |
| **데이터** | 시연 마을의 유효한 게시 공지, 공개된 모집, 상품 목록, 가상 회원을 미리 넣습니다(데이터 담당). 가상 자료는 가상이라고 표시합니다. |
| **증명할 것** | 실제 서버에 저장되고, 본인 내역으로 다시 조회되고, 종료하거나 이용자가 바뀌면 앞 사람 내용이 남지 않는 것 |
| **문자** | 보내지 않고 기록만 남깁니다(mock). |
| **범위 밖** | 공급 확정·결제·수령, 개인 조건 자동 비교(G5), 관리자 게시·등록 화면 |

# 1부 M2. 시연 흐름 세 가지

시나리오 초안의 단계표를 API에 붙인 것입니다. 설명 순서는 공지 → 품앗이 → 마트입니다.

## M2.1 공지 확인 (본인 확인 없이)

| **단계** | **주민이 하는 일** | **서버가 하는 일 · API** | **완료 확인** |
| --- | --- | --- | --- |
| **시작** | 화면을 터치하고 공지 보기를 고른다 | 이용 세션을 시작하고(trigger = touch · MVP-00) 그 마을에서 지금 볼 수 있는 공지를 찾는다 · MVP-03 | 유효한 게시 공지만 보인다. 본인 확인을 요구하지 않는다 |
| **선택** | 관심 있는 공지를 고른다 | 고른 공지의 게시 버전과 내용을 준다 · MVP-04 | 제목·내용·출처·기준일이 보이고, 목록과 상세가 같은 공지·같은 버전을 가리킨다 |
| **조건 확인** | 일정·장소·대상 조건을 본다 | 원문에 있는 값과 쉬운 설명을 나눠서 준다 · MVP-04 | 적혀 있는 대상 조건만 보여준다. 없는 항목은 '공지에 안내되어 있지 않아요' |
| **읽기** | 읽어 주기를 쓰고 멈춤·이어듣기·다시듣기를 누른다 | 읽을 문장을 문장 단위로 주고 재생 기록을 남긴다. 읽는 중 공지가 바뀌면 멈추라고 알린다 · MVP-05 | 화면과 음성의 날짜·장소·대상 조건이 같다 |
| **추가 확인** | 언제·어디서·준비물·신청 방법 중 궁금한 것을 누른다 | 등록된 항목이나 검토된 질문·답에서 답을 찾아 준다 · MVP-06 | 답의 근거가 고른 공지의 같은 버전에 연결된다 |
| **자료 부족** | 답이 없는 것을 묻거나 내가 대상인지 묻는다 | 자료가 없다는 사실과 원문 대상 문구·문의처를 준다 · MVP-06 | 없는 자격 조건이나 신청 방법을 만들어 답하지 않는다. 문의처가 없으면 없다고 안내한다 |
| **종료** | 보기를 마친다 | 읽기를 멈추고 세션과 화면 상태를 정리한다 · MVP-02 | 대기 화면으로 돌아가고 앞 사람 내용이 남지 않는다 |

## M2.2 품앗이 지원 (본인 확인 후)

| **단계** | **주민이 하는 일** | **서버가 하는 일 · API** | **완료 확인** |
| --- | --- | --- | --- |
| **본인 확인** | 생년월일과 4자리 번호를 누른다 | 확인되면 세션에 회원을 붙인다 · MVP-01 | 확인에 성공한 뒤에만 개인 기능을 쓴다 |
| **모집 확인** | 공개된 작업의 날짜·장소·내용·현황을 본다 | 지원할 수 있는 모집과 현재 인원을 준다 · MVP-07 | 지금 지원 가능한 모집의 최신 정보가 보인다 |
| **시간대로 고르기** | 오전·오후·종일 중 원하는 시간대의 모집을 고른다 | 고른 모집의 시간대·장소·인원·남은 자리를 준다 · MVP-08 | 고른 모집의 시간대와 조건이 화면과 같다 |
| **지원 확정** | 고른 모집(작업·시간대)을 다시 보고 지원한다 | 저장 직전에 모집 상태와 정원을 다시 확인하고 저장한다. 지원은 바로 인원에 반영된다 · MVP-09 | 저장 결과와 늘어난 인원이 함께 돌아온다 |
| **겹침 처리** | 같은 시간에 이미 지원한 일이 있으면 둘을 비교해 고른다 | 기존 지원과 새 지원을 함께 보여주고, 고른 대로 유지하거나 바꾼다 · MVP-09 | 바꾸다 실패해도 기존 지원이 남는다 (시험 항목) |
| **내역 확인·종료** | 내 지원 내역을 보고 마친다 | 본인 지원만 다시 조회해 준다 · MVP-10 · MVP-02 | 저장된 지원이 다시 보이고 세션이 정리된다 |

## M2.3 마트 주문 신청 (본인 확인 후)

| **단계** | **주민이 하는 일** | **서버가 하는 일 · API** | **완료 확인** |
| --- | --- | --- | --- |
| **본인 확인** | 생년월일과 4자리 번호를 누른다 | 확인되면 세션에 회원을 붙인다 · MVP-01 | 확인한 사용자로 주문 기능을 쓴다 |
| **상품 선택** | 준비된 목록에서 상품과 수량을 고른다 | 상품 이름·규격·예상 단가를 준다 · MVP-18 | 화면에 고른 품목·수량과 서버가 받은 값이 같다 |
| **내용 확인** | 고른 상품과 수량, 예상 가격 합계를 확인한다 | 확인한 내용을 그대로 저장 요청에 씁니다. 합계는 「예상 가격」으로 표시하고 실제 가격은 달라질 수 있다고 알립니다 · MVP-12 | 확인한 내용과 저장 요청의 내용이 같다. 값이 바뀌면 다시 확인한다 |
| **신청 저장** | 주문 신청을 확정한다 | 장바구니 번호(cart_id)로 저장하고 결과를 돌려준다. 같은 장바구니를 다시 보내도 한 번만 저장한다 · MVP-12 | 중복 신청이 생기지 않는다 |
| **내역 확인·종료** | 내 주문 내역에서 방금 신청한 것을 보고 마친다 | 본인 주문만 다시 조회해 준다 · MVP-13 · MVP-02 | 현재 상태가 실제 저장 결과와 같다 |

공급 확정·결제·수령은 이 시연에 넣지 않습니다. 시나리오 초안이 정한 대로 주문 신청 저장과 본인 내역 조회까지 보여줍니다.

# 1부 M3. 비회원과 회원이 쓰는 범위

| **화면** | **비회원(본인 확인 없이)** | **회원(본인 확인 후)** |
| --- | --- | --- |
| 마을 공지·행사 | 공지 목록, 내용, 일정, 대상 조건, 읽어 주기, 추가 질문 | 공지에 더해 내 신청 내역 보기 |
| 복지 정보 | 일반적인 대상 조건과 신청 방법 안내 (MVP-17, 우선순위 B) | 저장된 내 정보로 맞춤 안내 — G5 기능이라 MVP에서는 하지 않음 |
| 품앗이 | 작업 내용, 공개 장소, 일정, 모집 인원 보기 | 지원, 지원 취소(지원 마감 전까지), 내 지원 내역, 결과 보고(우선순위 A). 모집 등록은 우선순위 B |
| 마트 주문 | 상품 사진, 규격, 예상 단가, 방문 일정 보기 | 주문 신청, 수량 변경, 취소, 내 주문 확인 |

# 1부 M4. MVP API 목록

20개입니다. A는 시연에 반드시 필요한 16개, B는 시간이 되면 붙이는 4개입니다(v15: 결과 보고 MVP-16을 A로 올림, 상품 목록 MVP-18·내가 올린 모집 MVP-19 추가). 상태 값은 모든 API에서 status{code, label} 묶음으로 줍니다 — 코드 글자 하나만 주지 않습니다. 경로와 필드 이름은 본문(5장)·데이터 사전 v14와 같습니다. MVP-00·01·02는 본문 API와 같은 API입니다(v14에서 통일).

| **API ID** | **기능** | **Method · Endpoint** | **누가** | **우선** |
| --- | --- | --- | --- | --- |
| **MVP-00** | 세션 시작 (화면 터치) = API-SES-01 | POST /api/sessions | 누구나 | A |
| **MVP-01** | 본인 확인 (생년월일 + 4자리 번호) = API-ACC-03 | POST /api/sessions/{sessionId}/identity/verification | 비회원 → 회원 | A |
| **MVP-02** | 종료 (세션 정리) = API-SES-05 | POST /api/sessions/{sessionId}/end | 누구나 | A |
| **MVP-03** | 공지 목록 | GET /api/notices | 누구나 | A |
| **MVP-04** | 공지 내용 (게시 버전·대상 조건) | GET /api/notices/{noticeId} | 누구나 | A |
| **MVP-05** | 공지 읽기 기록·버전 확인 | POST /api/notices/{noticeId}/playback-events | 누구나 | A |
| **MVP-06** | 공지 추가 질문 (준비물·신청 방법 등) | POST /api/notices/{noticeId}/questions | 누구나 | A |
| **MVP-07** | 품앗이 모집 목록 | GET /api/help-requests | 누구나 | A |
| **MVP-08** | 품앗이 모집 내용 (시간대·현황) | GET /api/help-requests/{requestId} | 누구나 | A |
| **MVP-09** | 품앗이 지원 (겹침 선택 포함) | POST /api/help-requests/{requestId}/applications | 회원 | A |
| **MVP-10** | 내 지원 내역 | GET /api/me/help-applications | 회원 | A |
| **MVP-11** | 마트 방문 일정 | GET /api/market/visits | 누구나 | A |
| **MVP-12** | 주문 신청 | POST /api/market/requests | 회원 | A |
| **MVP-13** | 내 주문 내역 | GET /api/me/market-requests | 회원 | A |
| **MVP-14** | 지원 취소 | POST /api/help-applications/{applicationId}/cancellations | 회원 | B |
| **MVP-15** | 품앗이 모집 등록 | POST /api/help-requests | 회원(요청자) | B |
| **MVP-16** | 품앗이 결과 보고 (참석·불참) | POST /api/help-requests/{requestId}/completion | 회원(요청자) | A |
| **MVP-17** | 복지 정보 목록·내용 = API-INF-07 | GET /api/welfare-programs · /{programId} | 누구나 | B |
| **MVP-18** | 마트 상품 목록 | GET /api/market/products | 누구나 | A |
| **MVP-19** | 내가 올린 모집 (내 기록) | GET /api/me/help-requests | 회원(요청자) | B |

**MVP 보조 경로 (v15.2 — 번호 없음, 서버 구현 기준)** MVP 시연에서 읽어 주기(TTS)와 AI 채팅은 아래 경로를 씁니다. 10월 1일 시연까지 경로를 바꾸지 않습니다. 본문의 API-SES-02(/turns)·API-SES-03(/speech)으로 합치는 일은 G3 이후에 하며, 합칠 때는 미리 알리고 옛 경로를 일정 기간 함께 엽니다.

| **경로** | **기능** | **요청** | **응답** | **오류** |
| --- | --- | --- | --- | --- |
| POST /api/tts | 읽어 주기 — 문장 하나를 음성 파일로 | text · speed(선택) | url(/api/audio/{파일}.wav) | SPEECH_SYNTHESIS_FAILED(502) — 서버 문장 없음, 화면 글자는 그대로 |
| GET /api/audio/{파일} | 만든 음성 파일 받기 (API와 같은 주소) | — | WAV 파일 | 404 |
| POST /api/ai/chat | AI 채팅 (시연 숨은 입력 · 비회원도 사용) | message · session_id · session_token · tts(선택) · thread_id(선택 — 보내지 않으면 세션당 대화 하나) | response · selected_agent · should_end · is_member · audio(없으면 null) | 오류도 대화 문장으로 돌려줌(팝업 없음) |

단말 키(X-Kiosk-Key) 검사는 10월 1일 이후 /api/tts에 붙입니다. 키오스크는 이미 모든 요청에 키를 붙이므로 화면 영향은 없습니다.

# 1부 M5. MVP API 명세

API마다 요청·응답·오류를 한 표로 적었습니다. 필드 이름은 본문 규칙(스네이크 표기)을 따르고, 오류 코드는 2장 오류 코드표를 그대로 씁니다. 오류 응답에는 error_code · next_action과 함께 user_sentences(어르신께 읽어 줄 문장)가 항상 옵니다. 예외는 SESSION_INVALID와 SPEECH_SYNTHESIS_FAILED 두 가지뿐이며, 이 규칙은 아래 MVP API 전부에 적용됩니다.

### MVP-00 세션 시작

| **구분** | **내용** |
| --- | --- |
| **Method · Endpoint** | POST /api/sessions (= API-SES-01) |
| **요청** | trigger: touch · 헤더 X-Kiosk-Key(단말 키로 village_id를 정함) |
| **응답** | session_id · session_token · started_at · identity_status=unverified · input_mode=TOUCH |
| **오류** | DEVICE_UNAUTHORIZED(401) · VALIDATION_FAILED(400) |
| **메모** | 대기 화면을 터치하면 부릅니다. 공지 보기처럼 본인 확인이 필요 없는 흐름도 이 세션 토큰으로 호출합니다. |

### MVP-01 본인 확인

| **구분** | **내용** |
| --- | --- |
| **Method · Endpoint** | POST /api/sessions/{sessionId}/identity/verification (= API-ACC-03) |
| **요청** | birth_date(YYYY-MM-DD) · pin(4자리) — 화면 키패드 입력 |
| **응답** | identity_status=verified · identity_method=PIN · member{member_id, display_name, village_name} · personal_access=true |
| **오류** | IDENTITY_FAILED(401, remaining_attempts) · IDENTITY_LOCKED(423) · VALIDATION_FAILED(400) · ALREADY_VERIFIED(409, 이미 본인 확인이 끝난 세션) |
| **메모** | 같은 마을에서 생년월일+번호가 겹치지 않게 시드를 넣습니다. 번호는 해시(MEMBER.pin_hash)로 저장합니다. 세션 토큰은 MVP-00에서 받은 것을 그대로 씁니다. |

### MVP-02 종료

| **구분** | **내용** |
| --- | --- |
| **Method · Endpoint** | POST /api/sessions/{sessionId}/end (= API-SES-05) |
| **요청** | end_reason: button(종료 버튼) · no_touch(터치 없음 — 5.2.3 규칙 B) · confirmed(저장 안 된 초안이 있을 때, 버튼 종료만) |
| **응답** | status: END · saved_items[] · unsaved_drafts[] |
| **오류** | SESSION_INVALID(401) · CONFIRMATION_REQUIRED(400) |
| **메모** | 세션과 화면 상태를 정리합니다. 사람이 바뀌면 앞 사람 내역이 안 보이는지 확인하는 지점입니다. |

### MVP-03 공지 목록

| **구분** | **내용** |
| --- | --- |
| **Method · Endpoint** | GET /api/notices |
| **요청** | limit(기본 4) · cursor — 마을은 단말 키로 정함 (= API-NTC-01) |
| **응답** | items[{notice_id, version_no, title, category, publish_start, event_date}] · next_cursor |
| **오류** | VALIDATION_FAILED(400) |
| **메모** | 게시 상태이고 게시 기간 안인 공지만 줍니다. 본인 확인을 요구하지 않습니다. |

### MVP-04 공지 내용

| **구분** | **내용** |
| --- | --- |
| **Method · Endpoint** | GET /api/notices/{noticeId} |
| **요청** | 경로: notice_id · version_no(목록에서 받은 값) |
| **응답** | title · version_no · original_text · easy_description · event_date · event_place · target_conditions · preparation · how_to_apply · contact · source · as_of · read_sentences[] |
| **오류** | RESOURCE_NOT_FOUND(404) · NOTICE_UNAVAILABLE(410) |
| **메모** | 값이 없는 항목은 null로 주고 화면이 '공지에 안내되어 있지 않아요'로 표시합니다. 목록과 같은 버전을 가리킵니다. |

### MVP-05 읽기 기록·버전 확인

| **구분** | **내용** |
| --- | --- |
| **Method · Endpoint** | POST /api/notices/{noticeId}/playback-events |
| **요청** | version_no · event(start · pause · resume · replay · complete · fail) · sentence_index |
| **응답** | recorded · latest_version_no · stop_required(true면 재생 중지) |
| **오류** | VALIDATION_FAILED(400) · NOTICE_UNAVAILABLE(410) |
| **메모** | 읽는 도중 공지가 바뀌거나 내려가면 stop_required로 알려 줍니다. 재생 완료를 이해 완료로 표시하지 않습니다. |

### MVP-06 공지 추가 질문

| **구분** | **내용** |
| --- | --- |
| **Method · Endpoint** | POST /api/notices/{noticeId}/questions (= API-NTC-04) |
| **요청** | version_no(필수) · topic(선택: when · where · preparation · how_to_apply · eligibility) 또는 question_text — 둘 중 하나는 필수 |
| **응답** | result_type: answered │ no_answer │ clarify │ changed · answer_sentences[] · evidence{doc_ref, field 또는 qna_id, version_no, as_of} · contact_method · admin_connect_option(true/false) — 규격은 API-NTC-04와 같습니다(v15 통일) |
| **오류** | NOTICE_NOT_SELECTED(400) · VALIDATION_FAILED(400, topic·question_text 모두 없음) · RESOURCE_NOT_FOUND(404) · NOTICE_UNAVAILABLE(410) |
| **메모** | 등록된 항목과 검토된 질문·답 안에서만 답합니다. 없으면 자료가 없다는 사실과 원문 대상 문구·문의처를 줍니다. |

### MVP-07 품앗이 모집 목록

| **구분** | **내용** |
| --- | --- |
| **Method · Endpoint** | GET /api/help-requests |
| **요청** | work_date(선택) · task_type(선택) · time_slot(선택) · include_full(선택, 기본 false) · limit · cursor — 마을은 단말 키로 정함 (= API-HLP-03) |
| **응답** | items[{help_request_id, request_version, work_date, time_slot{code,label}, place, task, task_type, equipment, headcount, applied_count, status{code,label}, apply_deadline_at}] |
| **오류** | VALIDATION_FAILED(400) |
| **메모** | 지원할 수 있는 모집만 기본으로 보여줍니다. 비회원에게는 공개 장소만 줍니다. |

### MVP-08 품앗이 모집 내용

| **구분** | **내용** |
| --- | --- |
| **Method · Endpoint** | GET /api/help-requests/{requestId} (= API-HLP-17) |
| **요청** | 경로: help_request_id |
| **응답** | help_request_id · request_version · task · task_type · work_date · time_slot{code,label}(MORNING · AFTERNOON · ALL_DAY 중 하나) · place · place_detail(요청자 본인, 또는 이 모집에 APPLIED 상태로 지원한 본인에게만. 그 밖에는 null) · headcount · applied_count · remaining_count · equipment · other_notes · apply_deadline_at · status{code,label} · verified일 때 my_application_status |
| **오류** | RESOURCE_NOT_FOUND(404) |
| **메모** | 목록(MVP-07)에서 하나를 눌렀을 때 부릅니다. 모집에 정해진 시간대 하나와 남은 자리를 함께 줍니다. 남은 자리는 저장된 값이 아니라 계산한 값입니다. 공개 장소는 누구나 보고, 세부 위치는 요청자와 지원을 마친 본인만 봅니다 — 본인 확인만 하고 지원하지 않은 회원에게도 가립니다. 요청자 이름·연락처와 다른 지원자 이름은 주지 않습니다. |

### MVP-09 품앗이 지원

| **구분** | **내용** |
| --- | --- |
| **Method · Endpoint** | POST /api/help-requests/{requestId}/applications |
| **요청** | mode(preview · submit) · request_version · confirmed=true(submit일 때) · replace_application_id(선택, 겹칠 때 기존 지원을 이쪽으로 바꾸겠다는 뜻) · note(선택) — 시간대는 모집에 정해져 있어 보내지 않습니다 (= API-HLP-05) |
| **응답** | application_id · status{code: APPLIED} · replaced_application_id(전환한 경우) · request{applied_count, headcount, status{code,label}} |
| **오류** | HELP_FULL(409) · HELP_NOT_OPEN(409) · HELP_DEADLINE_PASSED(409) · SELF_PARTICIPATION(422) · SLOT_DUPLICATE_APPLICATION(409, details에 기존·새 지원) · VERSION_CONFLICT(409) |
| **메모** | 저장 직전에 모집 행을 잠그고 정원을 다시 셉니다. 겹침은 mode=preview에서 conflict{existing, new}로 먼저 보여주고, 주민이 「새 신청」을 고르면 mode=submit + replace_application_id로 다시 부릅니다. 「기존 신청 유지」는 아무 API도 부르지 않습니다. 전환은 한 트랜잭션으로 처리하고 실패하면 기존 지원을 그대로 둡니다. 자세한 규격은 5.8.1을 봅니다. |

### MVP-10 내 지원 내역

| **구분** | **내용** |
| --- | --- |
| **Method · Endpoint** | GET /api/me/help-applications |
| **요청** | status(선택) · limit |
| **응답** | items[{application_id, help_request_id, task, work_date, time_slot{code,label}, place, status{code,label}, applied_at, apply_deadline_at}] |
| **오류** | SESSION_INVALID(401) · IDENTITY_NOT_VERIFIED(403) |
| **메모** | 본인 것만 줍니다. 다른 사람 내역은 조회되지 않습니다. apply_deadline_at(v15.2)은 모집(HELP_REQUEST)에 저장된 지원 마감 시각을 그대로 줍니다 — 화면은 이 값으로 [신청 취소] 버튼과 「○월 ○일 저녁 6시까지」 안내를 그립니다. 마감 판단은 서버가 최종으로 합니다(MVP-14). |

### MVP-11 마트 방문 일정

| **구분** | **내용** |
| --- | --- |
| **Method · Endpoint** | GET /api/market/visits (= API-MKT-01) |
| **요청** | (없음) — 마을은 단말 키로 정함 (= API-MKT-01·02) |
| **응답** | visits[{visit_id, mart_name, visit_date, arrival_time_text, order_deadline_at, status{code,label}}] |
| **오류** | VALIDATION_FAILED(400) |
| **메모** | 방문 일정만 줍니다. 상품은 MVP-18(= API-MKT-02)로 따로 받습니다(v15 결정 — 1부 요약과 5.9 본문을 본문 기준으로 통일). 비회원도 방문 일정을 봅니다. |

### MVP-12 주문 신청

| **구분** | **내용** |
| --- | --- |
| **Method · Endpoint** | POST /api/market/requests (= API-MKT-04 터치 경로) |
| **요청** | cart_id · confirmed=true — 장바구니 번호만 보냅니다(cart_id는 장바구니 API MKT-16·17·18·20 응답에 있음). 품목·수량은 서버가 장바구니(MARKET_CART_ITEM)에서 읽습니다 |
| **응답** | market_request_id · visit{visit_id, visit_date, mart_name} · items[{item_id, product_name 또는 requested_name, quantity, package_unit, expected_unit_price, expected_amount, status{code: REQUESTED}}] · expected_total{amount, label: "예상 가격", excluded_item_count} · requested_at |
| **오류** | VALIDATION_FAILED(400, 빈 장바구니·cart_id 없음) · CONFIRMATION_REQUIRED(400) · OWNER_MISMATCH(403, 남의 장바구니) · RESOURCE_NOT_FOUND(404, 장바구니 없음·만료) · ORDER_DEADLINE_PASSED(409) · VISIT_NOT_OPEN(409) |
| **메모** | 장바구니를 한 트랜잭션에서 요청으로 옮기고, 품목마다 그 시점의 예상 단가(MARKET_REQUEST_ITEM.expected_unit_price)를 남깁니다. 저장하면 MARKET_CART.submitted_request_id에 요청 번호를 적어 그 장바구니를 닫습니다. 같은 방문일에 다시 담으면 새 장바구니(새 cart_id)가 생깁니다. 같은 cart_id가 다시 오면 새로 만들지 않고 처음 만든 요청을 그대로 돌려줍니다(연속 터치 대비 — 별도 request_key 불필요). expected_amount = 예상 단가 × 수량, expected_total은 그 합이며 저장하지 않고 계산합니다. 목록에 없는 물건은 단가가 없어 합계에서 빠지고 excluded_item_count로 알려줍니다. 실제 금액은 방문일에 마트 직원이 현장에서 정산합니다. |

### MVP-13 내 주문 내역

| **구분** | **내용** |
| --- | --- |
| **Method · Endpoint** | GET /api/me/market-requests |
| **요청** | visit_id(선택) |
| **응답** | total_request_count(내 전체 주문 건수) · visits[{visit_id, mart_name, visit_date, status{code,label}, request_count, items[{item_id, item_version, product_name 또는 requested_name, quantity, package_unit, expected_unit_price, expected_amount, status{code,label}, mart_note}], expected_total{amount, label: "예상 가격", excluded_item_count}}] (= API-MKT-05) |
| **오류** | SESSION_INVALID(401) · IDENTITY_NOT_VERIFIED(403) |
| **메모** | 본인 것만 줍니다. 방문일별로 묶어 최근 방문일부터 줍니다(API-MKT-05와 같은 모양). 저장 결과와 화면 상태가 같아야 합니다. 화면 맨 위에 마트명과 전체 주문 건수(total_request_count — 저장하지 않고 계산)를 보여줍니다. |

### MVP-14 지원 취소 (B)

| **구분** | **내용** |
| --- | --- |
| **Method · Endpoint** | POST /api/help-applications/{applicationId}/cancellations (= API-HLP-07) |
| **요청** | confirmed=true · reason(선택) (= API-HLP-07) |
| **응답** | status{code: CANCELLED, label: "지원 취소"} · request{applied_count, headcount, status{code,label}} |
| **오류** | OWNER_MISMATCH(403) · ALREADY_PROCESSED(409) · HELP_DEADLINE_PASSED(409) |
| **메모** | 지원 마감(apply_deadline_at, 작업일 전날 18:00) 전에만 취소할 수 있습니다. 모집 상태(모집 중·인원 참)와 상관없이 같은 규칙입니다. 취소해도 문자를 보내지 않고, 요청자는 현황(API-HLP-15)에서 줄어든 인원을 봅니다. 마감 뒤에는 취소를 받지 않고 HELP_DEADLINE_PASSED를 돌려줍니다(정각 18:00부터 마감 — 지원 MVP-09와 같은 기준). 검사 순서는 본인 지원인지(OWNER_MISMATCH) → 이미 처리됐는지(ALREADY_PROCESSED) → 마감(HELP_DEADLINE_PASSED)입니다(팀 결정 2026-09-24, v15.2 확정). |

### MVP-15 품앗이 모집 등록 (B)

| **구분** | **내용** |
| --- | --- |
| **Method · Endpoint** | POST /api/help-requests |
| **요청** | task · task_type(선택) · work_date(내일 이후) · time_slot · place · place_detail(선택) · headcount(1 이상) · equipment · other_notes · confirmed=true |
| **응답** | request{help_request_id, task, work_date, time_slot{code,label}, place, headcount, applied_count, remaining_count, status{code: RECRUITING, label: "모집 중"}, apply_deadline_at, created_at} — MVP-19 목록의 한 줄과 같은 모양 |
| **오류** | VALIDATION_FAILED(400) · INVALID_WORK_DATE(422) · CONFIRMATION_REQUIRED(400) |
| **메모** | 시나리오에서 '지원'과 다른 흐름으로 구분한 기능입니다. 확정 즉시 모집 중(RECRUITING)으로 공개합니다. 터치 경로는 이처럼 항목을 직접 보내고, 음성 경로는 같은 엔드포인트에 draft_id를 보냅니다(API-HLP-02). 한 요청에 둘을 섞으면 VALIDATION_FAILED입니다. 시연에 넣을지는 팀이 정합니다. 등록이 끝나면 화면은 내 기록(MVP-19)으로 이동해 방금 올린 모집을 맨 위에 보여줍니다. 응답을 목록 한 줄과 같은 모양으로 주므로 프론트는 목록을 다시 부르지 않고 바로 넣어도 됩니다. |

### MVP-16 품앗이 결과 보고

| **구분** | **내용** |
| --- | --- |
| **Method · Endpoint** | POST /api/help-requests/{requestId}/completion (= API-HLP-12) |
| **요청** | mode(report · correct) · results[{application_id, attended}] · confirmed=true |
| **응답** | status{code: COMPLETED, label: "완료"} · mode · attended_count · no_show_count · results[{application_id, applicant_display_name, attended}] · correctable_until · (호환용) counted[{application_id}] — 규격은 API-HLP-12와 같습니다(v15 통일) |
| **오류** | VALIDATION_FAILED(400, 작업일 전·결과가 빠진 지원자·보고 전 정정) · CONFIRMATION_REQUIRED(400) · OWNER_MISMATCH(403, 요청자가 아님) · ALREADY_PROCESSED(409, 취소된 모집·정정 기간 지남·이미 보고한 모집에 다른 내용) |
| **메모** | 요청자만 합니다(이장님은 하지 않음). 요청자가 아니면 지원자라도 OWNER_MISMATCH입니다(v15.2 — NOT_A_PARTY 대신 통일, 서버 구현과 같음). 참석으로 기록된 지원만 내 기록에 들어갑니다. G3 시연에 넣습니다. 같은 내용을 다시 보내면 오류 없이 처음 결과를 돌려줍니다. 결과 보고 후 7일 안에는 같은 API에 mode=correct로 정정합니다(API-HLP-12). correctable_until은 처음 결과 보고 시각 기준이라 정정해도 늘어나지 않습니다. counted[]는 프론트 응답 변환이 정리될 때까지 함께 줍니다. 시연은 작업일이 지난 시드 모집으로 합니다(API-HLP-12). |

### MVP-17 복지 정보 (B)

| **구분** | **내용** |
| --- | --- |
| **Method · Endpoint** | GET /api/welfare-programs · GET /api/welfare-programs/{programId} (= API-INF-07) |
| **요청** | limit(기본 4) · cursor · include_closed(선택, 기본 false) — 마을은 단말 키로 정함 / 경로: program_id |
| **응답** | items[{program_id, title, target_summary, application_start, application_end, application_closed, my_interest}] · next_cursor / title · target_summary · how_to_apply · contact_org · contact_phone · contact_place · application_start · application_end · application_closed · as_of · read_sentences[] · my_interest |
| **오류** | VALIDATION_FAILED(400) · RESOURCE_NOT_FOUND(404) |
| **메모** | 원문에 적힌 대상 조건과 신청 방법을 그대로 보여줍니다. 개인 정보와 자동으로 비교하는 기능은 G5입니다. v15.4에서 본문 API-INF-07로 등록 — 우리 마을 대상 사업만 주고, verified 세션이면 관심 등록 여부(my_interest)를 함께 줍니다(unverified는 null). 상세 규격은 5.5 API-INF-07. |

### MVP-18 마트 상품 목록

| **구분** | **내용** |
| --- | --- |
| **Method · Endpoint** | GET /api/market/products (= API-MKT-02) |
| **요청** | q(선택) · category(선택) · limit(기본 4) · cursor — 마을은 단말 키로 정함 |
| **응답** | products[{product_id, product_name, spec_capacity, spec_package, spec_count, spec_note, category, image_key, expected_unit_price, expected_price_as_of, is_virtual}] · next_cursor — 예상 단가는 참고용입니다(1.5 10번) |
| **오류** | VALIDATION_FAILED(400) |
| **메모** | 방문 일정(MVP-11)과 따로 받습니다. 비회원도 상품을 봅니다. 가상 자료면 is_virtual로 표시합니다. |

### MVP-19 내가 올린 모집 (B)

| **구분** | **내용** |
| --- | --- |
| **Method · Endpoint** | GET /api/me/help-requests (= API-HLP-18) |
| **요청** | status(선택) · limit(기본 4) · cursor |
| **응답** | items[{help_request_id, task, work_date, time_slot{code,label}, place, headcount, applied_count, remaining_count, status{code,label}, apply_deadline_at, correctable_until, created_at}] · next_cursor — 최근 등록 순. correctable_until은 결과 보고한 모집만 값이 있고 나머지는 null (v15.2) |
| **오류** | SESSION_INVALID(401) · IDENTITY_NOT_VERIFIED(403) |
| **메모** | 본인이 올린 모집만 줍니다. 지원 내역(MVP-10)과 함께 「내 기록」 화면을 이룹니다. 모집 등록(MVP-15) 뒤 이 화면으로 이동해 방금 올린 모집을 맨 위에 보여줍니다. 상세는 API-HLP-06. |

# 1부 M6. MVP에서 빼는 것과 확인할 점

본문(6장)에 명세가 있지만 이 기간에는 만들지 않습니다. 발표에서 화면만 있는 것을 저장까지 되는 것처럼 설명하지 않기 위해, 화면 자체를 넣지 않습니다.

| **뺀 것** | **이유** | **언제** |
| --- | --- | --- |
| 얼굴 인식 등록·확인 | 기간이 짧고 동의·보관 정책 미정 | G3 이후 |
| 음성 인식(STT)과 대화 채우기 | 터치로 대신합니다. 읽어 주기(TTS)는 MVP에 씁니다(POST /api/tts — M4 보조 경로). 최종에서는 음성이 기본이고 실패할 때만 터치(1.6) | G3 이후 |
| 개인 조건 자동 비교(맞춤 복지) | 현행 PRD에서 G5 기능 | G5 |
| 관리자 화면(공지 등록·검토·게시, 회원 등록, 마트 회신) | 시연 데이터는 시드로 넣습니다 | G3 이후 |
| 공급 확정·결제·수령 | 마트 현장 처리 | 별도 시나리오 |
| 문자 실제 발송 | 기록만 남깁니다(mock) | 연계 확정 후 |

시나리오 초안이 미합의로 남긴 것 중 백엔드가 먼저 정해야 했던 네 가지입니다. v15에서 주문 정책과 본인 확인 오류 처리를 확정했습니다.

| **미합의 항목** | **지금 문서의 임시안** | **정해야 할 곳** |
| --- | --- | --- |
| 주문 상태·수량·결제 정책 차이 | 확정(v15): 방문일 3일 전 18:00 마감, 방문일 현장 결제, 환불 관여 안 함, 품절은 그 품목 취소 + 문자(1.5 #35·36). MVP 시연은 신청 저장과 본인 조회까지 | PM·마트 담당 |
| 본인 확인 세부 오류 처리 | 확정(v15): 5회 1분 → 10회 30분 → 합계 15회 이상 계정 잠금. 단말 잠금은 자동 해제, 계정 잠금은 지자체 담당자가 해제(1.5 #2) | 7장 확인 필요 항목 |
| 공지 질문 처리 담당 경계 | 등록 항목과 검토된 Q&A 안에서만 백엔드가 답을 만듭니다 | AI·백엔드 |
| 겹침 전환 저장 방식 | 한 트랜잭션으로 전환, 실패 시 기존 지원 유지(MVP-09) | 시험 후 확정 |

**0. v4 → v5 개정 요약**

**1. 공통 규칙**

1.1 초안 → 확인 → 확정 흐름

1.2 API ID 읽는 법

1.3 역할별 호출 범위

1.4 intent 목록

**2. 오류 코드**

**3. 상태 코드와 화면 문구**

**4. API 목록 (가로 쪽)**

**5. API 명세**

5.1 ACC · 인증·본인 확인

5.2 SES · 키오스크 세션·대화

5.3 CNS · 동의

5.4 MBR · 회원 정보

5.5 INF · 맞춤 복지·마을정보

5.6 NTC · 공지

5.7 STS · 서비스 진행 상태

5.8 HLP · 품앗이

5.9 MKT · 공동구매

5.10 NTF · 문자 알림

5.11 LOG · SYS · 실행 로그·상태 점검

**6. v1 → v2 API 대응표**

**8. 화면 목록**

**9. Table 목록과 API별 화면·CRUD**

# 1. 공통 규칙

모든 API에 똑같이 적용되는 약속입니다. 5장의 API별 명세에서는 반복하지 않습니다.

| **항목** | **규칙** |
| --- | --- |
| **인증** | 주민: API-SES-01에서 받은 세션 토큰. 본인 확인 상태(unverified/verified/locked)는 토큰이 아니라 서버 세션 저장소에서 판단합니다. 세션 만료와 단말 일치는 아래 「세션 만료」·「단말 인증」 규칙을 따릅니다. 관리자: API-ACC-01에서 받은 관리자 토큰. 키오스크 단말 인증 방식은 팀 결정 항목(7장)입니다. |
| **역할** | LOCAL_GOV(지자체 담당자 — 기관 공지 담당을 겸함) · VILLAGE_HEAD(이장님 — PRD의 마을운영 관리자) · MART_STAFF(마트 담당자). 역할은 이 3종뿐입니다. 역할별 범위는 1.3 |
| **권한 검사** | 모든 관리자 API는 서버에서 역할 × 담당 지역(마을) × 소속 마트를 검사합니다. 메뉴 숨김만으로 막지 않습니다. |
| **초안과 확정** | 대화로 받는 저장은 모두 **초안(draft) → 확인 → 확정** 두 단계입니다(1.1). 초안은 백엔드가 draft_id로 보관하고(M-5), 확정은 같은 draft_id로 한 번만 저장됩니다(M-10). |
| **중복 방지** | 주민 확정 API는 draft_id(음성 경로)가 중복방지키 역할을 합니다. 같은 draft_id를 다시 확정하면 처음 결과를 그대로 돌려줍니다. 터치 공동구매 주문은 cart_id가 같은 역할을 합니다(MARKET_CART.submitted_request_id). 관리자 일괄 기록(수령 기록 등)은 Idempotency-Key 헤더를 씁니다. |
| **동시 변경** | expected_version이 최신이 아니면 409와 최신 버전을 돌려줍니다. 품앗이 지원의 정원 검사와 저장은 한 트랜잭션에서 처리합니다. |
| **상태 이력** | 상태를 바꾸는 API는 같은 트랜잭션에서 대상별 이력 테이블에 한 줄 남깁니다. 모집 → help_request_event, 지원 → help_application_event, 방문 일정 → market_visit_event, 요청·품목 → market_request_event. 다른 대상의 상태가 함께 바뀌면(모집 취소로 지원이 함께 취소되는 경우 등) 그 대상의 이력도 남깁니다. |
| **상태 표시** | 상태를 돌려줄 때는 코드와 화면 문구를 함께 { "code": "RECRUITING", "label": "모집 중" } 형태로 보냅니다(F-3). 코드 목록은 3장입니다. |
| **확인·안내 문구** | 재질문·확인 문구는 백엔드가 만들고 모델은 그대로 읽습니다(M-4). 한 문장 25자 이내로 나눠 sentences[]에 담습니다(F-8). |
| **시각** | 서버 시각 Asia/Seoul 기준. 응답은 2026-09-25T09:00:00+09:00 형식이고, 날짜만 필요한 값은 2026-09-25입니다. 화면 표시 형식은 프론트 책임입니다(F-11). |
| **상대 시간** | "내일 아홉 시" 같은 표현은 모델이 원문 그대로 넘기고, 백엔드가 세션 시작 시각을 기준으로 실제 날짜·시각으로 바꿉니다(M-2). |
| **목록 조회** | 키오스크 목록은 기본 limit=4(한 화면 선택지 4개 이하 — PRD MA-FR-411·MA-NFR-017), 관리자 목록은 기본 limit=20. cursor로 다음 쪽을 가져옵니다(F-7). 관리자 화면은 updated_since로 10초마다 새 항목만 조회합니다(F-5). 내 신청 현황(API-STS-01)은 limit 최대 20이고, 끝난 신청은 status.recent_days(기본 30일) 안의 것만 줍니다(v15.4). |
| **화면 노출 제한** | 소득·차상위·장애·장기요양 같은 자격 정보 값은 키오스크 화면과 음성으로 내보내지 않습니다. 맞춤 안내 조건 비교에만 씁니다. |
| **오류 응답** | 형식과 코드는 2장을 따릅니다. 저장에 실패하면 성공 문구를 보내지 않습니다. |
| **필드 이름** | 요청·응답 필드 이름은 데이터 사전 v14의 속성 이름을 그대로 씁니다. 예외는 1.7에 모았습니다. |
| **단말 인증** | 키오스크는 API-SES-01을 포함한 모든 키오스크 API 호출에 X-Kiosk-Key 헤더로 단말 키를 보냅니다. 세션은 발급한 단말(device_id)과 마을(village_id)에 묶이고, 이후 호출의 단말 키가 가리키는 단말·마을이 세션과 다르면 SESSION_INVALID(401)로 거절하고 audit_log에 권한 거부로 남깁니다. 서버는 키를 해시로만 저장하고, 키로 village_id를 정합니다. 키가 없거나 폐기되었으면 401 DEVICE_UNAUTHORIZED로 세션을 만들지 않습니다. 키 분실 시 관리자가 폐기 후 재발급합니다. G3는 단말이 1대라 시드 데이터에 키 1개만 넣습니다. |
| **세션 만료** | 주민 세션은 시작 시각 기준으로 끊지 않습니다. 서버는 세션 상태를 Redis에 두고, 인증이 필요한 요청을 받을 때마다 그 Redis 키의 만료 시간을 session.server_idle_minutes(기본 10분)로 다시 늘립니다(슬라이딩 만료). DB(KIOSK_SESSION)에는 마지막 이용 시각을 별도로 저장하지 않습니다. 서버는 1분마다 Redis 키가 이미 사라진(=10분 넘게 호출이 없던) DB 세션을 찾아 end_reason = no_response로 끝냅니다 — DB의 ended_at은 실제 만료 시각이 아니라 이 정리 작업이 발견한 시각이라 최대 1분 늦을 수 있습니다. 만료된 세션 토큰은 SESSION_INVALID(401)입니다. 이용 중 종료는 5.2.3 무응답·이탈 규칙이 먼저 판단하고, 이 만료는 키오스크가 꺼지거나 연결이 끊겼을 때의 안전망입니다. [백엔드 수정] 261102 — 코드(app/core/kiosk.py, app/core/session_reaper.py)와 맞춰 고침: last_activity_at 컬럼·30초 생략 최적화는 실제로 없고, Redis TTL만으로 처리합니다. |

## 1.1 초안 → 확인 → 확정 흐름

품앗이 모집과 공동구매 요청은 여러 항목을 대화로 채우므로 아래 초안 흐름을 씁니다. 모델은 초안을 만들 값만 넘기고, 백엔드가 검사·확인 문구·저장을 맡습니다(제안서 6.2).

입력할 항목이 적은 품앗이 지원(API-HLP-05)과 이용 후기·건의(API-HLP-09)는 초안 대신 같은 API를 mode=preview(확인 문구만 받기) → mode=submit(저장) 순서로 두 번 부릅니다. 정보 수정 요청(API-MBR-07)은 API-SES-02가 만든 요약을 확인한 뒤 한 번에 저장합니다.

| **순서** | **API** | **하는 일** |
| --- | --- | --- |
| ① | API-SES-02 음성 발화 처리 | 발화 → intent·slots 추출. 업무 intent면 next_action = update_draft |
| ② | 도메인별 초안 API (PUT …/drafts/…) | 필수값·마감·정원 검사, 상대 시간 변환, 상품 매칭. missing_fields가 있으면 재질문 문구 반환 |
| ③ | (키오스크 화면) | confirm.sentences를 읽고 confirm.items[]를 큰 글씨로 표시. 수정하면 같은 draft_id로 ②를 다시 호출 |
| ④ | 도메인별 확정 API (POST) | draft_id + confirmed: true로 저장. 저장 성공 후에만 완료 문구 반환 |

**초안 응답 공통 형식**

| {   "draft_id": "drf_7Q2K",   "draft_version": 3,   "complete": false,   "missing_fields": ["headcount"],   "reprompt": { "sentences": ["몇 분이 필요하세요?"] },   "confirm": {     "sentences": ["9월 25일 목요일 아침 9시,", "마을 텃밭 정리에", "한 분을 모집합니다.", "이대로 올릴까요?"],     "items": [ { "field": "work_date", "label": "날짜", "display": "9월 25일(목)" },                { "field": "place", "label": "장소", "display": "마을 텃밭" } ]   },   "expires_at": "2026-09-17T15:30:00+09:00" } |
| --- |

초안은 세션이 끝나면 함께 지워집니다(API-SES-05). 확정 전에는 업무 테이블에 저장하지 않습니다.

## 1.2 API ID 읽는 법

API-HLP-05 = API · 품앗이(HLP) 도메인 · 5번째 API. 제목 옆 **신규** 표시는 v2에서 새로 만든 API, **변경** 표시는 v1에서 요청·응답이 바뀐 API입니다.

## 1.3 역할별 호출 범위

| **도메인** | **지자체 담당자** | **이장님** | **마트 담당자** |
| --- | --- | --- | --- |
| **MBR 회원 정보** | 담당 지역 등록·조회·갱신 | — | — |
| **MBR 정보 수정 요청** | 조회·처리 | — | — |
| **CNS 동의 철회 처리** | 처리 | — | — |
| **INF 사업 정보** | 등록·수정·재색인 | — | — |
| **NTC 공지** | 공지 작성·검토·게시·중단 (기관 공지 담당 겸함) | 담당 마을 공지 검토만 (작성·게시·중단은 하지 않음) | — |
| **HLP 품앗이** | — | 담당 마을 현황 조회만 (모집·지원·변경·결과 보고에 관여하지 않음) | — |
| **HLP 이용 후기·건의** | 이장님이 넘긴 건만 | 조회·처리 | — |
| **MKT 공동구매** | — | 담당 마을 조회만 (회신·수령 기록은 하지 않음) | 거래 마을 방문·회신·수령 |
| **NTF 문자 기록** | 담당 지역 | 담당 마을 품앗이 | 거래 마을 공동구매 |
| **LOG 실행 로그** | 담당 지역 | — | — |

## 1.4 intent 목록 (모델 ↔ 백엔드 계약)

M-1 기본값 5종에 v2 결정으로 2종을 추가했습니다. 추가 2종은 모델 파트 확인이 필요합니다(7장).

| **intent** | **다음 호출** | **비고** |
| --- | --- | --- |
| help_request | API-HLP-01 → API-HLP-02 | 품앗이 모집 |
| help_participation | API-HLP-05 | 품앗이 지원 (대화로 받음) |
| market_order | API-MKT-03 → API-MKT-04 | 공동구매 요청 |
| info_query | API-INF-01 또는 API-INF-02 | 맞춤 복지·마을정보 질문 |
| chat | 없음 (대화만) | 인사·공지 읽기·가벼운 대화 |
| info_change_request **추가** | API-MBR-07 | "내 정보가 바뀌었다" 수정 요청 |
| member_feedback **추가** | API-HLP-09 | 품앗이 불만·요청 메모 |

정의에 없는 intent가 오면 저장하지 않고 chat으로 처리합니다.

## 1.5 확정된 운영 규칙

7장 표의 임시안이 이번에 확정되어 본문 규칙으로 옮깁니다. 값으로 바뀌는 것은 설정값에 둡니다.

| **#** | **항목** | **확정 내용** | **반영 위치** |
| --- | --- | --- | --- |
| **2** | 비밀번호 잠금 | 같은 회원으로 5회 틀리면 그 단말에서 1분 잠금, 10회 틀리면 그 단말에서 30분 잠금이며 두 단말 잠금은 시간이 지나면 자동으로 풀립니다. 계정 잠금은 여기서 더 나아가 '30분 잠금 이후에도 다른 단말을 포함해 합계 15회 이상 틀렸을 때'만 걸고, 지자체로 요청을 넘깁니다. 계정 잠금은 지자체 담당자만 API-MBR-05로 해제합니다(v15 확정). 공용 단말이라 남의 이름으로 장난쳐도 그 사람 계정이 바로 잠기지 않게 하기 위함입니다 | API-ACC-03 · API-MBR-05 · 오류 문장 3종 |
| **5** | 초기 비밀번호 설정 | 회원 등록 때 「얼굴·음성 확인이 어려울 때 쓸 번호를 정해 주세요」로 요청하고 두 번 입력받습니다. 쓸 수 없는 번호·중복을 검사하고, 해시로 저장한 뒤 「번호 설정이 완료됐어요」로 안내합니다 | API-MBR-01 · API-MBR-05 |
| **6** | 실패 누적 기준 | 입력한 생년월일에 해당하는 회원 기준으로 셉니다 | API-ACC-03 |
| **7** | 지원 마감 | 마감일만 받고 시각은 18:00으로 고정합니다. 마감일에 결과 문자를 한 번 보냅니다 | API-HLP-01·02 · NTF |
| **8** | 정원 도달·미달 | 정원이 차면 더 받지 않고, 도달·취소마다 문자를 보내지 않습니다. 마감일에 「찼는지·모자란지」를 한 번 알립니다 | API-HLP-05·15 · NTF |
| **10** | 가격 표시 (v14 변경) | 물품마다 예상 단가를 보여주고, 합계는 「예상 가격」으로 표시합니다. 실제 가격은 달라질 수 있다고 함께 안내합니다("가격은 조금 달라질 수 있어요."). 요청 당시 단가를 품목 줄에 남기고, 결제는 그대로 방문일 현장에서 합니다 | MVP-11~13 · API-MKT-02·04·05·14·17 |
| **14** | 음성 원본 | 음성 파일 원본은 저장하지 않고 폐기합니다. 인식·처리에 실패한 턴의 글자만 남깁니다 | API-SES-02 · session_turn |
| **25** | 문자를 못 본 주민 | 문자와 별개로 로그인한 뒤 「내 주문」·「내 기록」에서 같은 내용을 볼 수 있게 합니다 | API-MKT-05 · API-HLP-04 · MA-SC-05·06·07 |
| **26** | INF 도메인 | G3는 공지·복지 원문 읽어 주기까지입니다. 맞춤 검색과 조건 비교는 G5입니다 | INF 전체 |
| **33** | 대기 화면 | 공지·품앗이·마트 세 가지를 하나씩 돌려 보여줍니다 | API-SES-06 · MA-SC-01(대기) |
| **3** | 품앗이 완료 집계 | 완료 처리는 요청자가 합니다. 참석으로 기록된 지원을 참여 완료로 셉니다. 종일로 받은 사람이 종일만큼 갚았는지 볼 수 있게 시간 단위 합계도 함께 보여줍니다 | API-HLP-04 · API-HLP-12 |
| **34** | 시작 방식 | G3는 화면 터치(trigger=touch)입니다. 착석·얼굴 감지 자동 시작(seat_detected·face_detected)은 최종 데모에서 다룹니다(1.6) | API-SES-01 · MA-SC-01(대기) |
| **35** | 공동구매 마감·변경 (v15) | 요청 마감은 방문일 3일 전 18:00입니다(market.order_deadline_time). 마감 뒤에는 키오스크에서 수량 변경·취소를 받지 않고 방문일 현장 문의로 안내합니다. 품절 회신이 오면 그 품목만 취소하고 요청한 주민에게 문자를 자동으로 보냅니다. 다시 사려면 새 요청으로만 받고 원래 품목과 연결하지 않습니다 | MVP-12 · API-MKT-04·06·07·11 |
| **36** | 결제·환불 (v15) | 결제는 방문일에 마트 담당자가 현장에서 받습니다. 시스템은 결제·환불을 처리하거나 저장하지 않습니다 | 3.5 · 5.9 |
| **37** | 품앗이 모집 변경 (v15) | 요청자가 바꾸면 즉시 적용하고 지원자에게 문자로 알립니다. 지원자는 원하면 취소할 수 있지만 지원 마감 전까지만 됩니다(일반 취소 규칙과 같음). 이장님은 관여하지 않습니다 | API-HLP-11 · API-HLP-07 |
| **38** | 인원 감소 (v15) | 모집 인원을 현재 지원 인원보다 줄이면 먼저 지원한 순서대로 남기고, 늦게 지원한 사람부터 자동 취소한 뒤 문자로 알립니다 | API-HLP-11 |
| **39** | 결과 보고 정정 (v15) | 요청자는 결과 보고 후 7일 안에 참석·불참을 고칠 수 있습니다(help.result_correction_days = 7). 결과 보고는 G3 시연에 넣습니다 | MVP-16 · API-HLP-12 |
| **40** | 모집 공개 (v15) | 모집은 확정 즉시 공개합니다. 공개 범위는 공개 장소(place)와 세부 위치(place_detail, 본인 확인한 지원자만)를 나누는 것으로 처리하고 별도 공개 동의는 받지 않습니다 | MVP-15 · API-HLP-02·03 |
| **41** | 공지 출처·권한 (v15) | 공지는 지자체 담당자가 직접 올린 것과 크롤링으로 모은 것 두 가지입니다(크롤링은 부록 C, 10월 1일 이후). 작성·게시·중단은 지자체 담당자가, 이장님은 담당 마을 공지 검토만 합니다 | 5.6 · 부록 C |
| **42** | G3 범위 조정 (v15) | 버스는 공지 종류 BUS로 원문만 안내하고 구조화된 시간표(MA-FR-403)는 후속입니다. 회원 정보는 이름·생년월일·마을 등 최소 항목만 쓰고 11종 분류는 G5입니다. 농기계(MA-FR-208)는 MVP 이후입니다 | 3.8 · 5.4 · 8장 |
| **43** | 무응답·이탈 종료 (v15) | 질문 안내가 끝나고 90초 동안 대답·터치가 없으면 「계속 이용하시겠어요?」를 묻고 20초 이상 기다린 뒤 로그아웃합니다. 설명·발화 중에는 시간을 세지 않고, 인식·서버 처리 중에는 결과까지 보류합니다. 얼굴이 사라지면 개인 정보를 바로 가리고 10초 안에 얼굴·발화가 돌아오지 않으면 로그아웃합니다. 종료 의사는 기다리지 않고 바로 종료 흐름입니다 | 5.2.3 · API-SES-05 · MVP-02 |

3번의 시간 단위 합계는 오전·오후를 0.5일, 종일을 1일로 세어 받은 도움과 준 도움을 각각 합산합니다. 기준 단위는 팀 확인이 끝나면 설정값으로 둡니다.

## 1.6 입력 방식 (터치·음성·얼굴)

MVP(G3)는 모두 터치로 진행합니다. 최종은 얼굴 인식으로 로그인하고 음성 대화로 주문·품앗이 등록을 하며, 얼굴·음성 인식에 실패했을 때만 터치로 바꿉니다. 어느 방식으로 진행했는지는 세션(KIOSK_SESSION)에 남깁니다.

| **구분** | **MVP (G3)** | **최종** | **실패 시 (최종)** |
| --- | --- | --- | --- |
| **시작** | 화면 터치 — trigger = touch (MVP-00) | 착석·얼굴 감지 — trigger = seat_detected │ face_detected | 감지가 안 되면 화면 터치로 시작(trigger = touch) |
| **본인 확인** | 생년월일 + 4자리 번호 — identity_method = PIN (MVP-01) | 얼굴 인식 — identity_method = FACE (API는 도입 관문이 정해지면 추가) | 얼굴 인식 실패 → 번호 입력(PIN), fallback_reason = FACE_FAILED |
| **업무 입력** | 터치 화면이 1부 MVP API를 직접 부름 (input_mode = TOUCH) | 음성 대화 — API-SES-02 → 초안(1.1) → 확정 (input_mode = VOICE) | 인식 실패·낮은 신뢰도·무응답 → 같은 업무를 터치 화면으로 이어서 진행, input_mode = TOUCH · fallback_reason = STT_FAILED │ LOW_CONFIDENCE │ NO_RESPONSE |
| **종료** | 종료 버튼 — end_reason = button (MVP-02) · 터치 없음 — no_touch (5.2.3) | 종료 발화 — end_reason = speech · 대답 없음 no_response · 이탈 leave (5.2.3) | 종료 버튼 |
| **읽어 주기** | TTS (API-SES-03) | TTS | TTS |

터치로 바꾸는 기준값(얼굴 인식 몇 회 실패, 음성 인식 신뢰도 몇 미만)은 7장 확인 필요 항목이며 정해지면 설정값(APP_CONFIG)에 둡니다. 터치로 바뀐 뒤에도 세션·본인 확인 상태는 그대로 이어집니다.

## 1.7 필드 이름 — 데이터 사전 기준

요청·응답 필드는 데이터 사전 v14 속성 이름을 그대로 씁니다. 모델·프론트는 아래 예외만 알면 됩니다.

| **API에서 쓰는 이름** | **데이터 사전 속성** | **이유** |
| --- | --- | --- |
| status{code, label} | request_status · application_status · item_status · visit_status · feedback_status · publish_status 등 엔터티별 상태 속성 | 모든 상태를 같은 모양으로 돌려주기 위한 공통 규칙(F-3) |
| expected_version (요청) | request_version · version_no · item_version · program_version · profile_version | 동시 수정 검사용 요청 파라미터. 응답에는 사전 이름으로 돌려줌 |
| applied_count · remaining_count · expected_amount · expected_total · help_balance · *_count | 없음 (계산 값) | 저장하지 않고 조회할 때 계산 |
| requester_display_name · display_name · counterpart_display_name | MEMBER.name에서 만듦 | 화면 표시용으로 가공한 이름 |
| replace_application_id (요청) | HELP_APPLICATION.replaced_application_id | 「이 지원을 바꾸겠다」는 요청 값. 응답은 replaced_application_id |
| service_type · service_label | 없음 (API-STS-01 분류 코드) | 여러 엔터티를 한 목록으로 보여주기 위한 분류. MEMBER_FEEDBACK.service_type(품앗이·공동구매)과 이름은 같지만 다른 값입니다 — 후기·건의의 원래 분류는 STS-01 응답에 넣지 않습니다 (v15.4) |
| target_id | application_id · help_request_id · market_request_id · program_id · info_change_request_id · feedback_id | 종류별 기본키를 하나의 이름으로. 값은 각 도메인 API가 쓰는 id 그대로입니다 (v15.4) |
| related_id | HELP_APPLICATION.help_request_id · MARKET_REQUEST.visit_id | 상세 API를 부를 때 필요한 상위 식별자 (v15.4) |
| reference_date | HELP_REQUEST.work_date · MARKET_VISIT.visit_date · WELFARE_PROGRAM.application_end | 「언제 일인지」를 나타내는 날짜를 한 이름으로 (v15.4) |
| occurred_at | HELP_APPLICATION.applied_at · HELP_REQUEST.created_at · MARKET_REQUEST.requested_at · WELFARE_INTEREST.interested_at · INFO_CHANGE_REQUEST.created_at · MEMBER_FEEDBACK.created_at | 「언제 신청·등록했는지」를 한 이름으로 (v15.4) |
| summary | 없음 (서버가 만든 표시 문장) | 목록 한 줄에 보여줄 짧은 문장(25자 이내) (v15.4) |
| item_status_counts | 없음 (계산 값) | 공동구매 요청의 품목 상태별 개수 (v15.4) |
| interested · my_interest | 없음 (WELFARE_INTEREST 행 존재 여부로 계산) | 관심 등록 여부 (v15.4) |

# 2. 오류 코드

모든 오류는 같은 형식으로 돌려줍니다. 키오스크 화면과 음성은 message를 그대로 읽지 않고 error_code와 next_action을 보고 안내 문구를 고릅니다. 오류 코드는 화면에 노출하지 않습니다(F-4).

## 2.1 오류 응답 형식

| {   "error_code": "HELP_FULL",   "message": "모집 인원이 이미 찼습니다.",   "next_action": "reprompt",   "user_sentences": ["이미 인원이 다 찼어요.", "다른 품앗이를 볼까요?"],   "field_errors": [ { "field": "work_date", "reason": "past_date" } ],   "latest_version": 4,   "details": { "existing_id": "..." } } |
| --- |

| **필드** | **필수** | **설명** |
| --- | --- | --- |
| **error_code** | 필수 | 2.3의 코드 중 하나 |
| **message** | 필수 | 개발·운영자용 설명. 개인 정보를 넣지 않습니다. |
| **next_action** | 필수 | reprompt(다시 묻기) · connect_operator(운영자 연결 안내) · retry(잠시 후 다시) · none |
| **user_sentences** | 키오스크 API | 주민에게 읽어 줄 안내 문장 (25자 이내 문장 배열) |
| **field_errors** | 선택 | VALIDATION_FAILED·DRAFT_INCOMPLETE일 때 항목별 사유 |
| **latest_version** | 선택 | VERSION_CONFLICT일 때 최신 버전 |
| **details** | 선택 | 코드별 추가 값. 예: DUPLICATE_REQUEST의 existing_id, IDENTITY_FAILED의 remaining_attempts |

## 2.2 HTTP 상태 사용 원칙

| **HTTP** | **뜻** | **이 서비스에서 쓰는 경우** |
| --- | --- | --- |
| **400** | 요청이 잘못됨 | 필수값·형식 오류, 확인 누락 |
| **401** | 인증 필요 | 세션 없음·종료, 관리자 인증 실패·토큰 만료 |
| **403** | 권한 없음 | 본인 확인 전, 동의 없음, 역할·범위 밖, 타인 기록 |
| **404** | 없음 | 대상 자료·초안이 없음 |
| **409** | 현재 상태와 충돌 | 버전 충돌, 중복, 마감·정원·상태 문제 |
| **410** | 더 이상 제공 안 함 | 게시 중단·만료된 공지 |
| **422** | 업무 규칙 위반 | 형식은 맞지만 규칙에 어긋남 (자기 요청 지원, 일정 겹침 등) |
| **423** | 잠김 | 비밀번호를 여러 번 틀려 본인 확인이 잠김 (단말 1분·30분, 계정) |
| **500 · 502** | 서버·외부 오류 | 저장 실패, 음성 합성 실패, 예상하지 못한 오류 |

## 2.3 오류 코드표

코드 42개입니다. v2에서 새로 생긴 코드는 파란 칸, v1에서 삭제한 코드는 2.3.1에 정리했습니다.

| **error_code** | **HTTP** | **의미** | **화면·음성 처리 (next_action)** |
| --- | --- | --- | --- |
| **요청 형식** |  |  |  |
| **VALIDATION_FAILED** | 400 | 필수값 누락, 형식·범위 오류 | 틀린 항목만 다시 묻기 (reprompt) |
| **CONFIRMATION_REQUIRED** | 400 | 확정·종료 전에 필요한 명시 확인(confirmed)이 없음 | 내용을 다시 읽고 확인 받기 (reprompt) |
| **NOTICE_NOT_SELECTED** | 400 | 질문할 공지(버전)를 고르지 않음 | 공지 목록에서 먼저 고르기 (reprompt) |
| **DRAFT_INCOMPLETE** | 422 | 확정하려는 초안에 필수값이 남아 있음 | missing_fields를 다시 묻기 (reprompt) |
| **인증·세션** |  |  |  |
| **SESSION_INVALID** | 401 | 세션이 없거나 이미 종료·만료됨, 또는 세션을 발급한 단말·마을과 다른 단말에서 호출함 | 대기 화면으로 이동 (none) |
| **ADMIN_AUTH_FAILED** | 401 | 관리자 아이디·비밀번호 불일치 | 로그인 정보 재입력 |
| **ADMIN_TOKEN_EXPIRED** | 401 | 관리자 토큰 만료 | 재로그인 |
| **ACCOUNT_DISABLED** | 403 | 폐기되었거나 권한이 회수된 계정 | 로그아웃, 담당자 문의 안내 |
| **DEVICE_UNAUTHORIZED** | 401 | 키오스크 단말 키(X-Kiosk-Key)가 없거나 폐기된 키 | 세션을 만들지 않음. 화면에 「담당자에게 말씀해 주세요」 (connect_operator) |
| **본인 확인** |  |  |  |
| **IDENTITY_FAILED** | 401 | 생년월일과 비밀번호가 맞지 않음. details.remaining_attempts 포함 | "다시 눌러 주세요" + 남은 횟수 (reprompt) |
| **IDENTITY_LOCKED** | 423 | 비밀번호 단말 잠금 1분 → 30분 → 계정 잠금(합계 15회 이상) | "면사무소 담당자에게 말씀해 주세요" (connect_operator) |
| **IDENTITY_NOT_VERIFIED** | 403 | 본인 확인 전이라 개인 조회·저장 불가 | 본인 확인 먼저 진행 (reprompt) |
| **CONSENT_REQUIRED** | 403 | 필요한 목적별 동의가 없거나 철회됨 | 동의 없이는 해당 기능을 쓸 수 없음 안내 (connect_operator) |
| **PIN_NOT_ALLOWED** | 422 | 연속·반복 숫자이거나 같은 마을·같은 생년월일 회원과 비밀번호가 같음 | 다른 번호로 다시 입력 (관리자 화면) |
| **FACE_QUALITY_LOW** | 422 | 얼굴이 화면에 잘 잡히지 않아 등록·확인을 진행할 수 없음 | "조금 더 앞으로 와 주세요" 안내 후 재시도 (reprompt) |
| **권한** |  |  |  |
| **PERMISSION_DENIED** | 403 | 역할 또는 행위 권한이 없음 | 버튼 비활성, 담당자 문의 |
| **SCOPE_DENIED** | 403 | 담당 지역·마을·거래 마트 범위 밖 | 허용 범위만 선택 |
| **OWNER_MISMATCH** | 403 | 본인 소유가 아닌 요청·지원·주문에 접근 | 본인 기록만 조회 가능 안내 (none) |
| **NOT_A_PARTY** | 403 | 해당 품앗이의 모집자·지원자가 아님 | 당사자만 가능한 동작 안내 (none) |
| **PROTECTED_FIELD_DENIED** | 403 | 별도 보호 정보(장애·장기요양) 접근 권한 또는 별도 동의 없음 | 해당 항목 가림 |
| **조회** |  |  |  |
| **RESOURCE_NOT_FOUND** | 404 | 대상 자료·초안·버전이 없음 | 목록 다시 불러오기 (retry) |
| **NOTICE_UNAVAILABLE** | 410 | 게시 중단 또는 기간 만료 공지 | "지금은 볼 수 없는 공지" 안내 후 목록 |
| **충돌** |  |  |  |
| **VERSION_CONFLICT** | 409 | expected_version이 최신이 아님 | 최신 내용 다시 불러와 확인 (retry) |
| **IDEMPOTENCY_KEY_REUSED** | 409 | 같은 중복방지키로 다른 내용을 보냄 | 새 키로 요청 또는 이전 결과 조회 |
| **DUPLICATE_REQUEST** | 409 | 같은 품앗이에 이미 지원함, 같은 내용의 요청이 처리 대기 중 | 기존 기록 보여주기 (none) |
| **상태** |  |  |  |
| **HELP_NOT_OPEN** | 409 | 모집 중이 아닌(마감·취소·완료) 품앗이 | 다른 모집 안내 (reprompt) |
| **HELP_FULL** | 409 | 정원이 이미 참 (동시 지원에서 늦은 쪽 포함) | "인원이 다 찼어요" + 다른 모집 안내 (reprompt) |
| **HELP_DEADLINE_PASSED** | 409 | 지원 마감(작업일 전날 18:00, 정각 포함) 이후 지원·지원 취소 | 지원: "작업일 전날 저녁 6시에 마감됐어요." · 취소: "작업일 전날 저녁 6시가 지나 취소할 수 없어요." 안내 후 목록으로 (none) — 이장님은 품앗이에 관여하지 않으므로 담당자 연결을 하지 않음 (v15.2) |
| **ORDER_DEADLINE_PASSED** | 409 | 공동구매 요청 마감 이후 요청·변경·취소 | "방문 날 마트 직원에게 말씀해 주세요" (connect_operator) |
| **VISIT_NOT_OPEN** | 409 | 요청을 받지 않는(취소·완료된) 방문 일정 | 다음 방문 일정 안내 (reprompt) |
| **VISIT_NOT_CLOSED** | 409 | 요청 마감 전이라 마트 회신·수령 기록 불가 | 마감 후 다시 시도 |
| **NOTICE_NOT_PUBLISHABLE** | 409 | 미검토, 검토 버전 불일치, 게시 기간 미입력 | 검토·기간 입력 후 게시 |
| **ALREADY_PROCESSED** | 409 | 이미 완료 처리된 품앗이·수정 요청·후기·건의을 다시 처리 | 목록 새로고침 |
| **ALREADY_VERIFIED** | 409 | 이미 본인 확인이 끝난 세션에서 다시 본인 확인을 요청함 | 화면은 그대로 두고 다음 단계로 진행 (none) — 다른 사람으로 바꾸려면 세션을 끝내고 새로 시작 |
| **업무 규칙** |  |  |  |
| **SELF_PARTICIPATION** | 422 | 자기 품앗이 모집에 지원 | 다른 모집 안내 (reprompt) |
| **SLOT_DUPLICATE_APPLICATION** | 409 | 같은 날 같은 시간대(오전·오후·종일)에 이미 지원한 품앗이가 있음. details에 기존 지원과 새 지원 두 건을 함께 담음 | 두 건을 읽어 주고 어느 쪽을 할지 고르게 하기 (reprompt) |
| **INVALID_WORK_DATE** | 422 | 작업일이 오늘이거나 지난 날짜라 하루 전 마감을 둘 수 없음 | 다른 날짜 묻기 (reprompt) |
| **REVIEW_CHECK_FAILED** | 422 | 공지 검토 검사 실패 (필수값·기간·출처·원문 불일치) | field_errors 항목 수정 |
| **PROGRAM_CONDITION_INVALID** | 422 | 사업 조건 구조가 규격(D-1)에 맞지 않음 (예: 최소연령 > 최대연령) | field_errors 항목 수정 |
| **서버·외부** |  |  |  |
| **SPEECH_SYNTHESIS_FAILED** | 502 | 음성 합성 실패 | 화면 글자 유지, 다시 듣기 (retry) |
| **SAVE_FAILED** | 500 | 저장 트랜잭션 실패 (성공 표시 금지) | "저장되지 않았어요" 안내 후 재시도 (retry) |
| **INTERNAL_ERROR** | 500 | 예상하지 못한 서버 오류 | 개인 정보 없이 재시도 안내 (retry) |

**2.3.1 v1에서 삭제한 오류 코드**

| **삭제한 코드** | **이유** |
| --- | --- |
| IDENTITY_CANDIDATE_INVALID, PROFILE_VALUE_MISMATCH | 이름 후보 확인·주민 직접 프로필 입력 삭제 |
| ROUND_CLOSED, ROUND_NOT_CLOSABLE, ROUND_CONDITION_INVALID, AGGREGATE_MISMATCH | 주문 회차 → 방문 일정으로 변경 (ORDER_DEADLINE_PASSED·VISIT_NOT_OPEN으로 대체) |
| TERMS_CHANGED, SUPPLY_NOT_CONFIRMED, SUPPLY_INSUFFICIENT, WAIT_CONDITION_NOT_MET | 공급 확정·대기 절차 삭제 (마트 회신은 준비·품절로 단순화) |
| REORDER_PENDING_REFUND, REFUND_NOT_ALLOWED, EVIDENCE_REQUIRED | 결제·환불은 마트 직원이 현장 처리 |
| CAPACITY_EXCEEDED, PARTICIPATION_NOT_CONFIRMED, NO_PENDING_REQUEST, INVALID_DEADLINE | 품앗이 현황 보기안·철회 승인 절차 삭제 (HELP_FULL·HELP_DEADLINE_PASSED·INVALID_WORK_DATE로 대체) |
| SUBSTITUTE_NOT_PENDING | v3 — 대체품 협의 삭제 (품절이면 바로 취소) |

## 2.4 모든 API에 공통으로 생길 수 있는 오류

| **대상** | **오류 코드** |
| --- | --- |
| 세션 토큰을 쓰는 API | SESSION_INVALID |
| 본인 확인(verified)이 필요한 API | IDENTITY_NOT_VERIFIED |
| 관리자 API (/api/admin) | ADMIN_TOKEN_EXPIRED, ACCOUNT_DISABLED, PERMISSION_DENIED, SCOPE_DENIED |
| 모든 API | INTERNAL_ERROR |

## 2.5 오류로 보내지 않는 경우

주민이 대화를 이어가야 하는 정상 흐름은 오류 코드 대신 성공 응답 안의 값으로 알려줍니다.

| **API** | **상황** | **HTTP** | **응답으로 알려주는 방법** |
| --- | --- | --- | --- |
| **초안 API 전체** | 필수값 누락·모호한 값 | 200 | complete=false, missing_fields, reprompt.sentences |
| **확정 API 전체** | 같은 draft_id 재확정 | 200 | 처음 저장한 결과를 그대로 반환 |
| **API-MKT-03** | 없는 상품이거나 이름이 여러 상품과 맞음 | 200 | items[].match = ambiguous(선택지) 또는 free_text(목록에 없는 품목으로 요청) |
| **API-HLP-03** | 본인 확인 전 목록 조회 | 200 | 공개 요약만, personalized=false |
| **API-INF-01** | 조건 일부를 모름·미입력 | 200 | match_level = needs_check, unknown_conditions에 추가 확인 사항 |
| **API-INF-02** | 답이 자료에 없음 | 200 | result_type = no_answer, contact |
| **API-INF-08** | 이미 관심 등록된 사업에 다시 등록 | 200 | 처음 등록 결과(interested_at)를 그대로 반환 |
| **API-INF-09** | 관심 등록이 안 돼 있거나 이미 취소된 사업을 취소 | 200 | interested = false 반환 |
| **API-INF-10** | GET에서 가구·농업 값이 아직 저장되지 않음 | 200 | 해당 줄을 value_status = NOT_ENTERED로 넣어 반환 |
| **API-SES-04** | 한 영역만 불러오기 실패 | 200 | 영역별 status = error |
| **API-NTC-02** | 고른 버전보다 새 버전이 있음 | 200 | changed = true, latest_version |
| **API-NTC-03** | 재생 중 공지 변경·중단 | 200 | stop_required = true |
| **API-NTC-04** | 답이 공지에 없음·질문이 모호함 | 200 | result_type = no_answer 또는 clarify |
| **API-NTC-06** | 원문 항목 추출 실패 | 201 | 초안 저장, extraction_failed = true |
| **API-STS-01** | 조회 범위 안에 신청이 없음 · target_id가 본인 기록에서 안 보임 | 200 | result = not_found, items = [], 안내 sentences |
| **API-STS-01** | service_type 없이 target_id만 왔고 같은 id가 본인 기록 두 종류 이상에서 발견됨 | 200 | result = clarify, items에 후보 종류를 담아 되묻기 |
| **API-CNS-01** | 이미 철회된 동의 | 200 | 기존 철회 결과를 그대로 반환 |

# 3. 상태 코드와 화면 문구

상태는 {code, label}로 반환합니다(F-3). 아래는 백엔드 초안이며 팀 확인 후 확정합니다(팀 결정: 상태 이름은 Back이 PRD 기준으로 정리).

## 3.1 품앗이 모집 (help_request)

| **code** | **label** | **들어오는 조건** |
| --- | --- | --- |
| **RECRUITING** | 모집 중 | 확정(API-HLP-02) 직후 |
| **FULL** | 모집 완료 | 지원 인원 = 모집인원. 지원 취소로 자리가 나면 RECRUITING으로 돌아감 |
| **CLOSED** | 마감 | 작업일 하루 전 마감 시각 도달. underfilled=true면 인원 부족 마감 |
| **CANCELLED** | 모집 취소 | 요청자 취소(API-HLP-08). 이장님은 취소하지 않습니다 |
| **COMPLETED** | 완료 | 요청자 결과 보고(API-HLP-12) |

RECRUITING → FULL ⇄ RECRUITING → CLOSED → COMPLETED. CANCELLED는 COMPLETED 전 어느 단계에서나 가능합니다.

## 3.2 품앗이 지원 (help_application)

| **code** | **label** | **들어오는 조건** |
| --- | --- | --- |
| **APPLIED** | 지원 완료 | 지원(API-HLP-05) 즉시 확정 인원에 반영. 이장님 확인 없음 |
| **CANCELLED** | 지원 취소 | 지원 마감 전 본인 취소(API-HLP-07), 모집 취소 시 자동, 모집 인원 감소 시 늦게 지원한 순서로 자동(API-HLP-11) |
| **ATTENDED** | 참여 완료 | 완료 처리에서 참석으로 기록 → 품앗이 기록에 반영 |
| **NO_SHOW** | 불참 | 완료 처리에서 불참으로 기록 → 품앗이 기록에 반영 안 함 |

## 3.3 이용 후기·건의 (member_feedback)

| **code** | **label (주민 화면)** | **들어오는 조건** |
| --- | --- | --- |
| **RECEIVED** | 접수됨 | 확정 직후 |
| **IN_REVIEW** | 확인 중 | 이장님이 확인 시작(start_review) 또는 기관 확인 요청(escalate) — API-HLP-14 |
| **RESOLVED** | 처리 완료 | 이장님 처리 기록. 이 시각부터 1년 보존기간 계산 |

## 3.4 공동구매 방문 일정 (market_visit)

| **code** | **label** | **들어오는 조건** |
| --- | --- | --- |
| **OPEN** | 요청 받는 중 | 방문 일정 등록 직후 ~ 요청 마감 시각 |
| **CLOSED** | 요청 마감 | 요청 마감 시각 도달 (자동). 품목이 SENT로 바뀌고 마트 대시보드 취합표 고정 |
| **DONE** | 방문 완료 | 마트 담당자 완료 처리 |
| **CANCELLED** | 방문 취소 | 마트 담당자 취소. 요청자에게 문자 |

## 3.5 공동구매 요청 품목 (market_request_item)

| **code** | **label** | **들어오는 조건** |
| --- | --- | --- |
| **REQUESTED** | 요청 접수 | 확정(API-MKT-04) 직후 |
| **SENT** | 마트 전달 | 요청 마감 시각 도달 |
| **READY** | 준비 완료 | 마트 회신: 준비 가능 |
| **OUT_OF_STOCK** | 품절 — 요청 취소 | 마트 회신: 준비 불가. 이 품목은 바로 취소되고 요청자에게 문자. 대체품을 제안하지 않음 |
| **CANCELLED** | 취소 | 마감 전 주민 취소, 방문 취소. 품절은 OUT_OF_STOCK으로 구분해 남김 |
| **RECEIVED** | 수령 완료 | 방문일 마트 담당자 수령 기록 |
| **NOT_RECEIVED** | 미수령 | 방문일 마트 담당자 미수령 기록 |

결제 상태는 두지 않습니다. 결제는 방문일에 마트 직원이 현장에서 처리합니다. 대체품 상태도 두지 않습니다 — 결제를 미리 받지 않으므로 품절이면 대체품을 묻지 않고 그 품목만 취소합니다(v3).

## 3.6 정보 수정 요청 (info_change_request)

| **code** | **label** | **들어오는 조건** |
| --- | --- | --- |
| **RECEIVED** | 접수됨 | 확정 직후 |
| **IN_REVIEW** | 담당자 확인 중 | 지자체 담당자가 확인 시작 |
| **UPDATED** | 수정 완료 | 회원 정보 갱신(API-MBR-04)과 연결해 처리 |
| **NO_CHANGE** | 변경 없음 | 확인 결과 바꿀 내용 없음 |

주민에게 연락했는지는 상태와 별도로 contacted_at에 기록합니다.

## 3.7 회원 정보 값 상태 (value_status)

회원 정보는 값이 없을 때 이유를 구분해 저장합니다. 소득을 모르는 것을 0원으로, 수급 여부를 답하지 않은 것을 미수급으로 저장하지 않습니다.

| **code** | **label** | **맞춤 안내에서의 처리** |
| --- | --- | --- |
| **KNOWN** | 확인됨 | 값으로 조건 비교 |
| **UNKNOWN** | 모름 | 해당 조건을 unknown_conditions로 반환 (추가 확인 사항) |
| **NOT_ENTERED** | 미입력 | 위와 같음 |
| **DECLINED** | 답변 거부 | 위와 같음. 다시 묻지 않음 |
| **NOT_APPLICABLE** | 해당 없음 | 조건 불일치로 처리 |

## 3.8 공지 종류 (notice category) 신규

| **code** | **label (키오스크 표시)** | **무엇을 담나** |
| --- | --- | --- |
| **BUS** | 버스 시간 | 마을 정류장을 지나는 버스 시간표와 운행 변경 안내. G3는 원문만 안내합니다. 노선·정류장·운행 구분을 구조화한 시간표(MA-FR-403)는 후속입니다(v15) |
| **WELFARE** | 복지 혜택 | 복지·지원 사업 안내를 원문 그대로 읽어 주는 것. 개인 조건과 맞는지 비교하는 것은 MA-SC-03(G5·API-INF-01)이고 공지에서는 하지 않음 |
| **NOTICE** | 공지사항 | 마을·기관의 일반 공지. 회의·공사·단수·방역 등 |
| **LOCAL** | 지역별 소식 | 행사·장터·보건 일정 등 때가 있는 소식 |
| **(공통)** | — | 종류는 등록할 때 반드시 고릅니다. 키오스크 목록에서 종류로 골라 볼 수 있고, 고르지 않으면 전체를 최신순으로 보여줍니다 |

## 3.9 회원 등록 신청 상태 (member_registration) 신규

| **code** | **label (관리자 화면)** | **들어오는 조건** |
| --- | --- | --- |
| **PENDING** | 접수됨 | 어르신이 키오스크에서 신청을 마침 (API-MBR-11) |
| **FILLING** | 작성 중 | 지자체 담당자가 신청을 열어 회원 정보를 채우는 중 (API-MBR-12 start_filling) |
| **REGISTERED** | 등록 완료 | API-MBR-01로 회원이 만들어짐. 이때부터 키오스크에서 본인 확인이 됩니다 |
| **REJECTED** | 반려 | 같은 사람이 이미 등록되어 있거나 확인이 안 됨 (API-MBR-12 reject) |

## 3.10 품앗이 시간대 (time_slot) 신규

| **code** | **label (키오스크 표시)** | **무엇을 뜻하나** |
| --- | --- | --- |
| **MORNING** | 오전 | 그날 오전에 하는 일 |
| **AFTERNOON** | 오후 | 그날 오후에 하는 일 |
| **ALL_DAY** | 종일 | 오전과 오후에 걸쳐 하는 일. 같은 날 오전·오후 지원과 모두 겹칩니다 |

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

# 4. API 목록

도메인 순서대로 전체 API를 정리했습니다. 각 API의 명세는 5장에 같은 순서로 있습니다. 파란 줄은 v2에서 새로 생긴 API입니다. v3 변경은 0장 개정 요약을 보세요.

| **API ID** | **기능명** | **Method** | **Endpoint** | **화면 (누가 보는 화면인가)** | **근거** | **Table · CRUD** |
| --- | --- | --- | --- | --- | --- | --- |
| **ACC · 인증·본인 확인** |  |  |  |  |  |  |
| **API-ACC-01** | 관리자 로그인 (변경) | **POST** | /api/admin/auth/sessions | MA-SC-08(로그인) 관리자 로그인 (관리자 웹) | MA-FR-501, 팀결정 2.1 | admin_account R · admin_session C · audit_log C · account_permission R · account_village R |
| **API-ACC-02** | 허용 메뉴·동작 조회 | **GET** | /api/admin/me/permissions | MA-SC-08(로그인) 관리자 로그인 (관리자 웹) | MA-FR-501 | admin_account R · admin_session R · account_permission R · account_village R |
| **API-ACC-05** | 담당 마을 목록 (신규) | **GET** | /api/admin/villages | MA-SC-08·09·10 관리자 웹 공통 | MA-FR-501, v15 팀 결정 | admin_account R · account_village R · village R |
| **API-ACC-03** | 본인 확인 (변경) | **POST** | /api/sessions/{sessionId}/identity/verification | MA-SC-01 시작·본인 확인 (키오스크) | MA-FR-002, 팀결정 2.1 | member R · kiosk_session U · audit_log C · device_member_lock R/C/U · identity_attempt C |
| **SES · 키오스크 세션·대화** |  |  |  |  |  |  |
| **API-SES-01** | 세션 시작 | **POST** | /api/sessions | MA-SC-01(대기) 대기 화면 → MA-SC-01 시작·본인 확인 (키오스크) | MA-FR-001 | kiosk_session C · app_config R · audit_log C · kiosk_device R · village R |
| **API-SES-02** | STT 음성 인식 (말 → 글자) (변경) | **POST** | /api/sessions/{sessionId}/turns | MA-SC-02 대화·공지 (키오스크 · 모든 대화 화면 공통) | MA-FR-003, 025, 101, 103, 협의 M-1·M-2·M-5·M-11 | kiosk_session R · session_turn C · draft R · audit_log C |
| **API-SES-03** | TTS 음성 합성 (글자 → 말) (변경) | **POST** | /api/sessions/{sessionId}/speech | MA-SC-02 대화·공지 (키오스크 · 모든 대화 화면 공통) | MA-FR-102, 413 | kiosk_session R · notice_version R(공지 읽기일 때) · audit_log C |
| **API-SES-04** | 정보판 조회 (변경) | **GET** | /api/sessions/{sessionId}/home-panel | MA-SC-02 대화·공지 (키오스크 · 첫 화면 정보판) | MA-FR-004, 팀결정 2.2·2.3 | kiosk_session R · notice R · market_visit R · help_request R · app_config R |
| **API-SES-05** | 대화 종료 | **POST** | /api/sessions/{sessionId}/end | MA-SC-02 대화·공지 (키오스크) | MA-FR-103 | kiosk_session U · draft D · audit_log C |
| **API-SES-06** | 대기 화면 정보 (신규) | **GET** | /api/idle-panel | MA-SC-01(대기) 대기 화면 (키오스크) | MA-FR-004, v5 개정 ② | app_config R · notice R · notice_version R · market_visit R · help_request R(건수만) |
| **API-SES-07** | 저장 결과 확인 (신규) | **GET** | /api/sessions/{sessionId}/drafts/{draftId}/result | MA-SC-04·MA-SC-06 (키오스크) | MA-FR-303, NFR-005, 팀 결정 2026-09-18 · 5.2.1 | draft R · help_request R · market_request R · pending_save R |
| **CNS · 동의** |  |  |  |  |  |  |
| **API-CNS-01** | 동의 철회 요청 (변경) | **POST** | /api/me/consent-withdrawals | MA-SC-02 대화·공지 (키오스크) | MA-FR-026, 회원 등록 내용 | consent R · consent_withdrawal C · notification C(발송 중단 기록) · audit_log C |
| **API-CNS-02** | 동의 철회 처리 대기 목록 (변경) | **GET** | /api/admin/consent-withdrawals | MA-SC-08(회원 관리) 회원 관리 (지자체 담당자) | MA-FR-026 | consent_withdrawal R · member R |
| **API-CNS-03** | 동의 철회 처리 결과 기록 (변경) | **POST** | /api/admin/consent-withdrawals/{withdrawalId}/processing | MA-SC-08(회원 관리) 회원 관리 (지자체 담당자) | MA-FR-026 | consent_withdrawal U · consent U · audit_log C |
| **MBR · 회원 정보** |  |  |  |  |  |  |
| **API-MBR-01** | 회원 등록 (신규) | **POST** | /api/admin/members | MA-SC-08(회원 관리) 회원 관리 (지자체 담당자) | MA-FR-045, 팀결정 2.1, 회원 등록 내용 | member C · member_contact C · member_category_value C · consent C · member_history C · audit_log C · village R · member_registration U(REGISTERED로) |
| **API-MBR-02** | 회원 목록 (신규) | **GET** | /api/admin/members | MA-SC-08(회원 관리) 회원 관리 (지자체 담당자) | MA-FR-501, 팀결정 7장(권한) | member R · audit_log C(조회 기록) |
| **API-MBR-03** | 회원 상세 (신규) | **GET** | /api/admin/members/{memberId} | MA-SC-08(회원 관리) 회원 관리 (지자체 담당자) | MA-FR-047, 048, 회원 등록 내용 | member R · member_contact R · member_category_value R · consent R · audit_log C(조회 기록) |
| **API-MBR-04** | 회원 정보 갱신 (신규) | **PATCH** | /api/admin/members/{memberId} | MA-SC-08(회원 관리) 회원 관리 (지자체 담당자) | MA-FR-048, 팀결정 2.1(상시 수정), 회원 등록 내용 | member U · member_contact U · member_category_value U · member_history C · audit_log C |
| **API-MBR-05** | 비밀번호 초기화·잠금 해제 (신규) | **POST** | /api/admin/members/{memberId}/pin-resets | MA-SC-08(회원 관리) 회원 관리 (지자체 담당자) | MA-FR-002, 팀결정 1.2(★ 잠금 해제 추천안) | member U(비밀번호·잠금) · member_history C · audit_log C · device_member_lock D · info_change_request U(잠금 해제 처리) |
| **API-MBR-06** | 회원 정보 변경 이력 (신규) | **GET** | /api/admin/members/{memberId}/history | MA-SC-08(회원 관리) 회원 관리 (지자체 담당자) | MA-FR-048, 팀결정 3.1 | member_history R |
| **API-MBR-07** | 정보 수정 요청 접수 (신규) | **POST** | /api/me/info-change-requests | MA-SC-02 대화·공지 (키오스크) | MA-FR-048, 팀결정 2.1(개인정보 수정) | kiosk_session R · info_change_request C · audit_log C |
| **API-MBR-08** | 정보 수정 요청 목록 (신규) | **GET** | /api/admin/info-change-requests | MA-SC-08(회원 관리) 회원 관리 (지자체 담당자) | MA-FR-048, 팀결정 2.1 | info_change_request R · member R |
| **API-MBR-09** | 정보 수정 요청 처리 (신규) | **POST** | /api/admin/info-change-requests/{requestId}/processing | MA-SC-08(회원 관리) 회원 관리 (지자체 담당자) | MA-FR-048, 팀결정 2.1 | info_change_request U · member U(연결 처리) · audit_log C |
| **API-MBR-10** | 내 정보 확인 (변경) | **GET** | /api/me/profile | MA-SC-02 대화·공지 (키오스크) | MA-FR-047, 팀결정 3.1 | member R · member_category_value R(자격 값 제외) |
| **API-MBR-11** | 현장 회원 등록 신청 (신규) | **POST** | /api/members/self-registrations | MA-SC-01 시작·본인 확인 (키오스크 · 회원 신청) | MA-FR-045(후속), v4 개정 ① | member_registration C · consent C · audit_log C · member R(중복 확인) |
| **API-MBR-12** | 현장 등록 신청 목록·처리 (신규) | **GET · POST** | /api/admin/member-registrations | MA-SC-08(회원 관리) 회원 관리 (지자체 담당자) | MA-FR-045(후속), v4 개정 ① | member_registration R/U · audit_log C |
| **INF · 맞춤 복지·마을정보** |  |  |  |  |  |  |
| **API-INF-01** | 맞춤 안내 조회 (신규) | **POST** | /api/me/welfare-matches | MA-SC-03 맞춤 안내 (키오스크 · G5) | MA-FR-405, 406(G5), 제안서 4.4, 협의 M-6·M-8, 회원 등록 내용 | member_category_value R · welfare_program R · program_condition R · info_answer_log C · program_target_area R |
| **API-INF-02** | 공개 정보 질문 (신규) | **POST** | /api/info/questions | MA-SC-02 대화·공지 (키오스크) | MA-FR-406(G5), 제안서 4.4, 협의 M-8 | program_index R · welfare_program R · info_answer_log C |
| **API-INF-03** | 사업 정보 등록 (신규) | **POST** | /api/admin/programs | MA-SC-08(사업 정보) 사업 정보 관리 (지자체 담당자) | MA-FR-027, 협의 D-1, 회원 등록 내용 | welfare_program C · program_condition C · audit_log C · program_target_area C |
| **API-INF-04** | 사업 정보 수정 (신규) | **PATCH** | /api/admin/programs/{programId} | MA-SC-08(사업 정보) 사업 정보 관리 (지자체 담당자) | MA-FR-027, 협의 D-1 | welfare_program U · program_condition U · audit_log C · program_target_area C/U |
| **API-INF-05** | 사업 정보 목록 (신규) | **GET** | /api/admin/programs | MA-SC-08(사업 정보) 사업 정보 관리 (지자체 담당자 · 이장님 조회) | MA-FR-027, 제안서 2.3(정보 갱신 관리) | welfare_program R · program_condition R |
| **API-INF-06** | 검색 색인 갱신 (신규) | **POST** | /api/admin/programs/reindex | MA-SC-08(사업 정보) 사업 정보 관리 (지자체 담당자) | MA-FR-027, 협의 M-7(MVP 수동 재색인) | welfare_program R · program_index U · audit_log C |
| **API-INF-07** | 복지 정보 목록·내용 (= MVP-17, 신규 등록) | **GET** | /api/welfare-programs · /api/welfare-programs/{programId} | MA-SC-02(복지 정보) 대화·공지 (키오스크) | MA-FR-004, 027 · 1.5 #26 | welfare_program R · program_target_area R · village R · welfare_interest R(verified일 때 본인 것만) |
| **API-INF-08** | 복지 정보 관심 등록 (신규) | **POST** | /api/welfare-programs/{programId}/interest | MA-SC-02(복지 정보) 대화·공지 (키오스크) | MA-FR-404, 팀 결정 2026-10-13 | welfare_program R · program_target_area R · welfare_interest C/U · audit_log C |
| **API-INF-09** | 복지 정보 관심 등록 취소 (신규) | **DELETE** | /api/welfare-programs/{programId}/interest | MA-SC-02(복지 정보) · MA-SC-02(내 신청 현황) (키오스크) | MA-FR-404, 팀 결정 2026-10-13 | welfare_program R · welfare_interest U · audit_log C |
| **API-INF-10** | 맞춤 안내 조건 값 읽기·채우기 (신규) | **GET · PUT** | /api/me/category-values | MA-SC-02 대화·공지 (키오스크 · 내 정보) · MA-SC-03 맞춤 안내 (키오스크 · G5) | MA-FR-046·047, 405(G5), 팀 결정 2026-10-22, 프론트 요청 2026-10-28 | member_category_value R/C/U · audit_log C(PUT) |
| **NTC · 공지** |  |  |  |  |  |  |
| **API-NTC-01** | 유효 공지 목록 (변경) | **GET** | /api/notices | MA-SC-02 대화·공지 (키오스크 · 공지 목록) | MA-FR-411, 416, 협의 F-7 | notice R · notice_version R · notice_event C(조회 기록) · notice_target_village R |
| **API-NTC-02** | 공지 상세 | **GET** | /api/notices/{noticeId} | MA-SC-02 대화·공지 (키오스크 · 공지 상세) | MA-FR-412, 416 | notice_version R · notice_event C(조회 기록) |
| **API-NTC-03** | 공지 재생 이벤트 기록 | **POST** | /api/notices/{noticeId}/playback-events | MA-SC-02 대화·공지 (키오스크 · 공지 읽어 주는 중) | MA-FR-413, 416 | notice_version R · notice_event C(재생 기록) |
| **API-NTC-04** | 공지 질문 (변경) | **POST** | /api/notices/{noticeId}/questions | MA-SC-02 대화·공지 (키오스크 · 공지 상세) | MA-FR-414, 415, 416, 협의 M-8 | notice_version R · notice_qna R · notice_event C(질문 기록) |
| **API-NTC-05** | 역할별 공지 목록 | **GET** | /api/admin/notices | MA-SC-08 공지 관리 (지자체 담당자) | MA-FR-502 | notice R · notice_version R |
| **API-NTC-06** | 공지 초안 등록 | **POST** | /api/admin/notices | MA-SC-08 공지 관리 (지자체 담당자) | MA-FR-401, 407, 416 | notice C · notice_version C · notice_event C · notice_target_village C |
| **API-NTC-07** | 공지 수정(새 버전) | **PATCH** | /api/admin/notices/{noticeId} | MA-SC-08 공지 관리 (지자체 담당자) | MA-FR-410, 407 | notice_version C(새 버전) · notice U · notice_event C · notice_target_village C/U |
| **API-NTC-08** | 공지 검토 | **POST** | /api/admin/notices/{noticeId}/reviews | MA-SC-08 공지 관리 (지자체 담당자) | MA-FR-408 | notice_version U(검토 표시) · notice_qna C · notice_event C |
| **API-NTC-09** | 공지 게시 | **POST** | /api/admin/notices/{noticeId}/publications | MA-SC-08 공지 관리 (지자체 담당자) | MA-FR-409 | notice U(게시 상태) · notice_version R · notice_event C · notice_target_village R |
| **API-NTC-10** | 공지 게시 중단 | **POST** | /api/admin/notices/{noticeId}/withdrawals | MA-SC-08 공지 관리 (지자체 담당자) | MA-FR-410 | notice U(중단) · notice_event C |
| **API-NTC-11** | 공지 이력 조회 | **GET** | /api/admin/notices/{noticeId}/events | MA-SC-08 공지 관리 (지자체 담당자) | MA-FR-416 | notice_event R |
| **STS · 서비스 진행 상태** |  |  |  |  |  |  |
| **API-STS-01** | 내 신청 현황 (변경) | **GET** | /api/me/service-status | MA-SC-02 대화·공지 (키오스크 · 내 신청 현황) | MA-FR-404, 팀 결정 2026-10-13 | help_application R · help_request R · market_request R · market_request_item R · market_visit R · market_product R(품목 이름) · welfare_interest R · welfare_program R · info_change_request R · member_feedback R |
| **HLP · 품앗이** |  |  |  |  |  |  |
| **API-HLP-01** | 모집 초안 작성 (변경) | **PUT** | /api/sessions/{sessionId}/drafts/help-request | MA-SC-06 품앗이 모집하기 (키오스크 · 요청자) | MA-FR-201, 품앗이 구체 내용(모집자 입력), 협의 M-2·M-5 | draft C/U · kiosk_session R · app_config R |
| **API-HLP-02** | 모집 확정 (변경) | **POST** | /api/help-requests | MA-SC-06 품앗이 모집하기 (키오스크 · 요청자) | MA-FR-202, 210, 팀결정 4.2 ① | draft R/D · help_request C · help_request_event C · audit_log C |
| **API-HLP-03** | 품앗이 목록 (변경) | **GET** | /api/help-requests | MA-SC-07 품앗이 보기·지원 (키오스크 · 지원자) | MA-FR-203, 품앗이 구체 내용(화면 내용), 팀결정 4.3 | help_request R · help_application R(본인 지원 여부) · member R(도움 받은 이력) |
| **API-HLP-04** | 내 품앗이 기록 (신규) | **GET** | /api/me/help-balance | MA-SC-07 품앗이 보기·지원 (키오스크 · 내 품앗이 기록) | MA-FR-205, 품앗이 구체 내용(지원자 화면), 팀결정 4.3 | help_application R · help_request R |
| **API-HLP-05** | 품앗이 지원 (변경) | **POST** | /api/help-requests/{requestId}/applications | MA-SC-07 품앗이 보기·지원 (키오스크 · 지원자) | MA-FR-203, 204, 211, 품앗이 구체 내용(대화로 풀기·키오스크 바로 반영), 팀결정 4.2 ③ | help_request R(FOR UPDATE) · help_application C/R/U(중복·바꿔 지원) · audit_log C · help_application_event C |
| **API-HLP-06** | 내 품앗이 상세 (변경) | **GET** | /api/me/help-requests/{requestId} | MA-SC-06 / MA-SC-07 내 품앗이 상세 (키오스크 · 요청자·지원자 공용) | MA-FR-205, 팀결정 4.4(본인 확인 후 확인) | help_request R · help_application R |
| **API-HLP-07** | 지원 취소 (변경) | **POST** | /api/help-applications/{applicationId}/cancellations | MA-SC-07 품앗이 보기·지원 (키오스크 · 지원자) | MA-FR-211, 팀결정 4.2 ④ | help_application U · help_request R(FOR UPDATE)/U · help_application_event C · notification C · help_request_event C(정원 찬 모집이 다시 모집 중이 될 때) |
| **API-HLP-08** | 모집 취소 (신규) | **POST** | /api/help-requests/{requestId}/cancellations | MA-SC-06 품앗이 모집하기 (키오스크 · 요청자) | MA-FR-212, 팀결정 4.4(문자 알림) | help_request U · help_application U(일괄 취소) · help_request_event C · notification C · help_application_event C(지원 일괄 취소 기록) |
| **API-HLP-09** | 이용 후기·건의 남기기 (신규) | **POST** | /api/member-feedback | MA-SC-02 대화·공지 (키오스크 · 이용 후기·건의) | MA-FR-504, 팀결정 2.2·6장(이용 후기·건의) | member_feedback C · audit_log C |
| **API-HLP-10** | 품앗이 전체 일정 (변경) | **GET** | /api/admin/help-requests | MA-SC-10 품앗이 현황 보기 (이장님) | MA-FR-504, 팀 결정 2026-09-18(이장님은 현황 조회만) | help_request R · help_application R |
| **API-HLP-11** | 모집 내용 수정 (신규) | **POST** | /api/help-requests/{requestId}/changes | MA-SC-06 품앗이 모집하기 (키오스크 · 요청자) | MA-FR-212, 팀결정 2.2·4.2 ⑥ | help_request R(FOR UPDATE)/U · help_application U · help_request_event C · notification C · audit_log C · help_application_event C(요청자 제외 기록) |
| **API-HLP-12** | 품앗이 결과 보고 (변경) | **POST** | /api/help-requests/{requestId}/completion | MA-SC-06 품앗이 모집하기 (키오스크 · 요청자) | MA-FR-213, 팀결정 4.2 ⑦·4.3(완료 처리자 추천안) | help_request U · help_application U(참석·불참) · help_request_event C · notification C · audit_log C · help_application_event C |
| **API-HLP-13** | 이용 후기·건의 목록 (신규) | **GET** | /api/admin/member-feedback | MA-SC-10(후기·건의) 이용 후기·건의 (이장님 · 작성 대행자) | MA-FR-504, 팀결정 6장 | member_feedback R · audit_log C(조회 기록) · help_request R(취합 요약) |
| **API-HLP-14** | 후기·건의 처리 (신규) | **POST** | /api/admin/member-feedback/{feedbackId}/actions | MA-SC-10(후기·건의) 이용 후기·건의 (이장님) | MA-FR-504, 팀결정 6장 | member_feedback U · audit_log C |
| **API-HLP-15** | 모집 현황 보기 (신규) | **GET** | /api/help-requests/{requestId}/status | MA-SC-06 / MA-SC-07 (키오스크 · 요청자·지원자 공용) | MA-FR-203, 205, v4 개정 ② | help_request R · help_application R |
| **API-HLP-17** | 품앗이 모집 내용 (= MVP-08) | **GET** | /api/help-requests/{requestId} | MA-SC-07 품앗이 보기·지원 (키오스크) | MA-FR-203 | help_request R · help_application R |
| **API-HLP-18** | 내가 올린 모집 (= MVP-19, 신규) | **GET** | /api/me/help-requests | MA-SC-06 내 기록 (키오스크) | MA-FR-201, 205 | help_request R · help_application R |
| **MKT · 공동구매** |  |  |  |  |  |  |
| **API-MKT-01** | 다음 방문 일정 (변경) | **GET** | /api/market/visits | MA-SC-04 마트 주문하기 (키오스크) | MA-FR-301, 팀결정 2.3(방문 트럭) | market_visit R |
| **API-MKT-02** | 자주 찾는 품목 (변경) | **GET** | /api/market/products | MA-SC-04 마트 주문하기 (키오스크) | MA-FR-301, 협의 D-2·F-6, 팀결정 1.2(품목 요청 방식 추천안) | market_product R |
| **API-MKT-03** | 요청 초안 작성 (변경) | **PUT** | /api/sessions/{sessionId}/drafts/market-request | MA-SC-04 마트 주문하기 (키오스크) | MA-FR-302, 협의 M-3(백엔드 상품 매칭)·M-5 | draft C/U · market_product R · market_visit R · market_product_alias R |
| **API-MKT-04** | 요청 확정 (변경) | **POST** | /api/market/requests | MA-SC-04 마트 주문하기 (키오스크) | MA-FR-303, 팀결정 5.2 ① | draft R/D · market_request C · market_request_item C · market_request_event C · audit_log C · market_cart R/D · market_cart_item R/D |
| **API-MKT-05** | 내 요청 보기 (변경) | **GET** | /api/me/market-requests | MA-SC-05 내 주문 확인 (키오스크) | MA-FR-306, 404, 팀결정 5.2 ⑤ | market_request R · market_request_item R · market_visit R |
| **API-MKT-06** | 요청 품목 변경·취소 (변경) | **PATCH** | /api/market/request-items/{itemId} | MA-SC-05 내 주문 확인 (키오스크) | MA-FR-304, 팀결정 5.2 | market_request_item U · market_request_event C · audit_log C |
| **API-MKT-07** | 방문 일정 등록 (신규) | **POST** | /api/admin/market/visits | MA-SC-09 마트 대시보드 (마트 담당자) | MA-FR-307, 팀결정 2.3 | market_visit C · audit_log C · market_visit_event C · mart R · village R |
| **API-MKT-08** | 방문 일정 목록 (신규) | **GET** | /api/admin/market/visits | MA-SC-09 마트 대시보드 (마트 담당자 · 이장님 조회) | MA-FR-307, 팀결정 5.3(마트 대시보드: 방문 일정) | market_visit R · market_request_item R(건수) |
| **API-MKT-09** | 품목별 취합표 (변경) | **GET** | /api/admin/market/visits/{visitId}/aggregation | MA-SC-09 마트 대시보드 (마트 담당자 · 품목별 취합표) | MA-FR-305, 팀결정 5.3(품목별 취합표) | market_request_item R · market_product R (취합 조회) |
| **API-MKT-10** | 주민별 수령 목록 (신규) | **GET** | /api/admin/market/visits/{visitId}/pickup-list | MA-SC-09 마트 대시보드 (마트 담당자 · 주민별 수령 목록) | MA-FR-305, 309, 팀결정 5.3(주민별 수령 목록)·7장(마트 담당자 조회 범위) | market_request R · market_request_item R · member R(이름만) |
| **API-MKT-11** | 품목 회신 (변경) | **POST** | /api/admin/market/visits/{visitId}/replies | MA-SC-09 마트 대시보드 (마트 담당자) | MA-FR-308, 503, 팀결정 5.2 ④ | market_request_item U · market_request_event C · notification C · audit_log C |
| **API-MKT-12** | 수령 기록 (변경) | **POST** | /api/admin/market/visits/{visitId}/receipts | MA-SC-09 마트 대시보드 (마트 담당자 · 방문일 수령) | MA-FR-309, 팀결정 5.2 ⑥ | market_request_item U · market_request_event C · audit_log C |
| **API-MKT-13** | 방문 일정 수정·완료·취소 (변경) | **PATCH** | /api/admin/market/visits/{visitId} | MA-SC-09 마트 대시보드 (마트 담당자) | MA-FR-307, 팀결정 5.2 ⑥ | market_visit U · market_request_item U(취소 시) · notification C · audit_log C · market_visit_event C · market_request_event C(방문 취소로 품목 취소 기록) |
| **API-MKT-14** | 품목 목록 관리 (신규) | **PUT** | /api/admin/market/products | MA-SC-09 마트 대시보드 (마트 담당자) | MA-FR-301, 503, 협의 D-2·D-6 | market_product C/U · audit_log C · market_product_alias C/U/D · mart R |
| **API-MKT-16** | 장바구니 담기 (신규) | **POST** | /api/market/cart/items | MA-SC-04 마트 주문하기 | MA-FR-302, 5.9.1 | market_cart C/U · market_cart_item C/U · market_product R · market_visit R |
| **API-MKT-17** | 장바구니 보기 (신규) | **GET** | /api/market/cart | MA-SC-04(장바구니) 장바구니 | MA-FR-302, 5.9.1 | market_cart R · market_cart_item R · market_product R |
| **API-MKT-18** | 장바구니 수정·한 줄 빼기 (신규) | **PATCH · DELETE** | /api/market/cart/items/{cartItemId} | MA-SC-04(장바구니) 장바구니 | MA-FR-302, 5.9.1 | market_cart U · market_cart_item U/D |
| **API-MKT-20** | 장바구니 전체 비우기 (신규) | **DELETE** | /api/market/cart?visit_id={visitId} | MA-SC-04(장바구니) 장바구니 | MA-FR-302, 5.9.1 | market_cart R · market_cart_item D |
| **API-MKT-19** | 목록에 없던 요청 품목 모아 보기 (신규) | **GET** | /api/admin/market/unlisted-items | MA-SC-09 마트 대시보드 | MA-FR-302, 305, 5.9.2 | market_request R · market_request_item R |
| **NTF · 문자 알림** |  |  |  |  |  |  |
| **API-NTF-01** | 문자 발송 기록 조회 (신규) | **GET** | /api/admin/notifications | MA-SC-08(문자·로그) 문자·로그 확인 (역할별 범위) | MA-FR-205, 306, 품앗이 구체 내용(문자 발송), 팀결정 3.2 | notification R · member R(이름·가린 번호) |
| **LOG · SYS · 실행 로그·상태 점검** |  |  |  |  |  |  |
| **API-LOG-01** | 실행·오류 로그 조회 (변경) | **GET** | /api/admin/audit-logs | MA-SC-08(문자·로그) 문자·로그 확인 (지자체 담당자 · 이장님) | MA-FR-024 | audit_log R |
| **API-DSH-01** | 마을 현황 대시보드 (신규) | **GET** | /api/admin/dashboard/village | MA-SC-10 품앗이 현황 보기 | MA-FR-501, 5.12 | help_application R · help_request R · market_request_item R · market_visit R · member_feedback R |
| **API-SYS-01** | 상태 점검 (신규) | **GET** | /api/health | 화면 없음 (운영 점검용 · 브라우저로 직접 호출) | MA-FR-024, 협의 D-8·F-9 | app_config R (연결 점검만 · 업무 테이블 접근 없음) |
| **API-SYS-02** | 확인 대기 목록 (신규) | **GET** | /api/admin/pending-saves | MA-SC-08 관리 | MA-FR-303, NFR-005, 5.2.2 | pending_save R/U |

# 5. API 명세

도메인 순서대로 API마다 요약 → 요청 → 응답 → 오류 응답 순으로 적었습니다. 제목 옆 신규·변경 표시는 v1 대비입니다.

## 5.1 ACC · 인증·본인 확인

요청한 사람이 누구인지 확인합니다. 관리자는 아이디·비밀번호로 로그인하고, 주민은 키패드로 생년월일과 비밀번호 4자리를 입력합니다. 이름은 본인 확인에 쓰지 않습니다.

| **API ID** | **기능명** | **Method** | **호출 주체** | **화면 (누가 보는 화면인가)** |
| --- | --- | --- | --- | --- |
| **API-ACC-01** | 관리자 로그인 | **POST** | 관리자 (역할 3종) | MA-SC-08(로그인) 관리자 로그인 (관리자 웹) |
| **API-ACC-02** | 허용 메뉴·동작 조회 | **GET** | 관리자 | MA-SC-08(로그인) 관리자 로그인 (관리자 웹) |
| **API-ACC-05** | 담당 마을 목록 (신규) | **GET** | 관리자 | MA-SC-08·09·10 관리자 웹 공통 |
| **API-ACC-03** | 본인 확인 | **POST** | 키오스크 | MA-SC-01 시작·본인 확인 (키오스크) |

### API-ACC-01 관리자 로그인 변경

**POST** /api/admin/auth/sessions

| 관리자 계정으로 로그인하고, 역할·담당 지역·소속 마트가 담긴 관리자 토큰을 받습니다. 화면 MA-SC-08(로그인) 관리자 로그인 (관리자 웹) 호출 주체 관리자 (역할 3종) 근거 MA-FR-501, 팀결정 2.1 |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Body** | login_id password |

**응답**

| **반환 데이터** |
| --- |
| admin_token, expires_at |
| role: LOCAL_GOV │ VILLAGE_HEAD │ MART_STAFF |
| scope{region_codes[], village_ids[], mart_id} |
| display_name |

**오류 응답**

| **error_code** | **HTTP** | **상황** |
| --- | --- | --- |
| **VALIDATION_FAILED** | 400 | 아이디·비밀번호 누락 |
| **ADMIN_AUTH_FAILED** | 401 | 아이디·비밀번호 불일치 |
| **ACCOUNT_DISABLED** | 403 | 폐기·회수 계정 |

이 밖에 관리자 API 공통 오류, INTERNAL_ERROR (2.4 참고)

| **v1 대비** 인증 방식 미정 → 아이디·비밀번호로 확정. G3는 역할별 시드 계정을 쓰고, 비밀번호는 해시로 저장합니다. 협의 F-13(권한 분리 생략)은 팀 결정(역할 3종·담당 지역 제한)으로 대체했습니다. |
| --- |

### API-ACC-02 허용 메뉴·동작 조회

**GET** /api/admin/me/permissions

| 로그인한 관리자가 볼 수 있는 메뉴와 실행할 수 있는 동작 목록을 돌려줍니다. 화면은 이 목록으로 메뉴를 그리지만, 실제 권한 검사는 각 API가 다시 합니다. 화면 MA-SC-08(로그인) 관리자 로그인 (관리자 웹) 호출 주체 관리자 근거 MA-FR-501 |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Header** | Authorization: Bearer {관리자 토큰} |

**응답**

| **반환 데이터** |
| --- |
| role{code, label}, scope |
| menus[] — 예: members, info_change_requests, help_schedule, member_feedbacks, market_dashboard, notices, programs, notifications, audit_logs |
| actions[] |

**오류 응답**

이 API만의 오류는 없습니다.

이 밖에 관리자 API 공통 오류, INTERNAL_ERROR (2.4 참고)

### API-ACC-05 담당 마을 목록 (v15 신규)

**GET /api/admin/villages**

| 관리자 화면에서 마을을 고르는 드롭다운에 쓸 마을 번호·이름 목록을 줍니다. 로그인한 계정이 볼 수 있는 마을만 줍니다 — 지자체 담당자는 담당 지역(region_code)에 속한 마을, 이장님·마트 담당자는 ACCOUNT_VILLAGE에 부여된 마을입니다. 전체 마을 목록은 주지 않습니다. 화면 MA-SC-08 · MA-SC-09 · MA-SC-10 (관리자 웹 공통) 호출 주체 관리자 3역할 근거 MA-FR-501 |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Query** | keyword(선택): 마을 이름 일부 include_virtual(선택, 기본 true): G3 가상 마을 포함 여부 |
| **Header** | Authorization: Bearer {관리자 토큰} |

**응답**

| **반환 데이터** |
| --- |
| items[{village_id, village_name, sigungu_code, eupmyeon_code, is_virtual}] — 마을 이름 가나다순 |

**오류 응답**

이 API만의 오류는 없습니다. 담당 마을이 없으면 빈 목록(items = [])을 돌려줍니다.

이 밖에 관리자 API 공통 오류, INTERNAL_ERROR (2.4 참고)

### API-ACC-03 본인 확인 변경

**POST** /api/sessions/{sessionId}/identity/verification

| 키패드로 입력한 생년월일과 비밀번호 4자리로 회원을 확인합니다. 성공하면 세션이 verified가 되어 개인 조회·저장이 열립니다. 틀리면 단말 잠금 1분(5회) → 30분(10회), 합계 15회 이상이면 계정 잠금입니다(1.5 #2). 화면 MA-SC-01 시작·본인 확인 (키오스크) 호출 주체 키오스크 근거 MA-FR-002, 팀결정 2.1 |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Path** | sessionId |
| **Body** | birth_date: "1941-03-05" — 화면 키패드 입력값 pin: "4자리 숫자" — 화면 키패드 입력값. 음성으로 받지 않음. 최종에서 얼굴 인식이 실패했을 때도 이 API로 받습니다(1.6) |
| **Header** | Authorization: Bearer {세션 토큰} |

**응답**

| **반환 데이터** |
| --- |
| identity_status: verified |
| identity_method: PIN |
| member{member_id, display_name, village_name} — 화면 인사용 최소 정보 |
| personal_access: true |
| sentences[] — 예: "김순자 님, 반가워요." |

**오류 응답**

| **error_code** | **HTTP** | **상황** |
| --- | --- | --- |
| **VALIDATION_FAILED** | 400 | 생년월일 형식 오류, 비밀번호가 4자리 숫자가 아님 |
| **IDENTITY_FAILED** | 401 | 일치하는 회원 없음. details.remaining_attempts |
| **IDENTITY_LOCKED** | 423 | 단말 잠금 1분 → 30분 → 계정 잠금(합계 15회 이상). details.unlock_by = LOCAL_GOV |
| **ALREADY_VERIFIED** | 409 | 이미 본인 확인이 끝난 세션. 다른 회원으로 바꾸려면 API-SES-05로 끝내고 새 세션을 시작 |

이 밖에 SESSION_INVALID, INTERNAL_ERROR (2.4 참고)

| **처리 규칙** 실패 횟수는 입력한 생년월일에 해당하는 회원 기준으로 누적하고, 성공하면 0으로 되돌립니다. 단말별 실패는 DEVICE_MEMBER_LOCK에, 합계는 MEMBER.pin_failed_total에 셉니다. 5회째·10회째 실패하면 그 단말에서 1분·30분 잠그고 시간이 지나면 자동으로 풀립니다. 합계 15회 이상이면 MEMBER.account_locked_at을 기록합니다. 없는 생년월일도 같은 형태(IDENTITY_FAILED, remaining_attempts)로 응답해 회원 존재 여부가 드러나지 않게 합니다. 계정 잠금은 자동으로 풀리지 않고 지자체 담당자가 API-MBR-05로 해제합니다(v15 확정). 같은 마을에 생년월일과 비밀번호가 모두 같은 회원이 생기지 않도록 등록 단계에서 막습니다(PIN_NOT_ALLOWED). 비밀번호 원문은 로그·오류 응답·세션 저장소 어디에도 남기지 않습니다. |
| --- |

### 5.1.1 본인 확인 — 번호 4자리 설정 규칙

※ v15: 본인 확인은 생년월일 + 4자리 번호로 확정했습니다(MVP-01 = API-ACC-03). v14의 이름 고르기 검토안과 API-ACC-04(이름 후보 목록)는 삭제했습니다. 번호를 정하고 지킬 때의 규칙은 아래와 같습니다.

| **함께 지키는 것** | **내용** | **반영 위치** |
| --- | --- | --- |
| 쓸 수 없는 번호 | 생년월일·전화번호 뒷자리·연속 숫자(1234·1111)는 막습니다 | API-MBR-01 · API-MBR-05 |
| 대면 복구 | 이장님이 본인을 확인하고 지자체 처리로 넘길 수 있습니다(문장은 5.4.2) | 5.4.2 |
| 피해 범위 줄이기 | 주민 화면에는 본인 기록만 보이고 보호 정보(소득·장애)는 나오지 않습니다 | 1장 화면 노출 제한 |

## 5.2 SES · 키오스크 세션·대화

키오스크에서 한 번 사용하는 흐름입니다. G3(MVP)는 대기 화면을 터치해 시작하고 생년월일 + 4자리로 본인을 확인합니다(1부 M2). 아래 「대기 화면에서 메인 화면까지」 표의 착석·얼굴 식별 자동 시작은 최종 흐름이며 도입 관문은 미정입니다(1.6).

| **API ID** | **기능명** | **Method** | **호출 주체** | **화면 (누가 보는 화면인가)** |
| --- | --- | --- | --- | --- |
| **API-SES-01** | 세션 시작 | **POST** | 키오스크(공개) | MA-SC-01(대기) 대기 화면 → MA-SC-01 시작·본인 확인 (키오스크) |
| **API-SES-02** | STT 음성 인식 (말 → 글자) | **POST** | 키오스크 | MA-SC-02 대화·공지 (키오스크 · 모든 대화 화면 공통) |
| **API-SES-03** | TTS 음성 합성 (글자 → 말) | **POST** | 키오스크 | MA-SC-02 대화·공지 (키오스크 · 모든 대화 화면 공통) |
| **API-SES-04** | 정보판 조회 | **GET** | 키오스크 | MA-SC-02 대화·공지 (키오스크 · 첫 화면 정보판) |
| **API-SES-05** | 대화 종료 | **POST** | 키오스크 | MA-SC-02 대화·공지 (키오스크) |
| **API-SES-06** | 대기 화면 정보 | **GET** | 키오스크(공개 · 세션 없음) | MA-SC-01(대기) 대기 화면 (키오스크) |

**대기 화면에서 메인 화면까지**

| **단계** | **무엇이 일어나나** | **부르는 API** |
| --- | --- | --- |
| **① 대기** | 사람이 없을 때. 세션이 없는 상태로 MA-SC-01(대기) 대기 화면을 띄웁니다. 마을 이름 · 오늘 날짜 · 오늘 공지 1건 · 다음 트럭 오는 날 · 모집 중인 일손 수를 보여줍니다 | API-SES-06 (세션 토큰 없이 단말 키만으로) |
| **② 착석** | 앞에 사람이 앉은 것이 감지됩니다. 어르신이 무엇을 누르지 않습니다 | 키오스크 안에서 처리 (장치 쪽) |
| **③ 얼굴 식별** | 카메라로 얼굴을 찾아 누구인지 맞춰 봅니다. 사진 원본은 두지 않고 특징값으로만 맞춥니다 | 키오스크 안에서 처리 (장치 쪽) |
| **④ 세션 시작** | 사람이 인식되면 대기 화면이 꺼지고 세션이 만들어집니다 | API-SES-01 |
| **⑤ 메인 화면** | MA-SC-02 대화·공지로 넘어가 먼저 말을 겁니다 | API-SES-04 → API-SES-02 · API-SES-03 |
| **얼굴이 안 잡히면** | 생년월일과 비밀번호로 본인을 확인합니다 | API-ACC-03 |
| **회원이 아니면** | 그 자리에서 얼굴을 등록하고 이름·생년월일로 회원 신청을 합니다 | API-MBR-11 |
| **그래도 안 되면** | 미식별 세션으로 들어갑니다. 공지 듣기 등 공개 기능만 쓰고 개인 요청은 저장하지 않습니다 | API-SES-01 (identity_status = unverified) |
| **사람이 없어지면** | 일정 시간 반응이 없거나 자리를 뜨면 세션을 끝내고 대기 화면으로 돌아갑니다 | API-SES-05 → API-SES-06 |

### API-SES-01 세션 시작

**POST** /api/sessions

| 한 번의 사용(세션)을 시작합니다. MVP(G3)는 대기 화면을 터치하면 시작하고(trigger = touch), 최종은 앞에 사람이 앉거나 얼굴이 잡히면 누르지 않아도 시작합니다(seat_detected │ face_detected). 1.6을 봅니다. 세션이 만들어지면 대기 화면(MA-SC-01(대기))이 꺼지고 메인 화면(MA-SC-02)으로 넘어갑니다. 키오스크 단말은 발급받은 단말 키(X-Kiosk-Key)로 자신을 증명하고, 서버가 그 키로 어느 마을 단말인지(village_id)를 정합니다. 화면 MA-SC-01(대기) 대기 화면 → MA-SC-01 시작·본인 확인 (키오스크) 호출 주체 키오스크(공개) 근거 MA-FR-001, 제안서 v8 G3 ① |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Body** | village_id: 키오스크가 놓인 마을 (단말 키로도 정해지므로 확인용) trigger: touch │ seat_detected │ face_detected — 무엇으로 시작되었는지. MVP는 touch |
| **Header** | Authorization(선택): 이미 받은 세션 토큰 — 같은 사람이 이어서 쓰는지 판단용 X-Kiosk-Key: {단말 키} — 단말마다 발급. 서버는 해시로만 저장하고 이 키로 village_id를 정합니다 |

**응답**

| **반환 데이터** |
| --- |
| session_id, session_token, started_at |
| identity_status: unverified |
| input_mode: TOUCH │ VOICE — MVP는 TOUCH, 최종은 VOICE로 시작 |
| is_new_session |

**오류 응답**

| **error_code** | **HTTP** | **상황** |
| --- | --- | --- |
| **VALIDATION_FAILED** | 400 | 등록되지 않은 village_id |
| **DEVICE_UNAUTHORIZED** | 401 | 단말 키가 없거나 폐기된 키 — 세션을 만들지 않음 |

이 밖에 SESSION_INVALID, INTERNAL_ERROR (2.4 참고)

### API-SES-02 STT 음성 인식 (말 → 글자) 변경

**POST** /api/sessions/{sessionId}/turns

| STT(Speech To Text · 말을 글자로)입니다. (구현 참고: 현재 서버의 POST /api/ai/chat은 이 API의 text 경로와 같은 기능입니다. 세션 규칙 — 세션 토큰, 단말·마을 일치, 만료 연장 — 을 적용하려고 이 경로로 합칩니다. 합치는 시점은 G3(10월 1일 시연) 이후이며, MVP 기간에는 POST /api/ai/chat을 그대로 씁니다 — M4 보조 경로, v15.2.) 말한 내용을 글자로 바꾸고 intent와 슬롯을 뽑아, 다음에 부를 API와 읽어 줄 문장을 알려줍니다. 업무 데이터는 저장하지 않습니다. 화면 MA-SC-02 대화·공지 (키오스크 · 모든 대화 화면 공통) 호출 주체 키오스크 근거 MA-FR-003, 025, 101, 103, 협의 M-1·M-2·M-5·M-11 |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Path** | sessionId |
| **Body** | text(선택): 화면 보조 입력 input_channel: TOUCH │ VOICE — audio면 VOICE, 화면 입력이면 TOUCH. 생략하면 TOUCH(기본값 · KIOSK_SESSION.input_mode와 같음, v15.3) fallback_reason(선택): 음성이 안 돼 터치로 바꿀 때 STT_FAILED │ LOW_CONFIDENCE │ NO_RESPONSE active_draft_id(선택): 이어서 채우는 초안 |
| **File** | audio(선택): 발화 음성 — WAV · PCM 16bit · 16,000Hz · 모노 1채널. 한 번 말한 것을 한 파일로 보냅니다. audio와 text 중 하나는 필수입니다. 서버는 글자로 바꾼 뒤 음성 파일을 디스크에 쓰지 않고 폐기합니다(음성 원본 미보관). |
| **Header** | Authorization: Bearer {세션 토큰} |

**응답**

| **반환 데이터** |
| --- |
| transcript, stt_confidence(0~1) |
| intent — 1.4의 7종 중 하나 |
| slots{원문 표현 그대로, 예: "when_text": "내일 아홉 시"}, uncertain_fields[] |
| next_action: reply │ update_draft │ confirm_draft │ call_api │ verify_identity │ end_confirm |
| target_api(call_api·update_draft일 때), draft_id(이어지는 초안) |
| sentences[] — 읽어 줄 문장 |
| confirm_mode: per_item │ whole — stt_confidence 0.6 미만이면 whole(전체 재확인) |
| focus_record_id(화면 강조 대상) |

**오류 응답**

| **error_code** | **HTTP** | **상황** |
| --- | --- | --- |
| **VALIDATION_FAILED** | 400 | audio·text 모두 없음 |

이 밖에 SESSION_INVALID, INTERNAL_ERROR (2.4 참고)

| **v1 대비** intent 목록 확정(1.4), 개인 업무 intent인데 unverified면 next_action = verify_identity. 상대 시간은 변환하지 않고 원문으로 넘기며 초안 API에서 백엔드가 변환합니다(M-2). 발화 텍스트 저장 범위는 로그·STT 보관 결정(미결정, 7장)을 따릅니다. |
| --- |

### API-SES-03 TTS 음성 합성 (글자 → 말) 변경

**POST** /api/sessions/{sessionId}/speech

| TTS(Text To Speech · 글자를 말로)입니다. (구현 참고: 현재 서버의 POST /api/tts는 이 API와 같은 기능이라 이 경로로 합칩니다. 읽어 주기는 MVP에 쓰며, 합치는 시점은 G3(10월 1일 시연) 이후입니다. MVP 기간에는 POST /api/tts를 그대로 씁니다 — M4 보조 경로, v15.2.) 답변이나 공지를 짧은 문장으로 나눠 음성으로 만듭니다. 읽는 중 공지가 바뀌면 멈추라고 알려줍니다. 음량은 주민별로 저장하지 않고 화면에서 바로 조절합니다. 화면 MA-SC-02 대화·공지 (키오스크 · 모든 대화 화면 공통) 호출 주체 키오스크 근거 MA-FR-102, 413 |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Path** | sessionId |
| **Body** | sentences[] 또는 text purpose: answer │ notice_reading notice_id, version_no(공지 읽기일 때) |
| **Header** | Authorization: Bearer {세션 토큰} |

**응답**

| **반환 데이터** |
| --- |
| audio[{sentence_index, sentence, url, duration_ms}] — 문장 하나에 파일 하나. 문장과 주소가 짝으로 옵니다 |
| audio_format: wav — WAV · 44,100Hz · 모노 1채널 (읽는 속도는 speed 설정값으로 조절) |
| url_expires_at — 주소 유효 시각. 세션이 끝나면 그 전이라도 무효가 됩니다 |
| url_origin — 소리 파일 주소의 도메인. API와 같은 주소를 기본으로 합니다 |
| sentences[] — 화면에 함께 띄울 문장 (audio와 같은 순서) |
| notice_changed(true/false) |

**오류 응답**

| **error_code** | **HTTP** | **상황** |
| --- | --- | --- |
| **VALIDATION_FAILED** | 400 | text 없음, 공지 읽기인데 notice_id·version_no 없음 |
| **SPEECH_SYNTHESIS_FAILED** | 502 | TTS 합성 실패 — 화면 글자는 그대로 두고 다시 듣기 |

이 밖에 SESSION_INVALID, INTERNAL_ERROR (2.4 참고)

| **소리 파일 주소에 대하여주소 도메인은 API와 같은 주소를 기본으로 합니다. 소리 파일을 다른 주소(별도 파일 서버·CDN)에서 주면 브라우저 보안 규칙 때문에 키오스크가 「소리 크게」(음량 증폭) 같은 처리를 못 하게 됩니다. 그때는 서버에서 CORS(다른 주소의 접근을 허용하는 설정)를 열어야 합니다.주소는 세션이 끝나면 무효가 됩니다. 같은 공지·같은 버전·같은 문장이면 서버가 만들어 둔 소리를 다시 씁니다(공지 번호 + 버전 + 문장이 열쇠).** |
| --- |

### API-SES-04 정보판 조회 변경

**GET** /api/sessions/{sessionId}/home-panel

| 대기 화면·대화 화면의 정보판을 한 번에 가져옵니다. 본인 확인 전에는 공개 영역만, 확인 후에는 개인 영역도 채웁니다. 화면 MA-SC-02 대화·공지 (키오스크 · 첫 화면 정보판) 호출 주체 키오스크 근거 MA-FR-004, 팀결정 2.2·2.3 |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Path** | sessionId |
| **Header** | Authorization: Bearer {세션 토큰} |

**응답**

| **반환 데이터** |
| --- |
| public.notices[] (최대 5) |
| public.help[{help_request_id, work_date, task_summary, applied_count, headcount, status{code,label}}] (최대 5) |
| public.next_market_visit{visit_date, order_deadline_at} |
| personal.help_balance{received, given, to_give} — verified만 |
| personal.my_help[], personal.market_items[], personal.info_change_requests[] — verified만 |
| 영역별 status: ok │ empty │ error |

**오류 응답**

이 API만의 오류는 없습니다.

이 밖에 SESSION_INVALID, INTERNAL_ERROR (2.4 참고)

### API-SES-05 대화 종료

**POST** /api/sessions/{sessionId}/end

| 저장된 것과 저장되지 않은 것을 알려준 뒤 세션을 끝내고, 개인 화면과 확정되지 않은 초안을 지웁니다. 화면 MA-SC-02 대화·공지 (키오스크) 호출 주체 키오스크 근거 MA-FR-103 |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Path** | sessionId |
| **Body** | end_reason: button │ speech │ no_response │ no_touch │ leave — MVP는 button(종료 버튼)·no_touch(터치 없음). no_response·no_touch·leave는 5.2.3 규칙으로 키오스크가 보내며 재확인 없이 처리 confirmed: 종료 재확인 결과(button·speech일 때) |
| **Header** | Authorization: Bearer {세션 토큰} |

**응답**

| **반환 데이터** |
| --- |
| saved_items[], unsaved_drafts[] |
| sentences[] — 예: "모집 글은 올라갔어요." |
| status: END |

**오류 응답**

| **error_code** | **HTTP** | **상황** |
| --- | --- | --- |
| **CONFIRMATION_REQUIRED** | 400 | 확정 안 된 초안이 있는데 종료 재확인 없음 (button·speech일 때만. 무응답·이탈 종료는 해당 없음) |

이 밖에 SESSION_INVALID, INTERNAL_ERROR (2.4 참고)

### API-SES-06 대기 화면 정보 신규

**GET /api/idle-panel**

| 사람이 앉기 전, 세션이 없는 상태에서 대기 화면에 띄울 내용을 돌려줍니다. 세션 토큰이 없으므로 단말 키(X-Kiosk-Key)로 어느 마을인지를 정하고, 그 마을의 공개 정보만 줍니다. ★ 개인 정보는 하나도 담기지 않습니다. 이름 · 연락처 · 개인 요청 · 지원 내역은 들어가지 않습니다. 누가 앞에 있는지 모르는 상태이기 때문입니다. ★ 남은 시간 · 카운트다운을 돌려주지 않습니다. 대기 화면에 시간 제한을 표시하지 않습니다. 화면 MA-SC-01(대기) 대기 화면 (키오스크) 호출 주체 키오스크(공개 · 세션 없음) 근거 v5 개정 ②, 프론트 확인 요청 1 |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Query** | 없음 |
| **Header** | X-Kiosk-Key: {단말 키} — 세션 토큰은 보내지 않습니다. 이 키로 마을(village_id)을 정합니다 |

**응답**

| **반환 데이터** |
| --- |
| village_name — 마을 이름 |
| today{date, weekday_label} — 오늘 날짜와 요일 (숫자를 크게 표시) |
| notice{notice_id, version_no, category{code,label}, title, publish_start} 또는 null — 오늘 보여줄 공지 1건 (최신 1건) |
| next_visit{visit_date, days_left, order_deadline_at} 또는 null — 다음 트럭 오는 날 |
| help_open_count — 지금 모집 중인 일손 수 (숫자만. 누가 올렸는지는 담지 않습니다) |
| notice_count — 지금 볼 수 있는 공지 수 (v15.2 · 공지 목록 MVP-03과 같은 조건: 이 마을 · 게시 상태 · 게시 기간 안) |
| welfare_program_count — 안내 중인 지원 사업 수 (v15.2 · 복지 목록 MVP-17과 같은 조건) — 비회원 인사 카드에 씁니다. 읽은 기록이 없는 비회원에게 「새 공지」는 정할 수 없으므로 게시 중인 공지 전체를 셉니다 |
| greeting_sentences[] — 화면 아래에 띄울 안내 (예: "앞에 앉으시면 시작됩니다") |
| refresh_after_sec — 다음에 다시 부를 때까지 기다릴 시간 (기본 60) |

**이 API만의 오류는 없습니다. 단말 키가 없거나 폐기되었으면 DEVICE_UNAUTHORIZED(401)로 대기 화면에 「담당자에게 말씀해 주세요」만 띄웁니다.**

이 밖에 INTERNAL_ERROR (2.4 참고). 세션이 없는 API이므로 SESSION_INVALID는 발생하지 않습니다.

### 5.2.1 API-SES-07 저장 결과 확인

### API-SES-07 저장 결과 확인

| **구분** | **내용** |
| --- | --- |
| **Method · Endpoint** | GET /api/sessions/{sessionId}/drafts/{draftId}/result |
| **호출 주체** | 주민(verified) — 저장 요청이 실패했거나 응답을 못 받았을 때 |
| **요청** | 경로: session_id · draft_id |
| **응답** | draft_id · status(not_submitted · submitted · expired) · result{type(help_request·market_request), id, status, created_at} · expires_at |
| **오류** | SESSION_INVALID(401) · OWNER_MISMATCH(403) · RESOURCE_NOT_FOUND(404) |
| **메모** | 같은 draft_id로 다시 확정해도 처음 결과를 돌려주는 규칙은 그대로입니다. 서버가 멈춘 상황에서는 이 조회도 실패하므로, 3회 시도해도 모르면 화면은 「확인 중 + 담당자 안내」로 끝냅니다. 성공 문구는 이 조회가 submitted를 돌려준 뒤에만 띄웁니다 |

### 5.2.2 저장 확인 3단계

저장에 실패했을 때 「됐는지 안 됐는지 모르는 상태」가 남지 않게 세 겹으로 만듭니다.

| **단계** | **누가** | **무엇을** | **주민이 보는 것** |
| --- | --- | --- | --- |
| **① 화면이 확인** | 프론트 | 같은 초안 번호로 결과를 조회합니다 · API-SES-07 | 이미 저장됐으면 정상 화면으로 |
| **② 서버가 남김** | 백엔드 | 조회까지 실패하면 확인 대기 기록을 만듭니다(초안 번호·주민·요청 종류·실패 시각) | 「저장됐는지 확인하고 있어요」 |
| **③ 나중에 정리** | 백엔드 · 관리자 | 서버가 복구되면 확인 대기 기록을 다시 확인해 저장됐으면 완료로 바꾸고, 아니면 관리자 화면에 「확인 필요」로 띄웁니다 | 다음 로그인 때 내 기록에서 결과 확인 |

### API-SYS-02 확인 대기 목록 (신설)

| **구분** | **내용** |
| --- | --- |
| **Method · Endpoint** | GET /api/admin/pending-saves |
| **호출 주체** | 이장님 · 지자체 담당자 |
| **요청** | status(pending · resolved · failed) · village_id · 기간 |
| **응답** | items[{pending_id, member_display_name, request_type, draft_id, failed_at, last_checked_at, status}] |
| **오류** | 관리자 공통 오류 |
| **메모** | 저장이 확인되면 자동으로 resolved가 됩니다. failed로 남은 건만 사람이 주민에게 연락해 다시 받습니다 |

| **지키는 규칙** | **내용** |
| --- | --- |
| **성공 문구** | 결과 조회가 「저장됨」을 확인한 뒤에만 띄웁니다 |
| **중복 저장** | 같은 초안 번호로는 몇 번을 보내도 한 건만 저장됩니다 |
| **세션이 끝나도** | 다음에 로그인하면 「내 주문」·「내 기록」에서 결과를 볼 수 있습니다 |

### 5.2.3 무응답·이탈 종료 규칙 (v15 신규)

이용자가 떠났거나 더 쓰지 않을 때 개인 화면이 남지 않도록 세션을 끝내는 규칙입니다. 대답 없음(음성), 터치 없음(터치), 음성·얼굴 모두 없음(이탈) 세 가지로 나눠 판단합니다. 시간을 세는 것은 키오스크입니다 — TTS 재생·발화·얼굴 상태는 서버가 모르기 때문입니다. 판단이 끝나면 키오스크가 API-SES-05에 해당 end_reason을 보냅니다.

① 시간을 세지 않거나 멈추는 경우 (세 규칙 공통)

| **상황** | **타이머** | **처리** | **기록** |
| --- | --- | --- | --- |
| **AI가 설명하는 중 (TTS 재생)** | 세지 않음 | 읽기가 끝난 순간부터 셉니다. 다시 듣기·이어듣기도 같습니다 | — |
| **이용자가 말하는 중 (발화 감지)** | 세지 않음 | 말이 끝나면 인식 결과를 기다립니다 | — |
| **음성 인식·서버 처리 중 (저장 포함)** | 보류 | 결과가 나올 때까지 종료하지 않습니다. 저장 중이면 결과를 받은 뒤 종료하고, 결과가 불분명하면 5.2.2 저장 확인을 따릅니다 | pending_save (필요할 때) |
| **종료 의사 — 「그만할래」 등 발화, 종료 버튼** | 기다리지 않음 | 바로 종료 흐름으로 갑니다. 저장 안 된 초안이 있으면 한 번 확인한 뒤 끝냅니다(API-SES-05 confirmed) | end_reason = speech · button |

② 로그아웃 규칙 세 가지

| **규칙** | **시작 조건** | **흐름** | **end_reason** |
| --- | --- | --- | --- |
| **A. 대답 없음 (음성 진행, 얼굴은 보임) — 최종** | 질문 안내가 끝났는데 발화가 없음 | 90초 기다림 → 「계속 이용하시겠어요?」를 음성과 화면으로 물음 → 20초 이상 대답을 기다림(말하기 시작하면 보류) → 대답·터치가 없으면 로그아웃. 「계속」, 다른 발화, 터치가 있으면 90초를 처음부터 다시 셈 | no_response |
| **B. 터치 없음 (터치 진행) — G3 기본, 음성 실패로 터치 전환한 경우 포함** | 화면 안내 읽기가 끝났는데 터치가 없음 | 90초 기다림 → 「계속 이용하시겠어요?」를 큰 버튼 [계속]·[그만]과 음성으로 물음 → 20초 이상 기다림(터치나 발화가 시작되면 보류) → 없으면 로그아웃. 터치 한 번이면 90초를 다시 셈 | no_touch |
| **C. 음성·얼굴 모두 없음 (이탈) — 최종, 카메라 사용 시** | 카메라에서 이용자 얼굴이 사라짐 | 즉시 개인 정보(내 주문·내 기록·이름)를 가리고 공개 화면만 남김 → 10초 재확인 → 같은 얼굴이나 이용자 발화가 돌아오면 가림을 풀고 이어서 진행 → 둘 다 돌아오지 않으면 확인 질문 없이 로그아웃하고 대기 화면으로. 다른 얼굴이 잡히면 앞 세션을 끝내고 새 세션을 시작 | leave |

③ 로그아웃 처리 (세 규칙 공통)

| **단계** | **누가** | **무엇을** | **주민이 보는 것** |
| --- | --- | --- | --- |
| **① 판단** | 키오스크 | ①표의 멈춤 조건을 뺀 시간으로 A·B·C를 판단합니다. 여러 조건이 겹치면 처리 중 보류 → 종료 의사 → 이탈(C) → 대답·터치 없음(A·B) 순으로 따릅니다 | 「계속 이용하시겠어요?」 (C는 묻지 않음) |
| **② 종료 호출** | 키오스크 | API-SES-05에 end_reason(no_response · no_touch · leave)을 보냅니다. 이 세 가지는 종료 재확인(confirmed) 없이 처리하고, 저장 안 된 초안은 버립니다 | 「다음에 또 오세요」 |
| **③ 정리** | 백엔드 | 세션 END, 초안 삭제, 확정된 주문·지원은 유지, KIOSK_SESSION.end_reason과 audit_log 기록 | 대기 화면 |
| **④ 안전망** | 백엔드 | 키오스크가 꺼지거나 연결이 끊겨 ②가 오지 않으면 마지막 호출 후 session.server_idle_minutes(기본 10분)가 지나 서버가 세션을 끝냅니다(end_reason = no_response) | 다음 이용자는 새 세션 |

설정값(APP_CONFIG): session.idle_prompt_seconds = 90, session.continue_wait_seconds = 20(20 미만으로 줄이지 않음), session.face_absent_seconds = 10, session.server_idle_minutes = 10. G3는 터치 진행이라 B와 공통 규칙만 쓰고, A·C는 음성·얼굴 인식 도입 때 함께 켭니다.

## 5.3 CNS · 동의

목적별 동의를 철회하고, 지자체 담당자가 정리 결과를 기록합니다. 동의 자체는 지자체가 회원 등록 때 받습니다(API-MBR-01).

| **API ID** | **기능명** | **Method** | **호출 주체** | **화면 (누가 보는 화면인가)** |
| --- | --- | --- | --- | --- |
| **API-CNS-01** | 동의 철회 요청 | **POST** | 주민(verified) | MA-SC-02 대화·공지 (키오스크) |
| **API-CNS-02** | 동의 철회 처리 대기 목록 | **GET** | 지자체 담당자 | MA-SC-08(회원 관리) 회원 관리 (지자체 담당자) |
| **API-CNS-03** | 동의 철회 처리 결과 기록 | **POST** | 지자체 담당자 | MA-SC-08(회원 관리) 회원 관리 (지자체 담당자) |

### API-CNS-01 동의 철회 요청 변경

**POST** /api/me/consent-withdrawals

| 주민이 목적별 동의를 철회합니다. 해당 기능은 바로 막고, 남은 정리는 지자체 담당자 처리로 넘깁니다. 화면 MA-SC-02 대화·공지 (키오스크) 호출 주체 주민(verified) 근거 MA-FR-026, 회원 등록 내용 |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Body** | purpose: welfare_matching │ sms │ protected_info confirmed: true |
| **Header** | Authorization: Bearer {세션 토큰} — 서버 세션의 본인 확인 상태가 verified여야 함 |

**응답**

| **반환 데이터** |
| --- |
| withdrawal_id, withdrawn_at |
| access_blocked: true |
| processing_status{code,label} |
| sentences[] — 예: "이제 문자는 보내지 않아요." |

**오류 응답**

| **error_code** | **HTTP** | **상황** |
| --- | --- | --- |
| **VALIDATION_FAILED** | 400 | purpose 값 오류 |
| **CONFIRMATION_REQUIRED** | 400 | 재확인 없음 |

이 밖에 SESSION_INVALID, IDENTITY_NOT_VERIFIED, INTERNAL_ERROR (2.4 참고)

| **동의 목적** welfare_matching: 맞춤 복지 안내에 회원 정보 사용 · sms: 품앗이·공동구매 문자 수신 · protected_info: 장애·장기요양 등 별도 보호 정보 사용. v1의 face·voice_name은 삭제했습니다. |
| --- |

### API-CNS-02 동의 철회 처리 대기 목록 변경

**GET** /api/admin/consent-withdrawals

| 담당 지역에서 처리해야 할 철회 요청과 대기 이유를 확인합니다. 화면 MA-SC-08(회원 관리) 회원 관리 (지자체 담당자) 호출 주체 지자체 담당자 근거 MA-FR-026 |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Query** | processing_status(선택) updated_since(선택) limit(기본 20), cursor |
| **Header** | Authorization: Bearer {관리자 토큰} |

**응답**

| **반환 데이터** |
| --- |
| items[{withdrawal_id, member_id, display_name, purpose, withdrawn_at, processing_status, pending_reason}] |
| next_cursor |

**오류 응답**

이 API만의 오류는 없습니다.

이 밖에 관리자 API 공통 오류, INTERNAL_ERROR (2.4 참고)

### API-CNS-03 동의 철회 처리 결과 기록 변경

**POST** /api/admin/consent-withdrawals/{withdrawalId}/processing

| 철회 정리(해당 목적 데이터 사용 중단·삭제)를 마쳤는지, 왜 대기 중인지를 기록합니다. 화면 MA-SC-08(회원 관리) 회원 관리 (지자체 담당자) 호출 주체 지자체 담당자 근거 MA-FR-026 |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Path** | withdrawalId |
| **Body** | result: completed │ pending pending_reason(대기일 때) |
| **Header** | Authorization: Bearer {관리자 토큰} |

**응답**

| **반환 데이터** |
| --- |
| processing_status{code,label}, processed_at |

**오류 응답**

| **error_code** | **HTTP** | **상황** |
| --- | --- | --- |
| **VALIDATION_FAILED** | 400 | pending인데 pending_reason 없음 |
| **ALREADY_PROCESSED** | 409 | 이미 completed |

이 밖에 관리자 API 공통 오류, INTERNAL_ERROR (2.4 참고)

## 5.4 MBR · 회원 정보

회원 등록은 두 단계입니다. ① 어르신이 키오스크 앞에서 얼굴을 등록하고 이름·생년월일을 넣어 신청하면(API-MBR-11), ② 지자체 담당자가 신청을 열어 나머지 분류를 채우고 등록을 마칩니다(API-MBR-12 → API-MBR-01). 자격 정보는 지자체가 맡고, 주민은 키오스크에서 주요 항목만 확인하며 수정은 요청으로 남깁니다.

| **API ID** | **기능명** | **Method** | **호출 주체** | **화면 (누가 보는 화면인가)** |
| --- | --- | --- | --- | --- |
| **API-MBR-01** | 회원 등록 | **POST** | 지자체 담당자 | MA-SC-08(회원 관리) 회원 관리 (지자체 담당자) |
| **API-MBR-02** | 회원 목록 | **GET** | 지자체 담당자 | MA-SC-08(회원 관리) 회원 관리 (지자체 담당자) |
| **API-MBR-03** | 회원 상세 | **GET** | 지자체 담당자 | MA-SC-08(회원 관리) 회원 관리 (지자체 담당자) |
| **API-MBR-04** | 회원 정보 갱신 | **PATCH** | 지자체 담당자 | MA-SC-08(회원 관리) 회원 관리 (지자체 담당자) |
| **API-MBR-05** | 비밀번호 초기화·잠금 해제 | **POST** | 지자체 담당자 | MA-SC-08(회원 관리) 회원 관리 (지자체 담당자) |
| **API-MBR-06** | 회원 정보 변경 이력 | **GET** | 지자체 담당자 | MA-SC-08(회원 관리) 회원 관리 (지자체 담당자) |
| **API-MBR-07** | 정보 수정 요청 접수 | **POST** | 주민(verified), 이장님(대신 접수) | MA-SC-02 대화·공지 (키오스크) |
| **API-MBR-08** | 정보 수정 요청 목록 | **GET** | 지자체 담당자 | MA-SC-08(회원 관리) 회원 관리 (지자체 담당자) |
| **API-MBR-09** | 정보 수정 요청 처리 | **POST** | 지자체 담당자 | MA-SC-08(회원 관리) 회원 관리 (지자체 담당자) |
| **API-MBR-10** | 내 정보 확인 | **GET** | 주민(verified) | MA-SC-02 대화·공지 (키오스크) |
| **API-MBR-11** | 현장 회원 등록 신청 | **POST** | 키오스크(공개) | MA-SC-01 시작·본인 확인 (키오스크 · 회원 신청) |
| **API-MBR-12** | 현장 등록 신청 목록·처리 | **GET · POST** | 지자체 담당자 | MA-SC-08(회원 관리) 회원 관리 (지자체 담당자) |

**회원 정보 데이터 구조**

회원 등록 내용 정리의 11개 분류를 따르고, 문자 발송용 연락처를 더했습니다. v15: G3는 이름·생년월일·마을·등록 상태·번호 등 최소 항목만 쓰고, 11종 분류 값(MEMBER_CATEGORY_VALUE) 입력·조회는 맞춤 안내와 함께 G5에 엽니다(PRD MA-FR-046). 분류마다 source(정보 출처)와 last_confirmed_at(마지막 확인일)을, 항목마다 value_status(3.7)를 둡니다.

| **분류** | **저장할 세부 항목 (필드)** | **활용 목적** | **조회 가능** |
| --- | --- | --- | --- |
| **기본 정보** | member_id, name, village_id, registration_status | 본인 기록·마을 연결 | 지자체 (다른 역할은 표시 이름만) |
| **연령·성별** | birth_date, gender (해당 사업에 필요할 때) | 연령·성별 조건 안내 | 지자체 |
| **거주 정보** | sigungu_code, eupmyeon_code, registered_address_region, residence_start_date | 지역 주민·거주 기간 조건 | 지자체 |
| **가구 정보** | lives_alone, household_members_count, has_spouse, dependents[] (필요한 부양 관계) | 가구 유형별 복지 안내 | 지자체 |
| **현재 받는 지원** | supports[{program_name, status: receiving │ applying │ ended, confirmed_at}] | 관련·중복 지원 조건 | 지자체 |
| **경제 정보** | incomes[{income_type, amount 또는 bracket, unit: individual │ household, basis_period}] | 경제 조건 복지 안내 | 지자체 |
| **주거 정보** | tenure: own │ rent, housing_type | 주거 지원 안내 | 지자체 |
| **농업·경제활동** | is_farmer, farm_business_registered, economic_activity_status | 농업 지원·일자리 안내 | 지자체 |
| **별도 보호 정보** | disability_registered, ltc_grade_status 등 사업에 필요한 항목 | 해당 조건 복지 안내 | 권한 부여된 지자체 담당자 + protected_info 동의 |
| **관심·이용 설정** | interests[] — 글씨 크기·음성 속도는 저장하지 않음(팀 결정) | 기능 표시 | 지자체, 주민 본인 |
| **동의·확인 기록** | consents[{purpose, agreed_at, withdrawn_at, source, last_confirmed_at}] | 사용할 수 있는 최신 정보 확인 | 지자체 |
| **연락처 (추가)** | phone | 품앗이·공동구매 문자 | 지자체 (다른 역할은 가림) |

| **개발 시 구분할 것나이** 나이는 저장하지 않고 birth_date를 각 사업의 기준일로 계산합니다. **가구** 혼자 산다는 사실(lives_alone)과 사업이 정한 "1인 가구"는 따로 확인합니다. **소득** 월수입과 사업에서 요구하는 소득 기준은 income_type으로 구분합니다. **미입력** 소득을 모르면 0원이 아니라 value_status = UNKNOWN, 수급 여부를 답하지 않았으면 미수급이 아니라 NOT_ENTERED로 저장합니다. |
| --- |

### API-MBR-01 회원 등록 신규

**POST** /api/admin/members

| 회원 기본 정보, 초기 비밀번호, 목적별 동의를 등록합니다. 키오스크 현장 신청(API-MBR-11)에서 넘어온 건이면 registration_id로 이어받고, 나머지 분류는 등록 때 함께 넣거나 API-MBR-04로 나중에 채웁니다. 화면 MA-SC-08(회원 관리) 회원 관리 (지자체 담당자) 호출 주체 지자체 담당자 근거 팀결정 2.1, 회원 등록 내용 |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Body** | registration_id(선택): 키오스크 현장 신청(API-MBR-11)을 확정할 때. 넣으면 이름·생년월일·얼굴 특징값·동의를 신청에서 가져옵니다 basic{name, village_id, registration_status} birth_date, gender(선택) pin: 주민이 담당자 앞 키패드로 직접 입력 contact{phone} — 문자 발송용 consents[{purpose, agreed, source}] categories{…}(선택) — 4.4 데이터 구조 |
| **Header** | Authorization: Bearer {관리자 토큰} Idempotency-Key: {중복방지키} |

**응답**

| **반환 데이터** |
| --- |
| member_id, profile_version = 1 |
| registration_status{code,label} |

**오류 응답**

| **error_code** | **HTTP** | **상황** |
| --- | --- | --- |
| **VALIDATION_FAILED** | 400 | 필수값·형식 오류 |
| **PIN_NOT_ALLOWED** | 422 | 0000·1234 같은 번호, 같은 마을·같은 생년월일 회원과 중복 |
| **DUPLICATE_REQUEST** | 409 | 같은 마을·이름·생년월일 회원이 이미 있음(details.existing_id) |
| **IDEMPOTENCY_KEY_REUSED** | 409 | 같은 키·다른 내용 |
| **SCOPE_DENIED** | 403 | 담당 지역 밖 마을 |

이 밖에 관리자 API 공통 오류, INTERNAL_ERROR (2.4 참고)

### API-MBR-02 회원 목록 신규

**GET** /api/admin/members

| 담당 지역 회원을 찾습니다. 목록에는 식별에 필요한 최소 항목만 보이고, 자격 정보는 상세에서만 봅니다. 전체 명단 내려받기는 제공하지 않습니다. 화면 MA-SC-08(회원 관리) 회원 관리 (지자체 담당자) 호출 주체 지자체 담당자 근거 팀결정 7장(권한) |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Query** | village_id(선택), q(이름 일부, 선택) registration_status(선택) limit(기본 20), cursor |
| **Header** | Authorization: Bearer {관리자 토큰} |

**응답**

| **반환 데이터** |
| --- |
| items[{member_id, name, village_name, birth_year, registration_status, locked, last_confirmed_at}] |
| next_cursor |

**오류 응답**

이 API만의 오류는 없습니다.

이 밖에 관리자 API 공통 오류, INTERNAL_ERROR (2.4 참고)

| 조회 요청마다 실행 로그에 조회자·조회 조건을 남깁니다(안전성 확보조치 기준 접속기록 항목). |
| --- |

### API-MBR-03 회원 상세 신규

**GET** /api/admin/members/{memberId}

| 분류별 회원 정보와 각 분류의 출처·마지막 확인일을 봅니다. 별도 보호 정보는 별도 동의와 권한이 있을 때만 보입니다. 화면 MA-SC-08(회원 관리) 회원 관리 (지자체 담당자) 호출 주체 지자체 담당자 근거 회원 등록 내용 |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Path** | memberId |
| **Query** | categories(선택): 필요한 분류만 |
| **Header** | Authorization: Bearer {관리자 토큰} |

**응답**

| **반환 데이터** |
| --- |
| profile_version |
| categories{분류: {fields{항목: {value, value_status}}, source, last_confirmed_at}} — 4.4 구조 |
| consents[{purpose, agreed_at, withdrawn_at, source, last_confirmed_at}] |
| pin_status{locked, pin_failed_total, account_locked_at} |
| hidden_categories[{category, reason}] |

**오류 응답**

| **error_code** | **HTTP** | **상황** |
| --- | --- | --- |
| **RESOURCE_NOT_FOUND** | 404 | 없는 회원 |

이 밖에 관리자 API 공통 오류, INTERNAL_ERROR (2.4 참고)

### API-MBR-04 회원 정보 갱신 신규

**PATCH** /api/admin/members/{memberId}

| 지자체 변경사항이나 주민 수정 요청 확인 결과를 반영합니다. 분류마다 출처와 확인일을 함께 남기고 새 버전과 변경 이력을 만듭니다. 갱신 내용은 다음 키오스크 세션부터 맞춤 안내에 반영됩니다. 화면 MA-SC-08(회원 관리) 회원 관리 (지자체 담당자) 호출 주체 지자체 담당자 근거 팀결정 2.1(상시 수정), 회원 등록 내용 |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Path** | memberId |
| **Body** | expected_profile_version changes[{category, field, value, value_status}] source: 기관 자료 │ 주민 진술 │ 담당자 확인 confirmed_at info_change_request_id(선택): 처리 중인 수정 요청과 연결 |
| **Header** | Authorization: Bearer {관리자 토큰} |

**응답**

| **반환 데이터** |
| --- |
| profile_version |
| changed_fields[] |
| linked_request_status{code,label}(연결했을 때) |

**오류 응답**

| **error_code** | **HTTP** | **상황** |
| --- | --- | --- |
| **VALIDATION_FAILED** | 400 | value와 value_status가 맞지 않음 (예: KNOWN인데 값 없음, UNKNOWN인데 0 입력) |
| **VERSION_CONFLICT** | 409 | 동시 수정 |
| **PROTECTED_FIELD_DENIED** | 403 | 별도 보호 정보 권한·동의 없음 |

이 밖에 관리자 API 공통 오류, INTERNAL_ERROR (2.4 참고)

### API-MBR-05 비밀번호 초기화·잠금 해제 신규

**POST** /api/admin/members/{memberId}/pin-resets

| 5회 실패로 잠긴 회원을 풀거나 비밀번호를 새로 정합니다. 새 비밀번호는 주민이 담당자 앞 키패드로 직접 입력합니다. 화면 MA-SC-08(회원 관리) 회원 관리 (지자체 담당자) 호출 주체 지자체 담당자 근거 팀결정 1.2(★ 잠금 해제 추천안) |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Path** | memberId |
| **Body** | action: unlock │ reset new_pin(reset일 때) reason |
| **Header** | Authorization: Bearer {관리자 토큰} |

**응답**

| **반환 데이터** |
| --- |
| locked: false, failed_count: 0 |
| reset_at |

**오류 응답**

| **error_code** | **HTTP** | **상황** |
| --- | --- | --- |
| **PIN_NOT_ALLOWED** | 422 | 허용되지 않는 번호 |
| **VALIDATION_FAILED** | 400 | reset인데 new_pin 없음 |

이 밖에 관리자 API 공통 오류, INTERNAL_ERROR (2.4 참고)

### API-MBR-06 회원 정보 변경 이력 신규

**GET** /api/admin/members/{memberId}/history

| 누가 언제 어떤 항목을 조회·갱신했는지 확인합니다. 변경 전·후 값 중 자격 정보는 가려서 보여줍니다. 화면 MA-SC-08(회원 관리) 회원 관리 (지자체 담당자) 호출 주체 지자체 담당자 근거 팀결정 3.1 |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Path** | memberId |
| **Query** | event_type(선택): view │ update │ pin_reset limit(기본 20), cursor |
| **Header** | Authorization: Bearer {관리자 토큰} |

**응답**

| **반환 데이터** |
| --- |
| events[{at, actor, event_type, category, field, before_masked, after_masked, source}] |
| next_cursor |

**오류 응답**

이 API만의 오류는 없습니다.

이 밖에 관리자 API 공통 오류, INTERNAL_ERROR (2.4 참고)

### API-MBR-07 정보 수정 요청 접수 신규

**POST** /api/me/info-change-requests

| "내 정보가 바뀐 것 같다", "이 제도를 신청하고 싶은데 등록 정보로는 안 된다"는 요청을 지자체 담당자에게 넘깁니다. 주민 화면에서 정보를 직접 고치지 않습니다. 화면 MA-SC-02 대화·공지 (키오스크) 호출 주체 주민(verified), 이장님(대신 접수) 근거 팀결정 2.1(개인정보 수정) |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Body** | topic: household │ income │ support │ housing │ farming │ protected │ other summary_text: AI 요약을 주민이 확인한 문장 related_program_id(선택): 신청하고 싶은 사업 confirmed: true |
| **Header** | Authorization: Bearer {세션 토큰} — 서버 세션의 본인 확인 상태가 verified여야 함 대신 접수일 때: Authorization: Bearer {관리자 토큰} + member_id |

**응답**

| **반환 데이터** |
| --- |
| info_change_request_id, status{code: RECEIVED, label: 접수됨} |
| sentences[] — "담당자가 확인하고 연락드려요." |

**오류 응답**

| **error_code** | **HTTP** | **상황** |
| --- | --- | --- |
| **CONFIRMATION_REQUIRED** | 400 | 재확인 없음 |
| **DUPLICATE_REQUEST** | 409 | 같은 주제의 요청이 처리 대기 중 (details.existing_id) |

이 밖에 SESSION_INVALID, IDENTITY_NOT_VERIFIED, INTERNAL_ERROR (2.4 참고)

| 요약 문장에 소득 금액 같은 구체 값이 들어가도 키오스크 응답·화면에는 다시 보여주지 않습니다. |
| --- |

### API-MBR-08 정보 수정 요청 목록 신규

**GET** /api/admin/info-change-requests

| 담당 지역의 수정 요청과 처리·연락 상태를 확인합니다. 화면 MA-SC-08(회원 관리) 회원 관리 (지자체 담당자) 호출 주체 지자체 담당자 근거 팀결정 2.1 |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Query** | status(선택) village_id(선택) updated_since(선택) limit(기본 20), cursor |
| **Header** | Authorization: Bearer {관리자 토큰} |

**응답**

| **반환 데이터** |
| --- |
| items[{info_change_request_id, member_id, display_name, village_name, topic, summary_text, related_program, status{code,label}, requested_at, contacted_at}] |
| next_cursor |

**오류 응답**

이 API만의 오류는 없습니다.

이 밖에 관리자 API 공통 오류, INTERNAL_ERROR (2.4 참고)

### API-MBR-09 정보 수정 요청 처리 신규

**POST** /api/admin/info-change-requests/{requestId}/processing

| 확인 시작, 처리 결과, 주민 연락 여부를 기록합니다. 정보를 실제로 바꾸는 것은 API-MBR-04이고, 여기서는 요청의 결과만 남깁니다. 화면 MA-SC-08(회원 관리) 회원 관리 (지자체 담당자) 호출 주체 지자체 담당자 근거 팀결정 2.1 |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Path** | requestId |
| **Body** | status: IN_REVIEW │ UPDATED │ NO_CHANGE contacted_at(선택), contact_result(선택) note |
| **Header** | Authorization: Bearer {관리자 토큰} |

**응답**

| **반환 데이터** |
| --- |
| status{code,label}, processed_at, contacted_at |

**오류 응답**

| **error_code** | **HTTP** | **상황** |
| --- | --- | --- |
| **ALREADY_PROCESSED** | 409 | 이미 UPDATED·NO_CHANGE |
| **VALIDATION_FAILED** | 400 | UPDATED인데 연결된 회원 정보 갱신 기록 없음 |

이 밖에 관리자 API 공통 오류, INTERNAL_ERROR (2.4 참고)

### API-MBR-10 내 정보 확인 변경

**GET** /api/me/profile

| 주민이 키오스크에서 이름·마을·등록 상태·관심 분야와 마지막 확인일을 봅니다. 자격 정보 값은 보여주지 않습니다. 화면 MA-SC-02 대화·공지 (키오스크) 호출 주체 주민(verified) 근거 MA-FR-047, 팀결정 3.1 |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Header** | Authorization: Bearer {세션 토큰} — 서버 세션의 본인 확인 상태가 verified여야 함 |

**응답**

| **반환 데이터** |
| --- |
| display_name, village_name, registration_status{code,label} |
| interests[] |
| last_confirmed_at |
| sentences[] — "바뀐 게 있으면 말씀해 주세요." |

**오류 응답**

이 API만의 오류는 없습니다.

이 밖에 SESSION_INVALID, IDENTITY_NOT_VERIFIED, INTERNAL_ERROR (2.4 참고)

| **v1 대비** PRF-02·03·04(주민 직접 등록·입력·정정)는 삭제했습니다. 등록·정정은 지자체 담당자가 API-MBR-01·04로 합니다. |
| --- |

### API-MBR-11 현장 회원 등록 신청 신규

**POST /api/members/self-registrations**

| 어르신이 키오스크 앞에 서서 스스로 회원 신청을 합니다. 얼굴을 등록하고 생년월일과 이름만 말하거나 눌러서 넣으면 신청이 접수되고, 나머지 회원 정보는 지자체 담당자가 채웁니다. ★ 얼굴은 사진 원본을 저장하지 않고 특징값(임베딩)만 저장합니다. 얼굴·음성은 민감정보이므로 얼굴을 등록할 때는 시작하기 전에 생체정보 동의를 먼저 받고, 동의가 없으면 신청을 만들지 않습니다. G3(10월 1일 시연)는 얼굴 인식을 쓰지 않으므로 얼굴 특징값 없이 이름·생년월일만으로 신청할 수 있습니다(얼굴 등록은 G4 이후 · v15.3). 화면 MA-SC-01 시작·본인 확인 (키오스크 · 회원 신청) 호출 주체 키오스크(공개) 근거 v4 개정 ① |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Body** | name : 이름 birth_date : 생년월일 face_embedding(선택) : 얼굴 특징값 (사진 원본은 보내지 않습니다 · G3는 보내지 않음, G4 이후 얼굴 등록 때 보냄) consents[{purpose, agreed, source}] — biometric(얼굴 특징값)은 face_embedding을 보낼 때만 필수(agreed=true), sms(문자 수신) 선택 contact{phone}(선택) : 본인이 말할 수 있으면 |
| **Header** | Authorization: Bearer {세션 토큰} X-Kiosk-Key: {단말 키} — 이 키로 어느 마을 신청인지(village_id)를 정합니다 Idempotency-Key: {중복방지키} |

**응답**

| **반환 데이터** |
| --- |
| registration_id |
| status{code: PENDING, label: 접수됨} |
| village_name — 단말 키로 정해진 마을 |
| sentences[] — "신청이 접수됐어요. 면사무소에서 확인하고 등록해 드려요." |

**오류 응답**

| **error_code** | **HTTP** | **상황** |
| --- | --- | --- |
| **VALIDATION_FAILED** | 400 | 이름·생년월일 중 빠진 것이 있음 (얼굴 특징값은 선택 · v15.3) |
| **CONSENT_REQUIRED** | 403 | 얼굴 특징값을 보냈는데 생체정보(biometric) 동의가 없거나 agreed=false — 신청을 만들지 않음 |
| **DEVICE_UNAUTHORIZED** | 401 | 단말 키가 없거나 폐기됨 — 마을을 정할 수 없음 |
| **DUPLICATE_REQUEST** | 409 | 같은 마을·이름·생년월일로 처리 대기 중인 신청 또는 이미 등록된 회원이 있음(details.existing_id) |
| **FACE_QUALITY_LOW** | 422 | 얼굴이 잘 잡히지 않음 — 다시 서 달라고 안내 |

이 밖에 SESSION_INVALID, INTERNAL_ERROR (2.4 참고)

### API-MBR-12 현장 등록 신청 목록·처리 신규

**GET · POST /api/admin/member-registrations**

| 지자체 담당자가 키오스크에서 들어온 신청을 확인하고, 회원 정보를 채워 등록을 마칩니다. 신청을 고른 뒤 API-MBR-01에 registration_id를 함께 보내면 그 신청이 등록으로 바뀝니다. 화면 MA-SC-08(회원 관리) 회원 관리 (지자체 담당자) 호출 주체 지자체 담당자 근거 v4 개정 ① |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Query (GET)** | village_id(선택), status(선택, 3.9) limit(기본 20), cursor |
| **Body (POST)** | registration_id action: start_filling │ reject reject_reason(reject일 때) |
| **Header** | Authorization: Bearer {관리자 토큰} |

**응답**

| **반환 데이터** |
| --- |
| items[{registration_id, name, birth_date, village_name, status{code,label}, applied_at}] |
| next_cursor |
| POST 결과: registration_id, status{code,label} |

**오류 응답**

| **error_code** | **HTTP** | **상황** |
| --- | --- | --- |
| **SCOPE_DENIED** | 403 | 담당 지역 밖 마을의 신청 |
| **ALREADY_PROCESSED** | 409 | 이미 등록되었거나 반려된 신청 |
| **RESOURCE_NOT_FOUND** | 404 | 신청이 없음 |

이 밖에 관리자 API 공통 오류, INTERNAL_ERROR (2.4 참고)

### 5.4.1 지자체로 넘기는 요청(정보 수정·잠금 해제·번호 재설정)

### 5.4.2 본인 확인 오류 문장

| **상황** | **어르신 안내 문장** | **다음 동작** |
| --- | --- | --- |
| 확인 실패 | 확인이 안 돼요. / 다시 눌러 주세요. (남은 횟수 {remaining_attempts}번) | reprompt |
| 1분 잠금 | 잠시 뒤에 다시 해 주세요. / 1분 뒤에 열려요. (이 단말에서만 잠깁니다) | none |
| 30분 잠금 | 여러 번 맞지 않아 30분 동안 잠겼어요. | none |
| 계정 잠금 | 담당자에게 접수했어요. / 면사무소에서 연락드릴 거예요. | connect_operator |
| 저장 확인 중 | 저장됐는지 확인하고 있어요. / 잠시만 기다려 주세요. | retry |

개인 정보 수정과 계정 잠금 해제는 모두 「주민이 요청하고 지자체가 처리하는 일」입니다. 이미 있는 정보 수정 요청에 종류를 더해 한 목록에서 처리합니다.

| **종류** | **어떻게 접수되나** | **주민이 보는 것** | **지자체가 하는 일** |
| --- | --- | --- | --- |
| **정보 수정** | 주민이 키오스크에서 요청하고 요약 문장을 확인합니다 | 접수 번호와 「담당자가 확인해 연락드려요」 | 확인 후 회원 정보 수정 · API-MBR-04 |
| **계정 잠금 해제** | 10회 이상 틀려 계정이 잠기면 서버가 자동으로 요청을 만듭니다 | 「담당자에게 접수했어요 / 면사무소에서 연락드릴 거예요」 | 본인 확인 후 번호 재설정 · API-MBR-05 |
| **번호 재설정** | 주민이 번호를 잊었을 때 이장님·운영자가 대신 접수합니다 | 접수 번호 안내 | 같은 화면에서 처리 |
| **대신 접수** | 이장님이 주민을 대신해 넣습니다 | — | 누가 대신 넣었는지 기록에 남습니다 |

| **구분** | **내용** |
| --- | --- |
| **요청 저장** | info_change_request에 request_type(info_change · account_unlock · pin_reset)을 더합니다. 잠금으로 자동 생성된 건은 created_by = system으로 남깁니다 |
| **관리자 목록** | API-MBR-08에 request_type 필터를 더합니다. 지자체 화면(MA-SC-08(회원 관리))에서 한 목록으로 봅니다 |
| **처리** | API-MBR-09(처리 결과 기록)와 API-MBR-05(번호 재설정·잠금 해제)를 그대로 씁니다 |
| **주민 확인** | 다음에 로그인하면 「내 신청 현황」에서 처리 상태를 봅니다 · API-STS-01 |
| **자동 생성 규칙** | 같은 회원에게 처리되지 않은 잠금 해제 요청이 있으면 새로 만들지 않고 시각만 갱신합니다 |

## 5.5 INF · 맞춤 복지·마을정보

복지 사업의 대상 조건·신청 기간·제외 조건·출처를 구조화해 저장하고, 본인 확인된 주민의 회원 정보와 비교해 안내합니다. 최종 이용 가능 여부는 담당 기관 확인으로 연결합니다.

| **API ID** | **기능명** | **Method** | **호출 주체** | **화면 (누가 보는 화면인가)** |
| --- | --- | --- | --- | --- |
| **API-INF-01** | 맞춤 안내 조회 | **POST** | 주민(verified) | MA-SC-03 맞춤 안내 (키오스크 · G5) |
| **API-INF-02** | 공개 정보 질문 | **POST** | 키오스크(공개) | MA-SC-02 대화·공지 (키오스크) |
| **API-INF-03** | 사업 정보 등록 | **POST** | 지자체 담당자 | MA-SC-08(사업 정보) 사업 정보 관리 (지자체 담당자) |
| **API-INF-04** | 사업 정보 수정 | **PATCH** | 지자체 담당자 | MA-SC-08(사업 정보) 사업 정보 관리 (지자체 담당자) |
| **API-INF-05** | 사업 정보 목록 | **GET** | 지자체 담당자, 이장님(조회) | MA-SC-08(사업 정보) 사업 정보 관리 (지자체 담당자 · 이장님 조회) |
| **API-INF-06** | 검색 색인 갱신 | **POST** | 지자체 담당자 | MA-SC-08(사업 정보) 사업 정보 관리 (지자체 담당자) |
| **API-INF-07** | 복지 정보 목록·내용 (= MVP-17) | **GET** | 키오스크(공개) · verified면 관심 여부 포함 | MA-SC-02(복지 정보) 대화·공지 (키오스크) |
| **API-INF-08** | 복지 정보 관심 등록 | **POST** | 주민(verified) | MA-SC-02(복지 정보) 대화·공지 (키오스크) |
| **API-INF-09** | 복지 정보 관심 등록 취소 | **DELETE** | 주민(verified) | MA-SC-02(복지 정보) · MA-SC-02(내 신청 현황) (키오스크) |
| **API-INF-10** | 맞춤 안내 조건 값 읽기·채우기 | **GET · PUT** | 주민(verified) | MA-SC-02 대화·공지 (키오스크 · 내 정보) · MA-SC-03 맞춤 안내 (키오스크 · G5) |

**사업 조건 구조 (협의 D-1 규격)**

사업 원문에서 조건을 항목별로 분리해 저장합니다. 사업의 대상 조건·신청 기간·제외 조건·출처를 회원 정보와 함께 저장해야 정확한 맞춤 안내가 됩니다. 원문 조건 구조화는 데이터 파트가 맡습니다(협의 5절).

| **조건** | **필드** | **비교할 회원 항목** | **회원 값을 모를 때** |
| --- | --- | --- | --- |
| **연령** | age{min, max, basis: application_start │ as_of │ fixed_date, fixed_date} — "85세 이상"은 min = 85 | birth_date (기준일로 계산) | needs_check |
| **성별** | gender{allowed[]} | gender | needs_check |
| **지역** | region{sigungu_codes[], eupmyeon_codes[]} | 거주 정보 | needs_check |
| **거주 기간** | residence{min_months} | residence_start_date | needs_check |
| **가구** | household{type: lives_alone │ one_person_household │ max_members, value, definition_text} | 가구 정보 | needs_check |
| **소득** | income{income_type, unit, max_amount 또는 brackets[], basis_period} | 경제 정보 (종류·단위·기간이 같을 때만) | needs_check |
| **현재 지원** | support{required[], excluded[]} | 현재 받는 지원 | needs_check |
| **주거** | housing{tenure[], housing_type[]} | 주거 정보 | needs_check |
| **농업** | farming{is_farmer, farm_business_registered} | 농업·경제활동 | needs_check |
| **별도 보호** | protected{disability_registered, ltc_grades[]} | 별도 보호 정보 (동의 필요) | 동의 없으면 조건 비교 생략, needs_check |

예시: 가상의 "함평군 거주 · 75세 이상 · 1인 가구 · 소득 기준" 지원사업을 나이와 지역만 확인된 주민에게 안내하는 경우

| // 사업 조건 (API-INF-03 요청 일부) "conditions": {   "age": { "min": 75, "basis": "application_start" },   "region": { "sigungu_codes": ["46860"] },   "household": { "type": "one_person_household", "definition_text": "주민등록상 1인 가구" },   "income": { "income_type": "recognized_income", "unit": "household", "brackets": ["기준중위소득 50% 이하"] } } // 맞춤 안내 결과 (API-INF-01 응답 일부) { "match_level": "needs_check",   "reason_sentences": ["나이와 사는 곳이 맞아요."],   "matched_conditions": [{"condition":"age"}, {"condition":"region"}],   "unknown_conditions": [{"condition":"household", "ask_sentence":"주민등록에 혼자 올라 계세요?"},                         {"condition":"income", "ask_sentence":"소득 기준은 담당자가 확인해요."}],   "doc_ref": "prg_031@v2", "as_of": "2026-09-01" } |
| --- |

### API-INF-01 맞춤 안내 조회 신규

**POST** /api/me/welfare-matches

| 주민 회원 정보와 사업 조건을 비교해 관련 사업을 찾습니다. 조건을 모르는 항목은 추가 확인 사항으로 돌려주고, 나이는 각 사업의 기준일로 계산합니다. 화면 MA-SC-03 맞춤 안내 (키오스크 · G5) 호출 주체 주민(verified) 근거 제안서 4.4, 협의 M-6·M-8, 회원 등록 내용 |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Body** | question_text(선택): 발화 원문 topic(선택): health │ care │ income │ housing │ farming │ event limit(기본 4) |
| **Header** | Authorization: Bearer {세션 토큰} — 서버 세션의 본인 확인 상태가 verified여야 함 |

**응답**

| **반환 데이터** |
| --- |
| items[{program_id, title, match_level: likely │ needs_check, reason_sentences[], matched_conditions[{condition, member_field}], unknown_conditions[{condition, ask_sentence}], application_period, contact, doc_ref, as_of}] |
| excluded_count — 제외 조건에 걸린 사업 수(목록은 반환 안 함) |
| disclaimer_sentence — "신청 가능 여부는 담당 기관이 확인해요." |

**오류 응답**

| **error_code** | **HTTP** | **상황** |
| --- | --- | --- |
| **CONSENT_REQUIRED** | 403 | welfare_matching 동의 없음 (details.purpose) |

이 밖에 SESSION_INVALID, IDENTITY_NOT_VERIFIED, INTERNAL_ERROR (2.4 참고)

| **비교 규칙** 조건별로 일치 / 불일치 / 모름을 판정합니다. 불일치나 제외 조건이 하나라도 있으면 목록에서 뺍니다. 모름이 있으면 needs_check로 두고 unknown_conditions에 담습니다. 가구 조건은 "혼자 거주"와 사업이 정한 "1인 가구" 정의를 따로 비교합니다. 소득 조건은 사업이 요구하는 소득 종류·개인/가구 구분·기준 기간이 회원 값과 같을 때만 비교합니다. reason_sentences와 음성에는 소득 금액·장애 등급 같은 값을 넣지 않고 "나이와 사는 곳이 맞아요" 수준으로만 말합니다. 검색(색인)은 모델 파트, 조건 필터는 백엔드가 수행합니다(M-6). 이름은 검색 조건으로 쓰지 않습니다. 주민이 ask_sentence에 답하면 화면이 그 답을 API-INF-10(PUT)으로 저장하고 이 API를 다시 부릅니다(v15.5). |
| --- |

### API-INF-02 공개 정보 질문 신규

**POST** /api/info/questions

| 본인 확인 없이 버스·보건소·행정·행사·복지 사업 일반 정보를 묻습니다. 개인 조건 비교는 하지 않습니다. 화면 MA-SC-02 대화·공지 (키오스크) 호출 주체 키오스크(공개) 근거 제안서 4.4, 협의 M-8 |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Body** | question_text |
| **Header** | Authorization: Bearer {세션 토큰} |

**응답**

| **반환 데이터** |
| --- |
| result_type: answered │ no_answer │ clarify |
| answer_sentences[] |
| sources[{doc_ref, title, as_of}] |
| contact |
| personal_match_available — 본인 확인하면 맞춤 안내 가능 여부 |

**오류 응답**

| **error_code** | **HTTP** | **상황** |
| --- | --- | --- |
| **VALIDATION_FAILED** | 400 | question_text 없음 |

이 밖에 SESSION_INVALID, INTERNAL_ERROR (2.4 참고)

### API-INF-03 사업 정보 등록 신규

**POST** /api/admin/programs

| 복지·지원 사업의 원문과 구조화된 조건을 등록합니다. 원문은 관계형 DB에 두고, 검색 색인은 재색인(API-INF-06) 때 만듭니다. 화면 MA-SC-08(사업 정보) 사업 정보 관리 (지자체 담당자) 호출 주체 지자체 담당자 근거 협의 D-1, 회원 등록 내용 |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Body** | title, original_text, source{org, url_or_doc}, as_of target_region_codes[], target_village_ids application_start, application_end conditions{…} — 4.5 조건 구조 exclusions[{…}] — 제외 조건, 조건과 같은 구조 contact{org, phone, place} |
| **Header** | Authorization: Bearer {관리자 토큰} |

**응답**

| **반환 데이터** |
| --- |
| program_id, program_version = 1 |
| index_status: stale |
| field_errors[] |

**오류 응답**

| **error_code** | **HTTP** | **상황** |
| --- | --- | --- |
| **VALIDATION_FAILED** | 400 | 필수값 누락 |
| **PROGRAM_CONDITION_INVALID** | 422 | 조건 구조 오류 (예: min_age > max_age, 알 수 없는 조건 종류) |
| **SCOPE_DENIED** | 403 | 담당 지역 밖 |

이 밖에 관리자 API 공통 오류, INTERNAL_ERROR (2.4 참고)

### API-INF-04 사업 정보 수정 신규

**PATCH** /api/admin/programs/{programId}

| 사업 원문·조건·기간을 고치고 새 버전을 만듭니다. 색인 상태는 stale로 바뀝니다. 화면 MA-SC-08(사업 정보) 사업 정보 관리 (지자체 담당자) 호출 주체 지자체 담당자 근거 협의 D-1 |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Path** | programId |
| **Body** | expected_version changes{…} change_reason |
| **Header** | Authorization: Bearer {관리자 토큰} |

**응답**

| **반환 데이터** |
| --- |
| program_id, program_version, index_status: stale |

**오류 응답**

| **error_code** | **HTTP** | **상황** |
| --- | --- | --- |
| **VERSION_CONFLICT** | 409 | 버전 불일치 |
| **PROGRAM_CONDITION_INVALID** | 422 | 조건 구조 오류 |

이 밖에 관리자 API 공통 오류, INTERNAL_ERROR (2.4 참고)

### API-INF-05 사업 정보 목록 신규

**GET** /api/admin/programs

| 담당 지역 사업과 신청 기간, 기준일이 오래된 자료, 색인 상태를 확인합니다. 화면 MA-SC-08(사업 정보) 사업 정보 관리 (지자체 담당자 · 이장님 조회) 호출 주체 지자체 담당자, 이장님(조회) 근거 제안서 2.3(정보 갱신 관리) |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Query** | status(선택): active │ upcoming │ ended stale_only(선택): 기준일 경과·색인 필요만 limit(기본 20), cursor |
| **Header** | Authorization: Bearer {관리자 토큰} |

**응답**

| **반환 데이터** |
| --- |
| items[{program_id, title, program_version, application_start, application_end, as_of, index_status, updated_at}] |
| next_cursor |

**오류 응답**

이 API만의 오류는 없습니다.

이 밖에 관리자 API 공통 오류, INTERNAL_ERROR (2.4 참고)

### API-INF-06 검색 색인 갱신 신규

**POST** /api/admin/programs/reindex

| stale 상태인 사업·공지 원문으로 검색 색인을 다시 만듭니다. 관리자 화면의 실행 버튼 하나에 연결합니다. 자동 갱신은 고도화입니다. 화면 MA-SC-08(사업 정보) 사업 정보 관리 (지자체 담당자) 호출 주체 지자체 담당자 근거 협의 M-7(MVP 수동 재색인) |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Body** | program_ids — 없으면 stale 전체 |
| **Header** | Authorization: Bearer {관리자 토큰} |

**응답**

| **반환 데이터** |
| --- |
| job_id, target_count |
| status: queued │ running │ done │ failed |

**오류 응답**

| **error_code** | **HTTP** | **상황** |
| --- | --- | --- |
| **DUPLICATE_REQUEST** | 409 | 이미 실행 중인 색인 작업 있음 |

이 밖에 관리자 API 공통 오류, INTERNAL_ERROR (2.4 참고)

**사업 노출 범위 (API-INF-07·08·09 공통 규칙 · v15.4)**

세션의 마을(단말 키로 정한 village_id)을 기준으로, PROGRAM_TARGET_AREA에 아래 중 하나가 있는 사업만 「우리 마을 사업」으로 봅니다.

| **target_type** | **target_code가 맞는 조건** |
| --- | --- |
| village | 세션의 village_id |
| region | 세션 마을의 VILLAGE.sigungu_code 또는 VILLAGE.eupmyeon_code |

대상 지역이 한 줄도 없는 사업은 어느 마을에도 보여주지 않습니다(등록 누락 방지 — 7장). 우리 마을 사업이 아니면 목록에 넣지 않고, 상세·관심 등록 요청에는 RESOURCE_NOT_FOUND(404)를 줍니다. 사업이 있는지 없는지를 구분해 알려주지 않기 위해서입니다.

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

| **v15.3 대비** MVP-17 요약표에만 있던 명세를 본문 API로 올렸습니다(v15.4). application_closed · my_interest · include_closed와 사업 노출 범위 규칙을 추가했고, 목록 응답에 next_cursor를 명시했습니다. 엔드포인트는 그대로입니다. |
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

| **처리 규칙** ① 세션·본인 확인 → ② 사업 존재·우리 마을 대상 확인(아니면 404) → ③ welfare_interest(member_id, program_id) 행을 찾아 처리합니다. 행이 없으면 새로 만들고, 취소된 행(cancelled_at 있음)이면 cancelled_at을 비우고 interested_at을 지금으로 바꿔 되살립니다. 이미 등록된 행이면 바꾸지 않고 처음 interested_at을 그대로 돌려줍니다. 기본키(member_id + program_id)가 중복을 막으므로 연속 터치에도 한 줄만 남습니다. 실제로 행이 만들어지거나 되살아났을 때만 audit_log에 남깁니다. 신청 기간이 끝난 사업도 등록을 막지 않습니다(7장). 문구에 「신청」「접수」를 쓰지 않습니다. |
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

### API-INF-10 맞춤 안내 조건 값 읽기·채우기 신규

**GET · PUT /api/me/category-values**

| 맞춤 안내(API-INF-01)가 모르는 조건을 물었을 때(unknown_conditions의 ask_sentence) 주민이 답한 값을 한 항목씩 저장하고(PUT), 내 정보 화면에서 저장된 답을 다시 보여줍니다(GET). 지금 실제 비교 로직이 있는 항목은 가구(혼자 거주 여부)와 농업(농업 종사 여부) 두 가지입니다(PRD MA-FR-046). 주민이 넣은 값은 출처를 「주민 진술」로 남기고, 지자체 담당자가 API-MBR-04로 확인·정정합니다. 별도 보호 정보(장애·장기요양 등)는 키오스크에서 읽지도 쓰지도 않습니다. 화면 MA-SC-02 대화·공지 (키오스크 · 내 정보) · MA-SC-03 맞춤 안내 (키오스크 · G5) 호출 주체 주민(verified) 근거 MA-FR-046·047, 405(G5), MA-US-025, 팀 결정 2026-10-22, 프론트 요청 2026-10-28 |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Query (GET)** | 없음 |
| **Body (PUT)** | category_code: residency │ household │ income │ housing │ farming │ existing_support_exclusion — special_protection(별도 보호 정보)은 받지 않음(PROTECTED_FIELD_DENIED) field_code: 항목 코드 — 예: lives_alone(household) · is_farmer(farming) value(선택): value_status가 KNOWN일 때만 넣음 value_status(선택, 기본 KNOWN): KNOWN │ UNKNOWN │ NOT_ENTERED │ DECLINED │ NOT_APPLICABLE (3.7) |
| **Header** | Authorization: Bearer {세션 토큰} — 서버 세션의 본인 확인 상태가 verified여야 함 |

**응답**

| **반환 데이터** |
| --- |
| GET: items[{category_code, field_code, value, value_status, last_confirmed_at}] |
| GET: household/lives_alone · farming/is_farmer 두 줄은 저장된 값이 없어도 value_status = NOT_ENTERED로 항상 넣습니다 — 화면이 「아직 묻지 않음」(NOT_ENTERED)과 「모른다고 답함」(UNKNOWN)을 구분하기 위함 |
| GET: is_protected = true인 줄(장애·장기요양 등)은 넣지 않습니다 — 이 화면은 protected_info 동의 확인 없이 열립니다 |
| PUT 결과: category_code, field_code, value, value_status, source, last_confirmed_at — 저장한 한 줄 |

**오류 응답**

| **error_code** | **HTTP** | **상황** |
| --- | --- | --- |
| **VALIDATION_FAILED** | 400 | PUT: value_status = KNOWN인데 value 없음, KNOWN이 아닌데 value가 있음(예: UNKNOWN인데 0 입력), 정의되지 않은 category_code |
| **PROTECTED_FIELD_DENIED** | 403 | PUT: category_code = special_protection이거나 is_protected = true인 항목 — 별도 보호 정보는 지자체 담당자가 API-MBR-04로만 넣습니다 |

이 밖에 SESSION_INVALID, IDENTITY_NOT_VERIFIED, INTERNAL_ERROR (2.4 참고)

| **처리 규칙** PUT은 세션의 member_id + category_code + field_code 한 줄을 만들거나 고칩니다. 같은 값을 다시 보내도 결과가 같습니다. source = 주민 진술, last_confirmed_at = 저장 시각은 서버가 채우고 요청으로 받지 않습니다. 모름을 0이나 「아니오」로 바꿔 저장하지 않습니다(3.7 · MA-FR-046). 저장한 값은 다음 맞춤 안내(API-INF-01) 호출부터 비교에 씁니다. 저장하면 audit_log에 남깁니다(9.3) — [백엔드 수정] 261102 PM 결정(변경 이력): audit_log.detail에 "이전 값 → 새 값"도 같이 남깁니다. GET은 is_protected 줄만 빼므로 소득(income) 값이 저장돼 있으면 키오스크로 그대로 돌아갑니다 — [백엔드 수정] 261102 PM 결정: 그대로 두기로 함(7장 확인 완료). [백엔드 수정] 261102 PM 결정: welfare_matching 동의 확인을 켜기로 했으나 동의 화면이 아직 없어 구현 대기 중입니다. |
| --- |

| **v15.3 대비** PUT은 2026-10-22 팀 결정으로 구현되어 번호 없이 쓰던 경로를 소급 등록했고, GET은 2026-10-28 프론트 요청으로 새로 만들었습니다(코드 app/api/welfare.py — save_category_value · list_category_values). v2에서 주민 직접 입력(PRF-03)을 없앤 원칙의 예외로, 맞춤 안내의 부족 조건에 답하는 경우에만 엽니다. 번호는 INF-07~09(v15.4) 다음입니다. 새 오류 코드는 없습니다(기존 PROTECTED_FIELD_DENIED 사용). |
| --- |

## 5.6 NTC · 공지

주민은 공지를 보고, 듣고, 묻습니다. 공지 출처는 두 가지입니다 — 지자체 담당자가 직접 올린 공지와 크롤링으로 모은 공지(수집은 부록 C, 10월 1일 이후). 지자체 담당자(기관 공지 담당 겸함)가 작성 → 검토 → 게시 → 수정·중단을 하고, 이장님은 담당 마을 공지를 검토(API-NTC-08)만 합니다. 크롤링 수집본도 검토·게시를 거쳐야 주민에게 보입니다.

| **API ID** | **기능명** | **Method** | **호출 주체** | **화면 (누가 보는 화면인가)** |
| --- | --- | --- | --- | --- |
| **API-NTC-01** | 유효 공지 목록 | **GET** | 키오스크(공개) | MA-SC-02 대화·공지 (키오스크 · 공지 목록) |
| **API-NTC-02** | 공지 상세 | **GET** | 키오스크(공개) | MA-SC-02 대화·공지 (키오스크 · 공지 상세) |
| **API-NTC-03** | 공지 재생 이벤트 기록 | **POST** | 키오스크(공개) | MA-SC-02 대화·공지 (키오스크 · 공지 읽어 주는 중) |
| **API-NTC-04** | 공지 질문 | **POST** | 키오스크(공개) | MA-SC-02 대화·공지 (키오스크 · 공지 상세) |
| **API-NTC-05** | 역할별 공지 목록 | **GET** | 지자체 담당자 | MA-SC-08 공지 관리 (지자체 담당자) |
| **API-NTC-06** | 공지 초안 등록 | **POST** | 지자체 담당자 | MA-SC-08 공지 관리 (지자체 담당자) |
| **API-NTC-07** | 공지 수정(새 버전) | **PATCH** | 지자체 담당자 | MA-SC-08 공지 관리 (지자체 담당자) |
| **API-NTC-08** | 공지 검토 | **POST** | 지자체 담당자·이장님 (검토 권한, 이장님은 담당 마을만) | MA-SC-08 공지 관리 (지자체 담당자) |
| **API-NTC-09** | 공지 게시 | **POST** | 지자체 담당자 (게시 권한) | MA-SC-08 공지 관리 (지자체 담당자) |
| **API-NTC-10** | 공지 게시 중단 | **POST** | 지자체 담당자 (변경 권한) | MA-SC-08 공지 관리 (지자체 담당자) |
| **API-NTC-11** | 공지 이력 조회 | **GET** | 지자체 담당자 | MA-SC-08 공지 관리 (지자체 담당자) |

### API-NTC-01 유효 공지 목록 변경

**GET** /api/notices

| 이 마을에서 지금 볼 수 있는 공지를 최신순으로 보여줍니다. 기본 4개씩이고, 종류(버스 시간·복지 혜택·공지사항·지역별 소식)로 골라 볼 수 있습니다(3.8). 화면 MA-SC-02 대화·공지 (키오스크 · 공지 목록) 호출 주체 키오스크(공개) 근거 MA-FR-411, 416, 협의 F-7, v3 개정 ④ |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Query** | category(선택): BUS │ WELFARE │ NOTICE │ LOCAL — 종류로 걸러 보기 (3.8) date(선택): 원문에 명시된 일정 기준 limit(기본 4), cursor |
| **Header** | Authorization: Bearer {세션 토큰} |

**응답**

| **반환 데이터** |
| --- |
| items[{notice_id, version_no, category{code, label}, title, publish_start, as_of}] |
| next_cursor, is_empty |

**오류 응답**

이 API만의 오류는 없습니다.

이 밖에 SESSION_INVALID, INTERNAL_ERROR (2.4 참고)

### API-NTC-02 공지 상세

**GET** /api/notices/{noticeId}

| 고른 공지의 원문·쉬운 설명과 행사일·장소·비용 같은 항목을 보여줍니다. 없는 항목은 "안내 없음"으로 표시합니다. 화면 MA-SC-02 대화·공지 (키오스크 · 공지 상세) 호출 주체 키오스크(공개) 근거 MA-FR-412, 416 |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Path** | noticeId |
| **Query** | version_no: 목록에서 고른 버전 |
| **Header** | Authorization: Bearer {세션 토큰} |

**응답**

| **반환 데이터** |
| --- |
| category{code, label} title, easy_description 또는 original_text(구분 표시), provider_org, as_of |
| fields{항목: 값 또는 not_stated} |
| version_no, latest_version_no, changed |

**오류 응답**

| **error_code** | **HTTP** | **상황** |
| --- | --- | --- |
| **VALIDATION_FAILED** | 400 | version_no 없음 |
| **NOTICE_UNAVAILABLE** | 410 | 게시 중단·만료 |

이 밖에 SESSION_INVALID, INTERNAL_ERROR (2.4 참고)

### API-NTC-03 공지 재생 이벤트 기록

**POST** /api/notices/{noticeId}/playback-events

| 공지를 소리로 읽어 주는 동안 무슨 일이 있었는지를 남깁니다. 「읽어 주기 시작했다 / 끝까지 다 읽었다 / 중간에 멈췄다 / 소리를 못 냈다」 네 가지와, 몇 번째 문장까지 읽었는지를 기록합니다. 왜 남기나 — ① 어르신이 공지를 끝까지 듣는지, 어디서 멈추는지를 보고 문장 길이와 읽는 속도를 고칠 수 있습니다. ② 읽어 주는 도중에 공지가 바뀌거나 내려가면 곧바로 멈춰야 하는데, 이 API가 그 신호(stop_required)를 함께 돌려줍니다. ③ 소리가 안 나온 경우를 따로 세어 장비·합성 문제를 찾습니다. 개인 정보는 남기지 않습니다 — 누가 들었는지가 아니라 「어느 공지의 몇 번째 문장에서 무슨 일이 있었나」만 기록합니다. 화면 MA-SC-02 대화·공지 (키오스크 · 공지 읽어 주는 중) 호출 주체 키오스크(공개) 근거 MA-FR-413, 416, v3 개정 ⑤ |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Path** | noticeId |
| **Body** | version_no event: start(읽기 시작) │ complete(끝까지 읽음) │ stop(중간에 멈춤) │ fail(소리를 못 냄) sentence_index: 몇 번째 문장까지 읽었는지 error_code(fail일 때) |
| **Header** | Authorization: Bearer {세션 토큰} |

**응답**

| **반환 데이터** |
| --- |
| recorded |
| latest_version, stop_required |

**오류 응답**

| **error_code** | **HTTP** | **상황** |
| --- | --- | --- |
| **VALIDATION_FAILED** | 400 | event·version_no 값 오류 |

이 밖에 SESSION_INVALID, INTERNAL_ERROR (2.4 참고)

### API-NTC-04 공지 질문 변경

**POST** /api/notices/{noticeId}/questions

| 고른 공지에 대한 질문에 공지 항목과 검토된 Q&A로만 답합니다. 답이 없으면 문의 방법을 안내합니다. 화면 MA-SC-02 대화·공지 (키오스크 · 공지 상세) 호출 주체 키오스크(공개) 근거 MA-FR-414, 415, 416, 협의 M-8 |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Path** | noticeId |
| **Body** | version_no(필수) · topic(선택: when · where · preparation · how_to_apply · eligibility) 또는 question_text — 둘 중 하나는 필수 |
| **Header** | Authorization: Bearer {세션 토큰} |

**응답**

| **반환 데이터** |
| --- |
| result_type: answered │ no_answer │ clarify │ changed — changed는 고른 버전이 최신이 아닐 때(최신 버전을 다시 고르게 함) |
| answer_sentences[] — 화면에 띄우고 그대로 읽어 줄 문장(TTS에 그대로 넘김) |
| evidence{doc_ref, field 또는 qna_id, version_no, as_of} — 답한 근거. no_answer면 null |
| contact_method — 답이 없거나 추가 확인이 필요할 때 안내할 문의처 |
| admin_connect_option(true/false) — 담당자 연결 안내를 띄울지. G3는 false |

**오류 응답**

| **error_code** | **HTTP** | **상황** |
| --- | --- | --- |
| **NOTICE_NOT_SELECTED** | 400 | 공지 버전 미선택 |
| **VALIDATION_FAILED** | 400 | topic·question_text 모두 없음 |
| **RESOURCE_NOT_FOUND** | 404 | 없는 공지·버전 |
| **NOTICE_UNAVAILABLE** | 410 | 게시 중단·기간 만료 공지 |

이 밖에 SESSION_INVALID, INTERNAL_ERROR (2.4 참고)

### API-NTC-05 역할별 공지 목록

**GET** /api/admin/notices

| 자기 권한 안의 공지와 상태를 확인합니다. 화면 MA-SC-08 공지 관리 (지자체 담당자) 호출 주체 지자체 담당자 근거 MA-FR-502 |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Query** | village_id(선택) status(선택) limit(기본 20), cursor |
| **Header** | Authorization: Bearer {관리자 토큰} |

**응답**

| **반환 데이터** |
| --- |
| items[{notice_id, title, status{code,label}, version_no, review_status, provider_org, author, reviewer, publisher}] |

**오류 응답**

이 API만의 오류는 없습니다.

이 밖에 관리자 API 공통 오류, INTERNAL_ERROR (2.4 참고)

### API-NTC-06 공지 초안 등록

**POST** /api/admin/notices

| 원문·출처·기간·대상 마을로 공지 초안을 만듭니다. 빠진 값이 있어도 초안은 저장되지만 게시는 막힙니다. 화면 MA-SC-08 공지 관리 (지자체 담당자) 호출 주체 지자체 담당자 근거 MA-FR-401, 407, 416 |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Body** | category: BUS │ WELFARE │ NOTICE │ LOCAL (필수 · 3.8) title, original_text, info_type, source, provider_org, as_of publish_start, publish_end, target_village_ids event_date, event_place, application_deadline(구분 입력) 원문에 있을 때: target_conditions, how_to_apply, preparation, cost, contact, operating_hours entry_mode: direct │ proxy, proxy_evidence(대행일 때) |
| **File** | document(선택): 원문 문서 |
| **Header** | Authorization: Bearer {관리자 토큰} Content-Type: multipart/form-data(문서 첨부 시) |

**응답**

| **반환 데이터** |
| --- |
| notice_id, version_no = 1, status = DRAFT |
| field_errors[], extraction_failed, publishable = false |
| index_status: stale |

**오류 응답**

| **error_code** | **HTTP** | **상황** |
| --- | --- | --- |
| **SCOPE_DENIED** | 403 | 타 기관 공지·미허용 마을 |

이 밖에 관리자 API 공통 오류, INTERNAL_ERROR (2.4 참고)

### API-NTC-07 공지 수정(새 버전)

**PATCH** /api/admin/notices/{noticeId}

| 공지를 고치면 원문·설명·Q&A가 새 버전으로 묶이고, 이전 검토는 무효가 됩니다. 색인은 API-INF-06으로 다시 만듭니다. 화면 MA-SC-08 공지 관리 (지자체 담당자) 호출 주체 지자체 담당자 근거 MA-FR-410, 407 |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Path** | noticeId |
| **Body** | expected_version changes{수정할 필드} easy_description, qna[] change_reason |
| **Header** | Authorization: Bearer {관리자 토큰} |

**응답**

| **반환 데이터** |
| --- |
| notice_id, new_version, status |
| review_invalidated = true, field_errors, index_status: stale |

**오류 응답**

| **error_code** | **HTTP** | **상황** |
| --- | --- | --- |
| **VERSION_CONFLICT** | 409 | expected_version 불일치 |

이 밖에 관리자 API 공통 오류, INTERNAL_ERROR (2.4 참고)

### API-NTC-08 공지 검토

**POST** /api/admin/notices/{noticeId}/reviews

| 필수값과 쉬운 설명이 원문과 맞는지 확인하고 검토 결과를 남깁니다. 화면 MA-SC-08 공지 관리 (지자체 담당자) 호출 주체 지자체 담당자·이장님 (검토 권한, 이장님은 담당 마을만) 근거 MA-FR-408 |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Path** | noticeId |
| **Body** | version_no result: approved │ needs_fix confirmed_ai_drafts: 검토한 AI 초안 목록 comment |
| **Header** | Authorization: Bearer {관리자 토큰} |

**응답**

| **반환 데이터** |
| --- |
| notice_event_id(검토 기록), version_no, review_status |
| field_errors, publishable |

**오류 응답**

| **error_code** | **HTTP** | **상황** |
| --- | --- | --- |
| **VERSION_CONFLICT** | 409 | 옛 버전 검토 |
| **REVIEW_CHECK_FAILED** | 422 | 필수값·기간·출처·원문 일치 검사 실패, 미확인 AI 초안 |

이 밖에 관리자 API 공통 오류, INTERNAL_ERROR (2.4 참고)

### API-NTC-09 공지 게시

**POST** /api/admin/notices/{noticeId}/publications

| 검토를 통과한 같은 버전을 허용된 마을에 게시합니다. 노출 시작·종료는 서버 시각으로 정합니다. 화면 MA-SC-08 공지 관리 (지자체 담당자) 호출 주체 지자체 담당자 (게시 권한) 근거 MA-FR-409 |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Path** | noticeId |
| **Body** | expected_version target_village_ids |
| **Header** | Authorization: Bearer {관리자 토큰} |

**응답**

| **반환 데이터** |
| --- |
| status = PUBLISHED, published_version_no |
| visibility: scheduled │ visible |

**오류 응답**

| **error_code** | **HTTP** | **상황** |
| --- | --- | --- |
| **NOTICE_NOT_PUBLISHABLE** | 409 | 미검토·옛 버전·게시 기간 미입력 |
| **SCOPE_DENIED** | 403 | 허용되지 않은 게시 마을 |

이 밖에 관리자 API 공통 오류, INTERNAL_ERROR (2.4 참고)

### API-NTC-10 공지 게시 중단

**POST** /api/admin/notices/{noticeId}/withdrawals

| 게시를 즉시 중단하고 사유를 남깁니다. 화면 MA-SC-08 공지 관리 (지자체 담당자) 호출 주체 지자체 담당자 (변경 권한) 근거 MA-FR-410 |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Path** | noticeId |
| **Body** | expected_version reason |
| **Header** | Authorization: Bearer {관리자 토큰} |

**응답**

| **반환 데이터** |
| --- |
| status = WITHDRAWN, withdrawn_at |

**오류 응답**

| **error_code** | **HTTP** | **상황** |
| --- | --- | --- |
| **VERSION_CONFLICT** | 409 | 버전 불일치 |

이 밖에 관리자 API 공통 오류, INTERNAL_ERROR (2.4 참고)

### API-NTC-11 공지 이력 조회

**GET** /api/admin/notices/{noticeId}/events

| 공지가 언제 열리고, 읽히고, 실패했는지를 버전별로 확인합니다. 화면 MA-SC-08 공지 관리 (지자체 담당자) 호출 주체 지자체 담당자 근거 MA-FR-416 |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Path** | noticeId |
| **Query** | version_no(선택), event_type(선택) from, to(선택), limit(기본 20), cursor |
| **Header** | Authorization: Bearer {관리자 토큰} |

**응답**

| **반환 데이터** |
| --- |
| events[{notice_event_id, event_type, version_no, occurred_at, result, error_code, evidence_field, session_key, admin_role_key, reason}] |

**오류 응답**

이 API만의 오류는 없습니다.

이 밖에 관리자 API 공통 오류, INTERNAL_ERROR (2.4 참고)

## 5.7 STS · 서비스 진행 상태

본인의 품앗이(지원·내가 올린 모집)·공동구매·복지 관심·정보 수정 요청·후기·건의 진행 상태를 한곳에서 조회합니다. 조회 전용입니다 — 상세 보기·취소 같은 개별 동작은 각 도메인 API를 그대로 씁니다.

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

| **v15.3 대비** service_type에 welfare 추가, market의 단위를 품목 줄에서 요청(market_request) 한 건으로 바꾸고 요약 상태(3.12)·item_status_counts 추가. 응답에 counts[] · next_cursor · related_id · reference_date · occurred_at · service_label 추가, 요청에 cursor 추가. 조회 범위·정렬 규칙과 OWNER_MISMATCH 외 VALIDATION_FAILED 명시(v15.4). 기존 필드(result · items[].service_type · target_id · summary · status · updated_at · sentences)는 이름과 뜻이 그대로라 기존 호출은 깨지지 않습니다. 원안의 API-MBR-13(GET /api/me/applications)은 이 변경으로 대신하고 만들지 않습니다. |
| --- |

## 5.8 HLP · 품앗이

모집 → 찾아서 지원 → 작업일 하루 전 마감 → 마감일 결과 문자 → 요청자 결과 보고 순서입니다. 요청자는 신청날짜·시간(오전·오후·종일)·장소·작업 내용·모집 인원·필요 장비·기타 내용을 넣어 모집을 올리고, 지원자는 날짜·요청자 이름·일의 유형으로 찾아 고릅니다. 지원하면 바로 인원에 반영되고, 마감 시각에 인원이 찼는지 모자라는지가 정해집니다. 모집 내용 수정·취소는 요청자가, 지원·지원 취소는 지원자가 합니다. 이장님은 현황을 보고 이용 후기·건의를 받아 마을 사람들과 조정할 뿐, 일정·지원자에는 관여하지 않습니다.

| **API ID** | **기능명** | **Method** | **호출 주체** | **화면 (누가 보는 화면인가)** |
| --- | --- | --- | --- | --- |
| **API-HLP-01** | 모집 초안 작성 | **PUT** | 주민(verified) | MA-SC-06 품앗이 모집하기 (키오스크 · 요청자) |
| **API-HLP-02** | 모집 확정 | **POST** | 주민(verified) | MA-SC-06 품앗이 모집하기 (키오스크 · 요청자) |
| **API-HLP-03** | 품앗이 목록 | **GET** | 키오스크(공개), 주민(verified) | MA-SC-07 품앗이 보기·지원 (키오스크 · 지원자) |
| **API-HLP-04** | 내 품앗이 기록 | **GET** | 주민(verified) | MA-SC-07 품앗이 보기·지원 (키오스크 · 내 품앗이 기록) |
| **API-HLP-05** | 품앗이 지원 | **POST** | 주민(verified) | MA-SC-07 품앗이 보기·지원 (키오스크 · 지원자) |
| **API-HLP-06** | 내 품앗이 상세 | **GET** | 주민(verified, 모집자 또는 지원자) | MA-SC-06 / MA-SC-07 내 품앗이 상세 (키오스크 · 요청자·지원자 공용) |
| **API-HLP-07** | 지원 취소 | **POST** | 주민(verified, 지원자) | MA-SC-07 품앗이 보기·지원 (키오스크 · 지원자) |
| **API-HLP-08** | 모집 취소 | **POST** | 주민(verified, 모집자) | MA-SC-06 품앗이 모집하기 (키오스크 · 요청자) |
| **API-HLP-09** | 이용 후기·건의 남기기 | **POST** | 주민(verified), 이장님(대신 입력) | MA-SC-02 대화·공지 (키오스크 · 이용 후기·건의) |
| **API-HLP-10** | 품앗이 전체 일정 | **GET** | 이장님 | MA-SC-10 품앗이 현황 보기 (이장님) |
| **API-HLP-11** | 모집 내용 수정 | **POST** | 주민(verified, 요청자) | MA-SC-06 품앗이 모집하기 (키오스크 · 요청자) |
| **API-HLP-12** | 품앗이 결과 보고 | **POST** | 주민(verified, 요청자) | MA-SC-06 품앗이 모집하기 (키오스크 · 요청자) |
| **API-HLP-13** | 이용 후기·건의 목록 | **GET** | 이장님, 지자체 담당자(넘긴 건) | MA-SC-10(후기·건의) 이용 후기·건의 (이장님 · 작성 대행자) |
| **API-HLP-14** | 후기·건의 처리 | **POST** | 이장님 (agency_note만 지자체 담당자) | MA-SC-10(후기·건의) 이용 후기·건의 (이장님) |
| **API-HLP-15** | 모집 현황 보기 | **GET** | 키오스크(공개), 주민(verified) | MA-SC-06 / MA-SC-07 (키오스크 · 요청자·지원자 공용) |

**품앗이 흐름과 자동 처리**

| **단계** | **API** | **처리** |
| --- | --- | --- |
| **① 모집** | API-HLP-01 → API-HLP-02 | 신청날짜 · 시간(오전·오후·종일) · 장소 · 작업 내용 · 모집 인원 · 필요 장비 · 기타를 대화로 받고 확정 → RECRUITING. 확정하면 마을 공지로 올라갑니다 |
| **② 찾기** | API-HLP-03, API-HLP-04 | 날짜 · 요청자 이름 · 일의 유형으로 찾아 목록을 보여주고 고르게 합니다. 나를 도와준 사람의 모집을 먼저 보여줍니다 |
| **③ 지원** | API-HLP-05 | 대화로 확인 → 즉시 반영. 같은 날 같은 시간대에 이미 지원했으면 막고, 두 건을 보여주고 고르게 합니다 |
| **④ 현황** | API-HLP-15 | 모집 인원이 얼마나 찼는지를 계속 갱신해 보여줍니다 (문자를 보내지 않는 대신 화면으로 봅니다) |
| **⑤ 마감** | 서버 자동 | apply_deadline_at 도달 → CLOSED. 이때 딱 한 번 요청자와 지원자 전원에게 문자 — 인원이 찼는지 모자란지와 일시·장소 |
| **⑥ 수정** | API-HLP-11 | 요청자가 날짜·시간·장소·인원·작업 내용을 바꿉니다. 바뀐 내용은 지원한 사람에게 문자로 보냅니다 |
| **⑦ 결과 보고** | API-HLP-12 | 작업일이 지난 뒤 요청자가 참석·불참을 기록해 마칩니다 |
| **⑧ 후기·건의** | API-HLP-09 → API-HLP-13·14 | 이용한 뒤 남긴 후기·건의를 모아 이장님 화면으로 보냅니다. 이장님이 내용을 보고 마을 사람들과 조정하며 1년 후 삭제합니다 |

| **마감 시각 계산apply_deadline_at = (work_date − 1일) + help.apply_deadline_time — 설정값 기본 18:00 (7장 #7). 작업일이 내일 이후여야 모집할 수 있습니다.문자는 마감 때 한 번지원이 들어올 때마다, 정원이 찰 때마다, 지원이 취소될 때마다 문자를 보내지 않습니다. 마감 시각에 확정된 결과를 한 번만 보냅니다. 그 사이의 변화는 키오스크 화면(API-HLP-06 · API-HLP-15)에서 봅니다. 다만 모집이 취소되거나 일시·장소·작업 내용이 바뀌면 지원자에게 곧바로 문자를 보냅니다.품앗이 기록 received·given은 ATTENDED 지원만 셉니다. to_give = max(received − given, 0).** |
| --- |

### API-HLP-01 모집 초안 작성 변경

**PUT** /api/sessions/{sessionId}/drafts/help-request

| 대화로 받은 모집 내용을 검사하고 초안에 담습니다. 같은 draft_id로 여러 번 불러 빈 항목을 채웁니다. 화면 MA-SC-06 품앗이 모집하기 (키오스크 · 요청자) 호출 주체 주민(verified) 근거 품앗이 구체 내용(모집자 입력), 협의 M-2·M-5 |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Path** | sessionId |
| **Body** | draft_id(선택): 이어서 채울 때 slots{work_date_text 또는 work_date, time_slot_text 또는 time_slot(3.10 — 오전·오후·종일), place, task, task_type(선택), headcount, equipment(선택), other_notes(선택)} |
| **Header** | Authorization: Bearer {세션 토큰} — 서버 세션의 본인 확인 상태가 verified여야 함 |

**응답**

| **반환 데이터** |
| --- |
| 1.1 초안 공통 형식 (draft_id, complete, missing_fields, reprompt, confirm) |
| normalized{work_date, time_slot, place, place_detail, task, task_type, headcount, equipment, other_notes} |
| apply_deadline_at — 작업일 전날 마감 시각 |
| invalid_fields[{field, reason}] — 예: work_date가 오늘·지난 날짜, time_slot이 3종 밖 |

**오류 응답**

| **error_code** | **HTTP** | **상황** |
| --- | --- | --- |
| **RESOURCE_NOT_FOUND** | 404 | 만료되었거나 이 세션의 초안이 아님 |

이 밖에 SESSION_INVALID, IDENTITY_NOT_VERIFIED, INTERNAL_ERROR (2.4 참고)

| **필수 신청날짜(작업일) · 시간(오전·오후·종일 중 하나) · 공개 장소 · 작업 내용 · 모집 인원 / 선택 세부 위치(place_detail — 본인 확인한 지원자에게만 보여줍니다) · 필요 장비 · 기타 내용 · 일의 유형(task_type: FARM_WORK · HARVEST · CARRY · HOUSEWORK · ETC) / 시간은 시각을 받지 않고 오전 · 오후 · 종일 셋 중 하나로 받습니다(3.10). 모집 하나에는 시간대 하나만 둡니다. 같은 날 오전과 오후를 모두 모집하려면 모집을 두 건 올립니다. / 작업일은 내일 이후여야 합니다(하루 전 마감). 필요 장비가 없으면 "없음"으로 저장합니다. 모집인원은 1 이상 정수입니다.** |
| --- |

### API-HLP-02 모집 확정 변경

**POST** /api/help-requests

| 확인한 초안을 저장하고 바로 모집을 시작합니다. 이장님은 모집·지원에 관여하지 않습니다. 모집 내용 수정과 결과 보고는 요청자가, 지원과 지원 취소는 지원자가 합니다. 화면 MA-SC-06 품앗이 모집하기 (키오스크 · 요청자) 호출 주체 주민(verified) 근거 팀결정 4.2 ① |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Body** | draft_id confirmed: true |
| **Header** | Authorization: Bearer {세션 토큰} — 서버 세션의 본인 확인 상태가 verified여야 함 |

**응답**

| **반환 데이터** |
| --- |
| help_request_id, request_version = 1 |
| status{code: RECRUITING, label: 모집 중} |
| apply_deadline_at |
| sentences[] — "모집 글을 올렸어요." |

**오류 응답**

| **error_code** | **HTTP** | **상황** |
| --- | --- | --- |
| **CONFIRMATION_REQUIRED** | 400 | confirmed 없음 |
| **DRAFT_INCOMPLETE** | 422 | 필수값 남음 |
| **INVALID_WORK_DATE** | 422 | 확인하는 사이 날짜가 지나 마감을 둘 수 없음 |
| **RESOURCE_NOT_FOUND** | 404 | 초안 만료 |
| **SAVE_FAILED** | 500 | 저장 실패(성공 표시 금지) |

이 밖에 SESSION_INVALID, IDENTITY_NOT_VERIFIED, INTERNAL_ERROR (2.4 참고)

### API-HLP-03 품앗이 목록 변경

**GET** /api/help-requests

| 모집 중인 품앗이를 찾아 보여줍니다. 하고 싶은 날짜를 말하거나, 요청자 이름을 말하거나, 하고 싶은 일의 유형을 말하면 그에 맞는 목록을 돌려주고 주민이 고릅니다. 본인 확인 후에는 나를 도와준 사람의 모집을 먼저 보여주고, 내가 지원한 모집을 표시합니다. 호출 주체 키오스크(공개), 주민(verified) 근거 품앗이 구체 내용(화면 내용), 팀결정 4.3 |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Query** | work_date(선택): 하고 싶은 날짜 requester_name(선택): 요청자 이름 일부 — 본인 확인 후에만 씁니다 task_type(선택): 일의 유형 — FARM_WORK(밭일) · HARVEST(수확) · CARRY(짐 나르기) · HOUSEWORK(집안일) · ETC(기타) time_slot(선택): 오전 · 오후 · 종일 (3.10) include_full(선택, 기본 false — 지원할 수 있는 모집만 보여줍니다) limit(기본 4), cursor |
| **Header** | Authorization: Bearer {세션 토큰} |

**응답**

| **반환 데이터** |
| --- |
| personalized: true │ false |
| items[{help_request_id, request_version, work_date, time_slot{code,label}, place, task, task_type, equipment, headcount, applied_count, status{code,label}, apply_deadline_at}] |
| verified일 때 항목에 추가: requester_display_name, helped_me(나를 도와준 분의 모집), my_application_status |
| verified일 때: help_balance{received, given, to_give} |

**오류 응답**

이 API만의 오류는 없습니다.

이 밖에 SESSION_INVALID, INTERNAL_ERROR (2.4 참고)

| **정렬** verified: ① helped_me = true(나를 도와준 사람의 모집) → ② 나머지. 같은 그룹 안에서는 작업일·시작 시각 순. unverified: 작업일 순. 공개 목록에는 모집자 이름·연락처와 지원자 이름을 넣지 않습니다. |
| --- |

### API-HLP-04 내 품앗이 기록 신규

**GET** /api/me/help-balance

| "품앗이를 얼마나 해야 하는지"를 보여줍니다. 받은 도움과 준 도움 횟수, 갚을 품앗이, 최근 기록을 돌려줍니다. 화면 MA-SC-07 품앗이 보기·지원 (키오스크 · 내 품앗이 기록) 호출 주체 주민(verified) 근거 품앗이 구체 내용(지원자 화면), 팀결정 4.3 |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Query** | limit(기본 4) |
| **Header** | Authorization: Bearer {세션 토큰} — 서버 세션의 본인 확인 상태가 verified여야 함 |

**응답**

| **반환 데이터** |
| --- |
| received — 내 모집에 참여 완료(ATTENDED)된 지원 수 |
| given — 내가 참여 완료(ATTENDED)한 지원 수 |
| to_give = max(received − given, 0) |
| recent[{help_request_id, role: requester │ helper, counterpart_display_name, work_date, task}] |
| sentences[] — 예: "갚을 품앗이가 두 번 있어요." |

**오류 응답**

이 API만의 오류는 없습니다.

이 밖에 SESSION_INVALID, IDENTITY_NOT_VERIFIED, INTERNAL_ERROR (2.4 참고)

| 횟수 기준은 팀결정 추천안입니다(시간 기준 여부는 7장). 완료 처리(API-HLP-12) 전의 지원은 세지 않습니다. |
| --- |

### API-HLP-05 품앗이 지원 변경

**POST** /api/help-requests/{requestId}/applications

| 대화로 지원 의사를 확인하고 즉시 반영합니다. mode=preview로 확인 문구와 검사 결과를 받고, mode=submit으로 저장합니다. 화면 MA-SC-07 품앗이 보기·지원 (키오스크 · 지원자) 호출 주체 주민(verified) 근거 품앗이 구체 내용(대화로 풀기·키오스크 바로 반영), 팀결정 4.2 ③ |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Path** | requestId |
| **Body** | mode: preview │ submit request_version confirmed: true (submit일 때) replace_application_id(선택): 같은 날 같은 시간대에 이미 지원한 것이 있을 때, 그 지원을 취소하고 이쪽으로 바꾸겠다는 뜻 note(선택): 짧은 메모 |
| **Header** | Authorization: Bearer {세션 토큰} — 서버 세션의 본인 확인 상태가 verified여야 함 |

**응답**

| **반환 데이터** |
| --- |
| preview: confirm{sentences[], items[]}, checks{open, full, deadline_passed, self, duplicate, slot_duplicate} |
| slot_duplicate일 때: conflict{existing{help_request_id, work_date, time_slot, place, task, requester_display_name}, new{…}} — 두 건을 함께 돌려줍니다 |
| submit: application_id, status{code: APPLIED, label: 지원 완료} |
| replaced_application_id — 바꿔 지원했을 때 취소된 기존 지원 |
| request{applied_count, headcount, status{code,label}} |
| sentences[] — "지원했어요. 2명 중 2번째예요." |

**오류 응답**

| **error_code** | **HTTP** | **상황** |
| --- | --- | --- |
| **CONFIRMATION_REQUIRED** | 400 | submit인데 confirmed 없음 |
| **HELP_NOT_OPEN** | 409 | 마감·취소·완료된 모집 |
| **HELP_FULL** | 409 | 정원 참 (동시 지원에서 늦은 쪽) |
| **HELP_DEADLINE_PASSED** | 409 | 작업일 하루 전 마감 이후 |
| **DUPLICATE_REQUEST** | 409 | 이미 지원함 |
| **VERSION_CONFLICT** | 409 | 모집 내용이 바뀜 (바뀐 내용 다시 읽어 주기) |
| **SELF_PARTICIPATION** | 422 | 자기 모집 |
| **SLOT_DUPLICATE_APPLICATION** | 409 | 같은 날 같은 시간대에 이미 지원한 품앗이가 있음 — details에 두 건을 담아 고르게 함 |

이 밖에 SESSION_INVALID, IDENTITY_NOT_VERIFIED, INTERNAL_ERROR (2.4 참고)

| **동시 지원 처리submit은 한 트랜잭션에서 모집 행을 잠그고(SELECT … FOR UPDATE) 상태 · 마감 · 정원 · 중복을 검사한 뒤 저장합니다. 저장 후 applied_count = headcount이면 FULL로 바꿉니다. 이때 문자는 보내지 않고 마감 때 한 번 보냅니다.같은 날 같은 시간 중복 막기같은 주민이 같은 work_date에 겹치는 time_slot으로 이미 지원했으면 막습니다. 종일(ALL_DAY)은 그날 오전·오후 모두와 겹칩니다.막힌 뒤에는 기존 지원과 새 지원 두 건을 읽어 주고 고르게 합니다. 새 쪽을 고르면 replace_application_id로 다시 불러 기존 지원을 취소하고 바꿔 지원합니다.** |
| --- |

### API-HLP-06 내 품앗이 상세 변경

**GET** /api/me/help-requests/{requestId}

| 모집자는 지원자 이름과 지원 현황을, 지원자는 작업 내용과 자기 지원 상태를 확인합니다. 화면 MA-SC-06 / MA-SC-07 내 품앗이 상세 (키오스크 · 요청자·지원자 공용) 호출 주체 주민(verified, 모집자 또는 지원자) 근거 팀결정 4.4(본인 확인 후 확인) |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Path** | requestId |
| **Header** | Authorization: Bearer {세션 토큰} — 서버 세션의 본인 확인 상태가 verified여야 함 |

**응답**

| **반환 데이터** |
| --- |
| request{help_request_id, request_version, work_date, time_slot{code,label}, place, place_detail, task, task_type, equipment, other_notes, headcount, applied_count, status{code,label}, underfilled, apply_deadline_at, correctable_until} — correctable_until은 결과 보고한 모집만(v15.2, MVP-16과 같은 계산) |
| 모집자: applicants[{application_id, display_name, applied_at, status}] |
| 지원자: my_application{application_id, status, applied_at} |
| change_history[{occurred_at, change_type, changed_by_member_id, reason}] — 모집 이력(HELP_REQUEST_EVENT). 바꾸는 사람은 요청자뿐입니다 |

**오류 응답**

| **error_code** | **HTTP** | **상황** |
| --- | --- | --- |
| **NOT_A_PARTY** | 403 | 모집자·지원자가 아님 |

이 밖에 SESSION_INVALID, IDENTITY_NOT_VERIFIED, INTERNAL_ERROR (2.4 참고)

### API-HLP-07 지원 취소 변경

**POST** /api/help-applications/{applicationId}/cancellations

| 마감 전에는 바로 취소됩니다. 취소해도 요청자에게 문자를 보내지 않고, 요청자는 키오스크 현황(MA-SC-06 · API-HLP-15)에서 줄어든 인원을 봅니다. 마감(apply_deadline_at) 뒤에는 취소를 받지 않고 HELP_DEADLINE_PASSED를 돌려줍니다(팀 결정 2026-09-24 · v15.2 확정). 모집 행을 잠그고(FOR UPDATE) 인원을 줄입니다. 화면 MA-SC-07 품앗이 보기·지원 (키오스크 · 지원자) 호출 주체 주민(verified, 지원자) 근거 팀결정 4.2 ④ |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Path** | applicationId |
| **Body** | confirmed: true reason(선택) |
| **Header** | Authorization: Bearer {세션 토큰} — 서버 세션의 본인 확인 상태가 verified여야 함 |

**응답**

| **반환 데이터** |
| --- |
| status{code: CANCELLED, label: 지원 취소} |
| request{applied_count, headcount, status} |

**오류 응답**

| **error_code** | **HTTP** | **상황** |
| --- | --- | --- |
| **OWNER_MISMATCH** | 403 | 타인 지원 |
| **ALREADY_PROCESSED** | 409 | 이미 취소·완료된 지원 (마감 검사보다 먼저) |
| **HELP_DEADLINE_PASSED** | 409 | 마감 이후, 정각 18:00 포함 (next_action: none) |

이 밖에 SESSION_INVALID, IDENTITY_NOT_VERIFIED, INTERNAL_ERROR (2.4 참고)

### API-HLP-08 모집 취소 신규

**POST** /api/help-requests/{requestId}/cancellations

| 모집자가 모집을 취소합니다. 지원자 지원은 모두 취소되고 지원자에게 HELP_CANCELLED 문자를 보냅니다. 화면 MA-SC-06 품앗이 모집하기 (키오스크 · 요청자) 호출 주체 주민(verified, 모집자) 근거 팀결정 4.4(문자 알림) |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Path** | requestId |
| **Body** | confirmed: true reason(선택) |
| **Header** | Authorization: Bearer {세션 토큰} — 서버 세션의 본인 확인 상태가 verified여야 함 |

**응답**

| **반환 데이터** |
| --- |
| status{code: CANCELLED, label: 모집 취소} |
| cancelled_application_count, notified_count |

**오류 응답**

| **error_code** | **HTTP** | **상황** |
| --- | --- | --- |
| **NOT_A_PARTY** | 403 | 모집자가 아님 |
| **ALREADY_PROCESSED** | 409 | 이미 취소·완료 |

이 밖에 SESSION_INVALID, IDENTITY_NOT_VERIFIED, INTERNAL_ERROR (2.4 참고)

### API-HLP-09 이용 후기·건의 남기기 신규

**POST** /api/member-feedback

| 품앗이나 공동구매를 이용한 뒤 남기는 후기·건의를 저장해 이장님에게 전달합니다. 예: "지원해 놓고 조금만 하다 갔다", "주문할 수 있는 물건이 몇 가지뿐이라 고르기 어렵다". 이장님은 이 내용을 보고 마을 사람들과 이야기해 조정합니다. 화면 MA-SC-02 대화·공지 (키오스크 · 후기·건의) 호출 주체 주민(verified), 이장님(대신 입력) 근거 팀 결정(2026-09-18) |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Body** | mode: preview │ submit service_type: help │ market help_request_id(선택): 관련 품앗이 market_visit_id(선택): 관련 방문 일정 counterpart_application_id(선택): 이름 대신 지원 기록으로 연결 category: no_show │ late │ tool_damage │ other summary_text: AI 요약 문장 confirmed: true (submit일 때) |
| **Header** | Authorization: Bearer {세션 토큰} — 서버 세션의 본인 확인 상태가 verified여야 함 대신 입력일 때: 관리자 토큰 + member_id |

**응답**

| **반환 데이터** |
| --- |
| preview: confirm{sentences[]} |
| submit: feedback_id, status{code: RECEIVED, label: 접수됨} |
| sentences[] — "이장님께 전해 드릴게요. 마을에서 함께 살펴볼게요." |

**오류 응답**

| **error_code** | **HTTP** | **상황** |
| --- | --- | --- |
| **CONFIRMATION_REQUIRED** | 400 | submit인데 confirmed 없음 |
| **NOT_A_PARTY** | 403 | help_request_id를 줬는데 그 품앗이의 당사자가 아님 |

이 밖에 SESSION_INVALID, IDENTITY_NOT_VERIFIED, INTERNAL_ERROR (2.4 참고)

| 키오스크 응답과 화면에는 메모 내용을 다시 띄우지 않고 상태만 보여줍니다(공용 공간). 보존: 처리 완료일로부터 1년 후 자동 삭제. |
| --- |

### API-HLP-10 품앗이 전체 일정 변경

**GET** /api/admin/help-requests

| 이장님이 마을의 모집·지원 현황을 날짜별로 봅니다. 조회만 하며 일정·지원자에는 관여하지 않습니다. 화면 MA-SC-10 품앗이 현황 보기 (이장님) 호출 주체 이장님 근거 팀 결정(2026-09-18) |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Query** | from, to: 작업일 범위 status(선택) flag(선택): underfilled │ conflict │ feedback updated_since(선택) limit(기본 20), cursor help_request_id(선택, [백엔드 추가] 261103 — 있으면 이 모집 하나만 찾고 나머지 조건은 무시, 없거나 다른 마을 모집이면 빈 목록) |
| **Header** | Authorization: Bearer {관리자 토큰} |

**응답**

| **반환 데이터** |
| --- |
| items[{help_request_id, request_version, requester_display_name, work_date, time_slot{code,label}, place, task, task_type, equipment, other_notes, headcount, applied_count, status{code,label}, underfilled, applicants[{application_id, display_name, status{code,label}}], conflicts[{help_request_id}], open_feedback_count}] |
| next_cursor |

**오류 응답**

이 API만의 오류는 없습니다.

이 밖에 관리자 API 공통 오류, INTERNAL_ERROR (2.4 참고)

### API-HLP-11 모집 내용 수정 신규

**POST** /api/help-requests/{requestId}/changes

| 요청자가 올린 모집의 날짜·시간대·장소·인원·작업 내용을 바꿉니다. 이미 지원한 사람에게는 바뀐 내용을 문자로 보내고, 지원자는 원하면 지원 마감 전까지 취소할 수 있습니다(API-HLP-07 — 일반 취소 규칙과 같음). 인원을 현재 지원 인원보다 줄이면 먼저 지원한 순서대로 남기고 늦게 지원한 사람부터 자동 취소한 뒤 문자로 알립니다. 이장님은 모집 내용에 관여하지 않습니다. 화면 MA-SC-06 품앗이 모집하기 (키오스크 · 요청자) 호출 주체 주민(verified, 요청자) 근거 팀 결정(2026-09-18) |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Path** | requestId |
| **Body** | expected_version changes{work_date, time_slot, place, place_detail, task, headcount, equipment, other_notes}(선택) cancel_request: true │ false reason notify: true(기본) |
| **Header** | Authorization: Bearer {세션 토큰} — 서버 세션의 본인 확인 상태가 verified이고 모집 요청자여야 함 |

**응답**

| **반환 데이터** |
| --- |
| request_version, status{code,label}, apply_deadline_at |
| auto_cancelled_application_ids[] — 인원 감소로 자동 취소된 지원(늦게 지원한 순) |
| notified_count |

**오류 응답**

| **error_code** | **HTTP** | **상황** |
| --- | --- | --- |
| **VERSION_CONFLICT** | 409 | 그사이 지원·변경됨 |
| **VALIDATION_FAILED** | 400 | 모집 인원이 1 미만이거나 바꿀 값의 형식이 틀림 |
| **INVALID_WORK_DATE** | 422 | 바꾼 작업일이 오늘·지난 날짜 |
| **ALREADY_PROCESSED** | 409 | 완료·취소된 모집 |

이 밖에 SESSION_INVALID, IDENTITY_NOT_VERIFIED, NOT_A_PARTY, INTERNAL_ERROR (2.4 참고)

| 인원 감소 자동 취소는 같은 트랜잭션에서 처리하고 HELP_APPLICATION_EVENT에 change_type = 인원 감소 취소로 남깁니다. 작업일을 바꾸면 마감 시각을 다시 계산하고, 새 마감이 이미 지났으면 CLOSED로 둡니다. 변경 이력은 HELP_REQUEST_EVENT에 남고 API-HLP-06 change_history로 봅니다. |
| --- |

### API-HLP-12 품앗이 결과 보고 변경

**POST** /api/help-requests/{requestId}/completion

| 작업일이 지난 뒤 요청자가 지원자별 참석·불참을 기록하고 모집을 마칩니다. 작업일 전에는 보고할 수 없습니다(VALIDATION_FAILED). 시연은 작업일이 이미 지난 시드 모집(요청자·지원자 포함)으로 하고, 리허설 뒤 초기화 스크립트로 결과 보고 전 상태로 되돌립니다. 설정값 help.allow_completion_before_work_date = true는 시연 서버의 예비 수단으로만 두며 운영 기본값은 false입니다(v15.2). 키오스크 화면은 작업일이 지난 모집에만 결과 보고 버튼을 그리므로, 설정값만 켜서는 시연이 되지 않습니다. 결과 보고 후 7일 안에는 mode = correct로 고칠 수 있고, 고친 내용은 이전 값과 함께 HELP_APPLICATION_EVENT(change_type = 결과 정정)에 남습니다. G3 시연에 넣습니다(MVP-16). 참석으로 기록된 지원만 품앗이 기록(API-HLP-04)에 들어갑니다. 이장님은 관여하지 않습니다. 화면 MA-SC-06 품앗이 모집하기 (키오스크 · 요청자) 호출 주체 주민(verified, 요청자) 근거 팀 결정(2026-09-18) |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Path** | requestId |
| **Body** | mode: report │ correct (기본 report) results[{application_id, attended: true │ false}] — report는 APPLIED 상태 지원 전부, correct는 고칠 지원만 note(선택) confirmed: true |
| **Header** | Authorization: Bearer {세션 토큰} — 서버 세션의 본인 확인 상태가 verified이고 모집 요청자여야 함 |

**응답**

| **반환 데이터** |
| --- |
| status{code: COMPLETED, label: "완료"} |
| mode: report │ correct — 이번 요청의 종류 |
| attended_count, no_show_count — 참석·불참 수 |
| results[{application_id, applicant_display_name, attended}] — 지원자별 최종 결과(정정 반영). 참석만 품앗이 기록(API-HLP-04)에 들어갑니다 |
| correctable_until — 정정 가능 기한 = 처음 결과 보고 시각(HELP_REQUEST_EVENT change_type=결과 보고의 가장 이른 occurred_at) + help.result_correction_days. 정정해도 늘어나지 않음. 저장하지 않고 계산하며 MVP-19 · API-HLP-06과 같은 값 |
| (호환용) counted[{application_id}] — 프론트 응답 변환 정리 전까지 함께 줌 (v15.2) |

**오류 응답**

| **error_code** | **HTTP** | **상황** |
| --- | --- | --- |
| **VALIDATION_FAILED** | 400 | 작업일 전(시연 환경에서 help.allow_completion_before_work_date = true이면 허용), 결과가 빠진 지원자 있음(field: results), 보고 전 정정(field: mode) |
| **CONFIRMATION_REQUIRED** | 400 | confirmed 없음 |
| **OWNER_MISMATCH** | 403 | 요청자가 아님 — 지원자여도 같음 (v15.2 통일) |
| **ALREADY_PROCESSED** | 409 | 취소된 모집, 정정 기간(결과 보고 후 7일)이 지난 correct, 이미 보고한 모집에 다른 내용의 report. 같은 내용의 report 재요청은 오류 없이 처음 결과를 돌려줌 |

이 밖에 SESSION_INVALID, IDENTITY_NOT_VERIFIED, INTERNAL_ERROR (2.4 참고)

### API-HLP-13 이용 후기·건의 목록 신규

**GET** /api/admin/member-feedback

| 역할에 맞는 후기·건의만 보여줍니다. 이장님 화면에는 마을 단위로 취합한 요약(어떤 품앗이에 몇 건, 처리하지 않은 건이 몇 건)을 먼저 보여주고, 그 아래에 건별 메모를 둡니다. 화면 MA-SC-10(후기·건의) 이용 후기·건의 (이장님 · 작성 대행자) 호출 주체 이장님, 지자체 담당자(넘긴 건) 근거 팀결정 6장 |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Query** | status(선택) overdue_only(선택): 90일 넘게 미처리 updated_since(선택) limit(기본 20), cursor |
| **Header** | Authorization: Bearer {관리자 토큰} |

**응답**

| **반환 데이터** |
| --- |
| summary{village_name, total, unprocessed, overdue, by_request[{help_request_id, task, work_date, count}]} — 이장님 화면 취합 요약 |
| items[{feedback_id, created_at, status{code,label}, category, summary_text, help_request_id(선택), market_visit_id(선택), by_proxy}] |
| next_cursor |

**오류 응답**

이 API만의 오류는 없습니다.

이 밖에 관리자 API 공통 오류, INTERNAL_ERROR (2.4 참고)

### API-HLP-14 후기·건의 처리 신규

**POST** /api/admin/member-feedback/{feedbackId}/actions

| 확인 시작, 기관 확인 요청(사고·도구 파손 보상 등), 처리 완료를 기록합니다. 완료 시각부터 1년 뒤 삭제 예정일이 정해집니다. 화면 MA-SC-10(후기·건의) 이용 후기·건의 (이장님) 호출 주체 이장님 (agency_note만 지자체 담당자) 근거 팀결정 6장 |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Path** | feedbackId |
| **Body** | action: start_review │ escalate │ agency_note │ resolve result_note(resolve일 때 필수) escalation_reason(escalate일 때) agency_note_text(agency_note일 때) |
| **Header** | Authorization: Bearer {관리자 토큰} |

**응답**

| **반환 데이터** |
| --- |
| status{code,label}, escalated |
| resolved_at, retention_until(= resolved_at + 1년) |

**오류 응답**

| **error_code** | **HTTP** | **상황** |
| --- | --- | --- |
| **ALREADY_PROCESSED** | 409 | 이미 RESOLVED |
| **VALIDATION_FAILED** | 400 | resolve인데 result_note 없음 |
| **PERMISSION_DENIED** | 403 | 지자체 담당자가 agency_note 외 동작, 넘기지 않은 건 |

이 밖에 관리자 API 공통 오류, INTERNAL_ERROR (2.4 참고)

### API-HLP-15 모집 현황 보기 신규

**GET /api/help-requests/{requestId}/status**

| 모집 인원이 얼마나 찼는지만 가볍게 돌려줍니다. 키오스크가 짧은 간격으로 다시 불러 화면의 숫자를 계속 갱신합니다. 문자를 자주 보내지 않는 대신 이 화면으로 현황을 봅니다. 화면 MA-SC-06 품앗이 모집하기 (키오스크 · 요청자) · MA-SC-07 품앗이 보기·지원 (키오스크 · 지원자) 호출 주체 키오스크(공개), 주민(verified) 근거 v4 개정 ② |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Path** | requestId |
| **Header** | Authorization: Bearer {세션 토큰} |

**응답**

| **반환 데이터** |
| --- |
| help_request_id, request_version |
| applied_count, headcount — 지금 인원 / 모집 인원 |
| status{code,label} (3.1) |
| apply_deadline_at, seconds_to_deadline |
| updated_at — 마지막으로 바뀐 시각 (같으면 화면을 다시 그리지 않아도 됩니다) |
| verified이고 당사자일 때: my_application_status |

**이 API만의 오류는 없습니다.**

이 밖에 SESSION_INVALID, INTERNAL_ERROR (2.4 참고)

### 5.8.1 겹침 지원 — 미리보기와 제출

프론트가 만든 미리보기 흐름을 명세로 받아들입니다. API-HLP-05는 mode로 두 번 부릅니다.

| **단계** | **호출** | **서버가 주는 것** | **화면** |
| --- | --- | --- | --- |
| **① 미리보기** | POST API-HLP-05 · mode=preview | checks{slot_duplicate, capacity_ok, deadline_ok} · 겹치면 conflict{existing{application_id, help_request_id, work_date, time_slot, place, task, requester_display_name}, new{…같은 항목}} | 두 건을 나란히 보여주고 읽어 줍니다 |
| **②-A 새 쪽 선택** | POST API-HLP-05 · mode=submit · replace_application_id | 기존 지원을 취소하고 새로 지원합니다. 응답에 replaced_application_id · applied_count | 바뀐 결과를 확인시킵니다 |
| **②-B 그대로 둠** | 호출하지 않음 | — | 목록으로 돌아갑니다 |
| **예외** | mode=submit에서 409 | SLOT_DUPLICATE_APPLICATION의 details는 미리보기의 conflict와 같은 모양입니다 | 다시 ① 화면으로 보냅니다 |

전환(②-A)은 한 트랜잭션으로 처리합니다. 중간에 실패하면 기존 지원을 그대로 둡니다. 종일(ALL_DAY)은 그날 오전·오후 모두와 겹치는 것으로 봅니다.

## 5.9 MKT · 공동구매

마을에 오는 공동구매 트럭의 방문 일정에 맞춰 주민 요청을 모아, 마트 대시보드에 방문일별로 보여줍니다. 주민은 키오스크 앞에서 「무 하나」처럼 물건 이름과 개수를 말해 주문하고, 부녀회장님이 하던 취합을 시스템이 맡습니다. 요청 마감은 배송(방문) 3일 전 18:00입니다. 마감 뒤에는 키오스크에서 수량 변경·취소를 받지 않습니다. 결제는 방문일에 마트 직원이 현장에서 처리하므로 API가 없습니다. 앞의 7개는 주민, 뒤의 8개는 마트 담당자(조회는 이장님도)가 사용합니다.

| **API ID** | **기능명** | **Method** | **호출 주체** | **화면 (누가 보는 화면인가)** |
| --- | --- | --- | --- | --- |
| **API-MKT-01** | 다음 방문 일정 | **GET** | 키오스크(공개) | MA-SC-04 마트 주문하기 (키오스크) |
| **API-MKT-02** | 자주 찾는 품목 | **GET** | 키오스크(공개) | MA-SC-04 마트 주문하기 (키오스크) |
| **API-MKT-03** | 요청 초안 작성 | **PUT** | 주민(verified) | MA-SC-04 마트 주문하기 (키오스크) |
| **API-MKT-04** | 요청 확정 | **POST** | 주민(verified) | MA-SC-04 마트 주문하기 (키오스크) |
| **API-MKT-05** | 내 요청 보기 | **GET** | 주민(verified) | MA-SC-05 내 주문 확인 (키오스크) |
| **API-MKT-06** | 요청 품목 변경·취소 | **PATCH** | 주민(verified) | MA-SC-05 내 주문 확인 (키오스크) |
| **API-MKT-07** | 방문 일정 등록 | **POST** | 마트 담당자 | MA-SC-09 마트 대시보드 (마트 담당자) |
| **API-MKT-08** | 방문 일정 목록 | **GET** | 마트 담당자, 이장님(조회) | MA-SC-09 마트 대시보드 (마트 담당자 · 이장님 조회) |
| **API-MKT-09** | 품목별 취합표 | **GET** | 마트 담당자, 이장님(조회) | MA-SC-09 마트 대시보드 (마트 담당자 · 품목별 취합표) |
| **API-MKT-10** | 주민별 수령 목록 | **GET** | 마트 담당자, 이장님(조회) | MA-SC-09 마트 대시보드 (마트 담당자 · 주민별 수령 목록) |
| **API-MKT-11** | 품목 회신 | **POST** | 마트 담당자 | MA-SC-09 마트 대시보드 (마트 담당자) |
| **API-MKT-12** | 수령 기록 | **POST** | 마트 담당자 | MA-SC-09 마트 대시보드 (마트 담당자 · 방문일 수령) |
| **API-MKT-13** | 방문 일정 수정·완료·취소 | **PATCH** | 마트 담당자 | MA-SC-09 마트 대시보드 (마트 담당자) |
| **API-MKT-14** | 품목 목록 관리 | **PUT** | 마트 담당자 | MA-SC-09 마트 대시보드 (마트 담당자) |

**공동구매 흐름과 자동 처리**

| **단계** | **API** | **처리** |
| --- | --- | --- |
| **① 일정** | API-MKT-07 | 마트 담당자가 마을별 트럭 방문일을 등록 → OPEN. 요청 마감은 방문일 3일 전 18:00으로 자동 계산됩니다 |
| **② 주문** | API-MKT-01~04 | 주민이 키오스크에서 물건 이름과 개수를 말해 주문 → REQUESTED |
| **③ 취합** | 서버 자동 | 요청 마감(방문 3일 전 18:00) → 방문 CLOSED, 품목 SENT, 취합표 고정 (부녀회장님 취합 역할) |
| **④ 전달** | API-MKT-08·10·11 | 마트 대시보드에 방문일별 품목 취합표·주민별 수령 목록 표시 |
| **⑤ 회신** | API-MKT-11 | 준비·품절 회신. 품절이면 그 품목만 바로 취소되고 요청자에게 문자 |
| **⑥ 수령** | API-MKT-12, API-MKT-13 | 방문일에 수령·미수령 기록 후 방문 완료. 결제는 마트 직원이 현장 처리 |

| **결제는 시스템 범위 밖입니다. 결제 상태·실제 금액·환불을 저장하지 않습니다. 준비할 금액을 가늠하도록 물품별 예상 단가와 「예상 가격」 합계만 보여줍니다(1.5 10번). 마감 뒤 변경·취소와 방문일 현장에서 다른 물건을 사는 일은 마트 직원이 현장에서 처리하고 수령 기록(API-MKT-12)에만 남깁니다.** |
| --- |
| **주민이 음성으로 주문하는 순서 (v4 추가)① 「이번에 트럭 언제 와요?」 → API-MKT-01이 다음 방문일과 요청 마감(방문 3일 전 18:00)을 읽어 줍니다.② 「무 하나 주문해 주세요」 → API-SES-02가 말을 글자로 바꾸고 intent = market_order로 넘깁니다.③ API-MKT-03이 「무」를 품목 목록과 맞춰 봅니다. 후보가 여럿이면(무 1개 / 무 1단) 무엇인지 되묻고, 목록에 없으면 목록에 없는 물건으로 요청할지 묻습니다.④ 개수를 말하지 않았으면 「몇 개 드릴까요?」로 한 번만 되묻습니다. 초안에는 품목 · 개수 · 포장 단위가 함께 담깁니다.⑤ 「무 한 개, 맞으세요?」로 확인을 받고 API-MKT-04로 확정합니다. 확정 전에는 저장하지 않습니다.⑥ 「내가 뭐 주문했지?」 → API-MKT-05가 방문일별로 내가 주문한 물건과 개수, 준비·품절 상태를 읽어 줍니다. 마감 전이면 API-MKT-06으로 개수를 바꾸거나 취소할 수 있습니다.★ 결제·수량 확정·수령은 방문일에 마트 직원이 현장에서 합니다. 키오스크는 「무엇을 몇 개 원하는지」를 받아 적어 넘기는 데까지 합니다.** |

### API-MKT-01 다음 방문 일정 변경

**GET** /api/market/visits

| 이 마을에 올 트럭 방문일과 요청 마감 시각을 보여줍니다. 화면 MA-SC-04 마트 주문하기 (키오스크) 호출 주체 키오스크(공개) 근거 팀결정 2.3(방문 트럭) |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Query** | limit(기본 4) |
| **Header** | Authorization: Bearer {세션 토큰} |

**응답**

| **반환 데이터** |
| --- |
| visits[{visit_id, mart_name, visit_date, arrival_time_text, order_deadline_at, status{code,label}}] |
| sentences[] — "다음 트럭은 금요일에 와요." |

**오류 응답**

이 API만의 오류는 없습니다.

이 밖에 SESSION_INVALID, INTERNAL_ERROR (2.4 참고)

### API-MKT-02 자주 찾는 품목 변경

**GET** /api/market/products

| 마트가 등록한 자주 찾는 품목을 사진·규격과 함께 보여줍니다. 목록에 없는 물건도 요청할 수 있습니다(API-MKT-03 free_text). 화면 MA-SC-04 마트 주문하기 (키오스크) 호출 주체 키오스크(공개) 근거 협의 D-2·F-6, 팀결정 1.2(품목 요청 방식 추천안) |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Query** | q(선택), category(선택) limit(기본 4), cursor |
| **Header** | Authorization: Bearer {세션 토큰} |

**응답**

| **반환 데이터** |
| --- |
| products[{product_id, product_name, spec_capacity, spec_package, spec_count, spec_note, category, image_key, expected_unit_price, expected_price_as_of, is_virtual}] |
| next_cursor |

**오류 응답**

이 API만의 오류는 없습니다.

이 밖에 SESSION_INVALID, INTERNAL_ERROR (2.4 참고)

| image_key는 상품 코드와 같은 파일명이며 이미지는 프론트 정적 자산으로 제공합니다(F-6). expected_unit_price는 마트가 입력한 예상 단가(원)이며 실제 가격과 다를 수 있습니다. 화면에는 「약 ○○원」처럼 표시하고, 값이 없으면 「가격 미정」으로 표시합니다(1.5 10번). |
| --- |

### API-MKT-03 요청 초안 작성 변경

**PUT** /api/sessions/{sessionId}/drafts/market-request

| 말한 물건을 품목 목록과 맞춰 보고 수량·포장 단위를 담은 초안을 만듭니다. 후보가 여럿이면 고르게 하고, 없으면 목록에 없는 물건으로 요청할지 묻습니다. 화면 MA-SC-04 마트 주문하기 (키오스크) 호출 주체 주민(verified) 근거 협의 M-3(백엔드 상품 매칭)·M-5 |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Path** | sessionId |
| **Body** | draft_id(선택) visit_id(선택): 없으면 가장 가까운 OPEN 방문 items[{product_id 또는 spoken_name, capacity_text(선택), quantity, package_unit(선택), choose_option(선택), accept_free_text(선택)}] memo(선택): 요청사항 |
| **Header** | Authorization: Bearer {세션 토큰} — 서버 세션의 본인 확인 상태가 verified여야 함 |

**응답**

| **반환 데이터** |
| --- |
| 1.1 초안 공통 형식 |
| visit{visit_id, visit_date, order_deadline_at} |
| items[{line_no, match: matched │ ambiguous │ free_text │ unconfirmed_free_text, product{…}, options, requested_name, quantity, package_unit}] |

**오류 응답**

| **error_code** | **HTTP** | **상황** |
| --- | --- | --- |
| **VISIT_NOT_OPEN** | 409 | 요청받는 방문 일정이 없음 |
| **ORDER_DEADLINE_PASSED** | 409 | 고른 방문의 요청 마감이 지남 |
| **VALIDATION_FAILED** | 400 | 수량이 1 이상 정수가 아님 |

이 밖에 SESSION_INVALID, IDENTITY_NOT_VERIFIED, INTERNAL_ERROR (2.4 참고)

| ambiguous나 unconfirmed_free_text가 남아 있으면 complete = false입니다. 단위 표기(포·근·봉·개) 정규화 규칙은 협의 T-1 결과를 따릅니다. |
| --- |

### API-MKT-04 요청 확정 변경

**POST** /api/market/requests

| 확인한 내용을 방문일 요청으로 저장합니다. 결제나 준비 확정이 아니라 요청 접수입니다. 터치 화면은 장바구니 번호(cart_id)를, 음성 대화는 초안 번호(draft_id)를 보냅니다 — 둘 중 하나만 보냅니다. 화면 MA-SC-04 마트 주문하기 (키오스크) 호출 주체 주민(verified) 근거 팀결정 5.2 ① |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Body** | cart_id(터치 경로) 또는 draft_id(음성 경로) — 둘 중 하나만 confirmed: true |
| **Header** | Authorization: Bearer {세션 토큰} — 서버 세션의 본인 확인 상태가 verified여야 함 |

**응답**

| **반환 데이터** |
| --- |
| market_request_id, visit{visit_id, visit_date} |
| items[{item_id, product_name 또는 requested_name, quantity, package_unit, expected_unit_price, expected_amount, status{code: REQUESTED, label: 요청 접수}}] |
| expected_total{amount, label: "예상 가격", excluded_item_count} |
| sentences[] — "금요일 트럭에 요청했어요." |

**오류 응답**

| **error_code** | **HTTP** | **상황** |
| --- | --- | --- |
| **CONFIRMATION_REQUIRED** | 400 | confirmed 없음 |
| **DRAFT_INCOMPLETE** | 422 | 모호한 품목 남음 |
| **ORDER_DEADLINE_PASSED** | 409 | 확인하는 사이 마감 |
| **RESOURCE_NOT_FOUND** | 404 | 초안·장바구니 없음 또는 만료 |
| **SAVE_FAILED** | 500 | 저장 실패(성공 표시 금지) |
| **VALIDATION_FAILED** | 400 | cart_id와 draft_id를 둘 다 보내거나 둘 다 없음, 빈 장바구니 |
| **OWNER_MISMATCH** | 403 | 남의 장바구니 |

이 밖에 SESSION_INVALID, IDENTITY_NOT_VERIFIED, INTERNAL_ERROR (2.4 참고)

### API-MKT-05 내 요청 보기 변경

**GET** /api/me/market-requests

| 방문일별로 내가 요청한 물건과 준비·품절 상태를 봅니다. 품절인 품목은 취소로 표시됩니다. 화면 MA-SC-05 내 주문 확인 (키오스크) 호출 주체 주민(verified) 근거 팀결정 5.2 ⑤ |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Query** | visit_id(선택) limit(기본 4) |
| **Header** | Authorization: Bearer {세션 토큰} — 서버 세션의 본인 확인 상태가 verified여야 함 |

**응답**

| **반환 데이터** |
| --- |
| total_request_count(내 전체 주문 건수 — 조회 조건과 상관없이 본인 요청 전체) · visits[{visit_id, mart_name, visit_date, status{code,label}, request_count(이 방문일 주문 건수), items[{item_id, item_version, product_name 또는 requested_name, quantity, package_unit, expected_unit_price, expected_amount, status{code,label}, mart_note}], expected_total{amount, label: "예상 가격", excluded_item_count}}] |

**오류 응답**

이 API만의 오류는 없습니다.

이 밖에 SESSION_INVALID, IDENTITY_NOT_VERIFIED, INTERNAL_ERROR (2.4 참고)

### API-MKT-06 요청 품목 변경·취소 변경

**PATCH** /api/market/request-items/{itemId}

| 요청 마감 전에 수량을 바꾸거나 취소합니다. 마감 뒤에는 방문일에 마트 직원에게 말하도록 안내합니다. 화면 MA-SC-05 내 주문 확인 (키오스크) 호출 주체 주민(verified) 근거 팀결정 5.2 |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Path** | itemId |
| **Body** | expected_version action: change_quantity │ cancel quantity(change_quantity일 때) confirmed: true |
| **Header** | Authorization: Bearer {세션 토큰} — 서버 세션의 본인 확인 상태가 verified여야 함 |

**응답**

| **반환 데이터** |
| --- |
| item{item_id, item_version, quantity, expected_amount, status{code,label}} |

**오류 응답**

| **error_code** | **HTTP** | **상황** |
| --- | --- | --- |
| **OWNER_MISMATCH** | 403 | 타인 품목 |
| **ORDER_DEADLINE_PASSED** | 409 | 마감 이후 (next_action: connect_operator) |
| **VERSION_CONFLICT** | 409 | 버전 불일치 |
| **CONFIRMATION_REQUIRED** | 400 | 재확인 없음 |

이 밖에 SESSION_INVALID, IDENTITY_NOT_VERIFIED, INTERNAL_ERROR (2.4 참고)

### API-MKT-07 방문 일정 등록 신규

**POST** /api/admin/market/visits

| 거래 마을의 트럭 방문일과 요청 마감 시각을 등록합니다. 등록하면 키오스크에서 요청을 받기 시작합니다. 화면 MA-SC-09 마트 대시보드 (마트 담당자) 호출 주체 마트 담당자 근거 팀결정 2.3 |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Body** | village_id visit_date, arrival_time_text(선택) order_deadline_at(선택): 없으면 방문일 3일 전 18:00으로 자동 계산 (설정값 market.order_deadline_rule = visit_date − 3일) |
| **Header** | Authorization: Bearer {관리자 토큰} |

**응답**

| **반환 데이터** |
| --- |
| visit_id, status{code: OPEN, label: 요청 받는 중}, order_deadline_at |

**오류 응답**

| **error_code** | **HTTP** | **상황** |
| --- | --- | --- |
| **SCOPE_DENIED** | 403 | 거래 마을이 아님 |
| **VALIDATION_FAILED** | 400 | 지난 날짜, 마감이 방문일 이후 |
| **DUPLICATE_REQUEST** | 409 | 같은 마을·같은 날 방문 일정 있음 |

이 밖에 관리자 API 공통 오류, INTERNAL_ERROR (2.4 참고)

| 요청 마감 기본값 = 배송(방문) 3일 전 (v4 확정). 설정값 market.order_deadline_rule = visit_date − 3일, 시각은 market.order_deadline_time 기본 18:00. 마트가 필요하면 등록할 때 order_deadline_at을 직접 넣어 덮어쓸 수 있습니다. 방문일이 3일 뒤보다 가까우면 등록할 수 없습니다(VALIDATION_FAILED). |
| --- |

### API-MKT-08 방문 일정 목록 신규

**GET** /api/admin/market/visits

| 마트 대시보드 첫 화면입니다. 마을별 방문일과 요청 수, 아직 회신하지 않은 줄 수를 보여줍니다. 화면 MA-SC-09 마트 대시보드 (마트 담당자 · 이장님 조회) 호출 주체 마트 담당자, 이장님(조회) 근거 팀결정 5.3(마트 대시보드: 방문 일정) |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Query** | from, to(선택) status(선택) updated_since(선택) limit(기본 20), cursor |
| **Header** | Authorization: Bearer {관리자 토큰} |

**응답**

| **반환 데이터** |
| --- |
| items[{visit_id, village_name, visit_date, order_deadline_at, status{code,label}, requester_count, item_count, unreplied_line_count}] |
| next_cursor |

[백엔드 추가] 261104 — 실제 최소 구현(`app/api/market_admin.py`)은 `visits[{visit_id, visit_date, mart_name, status{code,label}, requested_item_count, arrival_time_text, order_deadline_at}]` 형태입니다. `arrival_time_text`(방문 일정 도착 안내, 없으면 null)·`order_deadline_at`(요청 마감 시각, KST ISO)는 FE 요청(마트 준비 게시판 MB-01~03)으로 오늘 추가했습니다. village_name/requester_count/item_count/unreplied_line_count 등은 아직 구현되지 않았습니다(기존부터 있던 명세-코드 불일치, 새로 생긴 건 아님).

**오류 응답**

이 API만의 오류는 없습니다.

이 밖에 관리자 API 공통 오류, INTERNAL_ERROR (2.4 참고)

### API-MKT-09 품목별 취합표 변경

**GET** /api/admin/market/visits/{visitId}/aggregation

| 방문일 기준으로 품목·규격별 총수량을 보여줍니다. 마감 전에는 현재까지 합계(is_final = false), 마감 뒤에는 고정된 합계입니다. 화면 MA-SC-09 마트 대시보드 (마트 담당자 · 품목별 취합표) 호출 주체 마트 담당자, 이장님(조회) 근거 팀결정 5.3(품목별 취합표) |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Path** | visitId |
| **Header** | Authorization: Bearer {관리자 토큰} |

**응답**

| **반환 데이터** |
| --- |
| is_final, generated_at |
| lines[{line_key, product{product_id, product_name, spec_capacity, spec_package} 또는 requested_name, package_unit, total_quantity, requester_count, reply_status{code,label}}] |
| free_text_line_count |

**오류 응답**

| **error_code** | **HTTP** | **상황** |
| --- | --- | --- |
| **RESOURCE_NOT_FOUND** | 404 | 없는 방문 일정 |

이 밖에 관리자 API 공통 오류, INTERNAL_ERROR (2.4 참고)

| line_key는 상품이면 product_id + package_unit, 목록에 없는 물건이면 정규화한 요청 이름 + package_unit입니다. API-MKT-11 회신은 이 키로 합니다. |
| --- |

### API-MKT-10 주민별 수령 목록 신규

**GET** /api/admin/market/visits/{visitId}/pickup-list

| 방문일 현장에서 쓰는 주민별 전달 목록입니다. 수령 확인에 필요한 표시 이름과 요청 내용만 보여주고 생년월일·연락처·자격 정보는 넣지 않습니다. 화면 MA-SC-09 마트 대시보드 (마트 담당자 · 주민별 수령 목록) 호출 주체 마트 담당자, 이장님(조회) 근거 팀결정 5.3(주민별 수령 목록)·7장(마트 담당자 조회 범위) |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Path** | visitId |
| **Header** | Authorization: Bearer {관리자 토큰} |

**응답**

| **반환 데이터** |
| --- |
| residents[{pickup_label — 이름 + 요청번호 끝 3자리, items[{item_id, product_name 또는 requested_name, quantity, package_unit, status{code,label}, receipt_note}]}] |
| summary{ready, out_of_stock, received, not_received} |

**오류 응답**

이 API만의 오류는 없습니다.

이 밖에 관리자 API 공통 오류, INTERNAL_ERROR (2.4 참고)

### API-MKT-11 품목 회신 변경

**POST** /api/admin/market/visits/{visitId}/replies

| 마감된 방문의 취합표 줄마다 준비 가능·품절을 회신합니다. 품절로 회신한 품목은 바로 취소되고, 요청한 주민에게 키오스크 상태와 문자로 알립니다. 대체품은 제안하지 않습니다(v3 — 결제를 미리 받지 않기 때문). 화면 MA-SC-09 마트 대시보드 (마트 담당자) 호출 주체 마트 담당자 근거 팀결정 5.2 ④, v3 개정 ③ |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Path** | visitId |
| **Body** | replies[{line_key, status: READY │ OUT_OF_STOCK, mart_note(선택), item_ids: 일부 주민만 적용}] ※ v3 — SUBSTITUTE(대체품) 회신 삭제. 품절로 회신하면 해당 품목은 바로 취소됩니다. |
| **Header** | Authorization: Bearer {관리자 토큰} |

**응답**

| **반환 데이터** |
| --- |
| updated_item_count |
| notified_count |
| item_status_counts |

**오류 응답**

| **error_code** | **HTTP** | **상황** |
| --- | --- | --- |
| **VISIT_NOT_CLOSED** | 409 | 요청 마감 전 (마감 후 회신) |
| **VALIDATION_FAILED** | 400 | status가 READY·OUT_OF_STOCK이 아님, 없는 line_key |
| **ALREADY_PROCESSED** | 409 | 수령 기록이 끝난 품목 |

이 밖에 관리자 API 공통 오류, INTERNAL_ERROR (2.4 참고)

### API-MKT-12 수령 기록 변경

**POST** /api/admin/market/visits/{visitId}/receipts

| 방문일에 주민별로 받았는지를 한 번에 기록합니다. 결제 여부는 기록하지 않습니다. 화면 MA-SC-09 마트 대시보드 (마트 담당자 · 방문일 수령) 호출 주체 마트 담당자 근거 팀결정 5.2 ⑥ |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Path** | visitId |
| **Body** | records[{item_id, result: received │ not_received, received_quantity(선택), note(선택)}] ※ v3 — on_site_substitute_accepted 삭제. 방문일 현장에서 다른 물건을 사는 것은 시스템 밖 거래이므로 기록하지 않습니다. |
| **Header** | Authorization: Bearer {관리자 토큰} Idempotency-Key: {중복방지키} |

**응답**

| **반환 데이터** |
| --- |
| recorded_count |
| item_status_counts |

**오류 응답**

| **error_code** | **HTTP** | **상황** |
| --- | --- | --- |
| **VALIDATION_FAILED** | 400 | 방문일 전, 이 방문의 품목이 아님 |
| **IDEMPOTENCY_KEY_REUSED** | 409 | 같은 키·다른 내용 |
| **VISIT_NOT_CLOSED** | 409 | 요청 마감 전 |

이 밖에 관리자 API 공통 오류, INTERNAL_ERROR (2.4 참고)

### API-MKT-13 방문 일정 수정·완료·취소 변경

**PATCH** /api/admin/market/visits/{visitId}

| 방문 일정의 도착 시간 문구·받는 곳·요청 마감 시각을 고치거나, 방문을 완료(DONE)·취소(CANCELLED)합니다. 보낸 항목만 바꿉니다(보내지 않은 항목은 그대로). 화면 MA-SC-09 마트 대시보드 (마트 담당자) 호출 주체 마트 담당자(자기 마트의 방문 일정만) 근거 팀결정 5.2 ⑥ |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Path** | visitId |
| **Body** | arrival_time_text(선택) pickup_place(선택, 100자 이하) order_deadline_at(선택, 지금보다 뒤) visit_status: OPEN │ CANCELLED │ DONE(선택) cancel_reason(visit_status = CANCELLED일 때 필수) |
| **Header** | Authorization: Bearer {관리자 토큰} |

**응답**

| **반환 데이터** |
| --- |
| visit_id · village_id · visit_date · mart_name · arrival_time_text · pickup_place · order_deadline_at |
| status{code,label} |

**오류 응답**

| **error_code** | **HTTP** | **상황** |
| --- | --- | --- |
| **RESOURCE_NOT_FOUND** | 404 | 없는 visitId |
| **PERMISSION_DENIED** | 403 | 마트 담당자가 아니거나 다른 마트의 방문 일정 |
| **VALIDATION_FAILED** | 400 | visit_status = CANCELLED인데 cancel_reason 없음 · pickup_place 100자 초과 · 정해진 값이 아닌 visit_status |
| **VALIDATION_FAILED** | 422 | order_deadline_at이 지금보다 앞 |

이 밖에 관리자 API 공통 오류, INTERNAL_ERROR (2.4 참고)

[백엔드 수정] 261110 — 서버 코드(app/api/market_admin.py update_visit)와 맞춰 고침: 경로를 POST …/{visitId}/status → PATCH …/{visitId}로, 완료·취소만 하던 API를 일정 수정까지 하는 API로 바꿈. 아래는 원래 명세에 있었으나 **서버에 아직 없는** 동작입니다 — 구현 여부 확인 필요: ① 취소 시 그 방문 일정의 요청 품목 일괄 취소 + 요청자 문자(MARKET_VISIT_CANCELLED) ② 이미 DONE·CANCELLED인 일정에 대한 ALREADY_PROCESSED(409) ③ 응답의 unrecorded_item_count · notified_count.

### API-MKT-14 품목 목록 관리 신규

**PUT** /api/admin/market/products

| 자주 찾는 품목을 한꺼번에 등록·수정합니다. G3 시드는 데이터 파트 CSV를 이 형식으로 넣습니다. 화면 MA-SC-09 마트 대시보드 (마트 담당자) 호출 주체 마트 담당자 근거 협의 D-2·D-6 |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Body** | products[{product_id(수정일 때), product_name, category, spec_capacity, spec_package, spec_count, spec_note, image_key, expected_unit_price, expected_price_as_of, is_active}] — 예상 단가는 주민에게 「약 ○○원」으로 보입니다(1.5 10번) |
| **Header** | Authorization: Bearer {관리자 토큰} Idempotency-Key: {중복방지키} |

**응답**

| **반환 데이터** |
| --- |
| created_count, updated_count, catalog_version |

**오류 응답**

| **error_code** | **HTTP** | **상황** |
| --- | --- | --- |
| **VALIDATION_FAILED** | 400 | 규격 항목(spec_capacity · spec_package · spec_count · spec_note)이 모두 비어 있음 |
| **IDEMPOTENCY_KEY_REUSED** | 409 | 같은 키·다른 내용 |

이 밖에 관리자 API 공통 오류, INTERNAL_ERROR (2.4 참고)

### 5.9.1 장바구니

상품을 하나씩 고를 때마다 저장하지 않고, 장바구니에 담아 두었다가 한 번에 신청합니다. 장바구니는 확정 전 상태라 제출 전 장바구니는 주민·방문 일정별로 하나만 둡니다. 모든 장바구니 API 응답에 cart_id가 들어가고, 주문 신청(API-MKT-04 · MVP-12)에는 이 번호만 보냅니다. 신청하면 그 장바구니는 submitted_request_id가 채워져 닫히고, 같은 방문일에 다시 담으면 새 장바구니(새 cart_id)가 생깁니다. 닫힌 cart_id로 다시 확정하면 새로 만들지 않고 처음 결과를 그대로 돌려줍니다.

| **API ID** | **기능** | **Method · Endpoint** | **누가** | **메모** |
| --- | --- | --- | --- | --- |
| **API-MKT-16** | 장바구니 담기 | POST /api/market/cart/items | 주민(verified) | visit_id · product_id 또는 free_text · quantity · unit_note. 같은 품목을 다시 담으면 수량을 더합니다. 제출 전 장바구니가 없으면 새로 만듭니다. 응답: cart_id · visit_id · items[{cart_item_id, product_id 또는 requested_name, quantity, unit_note, expected_unit_price, expected_amount}] · expected_total · expires_at |
| **API-MKT-17** | 장바구니 보기 | GET /api/market/cart | 주민(verified) | 제출 전 장바구니만 줍니다. 응답: carts[{cart_id, visit_id, visit_date, mart_name, items[…], expected_total{amount, label: "예상 가격", excluded_item_count}, expires_at}] — 방문일별 하나(1.5 10번) |
| **API-MKT-18** | 장바구니 수정·한 줄 빼기 | PATCH · DELETE /api/market/cart/items/{cartItemId} | 주민(verified) | PATCH는 수량·메모 변경, DELETE는 한 줄 빼기. 응답: cart_id · items[…] · expected_total. 닫힌(신청된) 장바구니는 고칠 수 없음(ALREADY_PROCESSED) |
| **API-MKT-20** | 장바구니 전체 비우기 (신규) | DELETE /api/market/cart?visit_id={visitId} | 주민(verified) | 그 방문일의 제출 전 장바구니에서 담긴 줄을 모두 뺍니다. 장바구니(cart_id)는 그대로 남습니다. 장바구니가 없거나 이미 비어 있어도 성공(같은 요청을 여러 번 보내도 결과가 같음). 응답: cart_id(없으면 null) · items = [] |
| **API-MKT-04** | 장바구니로 주문 신청(기존 API 확장) | POST /api/market/requests | 주민(verified) | cart_id를 보내면 장바구니 내용을 그대로 요청으로 만듭니다. 신청되면 그 장바구니는 submitted_request_id로 닫히고, 같은 cart_id가 다시 오면 처음 요청을 돌려줍니다. 이후 담기는 새 장바구니에 들어갑니다 |

제출 전 장바구니는 방문 일정의 요청 마감 시각까지만 유지하고, 마감이 지나면 자동으로 비웁니다. 닫힌 장바구니는 신청 기록 확인용으로 남깁니다. 자기 장바구니만 보고 고칠 수 있습니다.

### 5.9.2 목록에 없는 물건 요청

상품 목록에 없는 물건도 말로 적어 신청할 수 있습니다. 메모로 저장되고, 마트 담당자가 방문일에 보고 판단합니다.

| **구분** | **규칙** | **저장** | **화면** |
| --- | --- | --- | --- |
| **담기** | product_id 대신 free_text(주민이 말한 이름)와 수량·메모를 넣습니다 | market_request_item.requested_name · memo | 장바구니에 「목록에 없는 물건」으로 표시 |
| **신청** | 목록 밖 품목이 섞여 있어도 한 번에 신청됩니다 | 같은 요청 안에 줄로 들어갑니다 | 내 주문에서 함께 보입니다 |
| **회신** | 마트 담당자가 준비 가능·품절로 회신합니다 | item_status · mart_note | 품절이면 그 줄만 취소되고 문자로 알립니다 |
| **목록 후보** | 같은 이름이 여러 번 요청되면 목록에 넣을 후보로 모읍니다 | 집계는 요청 기록에서 계산합니다 | API-MKT-19 |

### API-MKT-19 목록에 없던 요청 품목 모아 보기

| **구분** | **내용** |
| --- | --- |
| **Method · Endpoint** | GET /api/admin/market/unlisted-items |
| **호출 주체** | 마트 담당자 · 이장님(조회) |
| **요청** | period(기간) · min_count(기본 3) · village_id(선택) |
| **응답** | items[{requested_name, count, last_requested_at, sample_memos[]}] — 요청 횟수가 많은 순서 |
| **오류** | 관리자 공통 오류 |
| **메모** | 집계는 저장하지 않고 요청 기록에서 계산합니다. 목록에 넣기로 하면 API-MKT-14(품목 관리)로 상품을 만듭니다 |

### 5.9.3 장바구니·주문 확인 화면

물건을 고르는 화면, 담은 것을 확인하는 화면, 신청을 마친 뒤 확인하는 화면을 나눕니다. 어르신이 「무엇을 주문했는지」를 세 번 확인할 수 있게 하는 것이 목적입니다.

| **화면** | **이름** | **무엇을 보는가** | **부르는 API** |
| --- | --- | --- | --- |
| **MA-SC-04** | 마트 주문하기 | 방문일과 상품 목록에서 물건과 개수를 고릅니다 | API-MKT-01 · 02 · 16 |
| **MA-SC-04(장바구니) (신설)** | 장바구니 확인 | 담은 물건과 개수를 한눈에 보고, 수량을 고치거나 뺍니다. 목록에 없는 물건은 「목록에 없는 물건」으로 따로 표시합니다 | API-MKT-17 · 18 |
| **MA-SC-04(최종 확인) (신설)** | 신청 전 마지막 확인 | 담은 내용을 읽어 주고 「이대로 신청할까요?」를 묻습니다 | API-MKT-04 (확정 전) |
| **MA-SC-05(주문 완료) (신설)** | 주문 완료 | 접수 번호와 신청한 품목·개수를 보여주고 읽어 줍니다 | API-MKT-04 응답 |
| **MA-SC-05** | 내 주문 확인 | 지난 주문과 오늘 주문을 보고, 마감 전이면 수량 변경·취소를 합니다 | API-MKT-05 · 06 |

| **단계** | **주민이 하는 일** | **서버가 하는 일 · API** | **확인 방법** |
| --- | --- | --- | --- |
| **담기** | 상품과 개수를 고른다 | 장바구니에 담고 지금 담긴 목록을 돌려줍니다 · API-MKT-16 | 담은 즉시 화면 위쪽에 「담은 물건 N개」로 보입니다 |
| **장바구니 보기** | 「장바구니 보기」를 누른다 | 담긴 품목·개수·메모를 줍니다 · API-MKT-17 | 품목마다 큰 글씨 한 줄. 읽어 주기 버튼으로 전체를 읽어 줍니다 |
| **고치기** | 수량을 바꾸거나 뺀다 | 해당 줄만 고칩니다 · API-MKT-18 | 고친 뒤 목록을 다시 보여줍니다 |
| **마지막 확인** | 「이대로 신청할까요?」에 「네」를 누른다 | 확정 전 내용을 그대로 저장 요청에 씁니다 · API-MKT-04 | 읽어 준 내용과 저장 요청 내용이 같아야 합니다 |
| **주문 완료** | 완료 화면을 본다 | 접수 번호와 품목 목록을 돌려줍니다 · API-MKT-04 응답 | 「무엇을 주문했는지」를 다시 읽어 줍니다 |
| **나중에 확인** | 「내 주문」을 누른다 | 본인 주문만 돌려줍니다 · API-MKT-05 | 방문일·품목·개수·상태(준비 중·품절·수령)를 봅니다 |

제출 전 장바구니는 주민·방문 일정마다 하나이고 요청 마감 시각까지만 유지합니다. 마감이 지나면 자동으로 비우고, 주민에게는 「주문할 수 있는 시간이 지났어요」로 안내합니다. 신청이 끝나면 그 장바구니는 닫혀 기록으로 남고 내용은 주문 기록으로 넘어갑니다. 같은 방문일에 다시 담으면 새 장바구니가 생깁니다(v15.2 문장 정리).

| **더 챙기는 것** | **내용** |
| --- | --- |
| **주문 완료 응답** | market_request_id(접수 번호) · visit_date · items[{product_name, quantity, package_unit, expected_unit_price, expected_amount, status}] · expected_total{amount, label: "예상 가격"} — 완료 화면과 읽어 주기에 그대로 씁니다 |
| **가격** | 물품마다 예상 단가를, 합계는 「예상 가격」으로 표시합니다. "가격은 조금 달라질 수 있어요."를 함께 읽어 줍니다(1.5 10번) |
| **문자를 못 본 주민** | 품절·방문 취소 문자를 못 봤어도 「내 주문」에서 같은 내용을 볼 수 있습니다(7장 25번) |
| **목록에 없는 물건** | 장바구니와 주문 완료 화면 모두 「목록에 없는 물건」으로 표시해 마트 회신을 기다린다는 것을 알려 줍니다 |

## 5.10 NTF · 문자 알림

문자는 업무 API가 상태를 바꿀 때 서버가 자동으로 예약·발송합니다. 발송 API를 따로 부르지 않고, 관리자는 발송 기록만 조회합니다. 품앗이는 요청자(모집자)와 지원자가 서로 다른 내용을 받으므로 아래 표에 나누어 적었습니다. v4에서 문자를 마감일 결과 1회로 줄였습니다(v4 개정 ⑧).

| **API ID** | **기능명** | **Method** | **호출 주체** | **화면 (누가 보는 화면인가)** |
| --- | --- | --- | --- | --- |
| **API-NTF-01** | 문자 발송 기록 조회 | **GET** | 역할별 범위 (1.3) | MA-SC-08(문자·로그) 문자·로그 확인 (역할별 범위) |

**자동 발송 이벤트**

| **event_type** | **언제 보내나 · 받는 사람** | **문자 내용 · 키오스크에서 다시 보는 곳** |
| --- | --- | --- |
| **HELP_CLOSED** | 지원 마감 시각이 되었을 때 (서버 자동) — 품앗이 문자의 기본 1회 받는 사람 : 요청자 (모집자) · 지원자 전원 | 요청자: 인원이 다 찼다는 사실 + 최종 지원자 명단 / 지원자: 할 일 · 날짜 · 시간대(오전·오후·종일) · 장소 · 요청자 이름 다시 보는 곳 : MA-SC-06 · MA-SC-07 |
| **HELP_UNDERFILLED** | 지원 마감 시각에 모집 인원이 차지 않았을 때 (서버 자동) 받는 사람 : 요청자(모집자) · 지원한 사람 전원 | 모집 인원과 실제 지원 인원을 알려주고, 인원이 모자라 이 일은 진행할 수 없다는 사실을 알립니다. 예: "5명을 모집했는데 3명이 지원해 인원이 모자랍니다. 이번 일은 진행하기 어렵습니다." 다시 보는 곳 : MA-SC-06 · MA-SC-07 |
| **HELP_ADJUSTED** | 요청자가 모집 내용을 바꿨을 때 (API-HLP-11) 받는 사람 : 이미 지원한 사람 전원 | 무엇이 어떻게 바뀌었는지 · 바뀐 일시·장소·인원. 바뀐 내용이 맞지 않으면 지원을 취소할 수 있다는 안내 다시 보는 곳 : MA-SC-06 · MA-SC-07 |
| **HELP_APPLICATION_CANCELLED** | 지원자가 스스로 지원을 취소했을 때 (API-HLP-07) 받는 사람 : 요청자(모집자) | 누가 지원을 취소해 현재 인원이 몇 명인지 다시 보는 곳 : MA-SC-06 |
| **HELP_CANCELLED** | 요청자가 모집을 취소했을 때 (API-HLP-08) 받는 사람 : 지원자 전원 | 모집이 취소되었다는 사실 · 취소한 사람은 요청자 다시 보는 곳 : MA-SC-06 · MA-SC-07 |
| **MARKET_OUT_OF_STOCK** | 마트 담당자가 품절로 회신했을 때 (API-MKT-11) 받는 사람 : 그 품목을 요청한 주민 전원 | 어떤 품목이 품절이라 그 줄만 취소되었다는 사실 · 다음 방문 때 다시 요청할 수 있다는 안내. 마트 담당자가 회신하면 서버가 대상자를 찾아 보냅니다 다시 보는 곳 : MA-SC-05 내 주문 확인 |
| **MARKET_VISIT_CANCELLED** | 마트 담당자가 방문 일정을 취소했을 때 (API-MKT-13) 받는 사람 : 그 방문 일정으로 요청한 주민 전원 + 그 마을 회원 전원(안내용) | 방문이 취소되어 요청이 모두 취소되었다는 사실 · 다음 방문 일정. 주문한 사람에게는 취소된 요청 내용을, 마을 회원에게는 방문이 없다는 사실을 보냅니다 다시 보는 곳 : MA-SC-04 · MA-SC-05 |
| **FEEDBACK_OVERDUE** | 이용 후기·건의가 90일 넘게 처리되지 않았을 때 받는 사람 : 이장님 | 문자가 아니라 관리자 화면 알림 다시 보는 곳 : MA-SC-10(후기·건의) 이용 후기·건의 |

| **발송 규칙sms 동의가 없거나 철회한 주민에게는 발송하지 않고 skipped_no_consent로 기록합니다.같은 event_type · 받는 사람 · 대상 기록에 중복 발송하지 않습니다.G3는 실제 발송 없이 기록만 남깁니다(status = mock).★ 문자는 보조 경로입니다. 같은 내용을 키오스크에서 항상 볼 수 있어야 합니다. 문자를 못 보는 주민은 키오스크에서 확인합니다.★ 문자에 개인 연락처 · 주소 · 자격 정보를 넣지 않습니다. 이름은 품앗이 당사자에게만 표시합니다.★ v4 — 품앗이 문자는 마감일 결과 1회를 기본으로 합니다. 지원이 들어올 때마다, 정원이 찰 때마다, 지원이 취소될 때마다 보내지 않습니다(HELP_APPLIED · HELP_FULL · HELP_APPLICATION_CANCELLED 삭제). 마감 전 변화는 키오스크 현황(API-HLP-15)에서 봅니다.★ 다만 모집이 취소되거나(HELP_CANCELLED) 일시 · 장소 · 작업 내용이 바뀌면(HELP_ADJUSTED) 지원자에게 곧바로 문자를 보냅니다. 이미 그날 일정을 비워 둔 사람이기 때문입니다.** |
| --- |

### API-NTF-01 문자 발송 기록 조회 신규

**GET** /api/admin/notifications

| 어떤 일로 누구에게 문자가 갔는지, 실패하거나 동의가 없어 건너뛴 건이 있는지 확인합니다. 전화번호는 가려서 보여줍니다. 화면 MA-SC-08(문자·로그) 문자·로그 확인 (역할별 범위) 호출 주체 역할별 범위 (1.3) 근거 품앗이 구체 내용(문자 발송), 팀결정 3.2 |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Query** | event_type(선택) status(선택): queued │ sent │ failed │ skipped_no_consent │ mock related_type, related_id(선택) from, to(선택), limit(기본 20), cursor |
| **Header** | Authorization: Bearer {관리자 토큰} |

**응답**

| **반환 데이터** |
| --- |
| items[{notification_id, event_type, recipient_display_name, phone_masked, template_code, related_type, related_id, status, scheduled_at, sent_at, failure_reason}] |
| next_cursor |

**오류 응답**

이 API만의 오류는 없습니다.

이 밖에 관리자 API 공통 오류, INTERNAL_ERROR (2.4 참고)

## 5.11 LOG · SYS · 실행 로그·상태 점검

실행 단계와 오류를 추적하고, 시연 전 서버·시드 상태를 확인합니다.

| **API ID** | **기능명** | **Method** | **호출 주체** | **화면 (누가 보는 화면인가)** |
| --- | --- | --- | --- | --- |
| **API-LOG-01** | 실행·오류 로그 조회 | **GET** | 지자체 담당자 · 이장님(범위 내) | MA-SC-08(문자·로그) 문자·로그 확인 (지자체 담당자 · 이장님) |
| **API-SYS-01** | 상태 점검 | **GET** | 누구나 (인증 없음) | 화면 없음 (운영 점검용 · 브라우저로 직접 호출) |

### API-LOG-01 실행·오류 로그 조회 변경

**GET** /api/admin/audit-logs

| 권한 범위의 실행 단계와 오류, 회원 정보 조회·갱신 기록을 조회합니다. 화면 MA-SC-08(문자·로그) 문자·로그 확인 (지자체 담당자 · 이장님) 호출 주체 지자체 담당자 · 이장님(범위 내) 근거 MA-FR-024 |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **Query** | session_id / request_id / member_id(선택) log_type(선택): operator_action │ system_error │ usage result(선택) from, to, limit(기본 20), cursor |
| **Header** | Authorization: Bearer {관리자 토큰} |

**응답**

| **반환 데이터** |
| --- |
| logs[{log_type, stage, actor, role, at, result, error_code, target_ref}] |
| log_write_failures |

**오류 응답**

이 API만의 오류는 없습니다.

이 밖에 관리자 API 공통 오류, INTERNAL_ERROR (2.4 참고)

| 로그 종류별 보존기간·조회 권한은 미결정입니다(7장). 추천안: 운영자 처리 기록 1년·수정 불가, 시스템 오류·이용 통계 원본 30~90일. |
| --- |

### API-SYS-01 상태 점검 신규

**GET** /api/health

| 서버·DB·모델 연결 상태와 시드 데이터 버전을 확인합니다. 발표 전 리허설과 Mock → 실서버 전환 확인에 씁니다. 화면 화면 없음 (운영 점검용 · 브라우저로 직접 호출) 호출 주체 누구나 (인증 없음) 근거 협의 D-8·F-9 |
| --- |

**요청**

| **구분** | **내용** |
| --- | --- |
| **—** | 없음 |

**응답**

| **반환 데이터** |
| --- |
| status: ok │ degraded |
| db, model_endpoint, sms_provider: ok │ error │ mock |
| seed_version, api_version = "2.0" |
| server_time |

**오류 응답**

이 API만의 오류는 없습니다.

이 밖에 INTERNAL_ERROR (2.4 참고)

## 5.12 관리자 화면 — 대시보드와 권한

### API-DSH-01 마을 현황 대시보드

| **구분** | **내용** |
| --- | --- |
| **Method · Endpoint** | GET /api/admin/dashboard/village |
| **호출 주체** | 이장님(담당 마을) |
| **요청** | village_id · date_from · date_to(기본 오늘부터 14일) |
| **응답** | help{recruiting, full, closed_underfilled, completed, upcoming[{help_request_id, task, work_date, headcount, applied_count}]} · market{open_visits[{visit_id, visit_date, order_deadline_at, request_count}], out_of_stock_count} · feedback{new_count, in_review_count} · updated_at |
| **오류** | 관리자 공통 오류 |
| **메모** | 숫자는 모두 기록에서 계산합니다. 이장님은 여기서 보기만 하고 모집·지원에 관여하지 않습니다 |

### 5.12.1 역할별 권한

관리자 화면은 하나로 만들고 역할에 따라 보이는 메뉴를 나눕니다. 이장님 화면이 가장 넓고, 마트 담당자와 지자체 담당자는 자기 일에 필요한 것만 봅니다.

| **역할** | **볼 수 있는 것** | **할 수 있는 것** | **못 하는 것** |
| --- | --- | --- | --- |
| **이장님** | 마을 대시보드, 품앗이 현황, 공동구매 현황, 이용 후기·건의 | 현황 조회, 후기·건의 처리, 목록에 없던 요청 품목 보기 | 모집·지원 수정, 주민 개인 정보 열람 |
| **마트 담당자** | 자기 마트의 방문 일정, 품목별 취합, 주민별 수령 목록, 품목 관리 | 방문 일정 등록·취소, 품목 회신(준비·품절), 수령 기록, 품목 목록 관리 | 다른 마트 자료, 품앗이, 주민 개인 정보 |
| **지자체 담당자** | 회원 정보(보호 항목 포함), 정보 수정 요청, 동의 철회 요청, 공지·복지 자료 | 회원 등록·정보 수정, 비밀번호 초기화·잠금 해제, 공지·복지 등록·검토·게시 | 마트 회신, 품앗이 모집·지원 변경 |

지자체 담당자만 주민 개인 정보를 읽고 고칠 수 있습니다. 보호 항목(소득·장애 등)은 권한을 따로 받은 담당자와 protected_info 동의가 함께 있을 때만 보입니다. 누가 언제 무엇을 보고 고쳤는지는 실행 로그에 남습니다.

| **API ID** | **기능** | **Method · Endpoint** | **메모** |
| --- | --- | --- | --- |
| **API-ACC-02** | 허용 메뉴·동작 조회(확장) | GET /api/admin/me/permissions | 역할과 함께 화면 단위 권한(dashboard·market·help·member·notice)을 돌려줍니다 |
| **API-ACC-05** | 담당 마을 목록 (신규) | GET /api/admin/villages | 로그인한 계정이 볼 수 있는 마을 번호·이름(드롭다운용) |
| **API-MBR-03** | 회원 정보 조회 | GET /api/admin/members/{memberId} | 지자체 담당자만. 보호 항목은 권한·동의가 있을 때만 값이 옵니다 |
| **API-MBR-04** | 회원 정보 수정 | PATCH /api/admin/members/{memberId} | 지자체 담당자만. 바뀐 항목·사유·담당자를 이력에 남깁니다 |
| **API-MBR-05** | 비밀번호 초기화·잠금 해제 | POST /api/admin/members/{memberId}/pin-resets | 지자체 담당자만. 3단계 잠금(1.5 #2)에서 계정 잠금을 푸는 경로 |

# 6. v1 → v2 API 대응표

v1 API가 v2에서 어떻게 되었는지 정리했습니다. 프론트 화면-엔드포인트 매핑표(F-1)를 고칠 때 사용합니다.

| **v1** | **v2** | **처리** |
| --- | --- | --- |
| **ACC · SES · CNS · NTC · STS · LOG** |  |  |
| **API-ACC-01, API-ACC-02** | **API-ACC-01, API-ACC-02** | 아이디·비밀번호 로그인, 역할 3종 |
| **API-ACC-03 성함 후보 확인** | **삭제** | 이름을 본인 확인에 쓰지 않음 |
| **API-SES-01~05** | **API-SES-01~05** | intent·draft·STT 신뢰도·정보판 항목 반영 |
| **API-CNS-01~03** | **API-CNS-01~03** | 동의 목적 변경, 처리자 지자체 담당자 |
| **API-NTC-01~11** | **API-NTC-01~11** | 호출 주체 이름, 목록 기본 4개, 근거 필드 |
| **API-STS-01** | **API-STS-01** | 조회 대상 종류 추가 · v15.4 복지 관심·요청 단위 요약 추가 |
| **API-LOG-01** | **API-LOG-01** | 로그 종류 필터 추가 |
| **INF** |  |  |
| **— (MVP-17 요약표에만 있었음)** | **API-INF-07** | 복지 정보 목록·내용 본문 등록 (v15.4) |
| **—** | **API-INF-08 · API-INF-09** | 복지 관심 등록·취소 신규 (v15.4) |
| **PRF-03 선택 프로필 입력 (삭제)** | **API-INF-10** | 맞춤 안내 부족 조건에 한해 주민 입력을 다시 엶 — 가구·농업 등, 별도 보호 정보 제외 (v15.5) |
| **PRF → MBR** |  |  |
| **PRF-01 내 정보 불러오기** | **API-MBR-10** | 자격 정보 값 표시 안 함 |
| **PRF-02 기본 프로필 등록** | **API-MBR-01** | 지자체 담당자 전용, 초기 비밀번호·연락처·동의 포함 |
| **PRF-03 선택 프로필 입력** | **삭제 → API-MBR-04** | 주민 직접 입력 없음, 지자체 갱신 |
| **PRF-04 프로필 정정** | **API-MBR-04, API-MBR-07** | 갱신은 지자체, 주민은 수정 요청 |
| **HLP** |  |  |
| **API-HLP-01 요청 초안 검사** | **API-HLP-01** | 모집자 입력 항목으로 변경, 도구 대여 유형 삭제 |
| **API-HLP-02 요청 접수** | **API-HLP-02** | 검토 대기 → 바로 모집 중 |
| **API-HLP-03 공개 요청 목록** | **API-HLP-03** | 본인 확인 시 도움 받은 사람 우선 정렬 |
| **API-HLP-04 참여 신청** | **API-HLP-05** | 의사 접수 → 즉시 지원 확정 |
| **API-HLP-05·06 진행 보기** | **API-HLP-06** | 모집자·지원자 상세 하나로 합침 |
| **API-HLP-07 조정안 동의·거절** | **삭제** | 조정안 단계 없음 |
| **API-HLP-08 참여 철회** | **API-HLP-07** | 마감 전 즉시 취소, 마감 뒤 취소 불가(HELP_DEADLINE_PASSED · v15.2) |
| **API-HLP-09 변경 요청** | **API-HLP-08, API-HLP-11** | 요청자가 모집 내용 수정 또는 취소 |
| **API-HLP-10 완료 확인·문제 알림** | **API-HLP-09** | 문제 알림 → 이용 후기·건의 |
| **API-HLP-11 관리 목록** | **API-HLP-10** | 전체 일정 보기 |
| **API-HLP-12 공개 검토** | **삭제** | 사전 검토 없음 |
| **API-HLP-13·14 조정안·철회 처리** | **API-HLP-11** | 요청자의 모집 내용 수정(API-HLP-11) 하나로 합침 |
| **API-HLP-15 완료·문제 기록** | **API-HLP-12, API-HLP-14** | 완료 처리 / 후기·건의 처리 |
| **API-HLP-16 통보·수신 기록** | **API-NTF-01** | 자동 문자 발송 기록 |
| **MKT** |  |  |
| **API-MKT-01 열린 주문 회차** | **API-MKT-01** | 회차 → 트럭 방문 일정 |
| **API-MKT-02 회차 상품 안내** | **API-MKT-02** | 자주 찾는 품목, 규격 4항목(D-2) |
| **API-MKT-03·04 주문 초안·접수** | **API-MKT-03·04** | 목록에 없는 물건 요청 허용, 재주문·전량 조건 삭제 |
| **API-MKT-05 변경·취소·대기 동의** | **API-MKT-06 (대체품 응답 API는 v3에서 삭제)** | 마감 전 변경·취소. 대기 동의 삭제 (대체품 응답 API는 v3에서 삭제) |
| **API-MKT-06 내 주문 상태** | **API-MKT-05** | 결제·환불 상태 삭제 |
| **API-MKT-07 실제 수령 기록** | **API-MKT-12** | 마트 담당자가 방문일에 일괄 기록 |
| **API-MKT-08 회차 생성** | **API-MKT-07** | 방문 일정 등록 (마트 담당자) |
| **API-MKT-09 회차 마감·전달본** | **삭제** | 마감 시각에 자동 처리 |
| **API-MKT-10 주문 취합** | **API-MKT-09** | 방문일 품목별 취합표 |
| **API-MKT-11 전달본 조회** | **삭제** | 마감 후 고정된 취합표로 대체 |
| **API-MKT-12 마트 주문 관리 목록** | **API-MKT-08, API-MKT-10** | 방문 일정 목록 / 주민별 수령 목록 |
| **API-MKT-13·14 공급 회신·배정** | **API-MKT-11** | 준비·품절 회신 |
| **API-MKT-15 마감 후 변경 회신** | **삭제** | 마감 후 변경은 현장에서 마트 직원이 처리 |
| **API-MKT-16·17 결제·환불 기록** | **삭제** | 결제·환불은 마트 직원 현장 처리 |
| **EQP** |  |  |
| **EQP-01~05** | **삭제** | 농기계 조회·요청(MA-FR-208)은 MVP 이후, 실제 대여 연계는 고도화 (제안서 5.2) |

# 7. 확인 필요 항목

v14에서 새로 생긴 확인 항목입니다. 이전 항목은 「확인·결정 사항 관리대장」을 봅니다.

| **항목** | **지금 임시안** | **정해지면 바뀌는 곳** |
| --- | --- | --- |
| 터치로 바꾸는 기준값 | 얼굴 인식 실패 횟수·음성 인식 신뢰도 기준 미정 (1.6) | APP_CONFIG 키, KIOSK_SESSION.fallback_reason 판정 |
| 얼굴 인식 로그인 API | G3 이후, 도입 관문 미정 | API-ACC 추가, identity_method = FACE |
| 예상 단가 갱신 주기·표시 | 마트 담당자가 API-MKT-14에서 입력. 값이 없으면 「가격 미정」 | expected_price_as_of가 오래된 품목의 표시 방식 |
| 이장님 공지 검토를 게시 조건으로 둘지 | 임시안: 선택 — 지자체 담당자 검토만으로도 게시 가능. 이장님 검토 기록이 있으면 함께 표시 | API-NTC-08 · API-NTC-09 게시 조건(NOTICE_NOT_PUBLISHABLE) |
| TTS·AI 채팅 경로 통합 (v15.2) | MVP는 /api/tts · /api/ai/chat 유지. G3 이후 API-SES-02·03으로 통합 | M4 보조 경로 · API-SES-02·03 · 프론트 chat.js · speak.js |
| 마감 뒤 지원 취소 (v15.2) | 불가 확정(팀 결정 2026-09-24). 작업 전날 몸이 안 좋은 경우 등 다시 허용할지는 10월 1일 이후 검토 | API-HLP-07 · MVP-14 · 오류표 HELP_DEADLINE_PASSED |
| AI 채팅 실제 모델 연결 (v15.2) | 실서버 모델이 mock — 10월 1일 시연 때 실제 모델 여부 확인 중 | M4 보조 경로 /api/ai/chat · 시연 대본 |
| 내 신청 현황 화면을 넣는 관문 (v15.4) | 임시안: G4(11/2). G3 「내 주문」·「내 기록」은 전용 API(MVP-10·13·19) 유지(PRD MA-FR-404) | 1부 M4 · 프론트 화면 편성 — 정할 곳 PM·Front |
| 복지 관심 등록의 PRD 근거 (v15.4) | PRD v6.6은 새 FR ID를 만들지 않는 정책. 임시로 MA-FR-404(서비스 진행상태 통합 조회)에 붙임 | PRD 5.기능요구사항 MA-FR-404 설명·완료 조건 — 정할 곳 PM |
| 대상 지역이 없는 사업 처리 (v15.4) | 어느 마을에도 보여주지 않음. API-INF-03에서 대상 지역을 필수로 받을지 함께 결정 | API-INF-03 검증 · API-INF-07~09 노출 범위 — 정할 곳 Data·Back |
| 신청 기간이 끝난 사업의 관심 등록 (v15.4) | 막지 않고 APPLICATION_CLOSED로 표시. 막기로 하면 맞는 기존 코드가 없어 409 오류 코드(예: PROGRAM_CLOSED)를 새로 만들어야 함 | API-INF-08 처리 규칙 · 2.3 오류 코드표 — 정할 곳 PM |
| 공용 화면의 복지 관심 목록 노출 (v15.4) | 사업 제목(예: 장애인·저소득 대상 사업)이 큰 글씨로 보이면 개인 사정이 드러날 수 있음. 임시안: 그대로 표시, 음성에서는 사업 제목 대신 「관심 사업 ○건」만 먼저 읽음 | API-STS-01 sentences · MA-SC-02 화면 — 정할 곳 PM·UI·UX |
| 농기계 신청 현황 (v15.4) | 넣지 않음. MA-FR-208 편성 시 service_type = equipment 추가(응답 구조는 바뀌지 않음) | API-STS-01 종류별 값 표 · 3장 — 정할 곳 PM |
| 회원 탈퇴·동의 철회 때 관심 기록 처리 (v15.4) | 북마크는 맞춤 비교에 쓰지 않으므로 welfare_matching 동의 대상 아님. 회원 삭제 시 함께 삭제 | 데이터 보존 정책 · API-CNS-03 — 정할 곳 PM·Data |
| 끝난 신청 조회 기간 (v15.4) | status.recent_days = 30일 | 설정값 — 정할 곳 PM |
| 맞춤 안내 조건 값의 키오스크 표시 범위 (v15.5) | [백엔드 수정] 261102 — PM 결정: 그대로 둠. API-INF-10 GET은 is_protected 줄만 빼고 소득(income) 값도 그대로 키오스크로 돌려준다 | API-INF-10 GET 응답 범위 — 결정 완료(PM, 2026-11-02) |
| 주민이 직접 넣을 수 있는 분류 (v15.5) | [백엔드 수정] 261102 — PM 결정: 지금처럼 6개 분류(special_protection 제외) 전부 받음. 상세 경제·수급 조건은 비교 로직이 생길 때 다시 합의 | API-INF-10 category_code 목록 — 결정 완료(PM, 2026-11-02) |
| 맞춤 안내 조건 값 저장에 동의가 필요한지 (v15.5) | [백엔드 수정] 261102 — PM 결정: welfare_matching 동의 확인을 켠다. 다만 동의를 받는 화면이 아직 없어 바로 켤 수 없고, 준비되는 대로 API-INF-10 GET·PUT에 동의 확인(CONSENT_REQUIRED)을 추가함 | API-INF-10 오류 응답(CONSENT_REQUIRED 추가) — 방향 결정 완료(PM, 2026-11-02), 구현 대기 |
| 주민 입력 값의 변경 이력 (v15.5) | [백엔드 수정] 261102 — PM 결정: 변경 이력을 남긴다. member_history는 아직 코드에 없는 테이블이라, 대신 audit_log에 detail 칼럼을 추가해 "이전 값 → 새 값"을 저장함(app/models/mvp.py AuditLog.detail, app/api/welfare.py save_category_value) | API-INF-10 처리 규칙 · 9.2 CRUD — 결정·구현 완료(2026-11-02) |
| 프론트 화면 이름 「내 정보 > 복지 관심」 (v15.5) | 「복지 관심」은 v15.4의 관심 등록(북마크 · API-INF-08·09 · 3.11)과 이름이 같아 헷갈림. 명세는 「MA-SC-02 (키오스크 · 내 정보)」로 적음. 임시안: 화면 이름을 「맞춤 안내 답」 등으로 바꿈 | 8장 화면 목록 · 프론트 화면 이름 — 정할 곳 Front·PM |

# 부록 C. 10월 1일 이후로 옮긴 것 — 공지·복지 자료 수집

# 8. 화면 목록

각 API가 어느 화면에서 불리는지 정리했습니다. v15부터 화면 번호는 PRD v6.3의 MA-SC-01~11만 씁니다. v14에서 따로 번호를 붙였던 화면은 아래처럼 PRD 화면의 하위 상태로 흡수했습니다: 대기 화면 → MA-SC-01(대기), 장바구니·신청 전 마지막 확인 → MA-SC-04(장바구니)·MA-SC-04(최종 확인), 주문 완료 → MA-SC-05(주문 완료), 관리자 로그인·회원 관리·문자·로그·사업 정보 관리 → MA-SC-08(로그인)·MA-SC-08(회원 관리)·MA-SC-08(문자·로그)·MA-SC-08(사업 정보), 이용 후기·건의 → MA-SC-10(후기·건의), 복지 정보·내 신청 현황 → MA-SC-02(복지 정보)·MA-SC-02(내 신청 현황)(v15.4). MA-SC-11(농기계)은 MVP 이후로 옮겼습니다. 프론트의 화면–엔드포인트 매핑표(F-1)와 대조해 확정합니다.

| **화면 ID** | **화면 이름** | **쓰는 사람** | **무엇을 하는 화면** | **이 화면에서 부르는 API** |
| --- | --- | --- | --- | --- |
| **MA-SC-08(로그인)** | 관리자 로그인 | 관리자 3역할(지자체·이장님·마트) | 아이디·비밀번호로 로그인하고 역할에 맞는 메뉴를 받는다 | API-ACC-01, API-ACC-02, API-ACC-05 |
| **MA-SC-01** | 시작·본인 확인 | 주민 (키오스크) | MVP: 대기 화면을 터치해 시작하고 생년월일+4자리 번호를 눌러 확인합니다. 최종: 사람이 감지되면 자동으로 넘어오고 얼굴로 누구인지 찾으며, 안 되면 생년월일+번호로 확인합니다(1.6). 회원이 아니면 이 화면에서 얼굴을 등록하고 이름·생년월일을 넣어 회원 신청을 합니다(최종). | API-SES-01, API-ACC-03, API-MBR-11 |
| **MA-SC-02** | 대화·공지 | 주민 (키오스크) | 인사·대화, 공지 목록/상세/읽기/질문, 복지 정보 보기·관심 등록, 내 신청 현황, 내 정보(맞춤 안내 조건 답 확인), 정보 수정 요청, 이용 후기·건의 | API-SES-02~05, API-NTC-01~04, API-STS-01, API-MBR-07·10, API-CNS-01, API-INF-02, API-INF-07~10, API-HLP-09 |
| **MA-SC-03** | 맞춤 안내 (G5) | 주민 (키오스크) | 회원 정보와 사업 조건을 비교해 해당될 수 있는 복지를 안내하고, 모르는 조건은 물어서 저장한다 | API-INF-01, API-INF-10 |
| **MA-SC-04** | 마트 주문하기 | 주민 (키오스크) | 트럭 방문일과 상품·예상 단가를 보고 물건과 개수를 고릅니다. MVP는 터치, 최종은 말로 주문하고 안 되면 터치(1.6). | API-MKT-01~04 |
| **MA-SC-04(장바구니)** | 장바구니 | 주민 (키오스크) | 담은 물건과 개수를 보고 수량을 고치거나 뺀다. 목록에 없는 물건은 따로 표시한다 | API-MKT-17, API-MKT-18, API-MKT-20 |
| **MA-SC-04(최종 확인)** | 신청 전 마지막 확인 | 주민 (키오스크) | 담은 내용을 읽어 주고 「이대로 신청할까요?」를 묻는다 | API-MKT-04 |
| **MA-SC-05** | 내 주문 확인 | 주민 (키오스크) | 내가 요청한 품목의 상태를 보고 마감 전에 바꾸거나 취소한다 | API-MKT-05, API-MKT-06 |
| **MA-SC-05(주문 완료)** | 주문 완료 | 주민 (키오스크) | 접수 번호와 신청한 품목·개수를 보여주고 읽어 준다 | API-MKT-04 응답 |
| **MA-SC-06** | 품앗이 모집하기 | 주민 · 요청자 (키오스크) | 일손을 모집하고, 지원 현황을 보고, 모집 내용을 바꾸거나 취소하고, 결과를 보고·정정한다 | API-HLP-01~02, API-HLP-06, API-HLP-08, API-HLP-11~12, API-HLP-15, API-HLP-18 |
| **MA-SC-07** | 품앗이 보기·지원 | 주민 · 지원자 (키오스크) | 모집 중인 품앗이를 보고 지원하거나 취소하고, 내 품앗이 기록을 본다 | API-HLP-03~07, API-HLP-15 |
| **MA-SC-08** | 공지 관리 | 이장님 · 지자체 담당자 | 지자체 담당자는 공지를 쓰고·검토하고·게시·중단하고 이력을 본다. 이장님은 담당 마을 공지를 검토만 한다 | API-NTC-05~11 |
| **MA-SC-09** | 마트 대시보드 | 마트 담당자 (이장님 조회) | 방문 일정 등록, 품목별 취합표, 주민별 수령 목록, 회신·수령 기록 | API-MKT-07~14 |
| **MA-SC-10** | 품앗이 현황 보기 | 이장님 (이장님 조회) | 마을 전체 품앗이 모집·지원 현황을 보고, 인원 부족과 후기·건의를 확인한다 (조회 전용) | API-HLP-10 |
| **MA-SC-11** | 농기계 조회·요청 (MVP 이후) | 주민 (키오스크) | 농기계 사업소·기종을 보고 요청한다(MA-FR-208). v15 결정으로 MVP 이후로 옮겼다. | 최종 단계에서 추가 (이 명세에는 없음) |
| **MA-SC-08(회원 관리)** | 회원 관리 | 지자체 담당자 | 회원 등록·조회·갱신, 비밀번호 초기화, 정보 수정 요청·동의 철회 처리 | API-MBR-01~06, API-MBR-08~09, API-MBR-12, API-CNS-02~03 |
| **MA-SC-10(후기·건의)** | 이용 후기·건의 | 이장님 (작성 대행자 본인 건만) | 주민이 남긴 후기·건의를 확인하고 처리한다 | API-HLP-13, API-HLP-14 |
| **MA-SC-08(문자·로그)** | 문자·로그 확인 | 역할별 범위 (1.3) | 문자가 언제 누구에게 갔는지, 실행·오류 기록을 확인한다 | API-NTF-01, API-LOG-01 |
| **MA-SC-08(사업 정보)** | 사업 정보 관리 | 지자체 담당자 (이장님 조회) | 복지·지원 사업의 조건과 원문을 등록·수정하고 검색 색인을 갱신한다 | API-INF-03~06 |
| **MA-SC-01(대기)** | 대기 화면 | 아무도 없을 때 (키오스크) | 사람이 인식되기 전에 계속 떠 있는 화면입니다. 마을 이름 · 오늘 날짜 · 오늘 공지 1건 · 다음 트럭 오는 날 · 모집 중인 일손 수를 크게 보여주고, 아래에 「앞에 앉으시면 시작됩니다」를 둡니다. 개인 정보와 남은 시간 표시는 넣지 않습니다. 사람이 인식되면 이 화면이 꺼지고 MA-SC-02로 넘어갑니다. | API-SES-06 |

키오스크 화면(MA-SC-01~07)은 주민이 앉아 있을 때 보는 화면이고, 관리자 화면(MA-SC-08~10)은 웹 브라우저에서 역할별로 들어가 쓰는 화면입니다. 같은 API 조회 화면을 여럿이 쓰면 역할에 따라 보이는 범위가 다릅니다(1.3).

# 9. Table 목록과 API별 화면·CRUD

ERD를 고정하기 전 단계의 백엔드 설계안입니다. Table 이름과 항목은 팀 확인 후 확정합니다. C=만들기(INSERT) · R=읽기(SELECT) · U=고치기(UPDATE) · D=지우기(DELETE)입니다. 지우기(D)는 세션이 끝날 때 초안을 지우는 것 말고는 쓰지 않고, 취소·철회는 지우지 않고 상태를 바꿔 이력을 남깁니다.

**9.1 Table 목록 (36종 — 전체 50종은 데이터 사전 v15.5)**

| **Table** | **무엇을 담나** | **주요 항목** | **주로 쓰는 API** |
| --- | --- | --- | --- |
| **member** | 회원 기본 | **이름 · 마을 · 생년월일 · 성별 · 등록 상태 · 비밀번호(해시) · 실패 횟수 · 잠금 시각** | API-MBR-01~06·10, API-ACC-03, API-NTF-01, API-MKT-10 |
| **member_contact** | 회원 연락처 | **전화번호(문자 발송용). 지자체 담당자만 원본, 다른 역할은 가린 값** | API-MBR-01·03·04, API-NTF-01 |
| **member_category_value** | 회원 정보 분류별 값 | **11개 분류의 항목 값 · value_status(3.7) · source · last_confirmed_at** | API-MBR-01·03·04·10, API-INF-01·10 |
| **member_history** | 회원 정보 변경 이력 | **바뀐 항목 · 이전 값 · 새 값 · 바꾼 사람 · 시각 · 사유** | API-MBR-01·04·05·06 |
| **member_registration** | 키오스크 현장 등록 신청 | **이름 · 생년월일 · 얼굴 특징값(선택 · G4 이후) · 마을 · 상태(3.9) · 신청 시각 · 처리자** | API-MBR-11, API-MBR-12, API-MBR-01 |
| **info_change_request** | 정보 수정 요청 | **요청 주민 · 바꿔 달라는 내용 · 상태(3.6) · 연락 시각 · 처리 결과** | API-MBR-07~09, API-STS-01 |
| **consent** | 목적별 동의 | **welfare_matching · sms · protected_info · biometric · 동의 시각(동의했을 때만) · 철회 시각 — 회원·현장 신청 중 하나에만 연결** | API-MBR-01, API-CNS-01·03, API-INF-01, NTF 발송 판단 |
| **consent_withdrawal** | 동의 철회 요청·처리 | **철회 대상 목적 · 요청 시각 · 처리자 · 처리 시각** | API-CNS-01~03 |
| **admin_account** | 관리자 계정 | **아이디 · 비밀번호(해시) · 역할 · 담당 지역 · 담당 마을 · 소속 마트 · 사용 여부** | API-ACC-01, API-ACC-02, API-ACC-05 |
| **admin_session** | 관리자 토큰 | **토큰 · 발급 시각 · 만료 시각 · 계정** | API-ACC-01, API-ACC-02, API-ACC-05 |
| **kiosk_session** | 키오스크 세션 | **세션 ID · 단말 · 시작 방식(trigger) · 본인 확인 상태·방식(identity_method) · 진행 방식(input_mode) · 터치 전환 이유 · 연결된 회원** | API-SES-01~05, API-ACC-03, 개인 API 전체 |
| **session_turn** | 대화 턴 기록 | **turn_id · session_id · input_channel · intent · 처리 결과 · 실패 사유 · 발화 원문(실패한 건만)** | API-SES-02 (팀 결정: 인식·처리에 실패한 턴만 원문 저장) |
| **draft** | 대화로 채우는 중인 초안 | **draft_id · session_id · 종류 · 채워진 값 · 완성 여부 · 만료 시각 · 확정 결과 참조** | API-HLP-01, API-MKT-03 (팀 결정: DB에 저장하고 만료 시각으로 정리) |
| **welfare_program** | 사업 정보 | **사업 이름 · 제공 기관 · 원문 · 신청 방법 · 문의처 · 기준일** | API-INF-01~09, API-STS-01 |
| **welfare_interest** | 복지 관심 (v15.4) | **주민 · 사업 · 담은 시각 · 취소 시각 — 신청 여부는 저장하지 않음** | API-INF-07·08·09, API-STS-01 |
| **program_condition** | 사업 조건 | **나이 · 지역 · 가구 · 소득 등 조건 구조(D-1)** | API-INF-01, API-INF-03, API-INF-04 |
| **program_index** | 검색 색인 | **검색용 파생 자료 · 색인 버전 · 갱신 시각** | API-INF-02, API-INF-06 |
| **info_answer_log** | 안내 기록 | **질문 · 답한 근거(doc_ref) · 기준일 · match_level** | API-INF-01, API-INF-02 |
| **notice** | 공지 | **공지 ID · 종류(7.3 category) · 대상 마을 · 제공 기관 · 게시 상태 · 게시 기간** | API-NTC-01·05~10, API-SES-04 |
| **notice_version** | 공지 버전 | **버전 · 제목 · 원문 · 쉬운 설명 · 항목(행사일·장소·준비물 등) · 검토 상태** | API-NTC-0104·0609, API-SES-03 |
| **notice_qna** | 검토된 Q&A | **공지 버전 · 질문 · 답 · 검토자** | API-NTC-04, API-NTC-08 |
| **notice_event** | 공지 이력 | **작성 · 검토 · 게시 · 중단 · 조회 · 재생 · 질문 · 시각 · 결과** | API-NTC-0104·0611 |
| **help_request** | 품앗이 모집 | **요청자 · 할 일 · 일의 유형 · 신청날짜 · 시간대(오전·오후·종일) · 장소 · 모집 인원 · 필요 장비 · 기타 · 지원 마감 · 상태(3.1)** | API-HLP-0103·0508·10~12·15, API-STS-01, API-SES-04 |
| **help_application** | 품앗이 지원 | **모집 · 지원자 · 지원 시각 · 상태(3.2) · 참석·불참** | API-HLP-0307·1012·15, API-STS-01 |
| **help_request_event** | 품앗이 모집 상태 이력 | **help_request_event_id · help_request_id · 이전 상태 · 새 상태 · 바꾼 사람 · 사유 · 시각** | API-HLP-02·08·11·12 (팀 결정: 대상별로 나눔) |
| **help_application_event** | 품앗이 지원 상태 이력 | **help_application_event_id · application_id · 이전 상태 · 새 상태 · 바꾼 사람 · 사유 · 시각** | API-HLP-05·07·08·11·12 |
| **member_feedback** | 이용 후기·건의 | **작성자 · 대상 품앗이(선택) · 내용 · 상태(3.3) · 처리 기록 · 1년 보존** | API-HLP-09, API-HLP-13, API-HLP-14, API-STS-01 |
| **market_visit** | 마트 방문 일정 | **마을 · 방문일 · 도착 시간 안내 · 요청 마감 시각 · 상태(3.4)** | API-MKT-01·03·05·08~14, API-SES-04 |
| **market_product** | 자주 찾는 품목 | **품목 이름 · 규격 4항목 · 분류 · 사진(image_key) · 예상 단가·기준일 · 가상 자료 여부 · 사용 여부** | API-MKT-02·03·10·15 |
| **market_request** | 공동구매 요청 | **주민 · 방문 일정 · 요청 시각 (중복 방지는 market_cart.submitted_request_id)** | API-MKT-04·05·11, API-STS-01 |
| **market_request_item** | 요청 품목 | **품목 · 수량 · 규격 · 요청 당시 예상 단가 · line_key · 상태(3.5) · 마트 회신 메모 · 수령 결과 · 줄 버전** | API-MKT-0406·0914, API-STS-01 |
| **market_visit_event** | 마트 방문 일정 이력 | **market_visit_event_id · visit_id · 이전 상태 · 새 상태 · 바꾼 사람 · 사유 · 시각** | API-MKT-07·13 (팀 결정: 대상별로 나눔) |
| **market_request_event** | 공동구매 요청·품목 이력 | **market_request_event_id · market_request_id 또는 item_id · 이전 상태 · 새 상태 · 바꾼 사람 · 사유 · 시각** | API-MKT-04·06·11·12·13 |
| **notification** | 문자 발송 기록 | **event_type · 받는 사람 · 대상 기록 · 상태(queued·sent·failed·skipped_no_consent·mock) · 예약/발송 시각** | API-NTF-01 · 문자를 만드는 모든 API |
| **audit_log** | 실행·오류 로그 | **단계 · 실행 주체 · 역할 · 시각 · 결과 · 오류 코드 · 대상** | API-LOG-01 · 저장이 일어나는 모든 API |
| **app_config** | 설정값 | **지원 마감 시각 · 요청 마감 규칙 · 목록 기본 개수 등. 코드 수정 없이 바꾸는 값** | API-SES-01·04, API-HLP-01, API-MKT-07 |

**9.2 API별 화면 · Table · CRUD**

| **API ID** | **기능명** | **화면 (누가 보는 화면인가)** | **Table · 작업 (C 만들기 · R 읽기 · U 고치기 · D 지우기)** |
| --- | --- | --- | --- |
| API-ACC-01 | 관리자 로그인 (변경) | MA-SC-08(로그인) 관리자 로그인 (관리자 웹) | admin_account R · admin_session C · audit_log C · account_permission R · account_village R |
| API-ACC-02 | 허용 메뉴·동작 조회 | MA-SC-08(로그인) 관리자 로그인 (관리자 웹) | admin_account R · admin_session R · account_permission R · account_village R |
| API-ACC-05 | 담당 마을 목록 (신규) | MA-SC-08·09·10 관리자 웹 공통 | admin_account R · account_village R · village R |
| API-ACC-03 | 본인 확인 (변경) | MA-SC-01 시작·본인 확인 (키오스크) | member R · kiosk_session U · audit_log C · device_member_lock R/C/U · identity_attempt C |
| API-SES-01 | 세션 시작 | MA-SC-01(대기) 대기 화면 → MA-SC-01 시작·본인 확인 (키오스크) | kiosk_session C · app_config R · audit_log C · kiosk_device R · village R |
| API-SES-02 | STT 음성 인식 (말 → 글자) (변경) | MA-SC-02 대화·공지 (키오스크 · 모든 대화 화면 공통) | kiosk_session R · session_turn C · draft R · audit_log C |
| API-SES-03 | TTS 음성 합성 (글자 → 말) (변경) | MA-SC-02 대화·공지 (키오스크 · 모든 대화 화면 공통) | kiosk_session R · notice_version R(공지 읽기일 때) · audit_log C |
| API-SES-04 | 정보판 조회 (변경) | MA-SC-02 대화·공지 (키오스크 · 첫 화면 정보판) | kiosk_session R · notice R · market_visit R · help_request R · app_config R |
| API-SES-05 | 대화 종료 | MA-SC-02 대화·공지 (키오스크) | kiosk_session U · draft D · audit_log C |
| API-SES-06 | 대기 화면 정보 (신규) | MA-SC-01(대기) 대기 화면 (키오스크) | app_config R · notice R · notice_version R · market_visit R · help_request R (읽기만 · 개인 정보 없음) |
| API-SES-07 | 저장 결과 확인 (신규) | MA-SC-04·MA-SC-06 (키오스크) | draft R · help_request R · market_request R · pending_save R |
| API-CNS-01 | 동의 철회 요청 (변경) | MA-SC-02 대화·공지 (키오스크) | consent R · consent_withdrawal C · notification C(발송 중단 기록) · audit_log C |
| API-CNS-02 | 동의 철회 처리 대기 목록 (변경) | MA-SC-08(회원 관리) 회원 관리 (지자체 담당자) | consent_withdrawal R · member R |
| API-CNS-03 | 동의 철회 처리 결과 기록 (변경) | MA-SC-08(회원 관리) 회원 관리 (지자체 담당자) | consent_withdrawal U · consent U · audit_log C |
| API-MBR-01 | 회원 등록 (신규) | MA-SC-08(회원 관리) 회원 관리 (지자체 담당자) | member C · member_contact C · member_category_value C · consent C · member_registration U(REGISTERED로) · audit_log C · member_history C · village R |
| API-MBR-02 | 회원 목록 (신규) | MA-SC-08(회원 관리) 회원 관리 (지자체 담당자) | member R · audit_log C(조회 기록) |
| API-MBR-03 | 회원 상세 (신규) | MA-SC-08(회원 관리) 회원 관리 (지자체 담당자) | member R · member_contact R · member_category_value R · consent R · audit_log C(조회 기록) |
| API-MBR-04 | 회원 정보 갱신 (신규) | MA-SC-08(회원 관리) 회원 관리 (지자체 담당자) | member U · member_contact U · member_category_value U · member_history C · audit_log C |
| API-MBR-05 | 비밀번호 초기화·잠금 해제 (신규) | MA-SC-08(회원 관리) 회원 관리 (지자체 담당자) | member U(비밀번호·잠금) · member_history C · audit_log C · device_member_lock D · info_change_request U(잠금 해제 처리) |
| API-MBR-06 | 회원 정보 변경 이력 (신규) | MA-SC-08(회원 관리) 회원 관리 (지자체 담당자) | member_history R |
| API-MBR-07 | 정보 수정 요청 접수 (신규) | MA-SC-02 대화·공지 (키오스크) | kiosk_session R · info_change_request C · audit_log C |
| API-MBR-08 | 정보 수정 요청 목록 (신규) | MA-SC-08(회원 관리) 회원 관리 (지자체 담당자) | info_change_request R · member R |
| API-MBR-09 | 정보 수정 요청 처리 (신규) | MA-SC-08(회원 관리) 회원 관리 (지자체 담당자) | info_change_request U · member U(연결 처리) · audit_log C |
| API-MBR-10 | 내 정보 확인 (변경) | MA-SC-02 대화·공지 (키오스크) | member R · member_category_value R(자격 값 제외) |
| API-MBR-11 | 현장 회원 등록 신청 (신규) | MA-SC-01 시작·본인 확인 (키오스크 · 회원 신청) | member_registration C · consent C · member R(중복 확인) · audit_log C |
| API-MBR-12 | 현장 등록 신청 목록·처리 (신규) | MA-SC-08(회원 관리) 회원 관리 (지자체 담당자) | member_registration R · member_registration U(작성 중·반려) · audit_log C |
| API-INF-01 | 맞춤 안내 조회 (신규) | MA-SC-03 맞춤 안내 (키오스크 · G5) | member_category_value R · welfare_program R · program_condition R · info_answer_log C · program_target_area R |
| API-INF-02 | 공개 정보 질문 (신규) | MA-SC-02 대화·공지 (키오스크) | program_index R · welfare_program R · info_answer_log C |
| API-INF-03 | 사업 정보 등록 (신규) | MA-SC-08(사업 정보) 사업 정보 관리 (지자체 담당자) | welfare_program C · program_condition C · audit_log C · program_target_area C |
| API-INF-04 | 사업 정보 수정 (신규) | MA-SC-08(사업 정보) 사업 정보 관리 (지자체 담당자) | welfare_program U · program_condition U · audit_log C · program_target_area C/U |
| API-INF-05 | 사업 정보 목록 (신규) | MA-SC-08(사업 정보) 사업 정보 관리 (지자체 담당자 · 이장님 조회) | welfare_program R · program_condition R |
| API-INF-06 | 검색 색인 갱신 (신규) | MA-SC-08(사업 정보) 사업 정보 관리 (지자체 담당자) | welfare_program R · program_index U · audit_log C |
| API-INF-07 | 복지 정보 목록·내용 (= MVP-17) | MA-SC-02(복지 정보) 대화·공지 (키오스크) | welfare_program R · program_target_area R · village R · welfare_interest R |
| API-INF-08 | 복지 정보 관심 등록 (신규) | MA-SC-02(복지 정보) 대화·공지 (키오스크) | welfare_program R · program_target_area R · welfare_interest C/U · audit_log C |
| API-INF-09 | 복지 정보 관심 등록 취소 (신규) | MA-SC-02(복지 정보) · MA-SC-02(내 신청 현황) (키오스크) | welfare_program R · welfare_interest U · audit_log C |
| API-INF-10 | 맞춤 안내 조건 값 읽기·채우기 (신규) | MA-SC-02 대화·공지 (키오스크 · 내 정보) · MA-SC-03 맞춤 안내 (키오스크 · G5) | member_category_value R(GET)/C·U(PUT) · audit_log C(PUT) |
| API-NTC-01 | 유효 공지 목록 (변경) | MA-SC-02 대화·공지 (키오스크 · 공지 목록) | notice R · notice_version R · notice_event C(조회 기록) · notice_target_village R |
| API-NTC-02 | 공지 상세 | MA-SC-02 대화·공지 (키오스크 · 공지 상세) | notice_version R · notice_event C(조회 기록) |
| API-NTC-03 | 공지 재생 이벤트 기록 | MA-SC-02 대화·공지 (키오스크 · 공지 읽어 주는 중) | notice_version R · notice_event C(재생 기록) |
| API-NTC-04 | 공지 질문 (변경) | MA-SC-02 대화·공지 (키오스크 · 공지 상세) | notice_version R · notice_qna R · notice_event C(질문 기록) |
| API-NTC-05 | 역할별 공지 목록 | MA-SC-08 공지 관리 (지자체 담당자) | notice R · notice_version R |
| API-NTC-06 | 공지 초안 등록 | MA-SC-08 공지 관리 (지자체 담당자) | notice C · notice_version C · notice_event C · notice_target_village C |
| API-NTC-07 | 공지 수정(새 버전) | MA-SC-08 공지 관리 (지자체 담당자) | notice_version C(새 버전) · notice U · notice_event C · notice_target_village C/U |
| API-NTC-08 | 공지 검토 | MA-SC-08 공지 관리 (지자체 담당자) | notice_version U(검토 표시) · notice_qna C · notice_event C |
| API-NTC-09 | 공지 게시 | MA-SC-08 공지 관리 (지자체 담당자) | notice U(게시 상태) · notice_version R · notice_event C · notice_target_village R |
| API-NTC-10 | 공지 게시 중단 | MA-SC-08 공지 관리 (지자체 담당자) | notice U(중단) · notice_event C |
| API-NTC-11 | 공지 이력 조회 | MA-SC-08 공지 관리 (지자체 담당자) | notice_event R |
| API-STS-01 | 내 신청 현황 (변경) | MA-SC-02 대화·공지 (키오스크 · 내 신청 현황) | help_application R · help_request R · market_request R · market_request_item R · market_visit R · market_product R(품목 이름) · welfare_interest R · welfare_program R · info_change_request R · member_feedback R |
| API-HLP-01 | 모집 초안 작성 (변경) | MA-SC-06 품앗이 모집하기 (키오스크 · 요청자) | draft C/U · kiosk_session R · app_config R |
| API-HLP-02 | 모집 확정 (변경) | MA-SC-06 품앗이 모집하기 (키오스크 · 요청자) | draft R/D · help_request C · help_request_event C · audit_log C |
| API-HLP-03 | 품앗이 목록 (변경) | MA-SC-07 품앗이 보기·지원 (키오스크 · 지원자) | help_request R · help_application R(본인 지원 여부) · member R(도움 받은 이력) |
| API-HLP-04 | 내 품앗이 기록 (신규) | MA-SC-07 품앗이 보기·지원 (키오스크 · 내 품앗이 기록) | help_application R · help_request R |
| API-HLP-05 | 품앗이 지원 (변경) | MA-SC-07 품앗이 보기·지원 (키오스크 · 지원자) | help_request R(FOR UPDATE) · help_application C · help_application R(같은 날 같은 시간대 중복 확인) · help_application U(바꿔 지원 시 기존 취소) · audit_log C · help_application_event C |
| API-HLP-06 | 내 품앗이 상세 (변경) | MA-SC-06 / MA-SC-07 내 품앗이 상세 (키오스크 · 요청자·지원자 공용) | help_request R · help_application R |
| API-HLP-07 | 지원 취소 (변경) | MA-SC-07 품앗이 보기·지원 (키오스크 · 지원자) | help_application U · help_request R(FOR UPDATE)/U · help_application_event C · notification C · help_request_event C(정원 찬 모집이 다시 모집 중이 될 때) |
| API-HLP-08 | 모집 취소 (신규) | MA-SC-06 품앗이 모집하기 (키오스크 · 요청자) | help_request U · help_application U(일괄 취소) · help_request_event C · notification C · help_application_event C(지원 일괄 취소 기록) |
| API-HLP-09 | 이용 후기·건의 남기기 (신규) | MA-SC-02 대화·공지 (키오스크 · 이용 후기·건의) | member_feedback C · audit_log C |
| API-HLP-10 | 품앗이 전체 일정 (변경) | MA-SC-10 품앗이 현황 보기 (이장님) | help_request R · help_application R |
| API-HLP-11 | 모집 내용 수정 (신규) | MA-SC-06 품앗이 모집하기 (키오스크 · 요청자) | help_request R(FOR UPDATE)/U · help_application U · help_request_event C · notification C · audit_log C · help_application_event C(요청자 제외 기록) |
| API-HLP-12 | 품앗이 결과 보고 (변경) | MA-SC-06 품앗이 모집하기 (키오스크 · 요청자) | help_request U · help_application U(참석·불참) · help_request_event C · notification C · audit_log C · help_application_event C |
| API-HLP-13 | 이용 후기·건의 목록 (신규) | MA-SC-10(후기·건의) 이용 후기·건의 (이장님 · 작성 대행자) | member_feedback R · help_request R(취합 요약) · audit_log C(조회 기록) |
| API-HLP-14 | 후기·건의 처리 (신규) | MA-SC-10(후기·건의) 이용 후기·건의 (이장님) | member_feedback U · audit_log C |
| API-HLP-15 | 모집 현황 보기 (신규) | MA-SC-06 / MA-SC-07 (키오스크 · 요청자·지원자 공용) | help_request R · help_application R (읽기만 · 기록 남기지 않음) |
| API-MKT-01 | 다음 방문 일정 (변경) | MA-SC-04 마트 주문하기 (키오스크) | market_visit R |
| API-MKT-02 | 자주 찾는 품목 (변경) | MA-SC-04 마트 주문하기 (키오스크) | market_product R |
| API-MKT-03 | 요청 초안 작성 (변경) | MA-SC-04 마트 주문하기 (키오스크) | draft C/U · market_product R · market_visit R · market_product_alias R |
| API-MKT-04 | 요청 확정 (변경) | MA-SC-04 마트 주문하기 (키오스크) | draft R/D · market_request C · market_request_item C · market_request_event C · audit_log C · market_cart R/D · market_cart_item R/D |
| API-MKT-05 | 내 요청 보기 (변경) | MA-SC-05 내 주문 확인 (키오스크) | market_request R · market_request_item R · market_visit R |
| API-MKT-06 | 요청 품목 변경·취소 (변경) | MA-SC-05 내 주문 확인 (키오스크) | market_request_item U · market_request_event C · audit_log C |
| API-MKT-07 | 방문 일정 등록 (신규) | MA-SC-09 마트 대시보드 (마트 담당자) | market_visit C · audit_log C · market_visit_event C · mart R · village R |
| API-MKT-08 | 방문 일정 목록 (신규) | MA-SC-09 마트 대시보드 (마트 담당자 · 이장님 조회) | market_visit R · market_request_item R(건수) |
| API-MKT-09 | 품목별 취합표 (변경) | MA-SC-09 마트 대시보드 (마트 담당자 · 품목별 취합표) | market_request_item R · market_product R (취합 조회) |
| API-MKT-10 | 주민별 수령 목록 (신규) | MA-SC-09 마트 대시보드 (마트 담당자 · 주민별 수령 목록) | market_request R · market_request_item R · member R(이름만) |
| API-MKT-11 | 품목 회신 (변경) | MA-SC-09 마트 대시보드 (마트 담당자) | market_request_item U · market_request_event C · notification C · audit_log C |
| API-MKT-12 | 수령 기록 (변경) | MA-SC-09 마트 대시보드 (마트 담당자 · 방문일 수령) | market_request_item U · market_request_event C · audit_log C |
| API-MKT-13 | 방문 일정 수정·완료·취소 (변경) | MA-SC-09 마트 대시보드 (마트 담당자) | market_visit U · market_request_item U(취소 시) · notification C · audit_log C · market_visit_event C · market_request_event C(방문 취소로 품목 취소 기록) |
| API-MKT-14 | 품목 목록 관리 (신규) | MA-SC-09 마트 대시보드 (마트 담당자) | market_product C/U · audit_log C · market_product_alias C/U/D · mart R |
| API-MKT-16 | 장바구니 담기 (신규) | MA-SC-04 마트 주문하기 | market_cart C/U · market_cart_item C/U · market_product R · market_visit R |
| API-MKT-17 | 장바구니 보기 (신규) | MA-SC-04(장바구니) 장바구니 | market_cart R · market_cart_item R · market_product R |
| API-MKT-18 | 장바구니 수정·한 줄 빼기 (신규) | MA-SC-04(장바구니) 장바구니 | market_cart U · market_cart_item U/D |
| API-MKT-20 | 장바구니 전체 비우기 (신규) | MA-SC-04(장바구니) 장바구니 | market_cart R · market_cart_item D |
| API-MKT-19 | 목록에 없던 요청 품목 모아 보기 (신규) | MA-SC-09 마트 대시보드 | market_request R · market_request_item R |
| API-NTF-01 | 문자 발송 기록 조회 (신규) | MA-SC-08(문자·로그) 문자·로그 확인 (역할별 범위) | notification R · member R(이름·가린 번호) |
| API-LOG-01 | 실행·오류 로그 조회 (변경) | MA-SC-08(문자·로그) 문자·로그 확인 (지자체 담당자 · 이장님) | audit_log R |
| API-DSH-01 | 마을 현황 대시보드 (신규) | MA-SC-10 품앗이 현황 보기 | help_application R · help_request R · market_request_item R · market_visit R · member_feedback R |
| API-SYS-01 | 상태 점검 (신규) | 화면 없음 (운영 점검용 · 브라우저로 직접 호출) | app_config R (연결 점검만 · 업무 테이블 접근 없음) |
| API-SYS-02 | 확인 대기 목록 (신규) | MA-SC-08 관리 | pending_save R/U |

9.3 읽는 법 — audit_log C(기록 남기기)는 저장이 일어나는 모든 API에 붙습니다. notification C(문자 예약)는 4.10의 이벤트가 생기는 API에만 붙습니다. FOR UPDATE는 같은 줄을 동시에 고치지 못하게 잠그고 읽는다는 뜻으로, 품앗이 정원과 마트 요청 마감처럼 두 사람이 동시에 누를 수 있는 곳에만 씁니다. API-INF-09는 HTTP DELETE지만 행을 지우지 않고 cancelled_at을 채우므로 CRUD는 U입니다(v15.4). API-INF-10은 GET이 R, PUT이 C·U입니다(v15.5).
# v15.2 변경 목록 (2026-09-27 · 프론트 대조 회신 반영)

9/26 수정본(전체 API 86개)에 2026-09-27 결정을 반영한 판입니다.

| **#** | **바꾼 곳** | **바꾼 내용** | **근거** |
| --- | --- | --- | --- |
| 1 | 문서 정보 · M4 보조 경로 · M6 · API-SES-02 · API-SES-03 · 7장 | 읽어 주기(TTS)는 MVP에 씀. 10/1까지 POST /api/tts · POST /api/ai/chat 유지. SES-02·03으로 합치는 시점은 G3 이후로 명시. /api/tts 단말 키 검사는 10/1 이후 | E-44 |
| 2 | MVP-10 | 응답에 apply_deadline_at 추가 (모집에 저장된 값 그대로) | E-46 |
| 3 | MVP-14 · API-HLP-07 · 오류표 · 6장 대응표 · 7장 | 지원 취소는 마감 전까지만. 「마감 뒤 취소는 문자로 알린다」 삭제(MVP-14 메모 · HLP-07 설명 · 6장 대응표). 정각 18:00 포함. 검사 순서 OWNER_MISMATCH → ALREADY_PROCESSED → HELP_DEADLINE_PASSED. next_action none으로 통일. MVP-14 요청에 confirmed=true 명시 | E-45 · 팀 결정 2026-09-24 |
| 4 | 2.3 오류표 HELP_DEADLINE_PASSED | 안내 문장에서 이장님 연결 삭제 — 지원 「작업일 전날 저녁 6시에 마감됐어요.」 · 취소 「작업일 전날 저녁 6시가 지나 취소할 수 없어요.」 | 역할 결정 2026-09-24 |
| 5 | MVP-16 · API-HLP-12 | 요청자 아님 = OWNER_MISMATCH(NOT_A_PARTY에서 변경 · 서버와 같게). ALREADY_PROCESSED에 「다른 내용 재보고」 추가. VALIDATION_FAILED에 「보고 전 정정」 추가. correctable_until = 처음 보고 시각 + 7일(정정해도 안 늘어남). 호환용 counted[] 명시. 시연 = 작업일 지난 시드 모집 + 초기화 스크립트, 설정값은 예비 | E-47 |
| 6 | MVP-19 · API-HLP-06 | correctable_until 추가 (결과 보고한 모집만, MVP-16과 같은 계산) | E-47 |
| 7 | M3 | 결과 보고 = 우선순위 A, 지원 취소는 마감 전까지 | B-3 |
| 8 | API-SES-06 | notice_count · welfare_program_count 추가 (비회원 인사 카드) | E-43 |
| 9 | 9장 CRUD · 8장 화면 목록 · 5.9.3 | 4장·5.9.1에만 있던 API-MKT-20을 9장·8장에도 반영. 5.9.3 「신청이 끝나면 장바구니는 비워지고」를 「닫혀 기록으로 남고」로 정리 | 문서 안 표기 차이 |

# v15.3 변경 목록 (2026-09-28 · PM 데이터 모델 검토 반영)

데이터 사전·논리 데이터 모델 v15.3과 맞춘 판입니다. 엔드포인트와 오류 코드는 추가·삭제하지 않았습니다.

| **#** | **바꾼 곳** | **바꾼 내용** | **근거** |
| --- | --- | --- | --- |
| 1 | API-SES-02 요청 Body | input_channel을 생략하면 TOUCH. SESSION_TURN.input_channel 기본값을 KIOSK_SESSION.input_mode와 같은 TOUCH로 통일(G3는 전부 터치) | PM 검토 2026-09-28 |
| 2 | API-MBR-11 설명·요청·오류 | face_embedding 선택으로 변경(G3는 얼굴 인식 안 씀, 얼굴 등록·확인은 G4 이후). biometric 동의는 face_embedding을 보낼 때만 필수. VALIDATION_FAILED에서 얼굴 특징값 제외, CONSENT_REQUIRED 조건 정리 | PM 검토 2026-09-28 · MEMBER_REGISTRATION.face_embedding NULL 허용 |
| 3 | 9.1 Table 목록 | member_registration 얼굴 특징값 선택 표시. consent에 biometric 목적, 동의 시각은 동의했을 때만 채움, 회원·현장 신청 중 하나에만 연결(CHECK) 표시 | PM 검토 2026-09-28 · CONSENT CHECK·agreed_at 기본값 삭제 |
| 4 | (API 변경 없음 · 참고) | NOTICE_VERSION.reviewed_at 기본값 삭제(검토 완료 때만 채움), COLLECTED_SOURCE.converted_ref → converted_notice_id·converted_version_no·converted_program_id(외래키), MEMBER.name_search_key 삭제(운영 DB 마이그레이션 a1b2c3d4e5f6). 응답 필드에는 영향 없음 | 데이터 사전 v15.3 「결정 필요」 |

# v15.4 변경 목록 (2026-10-19 · 팀 결정 2026-10-13 반영 · v15.5에서 본문에 합침)

v15.4는 v15.3에 덧붙이는 추가·변경안(M-AI_API_명세서_v15_4_추가변경안_2026-10-19.md)으로 따로 있던 판입니다. v15.5에서 본문에 합쳤습니다. 원안(2026-10-13 초안) 대비 수정 25건 대조표는 그 추가·변경안 0.2절에 있습니다.

| **#** | **바꾼 곳** | **바꾼 내용** | **근거** |
| --- | --- | --- | --- |
| 1 | 문서 정보 · 4장 · 5.5 · 9.2 · 6장 대응표 | API-INF-07 복지 정보 목록·내용(= MVP-17) 본문 등록. application_closed · my_interest · include_closed, 사업 노출 범위 규칙 추가 | MVP-17 본문 ID 누락 정리 |
| 2 | 4장 · 5.5 · 9.2 · 6장 대응표 | API-INF-08 복지 정보 관심 등록, API-INF-09 관심 등록 취소 신규. 처음·반복 모두 200, 취소는 cancelled_at | 팀 결정 2026-10-13 |
| 3 | 4장 · 5.7 · 9.2 · 2.5 | API-STS-01 확장 — welfare 추가, market을 요청 단위 + 요약 상태로, counts[] · cursor · related_id · reference_date · occurred_at · service_label 추가, 조회 범위·정렬 규칙 명시, VALIDATION_FAILED 추가 | 팀 결정 2026-10-13 · MA-FR-404 |
| 4 | 3장 | 3.11 복지 관심(INTERESTED · APPLICATION_CLOSED), 3.12 공동구매 요청 요약(IN_PROGRESS · ALL_CANCELLED · ENDED, 계산값) 추가 | 원안 검토 |
| 5 | 1.7 · 1장 목록 조회 | 필드 이름 예외에 service_type · service_label · target_id · related_id · reference_date · occurred_at · summary · item_status_counts · interested · my_interest 추가. STS-01 limit 최대 20, status.recent_days | 1장 필드 이름 규칙 |
| 6 | 8장 · 9.1 | MA-SC-02 부르는 API에 INF-07~09 추가, 하위 상태 MA-SC-02(복지 정보)·(내 신청 현황) 추가. welfare_interest Table 추가 | 원안 검토 |
| 7 | 데이터 사전 · 논리 모델 SQL · ERD | WELFARE_INTEREST 엔터티 1 · 속성 5 · 관계 2, 설정값 status.recent_days 추가. 집계 엔터티 50 · 속성 436 · 외래키 98 | 원안 검토 |
| 8 | 7장 | 확인 필요 항목 8건 추가 | 원안 검토 |
| 9 | 4장 · 9.2 API-STS-01 | 사용 Table mart R → market_product R(품목 이름) — 요약 문장은 마트 이름이 아니라 품목 이름을 읽음 (2026-10-20 수정) | 데이터 사전 v15.4 작성 중 발견 |
| — | (만들지 않음) | 원안의 API-MBR-13(GET /api/me/applications)은 API-STS-01 확장으로 대신. 원안의 equipment[](농기계)는 삭제 | 기존 API 중복 · 1.5 #42 |

# v15.5 변경 목록 (2026-10-29 · v15.4 본문 통합 · API-INF-10 등록)

v15.4 추가·변경안을 본문에 합치고, 번호 없이 쓰던 PUT /api/me/category-values와 새로 만든 GET을 API-INF-10으로 등록한 판입니다. 새 오류 코드는 없습니다.

| **#** | **바꾼 곳** | **바꾼 내용** | **근거** |
| --- | --- | --- | --- |
| 1 | 문서 정보 · 1부 M4·M5 · 1.7 · 2.5 · 3장 · 4장 · 5.5 · 5.7 · 6장 · 7장 · 8장 · 9장 | v15.4 추가·변경안(2026-10-20 수정분 포함)을 본문에 합침. 전체 API 86 → 89 | v15.4 본문 통합 결정 (2026-10-29) |
| 2 | 4장 · 5.5 · 9.1 · 9.2 · 6장 · 8장 · 2.5 | API-INF-10 맞춤 안내 조건 값 읽기·채우기 등록 — GET 신규 · PUT 소급. 전체 API 89 → 90 | 팀 결정 2026-10-22 · 프론트 요청 2026-10-28 · PRD MA-FR-046 |
| 3 | API-INF-10 오류 응답 | PROTECTED_FIELD_DENIED(별도 보호 정보 저장 거부) 추가, VALIDATION_FAILED에 「KNOWN이 아닌데 value가 있음」·정의되지 않은 category_code 추가 — **서버 코드(save_category_value) 반영 필요** | GET이 is_protected를 빼는 규칙과 맞춤 · API-MBR-04와 같은 검사 |
| 4 | API-INF-10 처리 규칙 | source = 주민 진술, last_confirmed_at = 저장 시각을 서버가 채움. 저장하면 audit_log 기록(9.3) | 데이터 사전 MEMBER_CATEGORY_VALUE.source 필수(N) |
| 5 | API-INF-01 비교 규칙 | 주민이 ask_sentence에 답하면 API-INF-10(PUT)으로 저장한다는 연결 문장 추가 | 문서 안 연결 |
| 6 | 7장 | v15.4 확인 항목 8건 옮김, v15.5 확인 항목 5건 추가(키오스크 표시 범위 · 입력 분류 · 동의 · 변경 이력 · 프론트 화면 이름) | 통합 검토 |
| 7 | 데이터 사전 v15.5 | v15.4 변경(WELFARE_INTEREST 등) 반영. MEMBER_CATEGORY_VALUE 도출 근거에 API-INF-10 추가 — 엔터티·속성 변경 없음 | API-INF-10 추가분 |

# 백엔드 수정 기록 (v15.5 이후 · 2026-11-10 · 명세서↔서버 코드 대조 결과)

명세서 4장 API 목록과 서버에 실제로 등록된 주소(OpenAPI)를 하나씩 맞춰 본 결과, 명세서와 서버가 다르게 된 곳을 기록합니다. #1은 본문을 서버에 맞춰 고쳤고, #2·#3은 본문은 그대로 두고 서버가 실제로 쓰는 경로를 여기에 남깁니다.

| **#** | **바꾼 곳** | **바꾼 내용** | **근거** |
| --- | --- | --- | --- |
| 1 | 4장 · 5.9 개요 표 · API-MKT-13 본문 · 9.2 | API-MKT-13 「방문 완료·취소」 POST /api/admin/market/visits/{visitId}/status → 「방문 일정 수정·완료·취소」 PATCH /api/admin/market/visits/{visitId}. Body는 arrival_time_text · pickup_place · order_deadline_at · visit_status(OPEN·CANCELLED·DONE) · cancel_reason, 응답은 방문 일정 한 건 + status. 원래 명세의 취소 시 품목 일괄 취소·문자 발송, ALREADY_PROCESSED(409), unrecorded_item_count · notified_count는 **서버에 아직 없음** — 구현 여부 확인 필요 | 서버 app/api/market_admin.py update_visit (BE-038, 2026-11-05) · 백엔드 결정 2026-11-10: 명세서를 서버에 맞춤 |
| 2 | API-CNS-01 (본문 경로는 그대로) | 서버는 POST /api/me/consent-withdrawals 대신 **POST /api/me/consents** 를 씁니다. 동의와 철회를 한 API로 처리 — Body purpose(welfare_matching · sms · protected_info · biometric) · agreed(true = 동의, false = 철회), 응답 purpose · agreed · agreed_at · withdrawn_at. 본인 확인한 회원 세션 필요. 철회는 담당자 처리 단계 없이 바로 반영되므로 API-CNS-02 · 03(처리 대기 목록 · 처리 결과 기록)은 서버에 없음 | 서버 app/api/welfare.py save_consent (2026-10-22) |
| 3 | API-MBR-11 (본문 경로는 그대로) | 서버는 POST /api/members/self-registrations 대신 **POST /api/sessions/{sessionId}/member-registration** 을 씁니다. 신청 → 담당자 승인 단계 없이 입력하면 바로 회원(REGISTERED). 마을은 입력받지 않고 그 세션을 연 단말(X-Kiosk-Key)의 마을을 씀. 유효한 세션 토큰 필요, Idempotency-Key로 중복 제출 방지. 승인 단계가 없으므로 API-MBR-12(현장 등록 신청 목록·처리)는 서버에 없음 | 서버 app/api/member_registration.py register_self · 팀 결정 2026-10-20(지자체 대리 등록 대신 키오스크 셀프 등록) |
