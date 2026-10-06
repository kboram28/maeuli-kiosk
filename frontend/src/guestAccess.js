import { clearIdentityDraft } from './kiosk/identityDraft';
import { AFTER_LOGIN_KEY, IDENTITY_ENTRY_KEY, MEMBER_NAME_KEY } from './kioskSession';
import { goToScreen } from './screenFlow';

// 본인 확인을 연 곳. 성공은 누르려던 화면(resume), 취소는 그 구역의 비회원 화면.
// S-00a·S-00b 는 둘 다 홈 A-05 다. 회원 홈은 이름이 있을 때만 인사 문구가 바뀐다.
// S-09a 품앗이 홈 = E-01, S-19a 공동구매 = D-01.
export const IDENTITY_ENTRY = {
  login: { onSuccess: 'A-05', onCancel: 'A-05' },
  help: { onSuccess: 'resume', onCancel: 'E-01' },
  market: { onSuccess: 'resume', onCancel: 'D-01' },
};

export function setIdentityEntry(entry) {
  if (!IDENTITY_ENTRY[entry]) return;
  window.sessionStorage.setItem(IDENTITY_ENTRY_KEY, entry);
}

export function readIdentityEntry() {
  const entry = window.sessionStorage.getItem(IDENTITY_ENTRY_KEY) || '';
  return IDENTITY_ENTRY[entry] ? entry : '';
}

function clearIdentityEntry() {
  window.sessionStorage.removeItem(IDENTITY_ENTRY_KEY);
}

// 키패드 취소. 세션은 끝내지 않고, 들어온 곳의 비회원 화면으로 돌아간다.
export function cancelIdentity() {
  const entry = readIdentityEntry();
  const dest = IDENTITY_ENTRY[entry]?.onCancel || 'A-01';
  clearIdentityDraft();
  clearAfterLogin();
  clearIdentityEntry();
  goToScreen(dest);
}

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
  // entry 가 있으면 취소 때 그 구역의 비회원 화면으로 돌아간다.
  if (options?.entry) setIdentityEntry(options.entry);
  const { entry, ...screenOptions } = options || {};
  // keepAudio 가 있으면 생년월일 화면에서도 답 소리를 이어서 읽는다.
  goToScreen('A-02', screenOptions);
}
