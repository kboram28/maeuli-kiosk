// src/logging/errorLog.js
// ─────────────────────────────────────────────────────────────
// 에러 자동 잡기 — 3군데
//  ① window 'error'              : 화면 코드가 깨진 에러 (JS 에러)
//  ② window 'unhandledrejection' : 기다리다(await) 난 에러 중 아무도 처리 안 한 것
//  ③ React 19 createRoot 옵션    : 화면을 그리다 난 에러 (main.jsx에서 연결)
//
// ※ API 실패(ApiError)는 apiLog가 이미 기록하므로, ②에서 ApiError가 잡히면
//   "처리 안 됨"만 짧게 남기고 내용은 중복 기록하지 않는다.
// ─────────────────────────────────────────────────────────────
import { log } from './logger';

let installed = false;

/** 에러 객체를 로그에 남길 모양으로 바꾼다 (스택은 mask.js가 길이를 자른다) */
export function describeError(err) {
  if (!err) return { message: '알 수 없는 에러' };
  if (typeof err !== 'object') return { message: String(err) };
  return {
    error_name: err.name || 'Error',
    message: err.message || String(err),
    ...(err.code ? { error_code: err.code } : {}),
    ...(err.stack ? { stack: err.stack } : {}),
  };
}

/** ①② 설치 */
export function installErrorLog() {
  if (installed) return;
  installed = true;

  window.addEventListener('error', (event) => {
    // 이미지·스크립트 파일을 못 불러온 경우(event.error 없음)도 기록한다
    log('ERROR', 'error', {
      kind: 'js',
      ...describeError(event.error || { message: event.message }),
      source: event.filename ? `${event.filename}:${event.lineno}:${event.colno}` : undefined,
    });
  });

  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason;
    if (reason?.name === 'ApiError') {
      // 내용은 api 로그에 이미 있음 — "아무도 처리 안 했다"는 사실만 남긴다
      if (reason.code === 'ABORTED') return; // 일부러 끊은 건 에러가 아니다
      log('WARN', 'error', { kind: 'unhandled_api', error_code: reason.code, status: reason.status });
      return;
    }
    log('ERROR', 'error', { kind: 'unhandled_promise', ...describeError(reason) });
  });
}

/**
 * ③ React 19 createRoot 옵션 — main.jsx에서 createRoot(el, reactRootErrorOptions()) 로 쓴다.
 *  - onUncaughtError : 화면이 깨져 아무도 못 잡은 에러 (앱이 하얗게 될 수 있음)
 *  - onCaughtError   : Error Boundary가 잡아서 대체 화면을 보여 준 에러
 * ★ 이 옵션을 넣으면 React가 콘솔에 에러를 찍지 않으므로, 여기서 console.error도 이어서 찍는다.
 */
export function reactRootErrorOptions() {
  return {
    onUncaughtError(error, info) {
      log('ERROR', 'error', { kind: 'react_uncaught', ...describeError(error), component_stack: info?.componentStack });
      console.error(error);
    },
    onCaughtError(error, info) {
      log('ERROR', 'error', { kind: 'react_caught', ...describeError(error), component_stack: info?.componentStack });
      console.error(error);
    },
  };
}

/** 테스트 전용 */
export function _resetErrorLogForTest() { installed = false; }
