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

  let res;
  try {
    res = await fetch(url.toString(), {
      method,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...headers,
        ...(!noAuth && adminToken ? { Authorization: `Bearer ${adminToken}` } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
  } catch {
    throw new AdminApiError(0, { error_code: 'NETWORK' });
  }

  if (!res.ok) {
    const errBody = await res.json().catch(() => null);
    const err = new AdminApiError(res.status, errBody);
    // 토큰이 끝났거나 계정이 중지됨 → 들고 있던 토큰을 버리고 화면 전체에 알린다 (AdminApp 이 로그인으로 보냄)
    if (!noAuth && (err.code === 'ADMIN_TOKEN_EXPIRED' || err.code === 'ACCOUNT_DISABLED')) {
      clearAdminLogin();
      window.dispatchEvent(new CustomEvent('admin-auth-lost', { detail: err.code }));
    }
    throw err;
  }
  if (res.status === 204) return null;
  return res.json();
}

/** 같은 내용을 두 번 보내도 한 번만 처리되게 하는 키 (회원 등록 API-MBR-01). */
export function newIdempotencyKey() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return `adm-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}
