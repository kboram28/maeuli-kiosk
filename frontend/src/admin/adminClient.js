// src/admin/adminClient.js
// ─────────────────────────────────────────────────────────────────────────────
// 관리자 화면(/admin) 전용 API 호출 통로.
//
// ★ 키오스크용 api/client.js 와 일부러 나눴다.
//   · 키오스크는 X-Kiosk-Key + 세션 토큰(주민)을 붙인다.
//   · 관리자는 관리자 토큰(admin_token, API-ACC-01 로그인 결과)만 붙인다.
//   둘을 한 함수로 섞으면 주민 세션으로 관리자 API를 부르는 사고가 날 수 있다.
//
// ★ 토큰 보관: 이 탭의 sessionStorage. 탭을 닫으면 사라진다(공용 PC 대비).
// ★ 오류 모양은 서버(app/core/errors.py)와 같다: { error_code, message, next_action, user_sentences?, details?, field_errors? }
// ─────────────────────────────────────────────────────────────────────────────

import { beginApiLog } from '../logging/apiLog';   // [로그] 11/21 관리자 API 도 키오스크와 같은 모양으로 기록

const BASE = import.meta.env.VITE_API_BASE ?? '';        // 같은 주소면 비워 둔다 (Caddy 가 /api 를 백엔드로 넘김)
const TOKEN_KEY = 'mai.admin.token';                       // 관리자 토큰
const PROFILE_KEY = 'mai.admin.profile';                   // 로그인 응답 중 화면에 필요한 값(이름·역할·만료)

// ── 토큰·프로필 보관 ─────────────────────────────────────────────────────────
const safeGet = (k) => { try { return window.sessionStorage.getItem(k); } catch { return null; } };
const safeSet = (k, v) => { try { window.sessionStorage.setItem(k, v); } catch { /* 저장 못 해도 이번 화면은 동작 */ } };
const safeDel = (k) => { try { window.sessionStorage.removeItem(k); } catch { /* 무시 */ } };

let adminToken = safeGet(TOKEN_KEY);

/** 로그인 성공 시 토큰과 표시용 프로필을 함께 저장한다. */
export function saveAdminLogin(loginOut) {
  adminToken = loginOut.admin_token;
  safeSet(TOKEN_KEY, adminToken);
  safeSet(PROFILE_KEY, JSON.stringify({
    display_name: loginOut.display_name,
    role: loginOut.role,
    expires_at: loginOut.expires_at,
  }));
}

/** 저장된 프로필(새로고침 대비). 없으면 null. */
export function loadAdminProfile() {
  try { return JSON.parse(safeGet(PROFILE_KEY) || 'null'); } catch { return null; }
}

export const getAdminToken = () => adminToken;

/** 로그아웃·토큰 만료 때 모두 지운다. */
export function clearAdminLogin() {
  adminToken = null;
  safeDel(TOKEN_KEY);
  safeDel(PROFILE_KEY);
}

/** 서버 오류를 그대로 담는다. 화면은 code·status·sentences 만 보고 판단한다. */
export class AdminApiError extends Error {
  constructor(status, body) {
    super(body?.error_code ?? `HTTP_${status}`);
    this.name = 'AdminApiError';
    this.status = status;
    this.code = body?.error_code ?? 'UNKNOWN';
    this.sentences = body?.user_sentences ?? null;   // 서버 안내 문구 (없으면 화면 기본 문구)
    this.details = body?.details ?? null;            // existing_id · lock_level 등
    this.fieldErrors = Array.isArray(body?.field_errors) ? body.field_errors : [];
  }

  /** 서버에 아직 없는 API(404 경로 없음 · 405 메서드 없음)인지. 새 API 대체 표시에 쓴다. */
  get notReady() {
    return this.status === 404 || this.status === 405 || this.status === 501;
  }

  /** 화면에 그대로 보여 줄 한 줄. */
  get text() {
    if (this.sentences?.length) return this.sentences.join(' ');
    return DEFAULT_TEXT[this.code] ?? '잠시 문제가 생겼어요. 조금 뒤 다시 해 주세요.';
  }
}

// 서버가 문구를 안 주는 오류의 기본 문구
const DEFAULT_TEXT = {
  ADMIN_TOKEN_EXPIRED: '로그인 시간이 끝났어요. 다시 로그인해 주세요.',
  ACCOUNT_DISABLED: '사용이 중지된 계정이에요.',
  PERMISSION_DENIED: '이 기능을 쓸 권한이 없어요.',
  NETWORK: '서버에 연결하지 못했어요. 인터넷 연결을 확인해 주세요.',
};

/**
 * 관리자 API 한 번 부르기.
 * @param {string} path '/api/admin/...' 형태
 * @param {{method?:string, body?:object, query?:object, headers?:object, noAuth?:boolean}} opt
 */
export async function adminApi(path, { method = 'GET', body, query, headers = {}, noAuth = false } = {}) {
  const url = new URL(BASE + path, window.location.origin);
  if (query) {
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, v);
    }
  }

  // [로그] 주소(쿼리 뺀 것)·방법·응답 코드·걸린 시간만 남긴다. 보낸 내용(body — 비밀번호·이름·전화번호)은 안 남긴다
  const apiLog = beginApiLog({ method, path });

  let res;
  try {
    res = await fetch(url.toString(), {
      method,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...headers,
        ...(!noAuth && adminToken ? { Authorization: `Bearer ${adminToken}` } : {}),
        'X-Request-Id': apiLog.requestId,         // [로그] BE [http] 로그와 같은 요청을 짝짓는 번호 (키오스크와 같음)
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
  } catch {
    const network = new AdminApiError(0, { error_code: 'NETWORK' });
    apiLog.fail(network);                         // [로그] ERROR
    throw network;
  }

  if (!res.ok) {
    const errBody = await res.json().catch(() => null);
    const err = new AdminApiError(res.status, errBody);
    apiLog.fail(err);                             // [로그] 4xx WARN · 5xx ERROR (code 만, details 는 안 남김)
    // 토큰이 끝났거나 계정이 중지됨 → 들고 있던 토큰을 버리고 화면 전체에 알린다 (AdminApp 이 로그인으로 보냄)
    if (!noAuth && (err.code === 'ADMIN_TOKEN_EXPIRED' || err.code === 'ACCOUNT_DISABLED')) {
      clearAdminLogin();
      window.dispatchEvent(new CustomEvent('admin-auth-lost', { detail: err.code }));
    }
    throw err;
  }
  apiLog.end(res.status);                         // [로그] 성공 INFO
  if (res.status === 204) return null;
  return res.json();
}

// ── 로그인 시간 자동 연장 (BE 261030 POST /api/admin/auth/sessions/refresh) ──
// 관리자 토큰은 60분 뒤 끝난다. 화면을 쓰는 중에 갑자기 로그인 화면으로 튕기지 않게,
// 끝나기 5분 전에 연장 API 를 부른다. 토큰 글자는 그대로이고 만료 시각(expires_at)만 늘어난다.
// ★ 공용 PC 대비: 최근 30분 동안 아무 조작이 없으면 연장하지 않고 그대로 끝나게 둔다.

const REFRESH_BEFORE_MS = 5 * 60 * 1000;   // 만료 5분 전에 연장
const IDLE_LIMIT_MS = 30 * 60 * 1000;      // 이 시간 동안 조작이 없으면 연장 안 함
const RETRY_MS = 60 * 1000;                // 연장 실패(네트워크 등) 때 1분 뒤 한 번 더

/** 만료 시각까지 남은 시간(ms) 중 「언제 연장할지」를 계산한다. 값이 이상하면 null. */
export function refreshDelayMs(expiresAt, now = Date.now()) {
  const end = new Date(expiresAt ?? '').getTime();
  if (!Number.isFinite(end)) return null;
  return Math.max(end - now - REFRESH_BEFORE_MS, 0);
}

/** 연장 API 한 번 부르기 → 저장된 프로필의 만료 시각을 새 값으로 바꾼다. */
export async function refreshAdminSession() {
  const out = await adminApi('/api/admin/auth/sessions/refresh', { method: 'POST' });
  if (out?.admin_token && out.admin_token !== adminToken) {   // 서버가 새 토큰을 주면 바꿔 끼운다(지금은 같은 토큰)
    adminToken = out.admin_token;
    safeSet(TOKEN_KEY, adminToken);
  }
  const profile = loadAdminProfile();
  if (profile && out?.expires_at) safeSet(PROFILE_KEY, JSON.stringify({ ...profile, expires_at: out.expires_at }));
  return out;
}

/**
 * 로그인해 있는 동안 자동 연장을 돌린다. 멈추는 함수를 돌려준다 (AdminApp 이 로그인 상태일 때 부름).
 * 연장이 401(만료)로 실패하면 adminApi 가 'admin-auth-lost' 를 보내 로그인 화면으로 간다.
 */
export function startAdminSessionKeeper() {
  let timer = null;
  let lastActive = Date.now();
  const markActive = () => { lastActive = Date.now(); };
  const events = ['pointerdown', 'keydown'];
  events.forEach((name) => window.addEventListener(name, markActive, { passive: true }));

  const schedule = (delay) => {
    clearTimeout(timer);
    if (delay == null) return;          // 만료 시각을 모르면 연장하지 않는다(만료되면 다시 로그인)
    timer = setTimeout(tick, delay);
  };
  async function tick() {
    if (!adminToken) return;                                   // 이미 로그아웃
    if (Date.now() - lastActive > IDLE_LIMIT_MS) return;       // 오래 쉬었으면 그대로 끝나게 둔다
    try {
      const out = await refreshAdminSession();
      schedule(refreshDelayMs(out?.expires_at));
    } catch (err) {
      if (err?.status === 0) schedule(RETRY_MS);               // 네트워크 문제면 1분 뒤 다시
    }
  }

  schedule(refreshDelayMs(loadAdminProfile()?.expires_at));
  return () => {
    clearTimeout(timer);
    events.forEach((name) => window.removeEventListener(name, markActive));
  };
}

/** 같은 내용을 두 번 보내도 한 번만 처리되게 하는 키 (회원 등록 API-MBR-01). */
export function newIdempotencyKey() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return `adm-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}
