// src/api/client.js
// ─────────────────────────────────────────────────────────────────────────────
// 모든 API 호출이 지나가는 한 곳. 헤더·세션 토큰·오류 모양을 여기서만 다룬다.
//
// ★ 지금은 응답을 snake_case 그대로 돌려준다 (백엔드 명세 v14의 필드 이름).
//   기술스택 문서의 camelCase 변환(caseConvert.js)은 화면이 몇 개 붙은 뒤에 넣는다 —
//   지금 반쪽만 바꾸면 어느 쪽 이름인지 헷갈려 버그가 난다.
// ★ 세션 토큰은 이 탭의 sessionStorage에 둔다. 새로고침해도 같은 화면·같은 세션으로 이어진다.
//   localStorage에는 넣지 않는다. 탭을 닫거나 이용 종료하면 지운다.
// ─────────────────────────────────────────────────────────────────────────────

import { SESSION_TOKEN_KEY } from '../kioskSession';
import { markSaving } from '../kiosk/events';
import { beginApiLog, linkServerSession } from '../logging'; // [로그] API 기록·세션 연결 (11/06)

// 왜(무응답 규칙 11/10): 저장 요청이 여러 개여도 마지막 것이 끝날 때만 무응답 멈춤을 푼다.
let saveBusyCount = 0;

function tracksSave(method, path) {
  const verb = String(method || 'GET').toUpperCase();
  if (verb === 'GET') return false;
  const clean = String(path || '').split('?')[0];
  // 로그 전송은 사용자 저장이 아니다. 대화·음성은 이미 kiosk-busy 가 세므로 여기서 또 멈추지 않는다.
  if (clean === '/api/logs' || clean === '/api/ai/chat' || clean === '/api/stt') return false;
  return true;
}

function beginSaveHold() {
  saveBusyCount += 1;
  if (saveBusyCount === 1) markSaving(true);
}

function endSaveHold() {
  saveBusyCount = Math.max(0, saveBusyCount - 1);
  if (saveBusyCount === 0) markSaving(false);
}

const BASE = import.meta.env.VITE_API_BASE ?? '';               // 같은 주소면 비워 둔다
// ── 단말 키 ──────────────────────────────────────────────────────────────────
// [백엔드 수정] 261222 — 보안 점검 3: 예전에는 빌드에 키 하나(dev-kiosk-key)를 넣어서, 사이트를 연 사람은
// 누구나 화면 코드에서 키를 꺼내 서버를 부를 수 있었다. 이제 키는 단말마다 따로 발급하고
// (scripts/device_keys.py), 키오스크 설치 때 설정 화면(?setup)에서 한 번 입력해 이 브라우저에 저장한다.
//  · 운영 빌드: VITE_KIOSK_KEY 를 넣지 않는다 → 저장된 키가 없으면 설정 화면이 뜬다.
//  · 개발(npm run dev)·테스트(vitest): 저장된 키가 없으면 dev-kiosk-key (로컬 DB 시드 값).
//  · 시험 서버 빌드처럼 VITE_KIOSK_KEY 를 일부러 넣으면 그 값을 쓴다 (저장된 키가 먼저).
export const KIOSK_KEY_STORAGE = 'maeul.kioskDeviceKey';
const BUILD_KIOSK_KEY = import.meta.env.VITE_KIOSK_KEY || (import.meta.env.DEV ? 'dev-kiosk-key' : '');

function readStoredKioskKey() {
  try {
    return window.localStorage.getItem(KIOSK_KEY_STORAGE) || '';
  } catch {
    return '';   // 저장소를 못 쓰는 브라우저(사생활 모드 등)
  }
}

let kioskKey = readStoredKioskKey() || BUILD_KIOSK_KEY;

// [로그] 로그 전송(/api/logs)도 같은 단말 키를 붙이려고 꺼내 준다. 토큰은 꺼내 주지 않는다.
export const getKioskKey = () => kioskKey;
export const hasKioskKey = () => Boolean(kioskKey);

/** 설치 화면에서 확인을 마친 단말 키를 이 브라우저에 저장한다. */
export const saveKioskKey = (key) => {
  kioskKey = String(key || '').trim();
  window.localStorage.setItem(KIOSK_KEY_STORAGE, kioskKey);
};

/** 단말 키 확인 — 저장하기 전에 서버에 등록된 키인지 본다. 맞으면 마을 이름·설치 장소를 돌려준다. */
export async function checkKioskKey(key) {
  const res = await fetch(`${import.meta.env.VITE_API_BASE ?? ''}/api/devices/me`, {
    headers: { 'X-Kiosk-Key': String(key || '').trim() },
  });
  if (res.ok) return res.json();
  const body = await res.json().catch(() => ({}));
  throw new ApiError(res.status, body);
}

// ── 세션 토큰 ────────────────────────────────────────────────────────────────
// 새로고침하면 모듈 변수가 비므로, 이 탭에 남겨 둔 토큰을 다시 읽는다.
let sessionToken = window.sessionStorage.getItem(SESSION_TOKEN_KEY);

export const setSessionToken = (t) => {
  sessionToken = t || null;
  if (sessionToken) window.sessionStorage.setItem(SESSION_TOKEN_KEY, sessionToken);
  else window.sessionStorage.removeItem(SESSION_TOKEN_KEY);
};
export const getSessionToken = () => sessionToken;
export const clearSessionToken = () => {
  sessionToken = null;
  window.sessionStorage.removeItem(SESSION_TOKEN_KEY);
};

/** 서버가 준 오류를 그대로 담는다. 화면은 code와 nextAction만 보고 판단한다. */
export class ApiError extends Error {
  constructor(status, body) {
    super(body?.error_code ?? `HTTP_${status}`);
    this.name = 'ApiError';
    this.status = status;
    this.code = body?.error_code ?? 'UNKNOWN';
    this.nextAction = body?.next_action ?? null;   // 팝업 종류를 정한다 (매핑표 §1-1)
    this.sentences = body?.user_sentences ?? null; // 없으면 FE 문구(G-08·G-09)를 쓴다
    this.details = body?.details ?? null;          // remaining_attempts · lock_level · latest_version 등
    // VALIDATION_FAILED 등 — field_errors 최상위 배열을 그대로 담는다 (없으면 [])
    this.fieldErrors = Array.isArray(body?.field_errors) ? body.field_errors : [];
  }
}

/**
 * @param {string} path  '/api/...' 로 시작하는 경로
 * @param {object} opt
 * @param {string} [opt.method]   기본 GET
 * @param {object|FormData} [opt.body]  JSON 객체. FormData 면 그대로 보내고 Content-Type 은 브라우저가 넣는다.
 * @param {object} [opt.query]    쿼리스트링 (값이 비면 자동으로 뺀다)
 * @param {boolean}[opt.noAuth]   true면 Authorization을 붙이지 않는다 (SES-06 대기 화면)
 * @param {AbortSignal} [opt.signal]  중단하면 code 'ABORTED'. 끊김(NETWORK)과 구분한다.
 * @param {object} [opt.headers]  이 요청에만 붙일 헤더 (예: Idempotency-Key). 공통 헤더(X-Kiosk-Key·Authorization)는 덮어쓰지 않는다. 10/21
 */
export async function api(path, { method = 'GET', body, query, noAuth = false, signal, headers: extraHeaders } = {}) {
  // 왜(무응답 규칙 11/10): GET 이 아닌 저장 요청 동안만 무응답 시간을 멈춘다. 끝나면 성공·실패·중단 모두 푼다.
  const trackSave = tracksSave(method, path);
  if (trackSave) beginSaveHold();
  try {
    return await apiRequest(path, { method, body, query, noAuth, signal, headers: extraHeaders });
  } finally {
    if (trackSave) endSaveHold();
  }
}

async function apiRequest(path, { method = 'GET', body, query, noAuth = false, signal, headers: extraHeaders } = {}) {
  const url = new URL(BASE + path, window.location.origin);
  if (query) {
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, v);
    }
  }

  // 파일 업로드는 경계값을 브라우저가 붙여야 해서 JSON 헤더를 넣지 않는다.
  // DELETE 는 본문 없이 보낸다. JSON 헤더를 붙이면 서버가 본문을 기다릴 수 있다.
  const isForm = typeof FormData !== 'undefined' && body instanceof FormData;
  const hasBody = body !== undefined && body !== null;
  const skipJsonHeader = isForm || (!hasBody && method === 'DELETE');
  // [로그] 요청 기록 시작 — 요청 ID를 만들고 걸린 시간을 재기 시작한다.
  //  · 경로만 넘긴다(쿼리 X). 쿼리에는 개인정보가 들어갈 수 있다.
  //  · X-Trace-Id(AI 발화 추적)가 붙은 요청이면 그 값도 같이 남긴다 (BE 답신 6번: 함께 사용)
  const traceId = extraHeaders?.['X-Trace-Id'] ?? extraHeaders?.['x-trace-id'] ?? null;
  const apiLog = beginApiLog({ method, path, traceId });
  let res;
  try {
    res = await fetch(url.toString(), {
      method,
      headers: {
        ...(skipJsonHeader ? {} : { 'Content-Type': 'application/json' }),
        ...(extraHeaders || {}),                  // 요청별 헤더를 먼저 — 아래 공통 헤더가 이긴다
        'X-Kiosk-Key': kioskKey,                  // 서버가 이 키로 어느 마을 단말인지 정한다
        'X-Request-Id': apiLog.requestId,         // [로그] BE [http] 로그와 같은 요청을 짝짓는 번호 (BE 합의 11/06)
        ...(!noAuth && sessionToken && { Authorization: `Bearer ${sessionToken}` }),
      },
      ...(body ? { body: isForm ? body : JSON.stringify(body) } : {}),
      ...(signal ? { signal } : {}),
    });
  } catch (error) {
    // 우리가 끊은 요청은 네트워크 장애가 아니다.
    if (error?.name === 'AbortError') {
      const aborted = new ApiError(0, { error_code: 'ABORTED', next_action: 'none' });
      apiLog.fail(aborted);                       // [로그] INFO — 일부러 끊은 건 에러가 아니다
      throw aborted;
    }
    // 인터넷이 끊겼거나 서버에 닿지 못함 — 표 D의 NETWORK 문구를 쓴다
    const network = new ApiError(0, {
      error_code: 'NETWORK', next_action: 'retry',
      user_sentences: ['연결을 확인하고', '잠시 뒤 다시 해 주세요.'],
    });
    apiLog.fail(network);                         // [로그] ERROR
    throw network;
  }

  if (!res.ok) {
    const errBody = await res.json().catch(() => null);
    const err = new ApiError(res.status, errBody);
    apiLog.fail(err);                             // [로그] 4xx WARN · 5xx ERROR (code·next_action만, details는 안 남김)
    // ★ 세션이 끝났거나 없는 것 — 들고 있던 토큰은 이제 쓸모없다. 어느 화면에서 났든 먼저 버린다.
    //   대기 화면 이동과 P-01 팝업은 SessionEndedPopup 한 곳이 한다. 화면은 이 오류를 그냥 넘긴다.
    //   (명세: SESSION_INVALID → next_action none → 대기 화면)
    if (err.code === 'SESSION_INVALID') {
      clearSessionToken();
      // 세션 없이 보내는 요청(noAuth · 대기 화면 패널)은 세션이 끝난 게 아니다.
      if (!noAuth) window.dispatchEvent(new CustomEvent('kiosk-session-invalid'));
    }
    throw err;
  }
  apiLog.end(res.status);                         // [로그] 성공 INFO
  if (res.status === 204) return null;
  const data = await res.json();
  // [로그] 세션 시작(POST /api/sessions) 성공 → 이후 로그는 서버 session_id 로 남긴다 (BE 답신 4번)
  //   session_token 은 넘기지 않는다. session_id 만.
  if (String(method).toUpperCase() === 'POST' && path === '/api/sessions' && data?.session_id) linkServerSession(data.session_id);
  return data;
}
