// src/admin/marketBoard.js
// ─────────────────────────────────────────────────────────────────────────────
// 마트 준비 게시판(Figma 관리자 대시보드 [G4화면] MB-01·02·03·04) 계산 함수 — PM 11/03 「마트 화면 단순화 v3」
//   사장님은 목록만 보고 물건을 사 온다(보기 전용). 회신·수령 기록은 하지 않는다.
//   화면 밖 순수 함수만 둔다(테스트: marketBoard.test.js).
//
// ★ 서버에 없는 값은 만들지 않는다
//   · 관리자 방문 API(MKT-08)는 11/04 BE 추가로 arrival_time_text(받는 곳·시간, 없으면 null) ·
//     order_deadline_at(요청 마감 시각, 항상 값 있음)도 준다. arrival_time_text 가 null 이면 화면이 방문 날짜로 대신한다.
//   · 단위는 package_unit 그대로(없으면 숫자만) · 주민 이름은 서버 member_name / pickup_label 그대로.
// ─────────────────────────────────────────────────────────────────────────────
import {
  flattenItems, groupOrdersByMember, isCancelled, itemName, mergeMemberItems,
} from './adminFormat';

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

/** ISO 시각 → 서울 시각 조각 (서버 시각은 +09:00 이지만 이 컴퓨터 시간대와 상관없이 서울로 읽는다) */
function seoul(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const parts = new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul', year: 'numeric', month: 'numeric', day: 'numeric',
    hour: 'numeric', minute: 'numeric', weekday: 'short', hourCycle: 'h23',
  }).formatToParts(d);
  const get = (t) => parts.find((p) => p.type === t)?.value;
  return {
    month: Number(get('month')), day: Number(get('day')),
    hour: Number(get('hour')), minute: Number(get('minute')), weekday: get('weekday'),
  };
}
const pad = (n) => String(n).padStart(2, '0');

/** '2026-10-30T14:05:00+09:00' → '10/30 14:05' (주민 카드 주문 시각). 값 없으면 '' */
export function formatShortTime(iso) {
  if (!iso) return '';
  const p = seoul(iso);
  return p ? `${pad(p.month)}/${pad(p.day)} ${pad(p.hour)}:${pad(p.minute)}` : '';
}

/** 마감 시각 → '11/03(화) 18:00'. 값 없으면 '' (11/04부터 관리자 API가 항상 줌 — 옛 응답 대비) */
export function formatDeadline(iso) {
  if (!iso) return '';
  const p = seoul(iso);
  return p ? `${pad(p.month)}/${pad(p.day)}(${p.weekday}) ${pad(p.hour)}:${pad(p.minute)}` : '';
}

/** 인쇄 시각 → '11/03(화) 18:05' — 누른 순간의 서울 시각 */
export const formatPrintedAt = (now = new Date()) => formatDeadline(now.toISOString());

/** 날짜만 있는 값 '2026-11-04' → '11/04(수)' (화면 제목·칩과 같은 모양) */
export function shortDate(ymd) {
  if (!ymd) return '';
  const [y, m, d] = ymd.split('-').map(Number);
  return `${pad(m)}/${pad(d)}(${WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]})`;
}

/** 수량 + 단위 ('4' + '판' → '4판'). 단위가 없으면 숫자만 — 단위를 지어내지 않는다 */
export const qtyText = (quantity, unit) => `${quantity}${unit ?? ''}`;

/** 주민을 하나로 보는 열쇠: member_id, 없으면(옛 응답) pickup_label */
const memberKey = (it) => it.member_id ?? `label:${it.pickup_label}`;

/**
 * ① 게시판에 띄울 방문 고르기 → { current, next }
 *   · 방문 취소(CANCELLED)는 뺀다
 *   · current = 주소로 받은 방문, 없으면 오늘 이후 가장 이른 방문, 그것도 없으면 가장 최근 지난 방문
 *   · next = current 와 같은 마트에서 그 다음 방문 (이장님은 여러 마트를 보므로 같은 마트만)
 *   · 지난 방문 칩은 만들지 않는다(MB-05 보류)
 */
export function pickBoardVisits(visits = [], today, visitId = null) {
  const live = visits.filter((v) => v.status?.code !== 'CANCELLED');
  const byDate = [...live].sort((a, b) => a.visit_date.localeCompare(b.visit_date));
  let current = null;
  if (visitId) current = visits.find((v) => v.visit_id === visitId) ?? null;
  if (!current && !visitId) {
    current = byDate.find((v) => v.visit_date >= today)
      ?? [...byDate].reverse().find((v) => v.visit_date < today) ?? null;
  }
  const next = current
    ? byDate.find((v) => v.mart_name === current.mart_name && v.visit_date > current.visit_date
      && v.visit_id !== current.visit_id) ?? null
    : null;
  return { current, next };
}

/** 같은 이름에 member_id 가 둘 이상일 때만 출생 연도를 붙이는 이름표 (groupOrdersByMember 와 같은 규칙) */
function memberLabels(residents = []) {
  const labels = new Map();
  for (const g of groupOrdersByMember(residents)) {
    const key = g.legacy ? `label:${g.name}` : g.key;
    labels.set(key, g.label);
  }
  return labels;
}

/**
 * ② 품목별 가져올 물건 (MB-01·03 표)
 *   → [{ key, category, name, quantity, unit, memberCount, perMember: [{ key, label, qty, submittedAt }] }]
 *   · 취소 품목은 뺀다(합계·주민 수·주민별 수량 모두)
 *   · product_name 으로 묶고, product_name 없는 줄(말로 요청)은 requested_name 한 줄씩
 *   · 같은 주민의 여러 주문은 수량을 더해 한 번만 · 주민 순서 = 첫 주문 시각 순
 *   · 정렬: 가져올 수량 많은 순 → 같으면 이름 가나다순
 */
export function boardProductRows(residents = []) {
  const labels = memberLabels(residents);
  const rows = new Map();
  const items = flattenItems(residents)
    .filter((it) => !isCancelled(it))
    .sort((a, b) => String(a.submitted_at ?? '').localeCompare(String(b.submitted_at ?? '')));
  for (const it of items) {
    const key = it.product_name ? `p:${it.product_name}` : `i:${it.item_id}`;
    if (!rows.has(key)) {
      // 분류는 서버 값 그대로 — 없으면 「그 밖에」(이름을 바꾸지 않음)
      rows.set(key, { key, category: it.category ?? '그 밖에', name: itemName(it), quantity: 0, units: new Set(), members: new Map() });
    }
    const row = rows.get(key);
    const qty = Number(it.quantity) || 0;
    row.quantity += qty;
    row.units.add(it.package_unit ?? '');
    const mk = memberKey(it);
    if (!row.members.has(mk)) {
      row.members.set(mk, { key: mk, label: labels.get(mk) ?? it.member_name ?? it.pickup_label, qty: 0, submittedAt: it.submitted_at ?? null });
    }
    const m = row.members.get(mk);
    m.qty += qty;
    // 「마감 뒤」 표시는 그 주민의 가장 늦은 주문 시각으로 본다
    if (String(it.submitted_at ?? '') > String(m.submittedAt ?? '')) m.submittedAt = it.submitted_at;
  }
  return [...rows.values()]
    .map((r) => ({
      key: r.key,
      category: r.category,
      name: r.name,
      quantity: r.quantity,
      // 단위가 모두 같을 때만 붙인다 — 다르거나 없으면 숫자만
      unit: r.units.size === 1 ? [...r.units][0] : '',
      memberCount: r.members.size,
      perMember: [...r.members.values()],
    }))
    .sort((a, b) => b.quantity - a.quantity || a.name.localeCompare(b.name, 'ko'));
}

/**
 * ③ 주민별 꾸러미 카드 (MB-02)
 *   → [{ key, label, orderCount, orderTimes: ['10/30 14:05'], lines: [{ key, name, quantity, unit }] }]
 *   · 카드 1장 = 주민 1명(member_id). 같은 주민의 여러 주문은 같은 품목끼리 합침(취소 제외)
 *   · 취소만 있어 담을 물건이 0개인 주민은 카드를 만들지 않는다
 */
export function boardResidentCards(residents = []) {
  return groupOrdersByMember(residents)
    .map((g) => {
      // 취소만 있는 주문은 「주문 n건」에서 뺀다
      const liveOrders = g.orders.filter((o) => o.itemCount > 0);
      return {
        key: g.key,
        label: g.label,
        orderCount: liveOrders.length,
        orderTimes: liveOrders.map((o) => formatShortTime(o.submittedAt)).filter(Boolean),
        lines: mergeMemberItems(g, false).map((l) => ({ key: l.key, name: l.name, quantity: l.quantity, unit: l.unit ?? '' })),
      };
    })
    .filter((c) => c.lines.length > 0);
}

/**
 * ④ 숫자 배지 → { orders, members, products, cancelled }
 *   · orders = 취소 아닌 품목이 있는 주문 수 · members = 그 주문의 서로 다른 주민 수
 *   · products = 품목별 표 줄 수 · cancelled = 주민이 취소한 품목 줄 수(「주민 취소 n개 빼고 셈」)
 */
export function boardCounts(residents = []) {
  const live = residents.filter((r) => (r.items ?? []).some((i) => !isCancelled(i)));
  const members = new Set(live.map((r) => r.member_id ?? `label:${r.pickup_label}`));
  return {
    orders: live.length,
    members: members.size,
    products: boardProductRows(residents).length,
    cancelled: flattenItems(residents).filter(isCancelled).length,
  };
}

/**
 * ⑤ 이번 방문 마감 뒤에 들어와 다음 방문에 담긴 주문 → [{ key, label, time, submittedAt }]
 *   · currentVisit.order_deadline_at 이 없으면 [] (옛 응답 대비). 11/04 BE 추가 뒤로는 항상 값이 와서 주황 띠가 켜진다.
 *   · 서버는 「원래 이번 방문을 원했는지」를 따로 주지 않으므로, 마감 시각 ~ 그 방문 날 끝 사이에 다음 방문으로 들어온 주문만 센다.
 */
export function lateOrders(currentVisit, nextResidents = []) {
  const deadline = currentVisit?.order_deadline_at;
  if (!deadline) return [];
  const limit = new Date(deadline).getTime();
  if (Number.isNaN(limit)) return [];
  // 11/04: 「넘어온 주문」은 마감 뒤 ~ 그 방문 날 끝(서울 23:59:59) 사이에 들어온 주문만 본다.
  //   이 칸이 없으면 다음 방문의 주문이 모두 「마감 뒤」가 된다(다음 방문 주문은 원래 이전 마감 뒤에 들어오므로).
  //   서버가 「이 주문이 넘어왔다」 표시를 주지 않아 화면이 시각으로 가늠하는 규칙이다.
  const until = currentVisit.visit_date ? new Date(`${currentVisit.visit_date}T23:59:59+09:00`).getTime() : Infinity;
  const labels = memberLabels(nextResidents);
  return nextResidents
    .filter((r) => {
      const t = r.submitted_at ? new Date(r.submitted_at).getTime() : NaN;
      return t > limit && t <= until;
    })
    .filter((r) => (r.items ?? []).some((i) => !isCancelled(i)))
    .map((r) => ({
      key: r.request_id ?? r.pickup_label,
      memberKey: r.member_id ?? `label:${r.pickup_label}`,
      label: labels.get(r.member_id ?? `label:${r.pickup_label}`) ?? r.member_name ?? r.pickup_label,
      time: formatShortTime(r.submitted_at),
      submittedAt: r.submitted_at,
    }));
}

/**
 * ⑥ 방문 칩 글자 → '이번 방문 · 11/04(수) · 마감됨' / '다음 방문 · 11/07(토) · 받는 중 4건'
 *   which = 'current' | 'next'
 */
export function visitChipText(visit, residents = [], which = 'current') {
  if (!visit) return '';
  const head = which === 'next' ? '다음 방문' : '이번 방문';
  const code = visit.status?.code;
  const tail = code === 'OPEN' ? `받는 중 ${boardCounts(residents).orders}건`
    : code === 'CLOSED' ? '마감됨'
      : code === 'DONE' ? '방문 완료'
        : (visit.status?.label ?? '');
  return [head, shortDate(visit.visit_date), tail].filter(Boolean).join(' · ');
}

/** 주민 카드 쪽 나누기 — 한 쪽 6명(3열 × 2줄). 스크롤 대신 쪽 넘김 */
export const CARDS_PER_PAGE = 6;
export function pageOf(list = [], page = 0, size = CARDS_PER_PAGE) {
  const pageCount = Math.max(1, Math.ceil(list.length / size));
  const safe = Math.min(Math.max(0, page), pageCount - 1);
  return { items: list.slice(safe * size, safe * size + size), page: safe, pageCount };
}

/**
 * 주민 카드에 보일 물건 줄 (11/04 동동 요청 — 카드 높이를 똑같이, 품목이 길어지지 않게)
 *   · 카드 한 장에 물건은 최대 4줄. 4가지 이하면 전부, 5가지 이상이면 3줄 + 「외 n가지 · 모두 보기 ›」 줄
 *   · 모든 물건은 카드를 눌러 여는 팝업(MB-02a)에서 본다
 */
export const CARD_LINES = 4;
export function cardPreview(card) {
  const lines = card?.lines ?? [];
  if (lines.length <= CARD_LINES) return { shown: lines, more: 0 };
  return { shown: lines.slice(0, CARD_LINES - 1), more: lines.length - (CARD_LINES - 1) };
}

/** 모든 물건 팝업(MB-02a) 한 쪽에 보일 물건 수 — 넘치면 쪽 넘김(스크롤 없음) */
export const POPUP_LINES_PER_PAGE = 10;

/** 인쇄 ② 칸 글자: '계란 15구 1 · 우유 1L 팩 2' */
export const cardLineText = (card) => card.lines.map((l) => `${l.name} ${l.quantity}`).join(' · ');
