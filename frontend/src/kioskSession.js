// 생년월일·PIN 은 sessionStorage 에 두지 않는다 → src/kiosk/identityDraft.js (메모리)
export const SESSION_ID_KEY = 'kiosk-session-id';
export const SESSION_TOKEN_KEY = 'kiosk-session-token';
export const MEMBER_NAME_KEY = 'kiosk-member-name';
export const NOTICE_ID_KEY = 'kiosk-notice-id';
export const NOTICE_VERSION_KEY = 'kiosk-notice-version';
export const NOTICE_QUESTION_KEY = 'kiosk-notice-question';
export const HELP_DRAFT_KEY = 'kiosk-help-draft';
export const HELP_ID_KEY = 'kiosk-help-id';
export const HELP_CREATED_KEY = 'kiosk-help-created';
export const HELP_APPLY_KEY = 'kiosk-help-apply';
export const HELP_DATE_KEY = 'kiosk-help-date';
export const MARKET_CART_KEY = 'kiosk-market-cart';
export const LEAVE_FROM_KEY = 'kiosk-leave-from';
export const AFTER_LOGIN_KEY = 'kiosk-after-login';
export const IDENTITY_ENTRY_KEY = 'kiosk-identity-entry';
// 본인 확인을 취소하면 갈 화면. 열 때 보던 화면과 들어가려던 구역으로 정한다.
export const IDENTITY_CANCEL_KEY = 'kiosk-identity-cancel';
// 이번 확인이 번호인지 얼굴인지. 개인정보가 아니다. resetKiosk 가 sessionStorage 를 비우면 함께 사라진다.
export const IDENTITY_METHOD_KEY = 'kiosk-identity-method';
// 이번 세션에서 얼굴 등록을 거절했다. 세션이 끝나면 위와 같이 함께 지워진다.
export const FACE_DECLINED_KEY = 'kiosk-face-declined';
export const WELFARE_ID_KEY = 'kiosk-welfare-id';
// VILLAGE_ID는 두지 않는다 — 마을은 서버가 단말 키(X-Kiosk-Key)로 정한다 (2026-09-21 백엔드 확인)
