// src/logging/session.js
// ─────────────────────────────────────────────────────────────
// 로그용 세션 ID (익명 번호, 예: s-3f9a1c2b)
// - 백엔드는 토큰으로 사용자를 알아보지만(BE 답신), 프론트 로그 파일 안에서
//   "한 사람이 한 일"을 묶으려면 세션 ID가 따로 필요하다. → 헤더로는 안 보내고 로그 내용에만 넣는다.
// - ★ 세션 토큰은 비밀값이라 절대 로그에 쓰지 않는다.
// - 키오스크는 여러 사람이 번갈아 쓰므로, 대기 화면(A-01)으로 돌아갈 때마다 새로 발급한다.
// ─────────────────────────────────────────────────────────────

const STORAGE_KEY = 'mai_log_session_id';
let current = null;

// 짧은 익명 번호를 만든다
function makeId() {
  const raw = (typeof crypto !== 'undefined' && crypto.randomUUID)
    ? crypto.randomUUID()
    : Math.random().toString(16).slice(2) + Date.now().toString(16);
  return 's-' + raw.replace(/-/g, '').slice(0, 8);
}

// sessionStorage는 시크릿 모드 등에서 오류가 날 수 있어 try/catch로 감싼다
function save(id) { try { sessionStorage.setItem(STORAGE_KEY, id); } catch { /* 메모리 값으로 계속 */ } }
function load() { try { return sessionStorage.getItem(STORAGE_KEY); } catch { return null; } }

/** 현재 세션 ID. 없으면 만든다 (새로고침해도 탭이 열려 있는 동안 유지 — 세션 토큰과 같은 방식) */
export function getSessionId() {
  if (!current) {
    current = load() || makeId();
    save(current);
  }
  return current;
}

/** 새 세션 ID 발급. 이전 값과 새 값을 돌려준다 (로그로 "세션 바뀜"을 남길 때 씀) */
export function renewSessionId() {
  const previous = current;
  current = makeId();
  save(current);
  return { previous, next: current };
}

/**
 * 서버 세션 번호로 바꾼다 (11/06 BE 확정: POST /api/sessions 응답의 session_id, UUID)
 *  - 세션 시작 전(대기·카메라 인식) 로그는 프론트가 만든 s-xxxx 번호로 남고,
 *    세션이 시작되면 그 뒤 로그는 서버 session_id 로 남는다.
 *  - BE [http] 줄에는 앞 8자리만 찍힌다(session=ef3833f5) → 맞춰 볼 때 앞 8자리로 비교.
 *  - ★ session_token 은 절대 넘기지 않는다.
 * @returns {{ previous: string|null, next: string } | null}
 */
export function setServerSessionId(serverId) {
  if (!serverId) return null;
  const previous = current;
  current = String(serverId);
  save(current);
  return { previous, next: current };
}

/** 테스트 전용: 메모리 값 비우기 */
export function _resetSessionForTest() { current = null; }
