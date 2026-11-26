// src/admin/adminApi.js
// ─────────────────────────────────────────────────────────────────────────────
// 관리자 화면이 부르는 API 목록 — 함수 하나 = 서버 API 하나.
//
//   ✅ 서버에 이미 있음 (app/api/admin.py · member_admin.py · market_admin.py)
//   토큰 갱신(POST /api/admin/auth/sessions/refresh)은 토큰을 다루므로 adminClient.js 에 있다.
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

/**
 * ✅ API-MBR-03 회원 상세 → { ..., pin_status{ locked, pin_failed_total, account_locked_at },
 *                              phone(전체 번호 · 없으면 null), face_registered }
 *   phone·face_registered = BE 261030 추가. 화면은 maskPhone 으로 가려서 보여 준다.
 */
export const getMember = (memberId) => adminApi(`/api/admin/members/${memberId}`);

/**
 * ✅ API-MBR-01 회원 등록. 같은 내용 재전송은 Idempotency-Key 로 막는다.
 * phone 은 필수(BE 261030, 글자 수 9~20). 빠지면 서버가 422 로 거절한다.
 */
export const registerMember = (body, idempotencyKey = newIdempotencyKey()) =>
  adminApi('/api/admin/members', { method: 'POST', body, headers: { 'Idempotency-Key': idempotencyKey } });

/** ✅ API-MBR-05 비밀번호 초기화·잠금 해제 (경로는 복수형 pin-resets) → { member_id, unlocked } */
export const resetPin = (memberId, new_pin) =>
  adminApi(`/api/admin/members/${memberId}/pin-resets`, { method: 'POST', body: { new_pin } });

// ── 잠금 해제 요청 ───────────────────────────────────────────────────────────
/**
 * ✅ GET /api/admin/members/account-unlock-requests (BE 261030, 지자체 담당자 전용)
 *   계정이 잠기면 서버가 자동으로 만든 「잠금 해제 요청」 중 아직 열린 것(RECEIVED·IN_REVIEW)만 준다.
 *   → { items[]{ info_change_request_id, member_id, member_name, village_name, summary_text, created_at } }
 *   · 쪽 나눔(next_cursor) 없음 — 한 번에 다 온다.
 *   · 응답에 상태·처리 시각·접수 경로가 없다 → 열린 요청 = 「접수됨」, 접수 경로 = 자동(계정 잠금)으로 채운다.
 */
export async function listUnlockRequests() {
  const res = await adminApi('/api/admin/members/account-unlock-requests');
  return {
    items: (res?.items ?? []).map((r) => ({
      ...r,
      request_status: r.request_status ?? 'RECEIVED',   // 서버는 열린 요청만 주므로 기본값 = 접수됨
      created_by_type: r.created_by_type ?? 'SYSTEM',   // 비밀번호 15회 실패 때 서버가 자동 생성
    })),
  };
}

// ── 키오스크 단말 얼굴 잠금 (지자체 담당자) ──────────────────────────────────
// 얼굴 인식 10분에 10회 실패 → 그 키오스크의 얼굴 인식만 10분 정지(계정 잠금과 별개).
// 화면(단말 관리)은 Figma 「관리자 대시보드 [최종demo]」 자리 정한 뒤 만든다 — API 함수만 먼저 둔다.

/**
 * ✅ GET /api/admin/kiosk-devices (BE 261030) — 담당 마을 단말 목록 + 얼굴 잠금 상태
 * → { items[]{ device_id, village_id, village_name, install_location, device_status, face_locked, face_locked_seconds_left } }
 *   install_location = 설치 장소 (BE 11/02 00228c9 추가 · 없으면 null) — 단말 이름 칸이 따로 없어 이름처럼 쓴다
 *   device_status = 지금은 'ACTIVE' 하나뿐 (BE 11/02 회신 — 해지 기능이 생기면 값이 늘어남)
 *   face_locked_seconds_left = 잠금이 풀리기까지 남은 초 (잠기지 않았으면 null)
 */
export const listKioskDevices = (village_id) =>
  adminApi('/api/admin/kiosk-devices', { query: { village_id } });

/** ✅ DELETE /api/admin/kiosk-devices/{deviceId}/face-lock (BE 261030) — 얼굴 잠금 수동 해제 → { device_id, unlocked } */
export const unlockKioskFace = (deviceId) =>
  adminApi(`/api/admin/kiosk-devices/${deviceId}/face-lock`, { method: 'DELETE' });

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
 * → { visits[]{ visit_id, visit_date, mart_name, status{code,label}, requested_item_count,
 *               arrival_time_text,   // 🆕 11/04 BE — 방문 일정 도착 안내. 등록 안 된 방문은 null
 *               order_deadline_at } } // 🆕 11/04 BE — 요청 마감 시각 KST ISO (항상 값 있음)
 *   status.code = OPEN · CLOSED · DONE · CANCELLED (OPEN 이어도 마감이 지나면 CLOSED 로 온다)
 */
export const listMarketVisits = () => adminApi('/api/admin/market/visits');

/**
 * ✅ API-MKT-13 방문 일정(회차) 만들기 — MART_STAFF 만 (BE 261105 · 받는 곳 261109)
 *   body { mart_id, mart_name, village_ids[], visit_date, arrival_time_text, pickup_place, order_deadline_at? }
 *   · order_deadline_at 을 빼면 서버가 「방문 2일 전 18시」로 채운다. 넣을 때는 꼭 +09:00 (visitForm.seoulIso)
 *   · village_ids 마다 방문이 하나씩 생기지만 받는 곳·시간은 하나뿐 → 화면은 마을마다 한 번씩 부른다
 *   · 마감이 지금보다 앞이면 422 VALIDATION_FAILED
 * → { visits[]{ visit_id, village_id, visit_date, mart_name, arrival_time_text, pickup_place, order_deadline_at, status } }
 */
export const createMarketVisit = (body) => adminApi('/api/admin/market/visits', { method: 'POST', body });

/**
 * ✅ API-MKT-14 방문 일정 고치기·취소 — MART_STAFF 만 (제작자 포함)
 *   body 는 바뀐 칸만: { pickup_place?, arrival_time_text?, order_deadline_at? }
 *   취소: { visit_status: 'CANCELLED', cancel_reason } — 이유가 없으면 422
 *   ⚠ null 을 보내면 서버가 「안 바꿈」으로 본다 → 칸을 지울 때는 빈 글자('')
 * → 만들기 응답의 visits[] 한 건 모양
 */
export const updateMarketVisit = (visitId, body) =>
  adminApi(`/api/admin/market/visits/${visitId}`, { method: 'PATCH', body });

// ── 마트 상품 관리 (BE 2badd32 · 11/25) — Figma [G4화면] ③줄 MP-01·02·03 ─────────
// 권한은 방문 일정과 같은 market_visit_manage (마트 담당자·제작자). 계산은 productForm.js

/**
 * ✅ 마트 상품 목록 (관리자) — MART_STAFF 는 자기 마트만, 제작자는 모든 마트
 *   includeInactive=true 면 숨긴(is_active=false) 상품도 온다 — 목록 화면은 늘 true (되살리기 때문)
 * → { products[]{ product_id, mart_id, product_name, category, spec_capacity, spec_package, spec_count,
 *                  spec_note, price_hint, is_active, expected_price_as_of } }
 *   price_hint = 참고 가격(원, 결제 금액 아님) · expected_price_as_of = 참고 가격을 마지막으로 바꾼 때(KST ISO)
 */
export const listMartProducts = ({ includeInactive = true } = {}) =>
  adminApi('/api/admin/market/products', { query: includeInactive ? { include_inactive: 'true' } : {} });

/**
 * ✅ 상품 등록 — body { product_name(필수), category?, spec_capacity?, spec_package?, spec_count?, spec_note?, price_hint? }
 *   mart_id 는 안 보내면 로그인한 마트로 채워진다(제작자는 필수 → 422)
 * → 목록 products[] 한 건 모양
 */
export const createMartProduct = (body) => adminApi('/api/admin/market/products', { method: 'POST', body });

/**
 * ✅ 상품 고치기 · 숨기기 · 되살리기 — 보낸 칸만 바뀐다
 *   숨기기 { is_active: false } · 되살리기 { is_active: true } (삭제 API 없음 — 지난 주문 이름을 남기려고)
 *   다른 마트 상품이면 403 · 없는 상품이면 404
 */
export const updateMartProduct = (productId, body) =>
  adminApi(`/api/admin/market/products/${productId}`, { method: 'PATCH', body });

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

// ── 품앗이 (이장님) ──────────────────────────────────────────────────────────
// adminClient.adminApi 는 query 의 undefined·null·빈 문자열을 주소에 넣지 않는다.
// 그래서 여기서 한 번 더 거르지 않아도 from= 같은 빈 조건이 나가지 않는다.

/** ✅ API-HLP-10 품앗이 전체 일정 (이장님 · 조회 전용) → { items[], next_cursor } */
export const listHelpRequests = (query = {}) => adminApi('/api/admin/help-requests', { query });

/**
 * ✅ API-HLP-10 단건 조회 (BE 56d5b8b · 11/03). 응답 모양은 목록과 같고 1건만 온다.
 *   없거나 다른 마을 모집이면 items: [] → null 을 돌려준다.
 *   ⚠ cursor 를 같이 보내면 서버가 1건을 잘라 버린다 → help_request_id 만 보낸다.
 */
export async function getHelpRequest(helpRequestId) {
  const res = await adminApi('/api/admin/help-requests', { query: { help_request_id: helpRequestId } });
  return res?.items?.[0] ?? null;
}
