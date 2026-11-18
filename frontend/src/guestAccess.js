import { IDENTITY_SCREENS, identityCancelScreen } from './identityReturn';
import { FACE_ON } from './kiosk/face/faceConfig';
import { clearIdentityDraft } from './kiosk/identityDraft';
import { AFTER_LOGIN_KEY, FACE_PAUSED_KEY, GREET_PENDING_KEY, GREETED_G04_KEY, IDENTITY_CANCEL_KEY, IDENTITY_ENTRY_KEY, MEMBER_NAME_KEY } from './kioskSession';
import { getScreenFromUrl, goToScreen } from './screenFlow';

// 본인 확인을 연 곳. 성공은 누르려던 화면(resume), 취소는 그 구역의 비회원 화면.
// S-00a·S-00b 는 둘 다 홈 A-05 다. 회원 홈은 이름이 있을 때만 인사 문구가 바뀐다.
// S-09a 품앗이 홈 = E-01, S-19a 공동구매 = D-01.
export const IDENTITY_ENTRY = {
  login: { onSuccess: 'A-05', onCancel: 'A-05' },
  help: { onSuccess: 'resume', onCancel: 'E-01' },
  market: { onSuccess: 'resume', onCancel: 'D-01' },
};

function rememberIdentityCancel(from, target) {
  // 본인 확인 화면 안에서 다시 열면 처음 적어 둔 취소 화면을 지킨다.
  if (IDENTITY_SCREENS.includes(from) && window.sessionStorage.getItem(IDENTITY_CANCEL_KEY)) return;
  window.sessionStorage.setItem(IDENTITY_CANCEL_KEY, identityCancelScreen(from, target));
}

function clearIdentityCancel() {
  window.sessionStorage.removeItem(IDENTITY_CANCEL_KEY);
}

export function setIdentityEntry(entry) {
  if (!IDENTITY_ENTRY[entry]) return;
  window.sessionStorage.setItem(IDENTITY_ENTRY_KEY, entry);
  // 구역이 새로 정해졌으니 예전 취소 화면은 버린다.
  clearIdentityCancel();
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
  const dest = window.sessionStorage.getItem(IDENTITY_CANCEL_KEY) || IDENTITY_ENTRY[entry]?.onCancel || 'A-01';
  clearIdentityDraft();
  clearAfterLogin();
  clearIdentityEntry();
  clearIdentityCancel();
  goToScreen(dest);
}

export function isMember() {
  return Boolean(window.sessionStorage.getItem(MEMBER_NAME_KEY));
}

/** 토큰이 없거나 본인 확인이 깨졌을 때 회원 표시를 지운다. */
export function clearMemberMark() {
  window.sessionStorage.removeItem(MEMBER_NAME_KEY);
}

/** 얼굴 스위치가 켜져 있으면 얼굴 로그인, 꺼져 있으면 전화번호로 연다. */
export function goToIdentityStart(options) {
  // 이번 세션은 얼굴 3번 실패 — 번호로만
  const paused = window.sessionStorage.getItem(FACE_PAUSED_KEY) === '1';
  goToScreen(FACE_ON && !paused ? 'A-06' : 'A-02', options);
}

/** 회원 전용 요청이 거절되면 본인 확인으로 보내고, 끝나면 returnScreen으로 돌아온다. */
export function reopenIdentity(returnScreen) {
  const from = getScreenFromUrl();
  clearMemberMark();
  if (returnScreen) window.sessionStorage.setItem(AFTER_LOGIN_KEY, returnScreen);
  rememberIdentityCancel(from, returnScreen || from);
  goToIdentityStart();
}

/**
 * AI가 본인 확인을 열 때. 보던 화면으로 돌아오고, 취소하면 그 구역으로 간다.
 * 대기 화면에서 열면 로그인 버튼과 같게 홈으로 돌아온다.
 */
export function openIdentityHere(options) {
  const from = getScreenFromUrl();
  if (from === 'A-01') {
    setIdentityEntry('login');
    window.sessionStorage.setItem(AFTER_LOGIN_KEY, 'A-05');
  } else if (!IDENTITY_SCREENS.includes(from)) {
    window.sessionStorage.setItem(AFTER_LOGIN_KEY, from);
    rememberIdentityCancel(from, from);
  }
  goToIdentityStart(options);
}

// 본인 확인이 다시 필요한 경우만. SESSION_INVALID 는 전역 팝업(SessionEndedPopup)이 처리한다.
export function needsIdentity(error) {
  return error?.code === 'IDENTITY_NOT_VERIFIED';
}

// 서버가 세션을 끝냈다. 이미 대기 화면으로 갔으니 화면은 아무것도 하지 않는다.
export function isSessionEnded(error) {
  return error?.code === 'SESSION_INVALID';
}

export function clearAfterLogin() {
  window.sessionStorage.removeItem(AFTER_LOGIN_KEY);
}

export function consumeAfterLogin(fallback = 'A-05') {
  const next = window.sessionStorage.getItem(AFTER_LOGIN_KEY) || fallback;
  clearAfterLogin();
  clearIdentityCancel();
  return next;
}

/**
 * 얼굴 동의·등록을 마치고 다음에 갈 화면.
 * 왜(11/17 선 멘트): 가려던 화면이 있으면 그 화면, 없으면 아직 인사를 안 들었을 때만 A-04 선 멘트로 보낸다.
 */
export function afterFaceStep() {
  const next = window.sessionStorage.getItem(AFTER_LOGIN_KEY);
  if (next && next !== 'A-05') {
    goToScreen(consumeAfterLogin());
    return;
  }
  // 왜(11/18 목서버 4번): 비회원 홈 인사가 g00 을 먼저 넣어, 선 멘트를 안 들었는데도 홈으로 갔다.
  if (window.sessionStorage.getItem(GREETED_G04_KEY) !== '1') {
    window.sessionStorage.setItem(GREET_PENDING_KEY, '1');
    goToScreen('A-04');
    return;
  }
  goToScreen(consumeAfterLogin('A-05'));
}

/** 회원이면 그 화면으로, 아니면 본인 확인 뒤에 그 화면으로 간다. */
export function goIfMember(screenCode, options) {
  if (isMember()) {
    goToScreen(screenCode, options);
    return;
  }
  const from = getScreenFromUrl();
  window.sessionStorage.setItem(AFTER_LOGIN_KEY, screenCode);
  // entry 가 있으면 취소 때 그 구역의 비회원 화면으로 돌아간다.
  if (options?.entry) setIdentityEntry(options.entry);
  rememberIdentityCancel(from, screenCode);
  const { entry, ...screenOptions } = options || {};
  // keepAudio 가 있으면 생년월일 화면에서도 답 소리를 이어서 읽는다.
  goToIdentityStart(screenOptions);
}
