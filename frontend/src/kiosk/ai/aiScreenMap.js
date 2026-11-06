// AI가 준 화면 번호 → 키오스크 화면. 저장은 여기서 하지 않는다.
export const AI_SCREEN_MAP = {
  'A-02': { to: 'S-06', member: false }, // 본인 확인
  'A-11': { to: 'S-36', member: false }, // 회원가입 1단계(이름·생년월일). AI action OPEN_SIGNUP → 백엔드가 A-11로 보냄
  'C-01': { to: 'S-04', member: false }, // 공지 목록
  // 10/29 AI 공지 분류 화면 — 백엔드 ACTION_SCREEN_MAP(app/api/ai.py) 이 C-06·C-07·W-01 을 보낸다.
  // 이 세 줄이 없으면 「표에 없는 화면」으로 보고 이동하지 않았다. 셋 다 비회원도 목록은 볼 수 있다.
  'C-06': { to: 'S-04h', member: false }, // 지자체 공지 목록 (AI action OPEN_LOCAL_GOV_NOTICE_LIST)
  'C-07': { to: 'S-04i', member: false }, // 이장 공지 목록 (AI action OPEN_VILLAGE_HEAD_NOTICE_LIST)
  'W-01': { to: 'S-30', member: false }, // 복지소식 목록 (AI action OPEN_WELFARE_NOTICE_LIST)
  'W-02': { to: 'S-31', member: false }, // 복지 상세 (AI action SHOW_WELFARE_ANSWER). 어느 사업인지는 focus_record_id
  'E-02': { to: 'S-10', member: true }, // 품앗이 모집 입력 시작
  'E-03a': { to: 'S-10c', member: true }, // 인원·준비물. RUN077
  'E-06': { to: 'S-14', member: false }, // 품앗이 지원 목록
  'E-07': { to: 'S-15', member: false }, // 품앗이 지원 상세
  'E-10': { to: 'S-18', member: true }, // 내 품앗이
  'E-09': { to: 'S-17', member: true, load: 'helpApplied', id: 'helpRequestId' }, // 지원 완료
  'E-05': { to: 'S-13', member: true, load: 'helpCreated', id: 'helpRequestId' }, // 모집 등록 완료
  'D-01': { to: 'S-19', member: false }, // 장터
  'D-02': { to: 'S-20', member: true }, // 장바구니
  'D-05': { to: 'S-23', member: true, load: 'marketOrdered', id: 'marketRequestId' }, // 주문 완료
  'F-03': { end: true }, // 이용 종료
  'D-06': { to: 'S-24', member: true }, // 주문 내역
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
  'market_cancel_selection', // 구매 취소할 물건을 고르는 중. 확인 단계와 같이 소문자로 알아본다.
  'market_cancel_confirm',
  'MARKET_CANCEL_KEPT',
  'MARKET_CANCEL_FAILED',
  'MARKET_CANCEL_COMPLETED',
  'OPEN_MARKET_HISTORY',
  'market_confirm',
  'OPEN_MARKET_CART',
  'VOLUME_UP',   // 소리 한 칸 크게 (AI kiosk_control — 이미 오는 이름)
  'VOLUME_DOWN', // 소리 한 칸 작게
  'GO_BACK',     // [뒤로]와 같은 이동 (11/06 AI 에 요청한 이름)
  'GO_HOME',     // [처음으로 가기]와 같은 이동 (11/06 AI 에 요청한 이름)
];

export const AI_RECORD_FALLBACK = {
  helpCreated: 'E-10',
  helpApplied: 'E-10',
  marketOrdered: 'D-06',
};
