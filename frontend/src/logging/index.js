// src/logging/index.js
// ─────────────────────────────────────────────────────────────
// 로그 기능의 "입구". 다른 파일은 여기서만 가져다 쓴다.
//
//   import { initLogging } from './logging';
//   initLogging({ app: 'kiosk', getScreen: getScreenFromUrl, headers: () => ({...}) });
// ─────────────────────────────────────────────────────────────
import { setLogHeaders } from './config';
import { setLogContext, log } from './logger';
import { startTransport } from './transport';
import { installErrorLog } from './errorLog';
import { installClickLog } from './clickLog';
import { installScreenLog } from './screenLog';
import { setServerSessionId } from './session';

let started = false;

/**
 * 앱 시작 때 한 번 부른다 (main.jsx의 boot() 맨 앞)
 * @param {object} opt
 * @param {'kiosk'|'admin'|'operator'} opt.app 어느 앱인지
 * @param {() => string} [opt.getScreen] 키오스크만: 지금 화면 코드 읽기 (getScreenFromUrl)
 * @param {() => object} [opt.headers] 로그 전송에 붙일 헤더 (예: X-Kiosk-Key)
 * @param {string[]} [opt.screenEvents] popstate 말고 화면 이동을 알리는 이벤트 (11/21 관리자: ['admin-route'])
 */
export function initLogging({ app = 'kiosk', getScreen, headers, screenEvents = [] } = {}) {
  if (started) return;
  started = true;
  try {
    setLogContext({ app });
    if (headers) setLogHeaders(headers);
    startTransport();
    installErrorLog();
    installClickLog();

    // 세션 시작 로그 — 기기 정보는 여기서 한 번만 남긴다 (매 줄마다 넣으면 너무 커짐)
    log('INFO', 'session', {
      event: 'start',
      device: {
        user_agent: navigator.userAgent,
        viewport: `${window.innerWidth}x${window.innerHeight}`,
        language: navigator.language,
      },
    });

    if (getScreen) installScreenLog(getScreen, { extraEvents: screenEvents });

    // 서버가 세션을 끝냈을 때 (client.js가 SESSION_INVALID 받으면 쏘는 이벤트)
    window.addEventListener('kiosk-session-invalid', () => {
      log('WARN', 'session', { event: 'invalid', reason: 'SESSION_INVALID' });
    });
  } catch (e) {
    // ★ 로그 준비가 실패해도 앱은 떠야 한다
    console.warn('[log] 로그 기능을 켜지 못했어요', e);
  }
}

export { logger, log } from './logger';
export { beginApiLog } from './apiLog';
export { markNavigation } from './screenLog';
export { reactRootErrorOptions } from './errorLog';
export { flush } from './transport';

/**
 * 세션이 시작되면 서버 session_id 로 바꾸고, "앞 번호 → 새 번호" 연결 기록을 남긴다.
 * client.js 가 POST /api/sessions 성공 때 자동으로 부른다.
 */
export function linkServerSession(serverSessionId) {
  const r = setServerSessionId(serverSessionId);
  if (r && r.previous !== r.next) {
    log('INFO', 'session', { event: 'server_session', previous_session_id: r.previous });
  }
}
