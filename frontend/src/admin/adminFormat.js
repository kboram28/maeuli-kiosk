// src/admin/adminFormat.js
// ─────────────────────────────────────────────────────────────────────────────
// 화면 없이 계산만 하는 함수 모음 (테스트: adminFormat.test.js).
//   · 날짜·시각 글자 만들기
//   · 마트 방문을 오늘 / 다가오는 / 지난 으로 나누기 (MA-SC-09a)
//   · 품목별로 묶기 · 회신 보낼 내용 만들기 (MA-SC-09b)
//   · 수령 기록 기본값 · 보낼 내용 만들기 (MA-SC-09c)
//   · 회원을 마을별로 묶기 · 비밀번호 4자리 1차 검사
// ─────────────────────────────────────────────────────────────────────────────

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

// ── 역할 ─────────────────────────────────────────────────────────────────────
/** 서버 role 코드 → 화면 이름. DEVELOPER(제작자)는 백엔드에 추가 요청한 역할이다. */
export const ROLE_LABELS = {
  DEVELOPER: '제작자',
  LOCAL_GOV: '지자체 담당자',
  VILLAGE_HEAD: '이장님',
  MART_STAFF: '마트 담당자',
  EQUIPMENT_STAFF: '농기계 담당자',
};
export const roleLabel = (code) => ROLE_LABELS[code] ?? code ?? '';

/** 역할별로 꼭 정해야 하는 담당 범위 (권한 관리 화면 입력칸). 서버 accessible_villages() 규칙과 같다. */
export const ROLE_SCOPE_FIELD = {
  DEVELOPER: null,                      // 전체 — 담당 범위 없음
  LOCAL_GOV: 'region_code',             // 담당 지역 코드(시군구·읍면)
  VILLAGE_HEAD: 'village_ids',          // 부여된 마을
  MART_STAFF: 'mart_id',                // 소속 마트
  EQUIPMENT_STAFF: 'equipment_site_id', // 소속 농기계 사업소
};

// ── 날짜·시각 ───────────────────────────────────────────────────────────────
/** 서버 시각(ISO)을 서울 시각 부품으로. 브라우저 시간대와 상관없이 서울 기준. */
function seoulParts(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const parts = new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul', year: 'numeric', month: 'numeric', day: 'numeric',
    hour: 'numeric', minute: 'numeric', hourCycle: 'h23',
  }).formatToParts(d);
  const get = (t) => Number(parts.find((p) => p.type === t)?.value);
  return { year: get('year'), month: get('month'), day: get('day'), hour: get('hour'), minute: get('minute') };
}

/** '2026-10-23T14:12:05+09:00' → '10월 23일 14시 12분'. 값이 없으면 fallback. */
export function formatOrderTime(iso, fallback = '') {
  if (!iso) return fallback;
  const p = seoulParts(iso);
  if (!p) return fallback;
  return `${p.month}월 ${p.day}일 ${p.hour}시 ${String(p.minute).padStart(2, '0')}분`;
}

/** '2026-11-02' → '11/02(월)' — PM 시안 표 형식. 날짜만 있는 값이라 직접 자른다. */
export function formatVisitShort(ymd) {
  if (!ymd) return '';
  const [y, m, d] = ymd.split('-').map(Number);
  const wd = WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${String(m).padStart(2, '0')}/${String(d).padStart(2, '0')}(${wd})`;
}

/** '2026-10-30' → '10월 30일 (금)' */
export function formatVisitDate(ymd) {
  if (!ymd) return '';
  const [y, m, d] = ymd.split('-').map(Number);
  const wd = WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${m}월 ${d}일 (${wd})`;
}

/** 브라우저 날짜(서울) 'YYYY-MM-DD'. 테스트에서는 now 를 넘겨 고정한다. */
export function todaySeoul(now = new Date()) {
  const p = seoulParts(now.toISOString());
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

// ── MA-SC-09a 방문 나누기 ────────────────────────────────────────────────────
/**
 * 방문을 오늘 / 다가오는 방문(가까운 순) / 지난 방문(최근 순) 으로 나눈다. 기준은 브라우저 날짜.
 * 「돌아오는 가장 가까운 방문」이 맨 위에 오도록 오늘 → 다가오는 순서로 그린다.
 */
export function splitVisitSections(visits = [], today = todaySeoul()) {
  const byDateAsc = (a, b) => a.visit_date.localeCompare(b.visit_date);
  return {
    today: visits.filter((v) => v.visit_date === today),
    upcoming: visits.filter((v) => v.visit_date > today).sort(byDateAsc),
    past: visits.filter((v) => v.visit_date < today).sort((a, b) => byDateAsc(b, a)),
  };
}

// ── MA-SC-09b 품목별 묶기·회신 ───────────────────────────────────────────────
/** 물품 이름: 상품명 → 없으면 주민이 말한 이름 */
export const itemName = (i) => i.product_name ?? i.requested_name ?? '(이름 없음)';

/** pickup-list residents[] → 품목 하나하나에 주민 라벨을 붙여 평평하게 */
export function flattenItems(residents = []) {
  return residents.flatMap((r, ri) => (r.items ?? []).map((it) => ({
    ...it, pickup_label: r.pickup_label, residentIndex: ri, submitted_at: r.submitted_at ?? null,
  })));
}

/**
 * 품목별 보기: product_name 으로 묶는다 (서버에 품목별 집계 API 가 없어 화면이 묶음).
 * requested_name 만 있는 줄(주민이 말로 요청한 품목)은 묶지 않고 한 줄씩 둔다.
 * 묶인 item_id 들은 화면에 보이지 않고 회신 때 같이 보낸다.
 */
export function groupItemsByProduct(residents = []) {
  const rows = new Map();
  for (const it of flattenItems(residents)) {
    const key = it.product_name ? `p:${it.product_name}` : `i:${it.item_id}`;
    if (!rows.has(key)) rows.set(key, { key, name: itemName(it), loose: !it.product_name, items: [] });
    rows.get(key).items.push(it);
  }
  return [...rows.values()].map((r) => ({
    ...r,
    itemIds: r.items.map((i) => i.item_id),
    totalQuantity: r.items.reduce((s, i) => s + (Number(i.quantity) || 0), 0),
    residentCount: new Set(r.items.map((i) => i.residentIndex)).size,
    statusLabels: [...new Set(r.items.map((i) => i.status?.label ?? i.status?.code ?? ''))].filter(Boolean),
    notes: [...new Set(r.items.map((i) => i.receipt_note).filter(Boolean))],
  }));
}

/** requested_name 만 있는 줄이 섞여 있으면 품목별 묶음이 갈라지므로 [주민별]을 기본 보기로 */
export const hasLooseItems = (residents = []) => flattenItems(residents).some((i) => !i.product_name);

/** 이미 수령 기록이 끝난 품목은 다시 회신할 수 없다 (서버 ALREADY_PROCESSED) */
export const isReceiptDone = (it) => ['RECEIVED', 'NOT_RECEIVED'].includes(it.status?.code);

/**
 * 고른 회신 → API-MKT-11 본문 replies[].
 * @param {Record<string,'READY'|'OUT_OF_STOCK'>} choice  item_id → 고른 상태 (안 고른 품목은 없음 → 보내지 않음)
 * @param {Record<string,string>} notes  item_id → 마트 메모
 * 같은 (상태, 메모)끼리 한 덩어리로 보낸다. reorder 는 G4 에서 숨기고 항상 false.
 */
export function buildReplies(choice = {}, notes = {}) {
  const groups = new Map();
  for (const [itemId, status] of Object.entries(choice)) {
    if (!status) continue;
    const note = (notes[itemId] ?? '').trim();
    const k = `${status}|${note}`;
    if (!groups.has(k)) groups.set(k, { item_ids: [], status, mart_note: note || null, reorder: false });
    groups.get(k).item_ids.push(itemId);
  }
  return [...groups.values()];
}

// ── MA-SC-09c 수령 기록 ─────────────────────────────────────────────────────
/** 수령 기록을 받을 품목: 회신이 끝난 것(준비 완료·품절). 이미 기록한 것은 보기만. */
export const isReceiptTarget = (it) => ['READY', 'OUT_OF_STOCK'].includes(it.status?.code);

/**
 * 수령 기록 입력 기본값. 받은 수량 = 요청 수량(PM 제안 G4D-10).
 * 품절 품목은 「못 받음」·0개로 미리 둔다 (PM Front 확인 항목 — 팀 결정 전 임시).
 */
export function receiptDefaults(it) {
  const out = it.status?.code === 'OUT_OF_STOCK';
  return { result: out ? 'not_received' : 'received', quantity: out ? 0 : Number(it.quantity) || 0, note: '' };
}

/** 입력값 → API-MKT-12 records[]. reorder 는 G4 에서 숨기고 false */
export function buildReceiptRecords(inputs = {}) {
  return Object.entries(inputs).map(([item_id, v]) => ({
    item_id,
    result: v.result,
    received_quantity: v.result === 'received' ? Number(v.quantity) || 0 : 0,
    note: v.note?.trim() || null,
    reorder: false,
  }));
}

// ── 회원: 마을별로 묶기 ──────────────────────────────────────────────────────
/** 회원을 담당 마을 순서대로 묶는다. 0명인 마을도 남긴다 (응답에 village_id 가 없어 이름으로 묶음). */
export function groupMembersByVillage(villages = [], members = []) {
  const groups = villages.map((v) => ({ village: v, members: [] }));
  const byName = new Map(groups.map((g) => [g.village.village_name, g]));
  const etc = { village: { village_id: '_etc', village_name: '기타' }, members: [] };
  for (const m of members) (byName.get(m.village_name) ?? etc).members.push(m);
  return etc.members.length ? [...groups, etc] : groups;
}

/** 이름 검색 + 잠긴 회원만 거르기 (서버에 locked 필터가 없어 화면에서 거른다) */
export function filterMembers(members = [], { q = '', lockedOnly = false } = {}) {
  const key = q.trim();
  return members.filter((m) => (!key || m.name.includes(key)) && (!lockedOnly || m.locked));
}

// ── 비밀번호 4자리 ───────────────────────────────────────────────────────────
/** 서버 member_rules.BLOCKED_PINS 와 같은 목록 — 보내기 전에 미리 알려 준다(최종 판정은 서버). */
export const BLOCKED_PINS = new Set(['0000', '1111', '2222', '3333', '4444', '5555', '6666', '7777',
  '8888', '9999', '1234', '4321', '1212', '0123']);

/** 화면 쪽 1차 검사. 통과면 null, 아니면 안내 문구. */
export function pinProblem(pin) {
  if (!/^\d{4}$/.test(pin)) return '숫자 4자리를 넣어 주세요.';
  if (BLOCKED_PINS.has(pin)) return '1111·1234처럼 쉬운 번호는 쓸 수 없어요.';
  return null;
}
