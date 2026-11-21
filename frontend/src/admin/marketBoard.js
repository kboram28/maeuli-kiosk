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
//   · 11/07: 받는 곳(pickup_place)은 BE 추가 전이라 있으면 쓰고, 없으면 arrival_time_text 한 줄 그대로 둔다.
//
// 11/07 사장님 쓰기 편하게(동동 결정)
//   · 품목 순서 = 매장 동선 순서(키오스크 분류 채소 → 과일 → 고기 → 유제품 → 생선 → 그 밖에, 분류 안은 가나다)
//   · 주민마다 봉지 번호(1번·2번…) — 첫 주문 시각 순. 카드·표·인쇄본에 같은 번호를 써서 봉지에 번호만 적으면 된다
// 11/12 FE-F23(PM 확정 v2): 품절(OUT_OF_STOCK)은 가져올 수량에서 빼고, 봉지별 칸·카드에 「품절 n」으로만 남긴다.
// ─────────────────────────────────────────────────────────────────────────────
import {
  flattenItems, formatVisitDate, groupOrdersByMember, isCancelled, itemName, mergeMemberItems,
} from './adminFormat';
// 키오스크 공동구매 화면과 같은 분류표를 쓴다(주민이 고른 분류 = 사장님이 보는 분류)
import { categoryOf, MARKET_CATEGORIES } from '../kiosk/market/marketCategories';

/** 마트가 품절로 회신한 품목 — 게시판에서는 가져올 수량에서 뺀다 (11/12 FE-F23) */
export const isSoldOut = (it) => it.status?.code === 'OUT_OF_STOCK';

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

/**
 * 11/10: 주민 카드 한 줄용 주문 시각 — 2개까지는 다 쓰고, 3개부터는 「처음 ~ 마지막」으로 줄인다.
 * (예전에는 7건이면 두 줄로 꺾여 물건 줄이 밀리고 「모두 보기」가 잘렸다. 팝업에서는 전부 보여 준다)
 *   ['10/30 13:54','10/30 15:07','11/02 14:11'] → '10/30 13:54 ~ 11/02 14:11'
 */
export function orderTimesSummary(times = []) {
  const list = times.filter(Boolean);
  if (list.length <= 2) return list.join(' · ');
  return `${list[0]} ~ ${list[list.length - 1]}`;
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

/**
 * 서버 package_unit 을 「세는 단위」와 「규격」으로 나눈다 (11/21 동동 결정 · Figma [시안 11/21] 3532:3627)
 *   · '1000mL 1팩 / 팩' → { count: '팩', spec: '1000mL 1팩' }   (「규격 / 세는 단위」 모양)
 *   · '판' · '모' 처럼 짧은 단위 → { count: '판', spec: '' }
 *   · '/' 없이 긴 글('300g 1모') → 세는 단위로 쓰지 않고 규격으로만 → { count: '', spec: '300g 1모' }
 *   · 없음 → { count: '', spec: '' }
 * 왜: 「6」 + 「1000mL 1팩 / 팩」을 그냥 붙이면 「61000mL 1팩 / 팩」처럼 다른 숫자로 읽혔다(11/20 두부 「2300g」, 11/21 우유).
 */
export function splitUnit(unit) {
  const raw = String(unit ?? '').trim();
  if (!raw) return { count: '', spec: '' };
  const slash = raw.lastIndexOf('/');
  if (slash >= 0) {
    return { count: raw.slice(slash + 1).trim(), spec: raw.slice(0, slash).trim() };
  }
  // 띄어쓰기·숫자가 없는 짧은 글만 세는 단위로 본다(판·모·팩·포대 등)
  if (raw.length <= 3 && !/[\s\d]/.test(raw)) return { count: raw, spec: '' };
  return { count: '', spec: raw };
}

/** 수량 + 세는 단위 ('4' + '판' → '4판', '6' + '1000mL 1팩 / 팩' → '6팩'). 단위가 없으면 숫자만 — 단위를 지어내지 않는다 */
export const qtyText = (quantity, unit) => `${quantity}${splitUnit(unit).count}`;

/** 이름 옆에 작게 붙일 규격 ('1000mL 1팩 / 팩' → '1000mL 1팩'). 없으면 '' */
export const unitSpec = (unit) => splitUnit(unit).spec;

/** 인쇄 글자용 이름 — 규격이 있으면 괄호로 「우유(1000mL 1팩)」 (숫자와 섞여 읽히지 않게) */
export const nameWithSpec = (name, unit) => {
  const spec = unitSpec(unit);
  return spec ? `${name}(${spec})` : name;
};

/**
 * 받는 곳·시간 → { place, time, text }
 *   · pickup_place 가 오면(BE 요청 11/06·11/07) 받는 곳과 시간을 나눈다 → text '경로당 앞 · 오후 2시부터'
 *   · 아직 안 오면 arrival_time_text 한 줄 그대로(장소·시간이 섞인 문장), 그것도 없으면 '11월 9일(일) 방문'
 *   · 시간 앞 요일(「금요일」·「다음 주 금요일」)은 날짜가 따로 있으니 뗀다 — 키오스크 신청내역과 같은 규칙
 */
export function visitPlace(visit) {
  if (!visit) return { place: null, time: null, text: '' };
  const place = String(visit.pickup_place ?? '').trim() || null;
  const rawTime = String(visit.arrival_time_text ?? '').trim();
  const time = (place ? rawTime.replace(/^(다음\s*주\s*)?[월화수목금토일]요일\s*/, '') : rawTime) || null;
  const text = place
    ? [place, time].filter(Boolean).join(' · ')
    : time ?? `${formatVisitDate(visit.visit_date)} 방문`;
  return { place, time, text };
}

/** 분류 이름 → 매장 동선 순서 번호 (키오스크 분류 순서. 표에 없는 이름은 맨 뒤) */
const CATEGORY_ORDER = new Map(MARKET_CATEGORIES.map((c, i) => [c.label, i]));
const categoryRank = (label) => CATEGORY_ORDER.get(label) ?? MARKET_CATEGORIES.length;

/**
 * 품목 한 줄의 분류 이름 — 서버 category 가 분류 이름이면 그대로, 비었으면 키오스크처럼 품목 이름으로 나눈다.
 *   서버 값 「그 밖에」도 품목 이름으로 다시 본다: 실서버는 계란·우유도 「그 밖에」로 들어 있어(10/27 확인)
 *   그대로 두면 동선 순서가 맨 뒤로 몰린다. 이름으로도 못 찾으면 그대로 「그 밖에」.
 */
const storeCategory = (it) => {
  const server = String(it.category ?? '').trim();
  const key = categoryOf({
    category: server === '그 밖에' ? '' : server,
    product_name: it.product_name ?? it.requested_name ?? '',
  });
  return MARKET_CATEGORIES.find((c) => c.key === key)?.label ?? '그 밖에';
};

/** 주민을 하나로 보는 열쇠: member_id, 없으면(옛 응답) pickup_label */
const memberKey = (it) => it.member_id ?? `label:${it.pickup_label}`;

/**
 * 봉지 번호 → Map(memberKey → 1, 2, 3 …)
 *   · 주민 카드(boardResidentCards)와 같은 순서 = 첫 주문 시각 순 · 취소만 있는 주민은 번호 없음
 *   · 찾기와 상관없이 전체에서 매긴다(찾아도 번호가 바뀌지 않게)
 *   · 마감 뒤로는 주문을 못 고쳐서(서버가 막음) 인쇄본과 화면 번호가 같다
 */
export function bagNumbers(residents = []) {
  const map = new Map();
  boardResidentCards(residents).forEach((c) => map.set(c.memberKey, c.bag));
  return map;
}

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
 *   → [{ key, category, name, quantity, soldOut, allSoldOut, unit, memberCount, perMember }]
 *   · 취소 품목은 뺀다(합계·주민 수·주민별 수량 모두)
 *   · 품절은 soldOut 으로 따로 · allSoldOut = 모두 품절(회색 줄)
 *   · product_name 으로 묶고, product_name 없는 줄(말로 요청)은 requested_name 한 줄씩
 *   · 같은 주민의 여러 주문은 수량을 더해 한 번만 · 주민 순서 = 봉지 번호 순(첫 주문 시각 순)
 *   · 분류 = 키오스크 분류(서버 category, 비었으면 품목 이름으로) · perMember 에 봉지 번호(bag)
 *   · 정렬(11/07): 매장 동선 순서(채소 → 과일 → 고기 → 유제품 → 생선 → 그 밖에) → 분류 안은 이름 가나다순
 */
export function boardProductRows(residents = []) {
  const labels = memberLabels(residents);
  const bags = bagNumbers(residents);
  const rows = new Map();
  const items = flattenItems(residents)
    .filter((it) => !isCancelled(it))
    .sort((a, b) => String(a.submitted_at ?? '').localeCompare(String(b.submitted_at ?? '')));
  for (const it of items) {
    const key = it.product_name ? `p:${it.product_name}` : `i:${it.item_id}`;
    if (!rows.has(key)) {
      // 분류는 키오스크와 같은 규칙(서버 값이 분류 이름이면 그대로, 비었으면 품목 이름으로) — 동선 순서 정렬에 쓴다
      rows.set(key, { key, category: storeCategory(it), name: itemName(it), quantity: 0, soldOut: 0, units: new Set(), members: new Map() });
    }
    const row = rows.get(key);
    const qty = Number(it.quantity) || 0;
    row.units.add(it.package_unit ?? '');
    const mk = memberKey(it);
    if (!row.members.has(mk)) {
      row.members.set(mk, {
        key: mk, bag: bags.get(mk) ?? null,
        label: labels.get(mk) ?? it.member_name ?? it.pickup_label, qty: 0, soldOut: 0, submittedAt: it.submitted_at ?? null,
      });
    }
    const m = row.members.get(mk);
    if (isSoldOut(it)) { row.soldOut += qty; m.soldOut += qty; }   // 11/12: 품절은 가져올 수량에 안 더함
    else { row.quantity += qty; m.qty += qty; }
    // 「마감 뒤」 표시는 그 주민의 가장 늦은 주문 시각으로 본다
    if (String(it.submitted_at ?? '') > String(m.submittedAt ?? '')) m.submittedAt = it.submitted_at;
  }
  return [...rows.values()]
    .map((r) => ({
      key: r.key,
      category: r.category,
      name: r.name,
      quantity: r.quantity,
      soldOut: r.soldOut,
      allSoldOut: r.quantity === 0 && r.soldOut > 0,
      // 단위가 모두 같을 때만 붙인다 — 다르거나 없으면 숫자만
      unit: r.units.size === 1 ? [...r.units][0] : '',
      memberCount: r.members.size,
      // 봉지 번호 순 — 봉지를 앞에서부터 채우기 쉽게
      perMember: [...r.members.values()].sort((a, b) => (a.bag ?? Infinity) - (b.bag ?? Infinity)),
    }))
    .sort((a, b) => categoryRank(a.category) - categoryRank(b.category) || a.name.localeCompare(b.name, 'ko'));
}

/** 봉지 번호 글자 '3번' (번호가 없으면 '') */
export function bagText(bag) {
  return bag ? `${bag}번` : '';
}

/**
 * 봉지별 수량 한 사람 글자 (11/12 FE-F23)
 *   가져올 것만    → '2번 이말순 1'
 *   일부 품절      → '5번 강덕수 1 (품절 1)'
 *   그 사람 전부 품절 → '4번 최복례 품절 1'
 */
export function perMemberText(m) {
  const head = [bagText(m.bag), m.label].filter(Boolean).join(' ');
  if (!m.soldOut) return `${head} ${m.qty}`;
  if (!m.qty) return `${head} 품절 ${m.soldOut}`;
  return `${head} ${m.qty} (품절 ${m.soldOut})`;
}

/**
 * ③ 주민별 꾸러미 카드 (MB-02)
 *   → [{ key, memberKey, bag, label, orderCount, goodCount, orderTimes, lines }]
 *   · 카드 1장 = 주민 1명(member_id). 같은 주민의 여러 주문은 같은 품목끼리 합침(취소 제외)
 *   · 취소만 있어 담을 물건이 0개인 주민은 카드를 만들지 않는다
 *   · 품절만 있는 주민도 카드·봉지 번호는 그대로 둔다(받는 날 말씀드려야 해서)
 *   · bag = 봉지 번호(1부터, 카드 순서 = 첫 주문 시각 순) · memberKey = 품목 표 perMember.key 와 같은 열쇠
 *   · goodCount = 전량 품절이 아닌 줄 수(배지 「물건 n가지」. 0이면 「모두 품절」)
 */
export function boardResidentCards(residents = []) {
  return groupOrdersByMember(residents)
    .map((g) => {
      // 취소만 있는 주문은 「주문 n건」에서 뺀다
      const liveOrders = g.orders.filter((o) => o.itemCount > 0);
      const lines = mergeMemberItems(g, false).map((l) => {
        const soldOut = l.items.filter(isSoldOut).reduce((s, it) => s + (Number(it.quantity) || 0), 0);
        const quantity = l.quantity - soldOut;
        return {
          key: l.key, name: l.name, quantity, soldOut,
          allSoldOut: quantity === 0 && soldOut > 0, unit: l.unit ?? '',
        };
      });
      return {
        key: g.key,
        // 옛 응답(member_id 없음)은 카드 열쇠가 legacy:n 이라 품목 표 열쇠(label:pickup_label)로 맞춘다
        memberKey: g.legacy ? `label:${g.label}` : g.key,
        label: g.label,
        orderCount: liveOrders.length,
        orderTimes: liveOrders.map((o) => formatShortTime(o.submittedAt)).filter(Boolean),
        lines,
        goodCount: lines.filter((l) => !l.allSoldOut).length,   // 11/12: 전량 품절 줄은 「물건 n가지」에서 뺌
      };
    })
    .filter((c) => c.lines.length > 0)
    .map((c, i) => ({ ...c, bag: i + 1 }));
}

/**
 * ④ 숫자 배지 → { orders, members, products, cancelled, soldOut }
 *   · orders = 취소 아닌 품목이 있는 주문 수 · members = 그 주문의 서로 다른 주민 수
 *   · products = 전량 품절이 아닌 품목 줄 수 · cancelled = 주민이 취소한 품목 줄 수
 *   · soldOut = 품절 품목 줄 수(cancelled 와 같은 단위 · 「품절 n개 빼고 셈」)
 */
export function boardCounts(residents = []) {
  const live = residents.filter((r) => (r.items ?? []).some((i) => !isCancelled(i)));
  const members = new Set(live.map((r) => r.member_id ?? `label:${r.pickup_label}`));
  return {
    orders: live.length,
    members: members.size,
    products: boardProductRows(residents).filter((r) => !r.allSoldOut).length,   // 11/12: 전량 품절 줄은 「물건 N가지」에서 뺌
    cancelled: flattenItems(residents).filter(isCancelled).length,
    soldOut: flattenItems(residents).filter(isSoldOut).length,   // cancelled 와 같은 단위(품목 줄 수)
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

/** 인쇄 ② 칸 글자. 전량 품절은 「이름 품절」, 일부 품절은 「이름 수량(품절 n)」 (11/12 FE-F23) */
export function cardLineText(card) {
  return card.lines.map((l) => {
    const name = nameWithSpec(l.name, l.unit);   // 11/21: 규격은 이름 쪽 괄호로
    if (l.allSoldOut) return `${name} 품절`;
    if (l.soldOut) return `${name} ${qtyText(l.quantity, l.unit)}(품절 ${l.soldOut})`;
    return `${name} ${qtyText(l.quantity, l.unit)}`;
  }).join(' · ');
}

/**
 * 인쇄 ① 표를 분류마다 묶기 → [{ category, rows }] (rows 는 이미 동선 순서라 순서를 그대로 둔다)
 *   발주서처럼 분류 머리줄 아래에 품목을 적는다
 */
export function groupRowsByCategory(rows = []) {
  const groups = [];
  for (const r of rows) {
    const last = groups[groups.length - 1];
    if (last && last.category === r.category) last.rows.push(r);
    else groups.push({ category: r.category, rows: [r] });
  }
  return groups;
}
