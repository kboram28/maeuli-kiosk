import { AFTER_LOGIN_KEY, MEMBER_NAME_KEY } from './kioskSession';
import { goToScreen } from './screenFlow';

export function isMember() {
  return Boolean(window.sessionStorage.getItem(MEMBER_NAME_KEY));
}

/** 토큰이 없거나 본인 확인이 깨졌을 때 회원 표시를 지운다. */
export function clearMemberMark() {
  window.sessionStorage.removeItem(MEMBER_NAME_KEY);
}

/** 회원 전용 요청이 거절되면 본인 확인으로 보내고, 끝나면 returnScreen으로 돌아온다. */
export function reopenIdentity(returnScreen) {
  clearMemberMark();
  if (returnScreen) window.sessionStorage.setItem(AFTER_LOGIN_KEY, returnScreen);
  goToScreen('A-02');
}

export function needsIdentity(error) {
  return error?.code === 'IDENTITY_NOT_VERIFIED' || error?.code === 'SESSION_INVALID';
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
export function goIfMember(screenCode, options) {
  if (isMember()) {
    goToScreen(screenCode, options);
    return;
  }
  window.sessionStorage.setItem(AFTER_LOGIN_KEY, screenCode);
  // options.keepAudio 가 있으면 생년월일 화면에서도 답 소리를 이어서 읽는다.
  goToScreen('A-02', options);
}
