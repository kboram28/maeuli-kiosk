import { AFTER_LOGIN_KEY, MEMBER_NAME_KEY } from './kioskSession';
import { goToScreen } from './screenFlow';

export function isMember() {
  return Boolean(window.sessionStorage.getItem(MEMBER_NAME_KEY));
}

export function clearAfterLogin() {
  window.sessionStorage.removeItem(AFTER_LOGIN_KEY);
}

export function consumeAfterLogin(fallback = 'A-05') {
  const next = window.sessionStorage.getItem(AFTER_LOGIN_KEY) || fallback;
  clearAfterLogin();
  return next;
}

/** 회원이면 그 화면으로, 아니면 본인 확인 뒤에 그 화면으로 간다. */
export function goIfMember(screenCode) {
  if (isMember()) {
    goToScreen(screenCode);
    return;
  }
  window.sessionStorage.setItem(AFTER_LOGIN_KEY, screenCode);
  goToScreen('A-02');
}
