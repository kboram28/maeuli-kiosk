// src/kiosk/identityDraft.js
// 본인 확인 입력(전화번호)은 메모리에만 둔다.
// 규칙: localStorage/sessionStorage 에 개인정보(전화번호·PIN)를 넣지 않는다.

/** @type {string|null} 010 다음 8자리 문자열 */
let phoneDigits = null;

/** @type {{ sentences: string[] }|null} 단계 이동 후 오류 영역에 보여줄 서버 문장 */
let pendingScreenError = null;

/** @param {string} digits8 010 다음 8자리 */
export function setPhoneDigits(digits8) {
  phoneDigits = digits8;
}

export function getPhoneDigits() {
  return phoneDigits;
}

export function clearPhoneDigits() {
  phoneDigits = null;
}

/** @param {string[]|null|undefined} sentences */
export function setIdentityScreenError(sentences) {
  pendingScreenError = Array.isArray(sentences) && sentences.length
    ? { sentences: [...sentences] }
    : null;
}

/** 읽은 뒤 비운다 — 화면에 한 번만 보이게 */
export function consumeIdentityScreenError() {
  const cur = pendingScreenError;
  pendingScreenError = null;
  return cur;
}

/** 세션 종료·대기 복귀·SESSION_INVALID 때 호출 */
export function clearIdentityDraft() {
  phoneDigits = null;
  pendingScreenError = null;
}
