// src/logging/apiLog.js
// ─────────────────────────────────────────────────────────────
// API 호출 기록. client.js의 api() 안에서 쓴다.
//
//   const apiLog = beginApiLog({ method, path });   // 요청 직전
//   headers['X-Request-Id'] = apiLog.requestId;     // BE 로그와 연결
//   apiLog.end(res.status)  /  apiLog.fail(apiError) // 응답·실패 때
//
// 등급 기준
//   2xx·3xx            → INFO
//   4xx                → WARN
//   5xx, NETWORK(끊김) → ERROR
//   ABORTED(일부러 끊음) → INFO  ※ 에러가 아니다
// ─────────────────────────────────────────────────────────────
import { LOG_CONFIG } from './config';
import { monoNow } from './time';
import { log } from './logger';

/** 요청 ID 만들기 (예: r-1a2b3c4d5e6f) */
export function makeRequestId() {
  const raw = (typeof crypto !== 'undefined' && crypto.randomUUID)
    ? crypto.randomUUID()
    : Math.random().toString(16).slice(2) + Date.now().toString(16);
  return 'r-' + raw.replace(/-/g, '').slice(0, 12);
}

/** 응답 코드 → 등급 */
export function levelForStatus(status, code) {
  if (code === 'ABORTED') return 'INFO';
  if (code === 'NETWORK' || status === 0) return 'ERROR';
  if (status >= 500) return 'ERROR';
  if (status >= 400) return 'WARN';
  return 'INFO';
}

/**
 * API 요청 기록 시작
 * @param {{method: string, path: string, traceId?: string}} req
 *   path    '/api/...' (쿼리 없이)
 *   traceId 이 요청에 X-Trace-Id(AI 발화 추적)가 붙어 있으면 그 값 → 로그에 같이 남겨 AI 처리와 짝지음
 */
export function beginApiLog({ method = 'GET', path = '', traceId = null }) {
  const requestId = makeRequestId();
  // ★ 쿼리스트링은 기록하지 않는다 (검색어·번호 같은 개인정보가 들어갈 수 있음)
  const cleanPath = String(path).split('?')[0];
  // /api/logs 등은 기록하지 않는다 (무한 반복 방지). 요청 ID는 그래도 만들어 준다.
  const skip = LOG_CONFIG.skipApiPaths.includes(cleanPath);
  const started = monoNow();
  let done = false; // end/fail이 두 번 불려도 한 번만 기록

  const write = (status, code, nextAction) => {
    if (skip || done) return;
    done = true;
    log(levelForStatus(status, code), 'api', {
      request_id: requestId,
      ...(traceId ? { trace_id: traceId } : {}),
      method: String(method).toUpperCase(),
      path: cleanPath,
      status,
      duration_ms: Math.round(monoNow() - started),
      ...(code ? { error_code: code } : {}),
      ...(nextAction ? { next_action: nextAction } : {}),
    });
  };

  return {
    requestId,
    /** 응답을 받았을 때 (성공이든 4xx·5xx든) */
    end: (status, code) => write(status, code),
    /** ApiError 등으로 실패했을 때 — status·code·nextAction만 기록 (details·sentences는 안 남김) */
    fail: (err) => write(err?.status ?? 0, err?.code ?? 'UNKNOWN', err?.nextAction),
  };
}
