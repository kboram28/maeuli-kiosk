// src/logging/screenLog.js
// ─────────────────────────────────────────────────────────────
// 화면 이동 기록 + 대기 화면 복귀 시 세션 ID 새로 발급.
//
// 이 앱의 화면 이동 구조 (screenFlow.js)
//  - goToScreen()과 goBack()이 주소를 바꾼 뒤 직접 popstate 이벤트를 쏜다.
//  - 브라우저 뒤로가기도 popstate가 난다.
//  → 그래서 popstate 한 곳만 지켜보면 "모든 이동"이 잡힌다.
//  → 이동 방식(버튼·뒤로가기 등)은 screenFlow가 popstate를 쏘기 직전에
//    markNavigation()으로 알려 준다. 알려 준 게 없으면 브라우저 뒤로가기다.
//
// 이동 방식 값
//   button   goToScreen() — 버튼·표(flowRoutes)로 이동
//   ai       goToScreen(..., { keepAudio: true }) — AI가 연 화면
//   reset    goToScreen(..., { reset: true }) — 처음으로·세션 끝
//   back     goBack() — 화면 안 뒤로 버튼
//   browser  브라우저 자체 뒤로/앞으로
//   init     앱이 처음 열릴 때
// ─────────────────────────────────────────────────────────────
import { SCREEN_NAMES, IDLE_SCREEN } from './config';
import { monoNow } from './time';
import { renewSessionId } from './session';
import { log, setLogContext } from './logger';

let pendingMethod = null; // screenFlow가 알려 준 이동 방식 (popstate가 오면 쓰고 비운다)
let lastScreen = null;
let enteredAt = 0;
let installed = false;

/** screenFlow.js가 popstate를 쏘기 직전에 부른다 */
export function markNavigation(method) {
  pendingMethod = method;
}

/** 화면 이동 한 번을 기록한다 */
export function recordScreen(to, method) {
  if (!to || to === lastScreen) { pendingMethod = null; return; } // 같은 화면이면 기록 안 함
  const now = monoNow();
  const from = lastScreen;

  log('INFO', 'screen', {
    from,
    from_name: from ? SCREEN_NAMES[from] ?? null : null,
    to,
    to_name: SCREEN_NAMES[to] ?? null,
    method,
    dwell_ms: from ? Math.round(now - enteredAt) : null, // 이전 화면에 머문 시간
  });

  lastScreen = to;
  enteredAt = now;
  setLogContext({ screen: to });
  pendingMethod = null;

  // 대기 화면으로 돌아오면 "다음 사람" → 세션 ID 새로 발급
  // (이동 기록은 이전 사람 세션에 남기고, 그 다음에 바꾼다)
  if (to === IDLE_SCREEN && from && from !== IDLE_SCREEN) {
    const { previous, next } = renewSessionId();
    log('INFO', 'session', { event: 'renew', reason: 'idle_screen', previous_session_id: previous });
    return next;
  }
  return null;
}

/**
 * 화면 감시 시작 (키오스크 앱에서만)
 * @param {() => string} getScreen 지금 화면 코드를 읽는 함수 (키오스크 getScreenFromUrl · 관리자 adminScreenFromUrl)
 * @param {{ extraEvents?: string[] }} [opt]
 *   extraEvents  popstate 말고도 화면이 바뀌었다고 알려 주는 이벤트 이름 (11/21 관리자: 'admin-route')
 *                이 이벤트로 온 이동은 navigate() 가 markNavigation 으로 방식을 먼저 알려 준다. 없으면 'button'
 */
export function installScreenLog(getScreen, { extraEvents = [] } = {}) {
  if (installed) return;
  installed = true;
  recordScreen(getScreen(), 'init');
  window.addEventListener('popstate', () => {
    recordScreen(getScreen(), pendingMethod ?? 'browser');
  });
  for (const name of extraEvents) {
    window.addEventListener(name, () => {
      recordScreen(getScreen(), pendingMethod ?? 'button');
    });
  }
}

/** 테스트 전용 */
export function _resetScreenLogForTest() {
  pendingMethod = null; lastScreen = null; enteredAt = 0; installed = false;
}
