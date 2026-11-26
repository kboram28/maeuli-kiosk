// AI가 준 화면 번호 → 키오스크 화면. 저장은 여기서 하지 않는다.
export const AI_SCREEN_MAP = {
  'A-02': { to: 'S-06', member: false }, // 본인 확인
  'A-11': { to: 'S-36', member: false }, // 회원가입 1단계(이름·생년월일). AI action OPEN_SIGNUP → 백엔드가 A-11로 보냄
  'C-01': { to: 'S-04', member: false }, // 공지 목록
  // 10/29 AI 공지 분류 화면 — 백엔드 ACTION_SCREEN_MAP(app/api/ai.py) 이 C-06·C-07·W-01 을 보낸다.
  // 이 세 줄이 없으면 「표에 없는 화면」으로 보고 이동하지 않았다. 셋 다 비회원도 목록은 볼 수 있다.
  'C-06': { to: 'S-04h', member: false }, // 지자체 공지 목록 (AI action OPEN_LOCAL_GOV_NOTICE_LIST)
  'C-07': { to: 'S-04i', member: false }, // 이장 공지 목록 (AI action OPEN_VILLAGE_HEAD_NOTICE_LIST)
  'C-08': { to: 'S-04s', member: false }, // 공지 검색 결과 (AI searched_ids) 왜(11/10): 화면 컴포넌트는 B에서 연결한다
  'W-01': { to: 'S-30', member: false }, // 복지소식 목록 (AI action OPEN_WELFARE_NOTICE_LIST)
  'W-02': { to: 'S-31', member: false }, // 복지 상세 (AI action SHOW_WELFARE_ANSWER). 어느 사업인지는 focus_record_id
  'W-03': { to: 'S-30s', member: false }, // 복지 검색 결과 (AI searched_ids · OPEN_WELFARE_NOTICE_LIST)
  'E-02': { to: 'S-10', member: true }, // 품앗이 모집 입력 시작
  'E-03a': { to: 'S-10c', member: true }, // 모집 5단계 인원 (11/09 6단계)
  'E-06': { to: 'S-14', member: false }, // 품앗이 지원 목록
  'E-07': { to: 'S-15', member: false }, // 품앗이 지원 상세
  // 왜(11/19 PM B안): AI 「지원하시겠어요?」(pumasi_apply_confirm) 화면이 E-07 → E-08 로 바뀌었다(AI 반영).
  // 실제 이동은 handleAiResponse openHelpDetail 이 action 으로 한다. 이 줄이 없으면 「표에 없는 화면」 경고만 뜬다.
  'E-08': { to: 'S-16', member: true }, // 품앗이 지원 최종 확인
  'E-10': { to: 'S-18', member: true }, // 내 품앗이
  'E-09': { to: 'S-17', member: true, load: 'helpApplied', id: 'helpRequestId' }, // 지원 완료
  'E-05': { to: 'S-13', member: true, load: 'helpCreated', id: 'helpRequestId' }, // 모집 등록 완료
  'D-01': { to: 'S-19', member: false }, // 장터
  'D-02': { to: 'S-20', member: true }, // 장바구니
  'D-05': { to: 'S-23', member: true, load: 'marketOrdered', id: 'marketRequestId' }, // 주문 완료
  'F-03': { end: true }, // 이용 종료
  'D-06': { to: 'S-24', member: true }, // 주문 내역
  'A-09': { to: 'S-35', member: true }, // 내 정보 (AI action OPEN_MY_INFO·OPEN_MY_APPLICATIONS·OPEN_SAVED_NEWS). 왜(11/16): 이 줄이 없어 298줄 if (!rule) 에서 멈췄다
};

// 완료 값을 못 찾으면 가는 내 기록 화면.
// 결과 보고 음성. 서버 action 이름이 정해지면 이 배열만 바꾼다.
export const HELP_RESULT_ACTIONS = ['PUMASI_RESULT_REPORT'];

// 조종 창이 모르는 action 을 주황색으로 칠할 때 쓴다. 서버 이름이 늘면 여기만 추가한다.
export const KNOWN_AI_ACTIONS = [
  'OPEN_IDENTITY',
  'OPEN_SIGNUP',               // 회원가입 화면 열기 (비회원일 때만 옴)
  'IDENTITY_ALREADY_VERIFIED', // 이미 회원이라 화면은 그대로 두고 안내 문장만 읽음
  'PUMASI_APPLY_MEMBER_ONLY',
  'PUMASI_HELP_REQUEST_LIST',
  'pumasi_apply_selection', // 지원할 품앗이를 고르는 중. 소문자라 조종 창이 모르는 action으로 칠하지 않게 여기 둔다.
  'PUMASI_APPLY_SELECTED',
  'pumasi_apply_confirm',
  'PUMASI_APPLY_DUPLICATE',
  'PUMASI_APPLY_FAILED',
  'PUMASI_REQUEST_COLLECTING',
  'PUMASI_REQUEST_COLLECTED',
  'PUMASI_REQUEST_COMPLETED',
  'PUMASI_MY_APPLICATION_LIST',
  'pumasi_cancel_selection', // 취소할 품앗이 지원을 고르는 중. 소문자라 조종 창이 모르는 action으로 칠하지 않게 여기 둔다.
  'PUMASI_CANCEL_COMPLETED',
  'PUMASI_RESULT_REPORT',
  'SHOW_NOTICE_ANSWER',
  // 10/29 공지 목록 열기 — 백엔드가 보내는 이름. 없으면 조종 창이 모르는 action 으로 주황색 칠을 했다.
  'OPEN_NOTICE_LIST', // 공지 분류(C-01)
  'ASK_NOTICE_SELECTION', // 어느 공지인지 되묻는 중(C-01)
  'OPEN_LOCAL_GOV_NOTICE_LIST', // 지자체 공지 목록(C-06)
  'OPEN_VILLAGE_HEAD_NOTICE_LIST', // 이장 공지 목록(C-07)
  'OPEN_WELFARE_NOTICE_LIST', // 복지소식 목록(W-01)
  'SHOW_WELFARE_ANSWER', // 복지 상세(W-02) — 번호로 고른 사업
  // 왜(11/24 FE-F09): AI a3fda18 — C-02·W-02 에서 「뭐라고?」면 방금 읽은 답을 다시 읽는다. screen null 이라 화면·쪽은 그대로, 소리만.
  //   기존 처리(screen 없으면 이동 안 함)로 이미 받으므로 새로 만들지 않고 이름만 등록 — 조종 창이 모르는 action 으로 칠하지 않게.
  //   E-08 「지금 묻는 질문 다시」(기다리는 질문 반복)와는 다른 명령이다.
  'REPEAT_ANSWER',
  'WELFARE_NOT_IN_LIST', // 복지 목록에 없는 번호 — 화면 이동 없음, 보던 화면·쪽 그대로 안내만 (11/16 FE-F09 A안 · AI 0696d1a 확정)
  'NOTICE_NOT_IN_LIST', // 공지 목록에 없는 번호 — 화면 이동 없음 (11/16 AI 0696d1a)
  // 왜(11/25 AI): 공지에서 잘못 들어온 말(「내가 말 안 했어」 등)이면 「제가 잘못 알아들었나 봐요」만 읽는다.
  //   전에는 ASK_NOTICE_SELECTION 으로 와서 C-01 로 이동했다. 이제 screen null 이라 보던 화면(C-02·C-08 등) 그대로.
  //   이동은 기존 처리(screen 없으면 이동 안 함)로 이미 되므로 이름만 등록 — 조종 창이 모르는 action 으로 칠하지 않게.
  'NOTICE_UNCLEAR',
  // 왜(11/25 AI ac55c71): 공지 상세(C-02)에서 「다음·이전 공지」가 끝에 닿으면 「이 소식이 가장 최근에…」만 읽는다.
  //   전에는 ASK_NOTICE_SELECTION 이라 C-01 로 빠졌다. 이제 screen null 이라 C-02 그대로 — 이동 처리는 그대로 두고 이름만 등록.
  'NOTICE_NAV_EDGE',
  'ITEM_NOT_IN_LIST', // 통합 검색(C-08)에 없는 번호 — 공지·복지 공용, 화면 이동 없음 (11/16 FE-F09 (가)안 · AI 0696d1a)
  'OPEN_NEWS_SEARCH_RESULT', // 세 분류 통합 검색 결과 → C-08 · searched_items (11/16 FE-F09 (가)안 · AI 0696d1a)
  // 왜(11/25 AI 654d671): 공지·복지 소식을 말로 저장·삭제. 저장한 소식 「보기」(OPEN_SAVED_NEWS → A-09)와는 다른 명령이다.
  //   셋 다 screen null·화면 이동 없음. 저장·삭제 API 는 AI 가 부르고(4899b95), 화면은 버튼 글자만 맞춘다.
  'SAVE_NEWS',           // 저장됨 → 버튼 「저장했어요」
  'SAVE_NEWS_NO_TARGET', // 상세(C-02·W-02)를 보고 있지 않음 — 「소식을 먼저 열어 주세요」 안내만, 화면·버튼 그대로
  'UNSAVE_NEWS',         // 저장 취소됨 → 버튼을 「소식 저장」으로 되돌림
  'market_cancel_selection', // 구매 취소할 물건을 고르는 중. 확인 단계와 같이 소문자로 알아본다.
  'market_cancel_confirm',
  'MARKET_CANCEL_KEPT',
  'MARKET_CANCEL_FAILED',
  'MARKET_CANCEL_COMPLETED',
  'OPEN_MARKET_HISTORY',
  'market_confirm',
  'OPEN_MARKET_CART',
  // 왜(11/17 A-04F): 얼굴 등록 제안(A-04F)에서 「네·다음에·다시」. 화면 이동은 action 이 처리한다.
  'FACE_ENROLL_YES',
  'FACE_ENROLL_NO',
  'FACE_ENROLL_UNCLEAR',
  'VOLUME_UP',   // 소리 한 칸 크게 (AI kiosk_control — 이미 오는 이름)
  'VOLUME_DOWN', // 소리 한 칸 작게
  'GO_BACK',     // [뒤로]와 같은 이동 (11/06 AI 에 요청한 이름)
  'GO_HOME',     // [처음으로 가기]와 같은 이동 (11/06 AI 에 요청한 이름)
  'NEXT_PAGE', // 말로 다음 쪽 (11/11 AI) — 화면 안 [다음]과 같음
  'PREV_PAGE', // 말로 이전 쪽
  'PAGE_EDGE', // 넘길 쪽 없음 — 화면 그대로, 안내만 읽기

  // ── 11/09 AI 코드(app/ai/nodes/*.py)가 지금 실제로 보내는 이름을 모두 넣는다 ──
  // 왜: 11/09 조종 창 시험에서 「우유는 몇 개?」(market_order_missing_info)처럼 정상 답인데도
  //     목록에 없어 주황색으로 칠해져, 진짜 모르는 신호와 구별이 안 됐다.
  //     이 목록은 조종 창 색칠에만 쓴다. 화면 이동은 서버가 주는 screen 값(AI_SCREEN_MAP)이 정한다.
  //     AI 가 새 이름을 만들면(11/09 회신문 1·2번) 여기에 더한다.
  'END_SESSION',      // 이용 종료 (supervisor)
  'COMMUNITY_CHAT',   // 일상 대화 — 화면 이동 없음
  'ERROR_RECOVERED',  // 오류 뒤 다시 듣기 (app/api/ai.py)
  // 공동구매 — 목록·접수
  'OPEN_MARKET_PRODUCT_LIST',
  'OPEN_MARKET_VISIT_LIST',
  'MARKET_DELIVERY_DATE', // 「지금 주문하면 언제 받아?」 — 받는 날·마감 한 문장, screen null 이라 화면 그대로 (11/25 AI 회신)
  'MARKET_REQUEST_SUBMITTED',
  'market_order_missing_info', // 수량·물건을 되묻는 중 (첫마디 「우유 사고 싶어」 포함)
  'MARKET_ORDER_KEPT_IN_CART',
  'MARKET_ORDER_FAILED',
  'MARKET_CART_EMPTY',
  'MARKET_HISTORY_EMPTY',
  'MARKET_SERVICE_ERROR',
  'MARKET_VISIT_CLOSED', // 방문 일정 없음·마감이라 못 담음 → D-01 (11/16 AI dfbe91a, 11/09 요청 2번)
  // 공동구매 — 취소
  'MARKET_CANCEL_SELECTED',
  'MARKET_CANCEL_EMPTY',
  'MARKET_CANCEL_MEMBER_ONLY',
  'market_cancel_change',
  // 공동구매 — 수량 고치기
  'market_edit_selection',
  'market_edit_quantity',
  'market_edit_confirm',
  'market_edit_change',
  'MARKET_EDIT_SELECTED',
  'MARKET_EDIT_COMPLETED',
  'MARKET_EDIT_KEPT',
  'MARKET_EDIT_EMPTY',
  'MARKET_EDIT_FAILED',
  'MARKET_EDIT_MEMBER_ONLY',
  // 품앗이 — 지원·취소·모집
  'PUMASI_APPLY_CLARIFY',
  'PUMASI_APPLY_COMPLETED',
  'PUMASI_APPLY_NOT_FOUND',
  'PUMASI_APPLY_UNAVAILABLE',
  'pumasi_apply_conflict_confirm',
  'pumasi_cancel_confirm',
  'PUMASI_CANCEL_SELECTED',
  'PUMASI_CANCEL_EMPTY',
  'PUMASI_CANCEL_KEPT',
  'PUMASI_CANCEL_FAILED',
  'PUMASI_CANCEL_MEMBER_ONLY',
  'pumasi_request_confirm',
  'PUMASI_REQUEST_FAILED',
  'PUMASI_REQUEST_STOPPED',
  'PUMASI_REQUEST_MEMBER_ONLY',
  'PUMASI_RESULT_REPORT_MEMBER_ONLY',
  // 내 정보(A-09) — 11/16 AI. 조종 창 색칠용
  'OPEN_MY_INFO',          // 내 정보 첫 화면 (세 칸)
  'OPEN_MY_APPLICATIONS',  // 내 신청 내역 칸
  'OPEN_SAVED_NEWS',       // 저장한 소식(복지 관심) 칸
  'PUMASI_MY_REQUEST_LIST', // 내가 모집한 품앗이 (E-10 「내가 모집한 일」 탭)
  // 공지 · 회원 요청(의견·정보 수정)
  'NOTICE_API_ERROR',
  'FEEDBACK_SERVICE',
  'FEEDBACK_DETAIL',
  'feedback_confirm',
  'INFO_CHANGE_TOPIC',
  'INFO_CHANGE_DETAIL',
  'info_change_confirm',
];

export const AI_RECORD_FALLBACK = {
  helpCreated: 'E-10',
  helpApplied: 'E-10',
  marketOrdered: 'D-06',
};
