// 생년월일·PIN 은 sessionStorage 에 두지 않는다 → src/kiosk/identityDraft.js (메모리)
export const SESSION_ID_KEY = 'kiosk-session-id';
export const SESSION_TOKEN_KEY = 'kiosk-session-token';
export const MEMBER_NAME_KEY = 'kiosk-member-name';
export const NOTICE_ID_KEY = 'kiosk-notice-id';
export const NOTICE_SEARCH_KEY = 'kiosk-notice-search'; // 왜(11/10): AI searched_ids 를 세션에 둔다. 이용 종료 때 resetKiosk 가 지운다
export const NOTICE_RETURN_KEY = 'kiosk-notice-return'; // 왜(11/10): 검색 결과에서 연 공지(C-02)의 [뒤로]가 C-08로 가게 적는다
export const WELFARE_SEARCH_KEY = 'kiosk-welfare-search'; // 왜(11/16): 복지 검색 결과 ID. 공지 검색(NOTICE_SEARCH_KEY)과 따로 둬야 서로 덮어쓰지 않는다
export const WELFARE_RETURN_KEY = 'kiosk-welfare-return'; // 왜(11/16): 검색 결과(W-03)에서 연 복지 상세(W-02)의 [뒤로]가 W-03 으로 가게 적는다
export const SEARCH_PAGE_KEY = 'kiosk-search-page'; // 왜(11/16 FE-F09): 검색 결과(C-08·W-03)에서 상세 갔다 [뒤로] 오면 보던 쪽을 되살린다. { 'C-08': { savedAt, page } }
export const NOTICE_VERSION_KEY = 'kiosk-notice-version';
export const NOTICE_QUESTION_KEY = 'kiosk-notice-question';
export const HELP_DRAFT_KEY = 'kiosk-help-draft';
export const HELP_ID_KEY = 'kiosk-help-id';
export const HELP_CREATED_KEY = 'kiosk-help-created';
export const HELP_APPLY_KEY = 'kiosk-help-apply';
export const HELP_DATE_KEY = 'kiosk-help-date';
export const HELP_SEARCH_KEY = 'kiosk-help-search'; // 왜(11/20): AI searched_help_ids — 말한 일과 맞는 지원 후보 모집 ID(읽어 준 순서). 함께하기(E-06~E-09) 밖으로 나가거나 이용 종료 때 지운다
export const MARKET_SEARCH_KEY = 'kiosk-market-search'; // 왜(11/25): AI searched_product_ids — 「라면 있어?」에 찾은 상품 ID(읽어 준 순서). 공동구매(D-01~D-05) 밖으로 나가거나 이용 종료 때 지운다
export const MARKET_CART_KEY = 'kiosk-market-cart';
export const MARKET_CART_CLEARED_KEY = 'kiosk-market-cart-cleared'; // 왜(11/19): F-02 [나가기]로 장바구니를 버렸음을 다음 AI 요청에 한 번 알린다. resetKiosk 가 지운다
export const LEAVE_FROM_KEY = 'kiosk-leave-from';
export const LEAVE_TO_KEY = 'kiosk-leave-to'; // F-02 「나가기」 뒤 갈 화면 (ISSUE-018 · 11/09)
export const AFTER_LOGIN_KEY = 'kiosk-after-login';
// 왜(11/17 선 멘트): 얼굴 단계를 마친 뒤 A-04 가 등록 제안을 건너뛰고 인사만 하게 하는 표시.
export const GREET_PENDING_KEY = 'kiosk-greet-pending';
// 왜(11/18 목서버 4번): 로그인 뒤 선 멘트를 들었는지. 비회원 홈 인사(kiosk-said-g00)와 따로 둔다.
export const GREETED_G04_KEY = 'kiosk-said-g04';
export const IDENTITY_ENTRY_KEY = 'kiosk-identity-entry';
// 본인 확인을 취소하면 갈 화면. 열 때 보던 화면과 들어가려던 구역으로 정한다.
export const IDENTITY_CANCEL_KEY = 'kiosk-identity-cancel';
// 이번 확인이 번호인지 얼굴인지. 개인정보가 아니다. resetKiosk 가 sessionStorage 를 비우면 함께 사라진다.
export const IDENTITY_METHOD_KEY = 'kiosk-identity-method';
// 이번 세션에서 얼굴 등록을 거절했다. 세션이 끝나면 위와 같이 함께 지워진다.
export const FACE_DECLINED_KEY = 'kiosk-face-declined';
// 이 회원에게 얼굴이 등록돼 있는지. 개인정보 아님 · 세션 끝나면 resetKiosk 가 지운다.
export const FACE_REGISTERED_KEY = 'kiosk-face-registered';
// 얼굴 값이 아니라 횟수만 둔다 — 개인정보 아님. 이번 세션만 세고 resetKiosk 가 지운다.
export const FACE_FAIL_COUNT_KEY = 'kiosk-face-fail-count';
// '1' 이면 이번 세션은 얼굴 화면을 열지 않는다. 얼굴 3번 실패 뒤 번호로만 본다.
export const FACE_PAUSED_KEY = 'kiosk-face-paused';
export const WELFARE_ID_KEY = 'kiosk-welfare-id';
// VILLAGE_ID는 두지 않는다 — 마을은 서버가 단말 키(X-Kiosk-Key)로 정한다 (2026-09-21 백엔드 확인)
