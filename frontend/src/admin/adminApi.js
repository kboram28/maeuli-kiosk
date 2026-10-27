// src/admin/adminApi.js
// ─────────────────────────────────────────────────────────────────────────────
// 관리자 화면이 부르는 API 목록 — 함수 하나 = 서버 API 하나.
//
//   ✅ 서버에 이미 있음 (app/api/admin.py · member_admin.py · market_admin.py)
//   🆕 백엔드에 요청한 새 API (요청서: MVP이후_2610/261023_FE→BE_관리자대시보드_API요청_...md)
//      → 서버에 아직 없으면 404/405 가 오고, 화면은 err.notReady 로 대체 표시를 한다.
//
// 응답 필드 이름은 서버 그대로(snake_case). 화면에서 바꾸지 않는다.
// ─────────────────────────────────────────────────────────────────────────────
import { adminApi, newIdempotencyKey } from './adminClient';

// ── 로그인·권한 ──────────────────────────────────────────────────────────────
/** ✅ API-ACC-01 관리자 로그인 → { admin_token, expires_at, role, scope, display_name } */
export const login = (login_id, password) =>
  adminApi('/api/admin/auth/sessions', { method: 'POST', body: { login_id, password }, noAuth: true });

/** ✅ API-ACC-02 허용 메뉴·동작 → { role{code,label}, scope, menus[], actions[] } */
export const getPermissions = () => adminApi('/api/admin/me/permissions');

/** ✅ API-ACC-05 담당 마을 → { items[]{ village_id, village_name, sigungu_code, eupmyeon_code, is_virtual } } */
export const listVillages = (query = {}) => adminApi('/api/admin/villages', { query });

// ── 회원 (지자체 담당자·제작자) ──────────────────────────────────────────────
/** ✅ API-MBR-02 회원 목록 (한 쪽) → { items[], next_cursor } */
export const listMembersPage = (query = {}) => adminApi('/api/admin/members', { query });

/**
 * API-MBR-02 를 next_cursor 가 없을 때까지 불러 한 마을(또는 전체)의 회원을 모두 모은다.
 * 담당 지역 단위라 회원 수가 많지 않다(서버 주석 기준). 100명씩 받는다.
 */
export async function listAllMembers({ village_id, q } = {}) {
  const all = [];
  let cursor;
  // 무한 반복 방지: 최대 50쪽(5,000명)
  for (let page = 0; page < 50; page += 1) {
    const res = await listMembersPage({ village_id, q, limit: 100, cursor });
    all.push(...res.items);
    if (!res.next_cursor) break;
    cursor = res.next_cursor;
  }
  return all;
}

/** ✅ API-MBR-03 회원 상세 → { ..., pin_status{ locked, pin_failed_total, account_locked_at } } */
export const getMember = (memberId) => adminApi(`/api/admin/members/${memberId}`);

/**
 * ✅ API-MBR-01 회원 등록. 같은 내용 재전송은 Idempotency-Key 로 막는다.
 * phone 은 🆕 요청 중 — 지금 서버는 모르는 필드를 무시하므로 보내도 안전하다.
 */
export const registerMember = (body, idempotencyKey = newIdempotencyKey()) =>
  adminApi('/api/admin/members', { method: 'POST', body, headers: { 'Idempotency-Key': idempotencyKey } });

/** ✅ API-MBR-05 비밀번호 초기화·잠금 해제 (경로는 복수형 pin-resets) → { member_id, unlocked } */
export const resetPin = (memberId, new_pin) =>
  adminApi(`/api/admin/members/${memberId}/pin-resets`, { method: 'POST', body: { new_pin } });

// ── 잠금 해제 요청 ───────────────────────────────────────────────────────────
/**
 * 🆕 GET /api/admin/info-change-requests — 계정 잠금 때 서버가 자동으로 만든 「잠금 해제 요청」 목록.
 * → { items[]{ info_change_request_id, member_id, member_name, village_name, request_type,
 *              created_by_type, summary_text, request_status, created_at, processed_at }, next_cursor }
 */
export const listUnlockRequests = (query = {}) =>
  adminApi('/api/admin/info-change-requests', { query: { request_type: 'account_unlock', ...query } });

// ── 계정·권한 (제작자 전용) ──────────────────────────────────────────────────
/** 🆕 GET /api/admin/accounts → { items[]{ account_id, login_id, display_name, role, region_code, village_ids[], mart_id, equipment_site_id, is_active, created_at } } */
export const listAccounts = () => adminApi('/api/admin/accounts');

/** 🆕 POST /api/admin/accounts — 계정 만들기 + 권한 부여 */
export const createAccount = (body) => adminApi('/api/admin/accounts', { method: 'POST', body });

/** 🆕 PATCH /api/admin/accounts/{id} — 역할·담당 범위 바꾸기, 사용 중지/재사용 */
export const updateAccount = (accountId, body) =>
  adminApi(`/api/admin/accounts/${accountId}`, { method: 'PATCH', body });

// ── 공동구매 (마트 담당자) — PM 시안 UX-007 MA-SC-09a·09b·09c ──────────────
// 백엔드 app/api/market_admin.py 에 있는 그대로 쓴다. 서버에 없는 값(주문 시각·회원 실명)은 만들지 않는다.

/**
 * ✅ API-MKT-08 방문 일정 목록 (MART_STAFF=자기 마트 · VILLAGE_HEAD=자기 마을, 보기만)
 * → { visits[]{ visit_id, visit_date, mart_name, status{code,label}, requested_item_count } }
 *   status.code = OPEN · CLOSED · DONE · CANCELLED (OPEN 이어도 마감이 지나면 CLOSED 로 온다)
 */
export const listMarketVisits = () => adminApi('/api/admin/market/visits');

/**
 * ✅ API-MKT-10 주민별 수령 목록
 * → { residents[]{ pickup_label, items[]{ item_id, product_name, requested_name, quantity, package_unit,
 *                                          status{code,label}, receipt_note } },
 *     summary{ ready, out_of_stock, received, not_received } }
 *   pickup_label = 서버가 만든 주민 표시 이름(「이름 (요청번호 끝 3자리)」). 화면은 그대로만 쓴다.
 */
export const getPickupList = (visitId) => adminApi(`/api/admin/market/visits/${visitId}/pickup-list`);

/**
 * ✅ API-MKT-11 품목 회신 — MART_STAFF 전용. Idempotency-Key 없음 → 화면은 보내는 동안 버튼을 잠근다.
 *   마감 전 409 VISIT_NOT_CLOSED · 수령 기록이 끝난 품목 409 ALREADY_PROCESSED
 * @param {string} visitId
 * @param {{item_ids:string[], status:'READY'|'OUT_OF_STOCK', mart_note:string|null, reorder:false}[]} replies
 * → { updated_item_count, notified_count, item_status_counts }
 */
export const replyItems = (visitId, replies) =>
  adminApi(`/api/admin/market/visits/${visitId}/replies`, { method: 'POST', body: { replies } });

/**
 * ✅ API-MKT-12 수령 기록 — MART_STAFF 전용(이장님 대행 불가). 헤더 Idempotency-Key 를 붙인다.
 *   같은 키·같은 내용 → 저장된 응답 그대로(중복 저장 없음) · 같은 키·다른 내용 → 409 IDEMPOTENCY_KEY_REUSED
 *   회신하지 않은 품목 → 409 ITEM_NOT_REPLIED (BE 10/27 추가)
 *   저장 결과는 회신 메모 뒤에 「수령 N개 · 메모」로 덧붙는다 (BE 10/27 — 덮어쓰지 않음)
 * @param {string} visitId
 * @param {{item_id, result:'received'|'not_received', received_quantity, note, reorder:false}[]} records
 * @param {string} idempotencyKey  처음 저장할 때 1개 만들고, 실패 뒤 다시 저장할 때는 같은 키를 쓴다
 * → { recorded_count, item_status_counts }
 */
export const recordReceipts = (visitId, records, idempotencyKey) =>
  adminApi(`/api/admin/market/visits/${visitId}/receipts`, {
    method: 'POST', body: { records }, headers: { 'Idempotency-Key': idempotencyKey },
  });
