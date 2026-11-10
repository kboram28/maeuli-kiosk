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

/**
 * 11/10 손질: 화면에 보일 마트 이름 — 서버 mart_name 끝의 「(MART-001)」 같은 관리 코드만 뗀다.
 * 같은 마트인지 비교할 때는 이 함수 말고 원래 mart_name 을 쓴다.
 */
export function martDisplayName(name) {
  if (!name) return '';
  return String(name).replace(/\s*\(MART-[A-Za-z0-9-]+\)\s*$/, '').trim();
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

/**
 * 관리자 화면용 품목 상태 글자. 서버 status.label 은 주민용 문구(「품절 — 요청 취소」·「마트 전달」)라
 * 마트 담당이 할 일 기준으로 code 에서 글자를 만든다. 모르는 code 는 서버 label → code 순서로 보여 준다.
 */
export const ADMIN_ITEM_STATUS = {
  REQUESTED: '회신 전', SENT: '회신 전', READY: '준비 완료', OUT_OF_STOCK: '품절',
  CANCELLED: '주민 취소', RECEIVED: '수령 완료', NOT_RECEIVED: '미수령',
};
export const itemStatusText = (s) => ADMIN_ITEM_STATUS[s?.code] ?? s?.label ?? s?.code ?? '—';

/** 주민이 취소한 품목 — 회신·수령·합계·개수 대상이 아니다 (서버 market.py "CANCELLED": "취소") */
export const isCancelled = (it) => it.status?.code === 'CANCELLED';

/** pickup-list residents[] → 품목 하나하나에 주민 라벨을 붙여 평평하게 */
export function flattenItems(residents = []) {
  return residents.flatMap((r, ri) => (r.items ?? []).map((it) => ({
    ...it, pickup_label: r.pickup_label, residentIndex: ri, submitted_at: r.submitted_at ?? null,
    member_id: r.member_id ?? null, member_name: r.member_name ?? null,
  })));
}

/**
 * 품목별 보기: product_name 으로 묶는다 (서버에 품목별 집계 API 가 없어 화면이 묶음).
 * requested_name 만 있는 줄(주민이 말로 요청한 품목)은 묶지 않고 한 줄씩 둔다.
 * 취소 품목은 합계·주민 수·itemIds 에서 빼고 cancelledItems[] 에만 모은다([주민 취소] 칩용).
 * 취소 품목만 있는 상품은 일반 행(items 비움)으로 두고 CANCELLED 칩에서만 보인다.
 */
export function groupItemsByProduct(residents = []) {
  const rows = new Map();
  for (const it of flattenItems(residents)) {
    const key = it.product_name ? `p:${it.product_name}` : `i:${it.item_id}`;
    if (!rows.has(key)) {
      rows.set(key, { key, name: itemName(it), loose: !it.product_name, items: [], cancelledItems: [] });
    }
    const row = rows.get(key);
    // 취소 품목은 일반 목록이 아니라 칩용 칸에만 넣는다
    if (isCancelled(it)) row.cancelledItems.push(it);
    else row.items.push(it);
  }
  return [...rows.values()]
    // 일반 품목·취소 품목 둘 다 없으면 행을 만들지 않는다(이론상 없음)
    .filter((r) => r.items.length || r.cancelledItems.length)
    .map((r) => ({
      ...r,
      // 합계·주민 수·회신 대상 id 는 취소 제외
      itemIds: r.items.map((i) => i.item_id),
      totalQuantity: r.items.reduce((s, i) => s + (Number(i.quantity) || 0), 0),
      residentCount: new Set(r.items.map((i) => i.residentIndex)).size,
      statusLabels: [...new Set(r.items.map((i) => itemStatusText(i.status)))].filter(Boolean),
      notes: [...new Set(r.items.map((i) => i.receipt_note).filter(Boolean))],
    }));
}

/** requested_name 만 있는 줄이 섞여 있으면 품목별 묶음이 갈라지므로 [주민별]을 기본 보기로 */
export const hasLooseItems = (residents = []) => flattenItems(residents).some((i) => !i.product_name && !isCancelled(i));

/** 이미 수령 기록이 끝난 품목은 다시 회신할 수 없다 (서버 ALREADY_PROCESSED) */
export const isReceiptDone = (it) => ['RECEIVED', 'NOT_RECEIVED'].includes(it.status?.code);

/**
 * 고른 회신 → API-MKT-11 본문 replies[].
 * @param {Record<string,'READY'|'OUT_OF_STOCK'>} choice  item_id → 고른 상태 (안 고른 품목은 없음 → 보내지 않음)
 * @param {Record<string,string>} notes  item_id → 마트 메모
 * @param {Record<string,object>|null} itemsById  item_id → 품목(있으면 취소 품목은 보내지 않음)
 * 같은 (상태, 메모)끼리 한 덩어리로 보낸다. reorder 는 G4 에서 숨기고 항상 false.
 */
export function buildReplies(choice = {}, notes = {}, itemsById = null) {
  const groups = new Map();
  for (const [itemId, status] of Object.entries(choice)) {
    if (!status) continue;
    // 취소 품목 id 가 choice 에 남아 있어도 서버로 보내지 않는다
    if (itemsById && isCancelled(itemsById[itemId])) continue;
    const note = (notes[itemId] ?? '').trim();
    const k = `${status}|${note}`;
    if (!groups.has(k)) groups.set(k, { item_ids: [], status, mart_note: note || null, reorder: false });
    groups.get(k).item_ids.push(itemId);
  }
  return [...groups.values()];
}

/** 상태 칩. ALL 은 취소 품목을 뺀다. CANCELLED 칩은 맨 끝, 주황 테두리, 수를 늘 보인다 */
export const STATUS_FILTERS = [
  { key: 'ALL', label: '전체' }, { key: 'PENDING', label: '회신 전' },
  { key: 'READY', label: '준비 완료' }, { key: 'OUT_OF_STOCK', label: '품절' },
  { key: 'CANCELLED', label: '주민 취소', warn: true },   // 화면에서 `주민 취소 ${n}`
];

/**
 * 상태 칩 판별.
 * CANCELLED 칩: 취소 품목만 / 나머지 칩: 취소 품목은 언제나 뺀다
 * PENDING = REQUESTED·SENT · READY · OUT_OF_STOCK = code 같음 · ALL = 취소 아닌 것 전부
 */
export function matchStatus(it, key) {
  const code = it?.status?.code;
  if (key === 'CANCELLED') return code === 'CANCELLED';
  if (code === 'CANCELLED') return false;
  if (key === 'ALL') return true;
  if (key === 'PENDING') return code === 'REQUESTED' || code === 'SENT';
  if (key === 'READY' || key === 'OUT_OF_STOCK') return code === key;
  return false;
}

/** 방문 전체의 취소 품목 수 → 칩 「주민 취소 n」 (필터 글자와 상관없이 방문 전체 기준) */
export const countCancelled = (residents = []) => flattenItems(residents).filter(isCancelled).length;

/**
 * pickup-list residents[] → 주민별 주문 묶음.
 *   residents[] 한 칸 = 주문 1건. 같은 member_id 끼리 묶고, 주문은 submitted_at 오름차순, 주민은 첫 주문 시각 순.
 *   반환: [{ key, name, label, orders: [{ key, requestId, submittedAt, timeText, items, itemCount, cancelledCount }] }]
 *   · itemCount = 취소 아닌 품목 줄 수 / cancelledCount = 취소 품목 줄 수
 *   · label(주민 줄 글자) = name + (동명이인일 때만 ` (${birthYear})`)
 *       동명이인 = 이 방문 안에 member_name 이 같고 member_id 가 다른 회원이 있을 때. birth_year 가 없으면 붙이지 않음
 * 대비 화면(Figma G4-05d): member_id 가 없으면 묶지 않는다(동명이인이 섞이지 않게).
 *   residents[] 한 칸마다 주민 1명 · 주문 1건, name/label = pickup_label 그대로, timeText = '주문 시각 준비 중'
 */
export function groupOrdersByMember(residents = []) {
  // 동명이인: 같은 이름에 member_id 가 둘 이상이면 출생 연도를 붙인다
  const nameIds = new Map();
  for (const r of residents) {
    if (!r.member_id || !r.member_name) continue;
    if (!nameIds.has(r.member_name)) nameIds.set(r.member_name, new Set());
    nameIds.get(r.member_name).add(r.member_id);
  }
  const needsBirth = (name, id) => Boolean(name && id && (nameIds.get(name)?.size ?? 0) > 1);

  /** 품목을 flattenItems 와 같은 모양으로 만든다(회신 선택이 item_id 기준) */
  const toItems = (r, ri) => (r.items ?? []).map((it) => ({
    ...it, pickup_label: r.pickup_label, residentIndex: ri, submitted_at: r.submitted_at ?? null,
    member_id: r.member_id ?? null, member_name: r.member_name ?? null,
  }));

  /** 주문 한 건 칸 */
  const toOrder = (r, ri, timeText) => {
    const items = toItems(r, ri);
    return {
      key: r.request_id ?? `order:${ri}`,
      requestId: r.request_id ?? null,
      submittedAt: r.submitted_at ?? null,
      timeText,
      items,
      itemCount: items.filter((i) => !isCancelled(i)).length,
      cancelledCount: items.filter(isCancelled).length,
    };
  };

  const byMember = new Map();
  const legacy = [];

  residents.forEach((r, ri) => {
    // 대비 화면: member_id 없으면 묶지 않고 주문마다 따로
    if (!r.member_id) {
      legacy.push({
        key: `legacy:${ri}`,
        name: r.pickup_label,
        label: r.pickup_label,
        legacy: true,
        orders: [toOrder(r, ri, '주문 시각 준비 중')],
      });
      return;
    }
    if (!byMember.has(r.member_id)) {
      byMember.set(r.member_id, {
        key: r.member_id,
        member_id: r.member_id,
        member_name: r.member_name ?? null,
        birth_year: r.birth_year ?? null,
        orders: [],
      });
    }
    const g = byMember.get(r.member_id);
    if (r.member_name) g.member_name = r.member_name;
    if (r.birth_year != null) g.birth_year = r.birth_year;
    g.orders.push(toOrder(r, ri, formatOrderTime(r.submitted_at, '주문 시각 준비 중')));
  });

  const groups = [...byMember.values()].map((g) => {
    // 주문은 submitted_at 오름차순
    g.orders.sort((a, b) => String(a.submittedAt ?? '').localeCompare(String(b.submittedAt ?? '')));
    const name = g.member_name ?? g.orders[0]?.items[0]?.pickup_label ?? '—';
    const label = needsBirth(g.member_name, g.member_id) && g.birth_year != null
      ? `${name} (${g.birth_year})`
      : name;
    return {
      key: g.key,
      name,
      label,
      legacy: false,
      orders: g.orders,
      _first: g.orders[0]?.submittedAt ?? '',
    };
  });
  // 주민은 첫 주문 시각 순
  groups.sort((a, b) => String(a._first).localeCompare(String(b._first)));
  return [...groups.map(({ _first, ...g }) => g), ...legacy];
}

/** 글자 찾기 — 앞뒤·가운데 공백 무시(「계란15」도 「계란 15구」에 맞음) */
export const textMatch = (target = '', q = '') => {
  const key = String(q).replace(/\s+/g, '');
  if (!key) return true;
  return String(target).replace(/\s+/g, '').includes(key);
};

/** 품목별 행 거르기: 이름·분류·상태 세 조건 함께(AND). 상태가 CANCELLED 면 cancelledItems 가 있는 행만 */
export function filterProductRows(rows, { q = '', category = 'ALL', status = 'ALL' } = {}) {
  return rows.filter((r) => {
    if (q && !textMatch(r.name, q)) return false;
    // 분류: 일반·취소 품목 모두에서 본다. null 은 「그 밖에」
    if (category !== 'ALL') {
      const cats = [...r.items, ...(r.cancelledItems ?? [])].map((i) => i.category ?? '그 밖에');
      if (!cats.includes(category)) return false;
    }
    if (status === 'CANCELLED') return (r.cancelledItems?.length ?? 0) > 0;
    // 일반 칩: 취소 제외 품목 중 상태 맞는 것이 하나라도 있어야 함
    return r.items.some((i) => matchStatus(i, status));
  }).map((r) => {
    // CANCELLED 칩은 cancelledItems 를 그대로 쓰고, 그 밖은 상태·합계를 맞춘 일반 품목만
    if (status === 'CANCELLED') return r;
    if (status === 'ALL') return r;
    const items = r.items.filter((i) => matchStatus(i, status));
    return {
      ...r,
      items,
      itemIds: items.map((i) => i.item_id),
      totalQuantity: items.reduce((s, i) => s + (Number(i.quantity) || 0), 0),
      residentCount: new Set(items.map((i) => i.residentIndex)).size,
      notes: [...new Set(items.map((i) => i.receipt_note).filter(Boolean))],
    };
  });
}

/**
 * 주민별 거르기: 이름(member_name, 없으면 pickup_label)이 맞는 주민 → 상태로 품목 거름 → 품목 0개 주문·주민은 뺌
 */
export function filterMemberOrders(groups, { q = '', status = 'ALL' } = {}) {
  return groups.map((g) => {
    // 이름: 묶음 name/label 또는 대비 화면 pickup_label
    const nameHit = !q.trim()
      || textMatch(g.name, q)
      || textMatch(g.label, q)
      || g.orders.some((o) => o.items.some((i) => textMatch(i.pickup_label ?? '', q) || textMatch(i.member_name ?? '', q)));
    if (!nameHit) return null;

    const orders = g.orders.map((o) => {
      const items = o.items.filter((i) => matchStatus(i, status));
      if (!items.length) return null;
      // ALL·일반 칩에서는 취소 품목을 목록에서 빼지만, 주문 줄 「주민 취소 n개 뺌」은 원래 수를 유지한다
      if (status === 'CANCELLED') {
        return { ...o, items, itemCount: 0, cancelledCount: items.length };
      }
      return {
        ...o,
        items,
        itemCount: items.filter((i) => !isCancelled(i)).length,
        cancelledCount: o.cancelledCount,
      };
    }).filter(Boolean);

    if (!orders.length) return null;
    return { ...g, orders };
  }).filter(Boolean);
}

/** 분류 목록 고정 순서(채소·과일·고기·유제품·생선·그 밖에) */
const CATEGORY_ORDER = ['채소', '과일', '고기', '유제품', '생선', '그 밖에'];

/** 분류 목록: 실제 있는 category 만, 6분류 순서. null → 그 밖에. 하나도 없으면 [] → 분류 칸 숨김 */
export function categoriesOf(rows = []) {
  const found = new Set();
  for (const r of rows) {
    for (const it of [...(r.items ?? []), ...(r.cancelledItems ?? [])]) {
      found.add(it.category ?? '그 밖에');
    }
  }
  if (!found.size) return [];
  return CATEGORY_ORDER.filter((c) => found.has(c));
}

// ── 회원 등록 상태 ───────────────────────────────────────────────────────────
export const REGISTRATION_STATUS = {
  PENDING: { label: '접수 대기', tone: 'cream' }, FILLING: { label: '작성 중', tone: 'cream' },
  REGISTERED: { label: '등록 완료', tone: 'blue' }, REJECTED: { label: '반려', tone: 'red' },
  WITHDRAWN: { label: '탈퇴', tone: 'gray' },
};
/** 모르는 코드는 코드 그대로(화면이 깨지지 않게) */
export const registrationStatus = (code) => REGISTRATION_STATUS[code] ?? { label: code ?? '—', tone: 'gray' };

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

// ── 전화번호 ─────────────────────────────────────────────────────────────────
// 서버(API-MBR-03)는 전화번호를 가리지 않은 전체 번호(phone)로 준다(BE 261030).
// 관리자 화면은 발표·공용 PC에서 그대로 보일 수 있으므로 화면에서 가운데를 가린다.

/** 010-1234-5678 → 010-****-5678 · 0311234567 → 031-***-4567 · 값 없음 → '' */
export function maskPhone(phone) {
  const d = String(phone ?? '').replace(/\D/g, '');   // 숫자만 남긴다 (하이픈·공백 무시)
  if (!d) return '';
  if (d.length === 11) return `${d.slice(0, 3)}-****-${d.slice(7)}`;   // 휴대전화 11자리
  if (d.length === 10) return `${d.slice(0, 3)}-***-${d.slice(6)}`;    // 옛 번호·지역번호 10자리
  return `${'*'.repeat(Math.max(d.length - 4, 0))}${d.slice(-4)}`;     // 그 밖: 끝 4자리만 보인다
}

/**
 * 회원 등록 전 전화번호 1차 검사. 통과면 null, 아니면 안내 문구.
 * 서버 MemberRegisterIn.phone = 필수 · 글자 수 9~20 (최종 판정은 서버).
 */
export function phoneProblem(phone) {
  const raw = String(phone ?? '').trim();
  if (!raw) return '전화번호를 넣어 주세요. 키오스크 로그인에 써요.';
  const digits = raw.replace(/\D/g, '');
  if (raw.length < 9 || raw.length > 20 || digits.length < 9) return '전화번호를 다시 확인해 주세요. (예: 010-1234-5678)';
  if (/[^\d\s-]/.test(raw)) return '숫자와 하이픈(-)만 넣어 주세요.';
  return null;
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

/**
 * G4-05: 같은 주민의 주문들을 품목별 한 줄로 합친다.
 * MKT-10은 product_id를 아직 주지 않으므로 상품명(요청 품목은 요청명)·단위로 구분한다.
 * 화면에 합계를 보여도 원본 items/itemIds는 남겨 회신·메모가 실제 주문 모두에 적용되게 한다.
 * 호출 전 상태 필터가 적용되어 있으며 취소 내역은 일반 품목과 섞지 않는다.
 */
export function mergeMemberItems(group, cancelledMode = false) {
  const rows = new Map();
  for (const order of group.orders ?? []) {
    for (const item of order.items ?? []) {
      if (isCancelled(item) !== cancelledMode) continue;
      const identity = item.product_id ? ['id', item.product_id]
        : item.product_name ? ['product', item.product_name]
        : item.requested_name ? ['request', item.requested_name] : ['item', item.item_id];
      const key = JSON.stringify([...identity, item.package_unit ?? '']);
      if (!rows.has(key)) rows.set(key, { key, name: itemName(item), loose: !item.product_name,
        unit: item.package_unit, quantity: 0, items: [], itemIds: [], replyItems: [], notes: [] });
      const row = rows.get(key);
      row.quantity += Number(item.quantity) || 0;
      row.items.push(item);
      row.itemIds.push(item.item_id);
      if (!isCancelled(item) && !isReceiptDone(item)) row.replyItems.push(item);
      if (item.receipt_note && !row.notes.includes(item.receipt_note)) row.notes.push(item.receipt_note);
    }
  }
  return [...rows.values()];
}
