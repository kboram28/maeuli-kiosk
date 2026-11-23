// 마트 준비 게시판(MB-01~04) 계산 함수 검사 — PM 11/03 v3
import { describe, expect, it } from 'vitest';
import {
  bagNumbers, bagText, boardCounts, boardProductRows, cardLineText, cardPreview, boardResidentCards, formatDeadline,
  formatShortTime, groupRowsByCategory, lateOrders, nameWithSpec, pageOf, perMemberText, pickBoardVisits, qtyText, splitUnit, unitSpec, visitChipText, visitPlace,
} from './marketBoard';

const st = (code, label = code) => ({ code, label });
// 품목 한 줄 (서버 PickupItemOut 모양)
const item = (id, name, quantity, unit = null, code = 'SENT', extra = {}) => ({
  item_id: id, product_name: name, requested_name: null, quantity, package_unit: unit,
  status: st(code), receipt_note: null, category: null, ...extra,
});
// 주문 한 건 (서버 ResidentPickupOut 모양)
const order = (rid, memberId, name, at, items, birth = 1950) => ({
  pickup_label: `${name} (${rid.slice(-3)})`, request_id: rid, submitted_at: at,
  member_id: memberId, member_name: name, birth_year: birth, items,
});

const residents = [
  order('req-001', 'm1', '김영수', '2026-10-30T14:05:00+09:00', [
    item('a1', '계란 15구', 1, '판', 'SENT', { category: '유제품' }),
    item('a2', '쌀 10kg', 1, '포대', 'CANCELLED'),
  ]),
  order('req-002', 'm1', '김영수', '2026-10-31T09:12:00+09:00', [
    item('a3', '계란 15구', 1, '판'),
    item('a4', '우유 1L 팩', 2, '팩'),
  ]),
  order('req-003', 'm2', '이말순', '2026-10-30T17:10:00+09:00', [
    item('b1', '계란 15구', 2, '판'),
    item('b2', '두부 1모', 1, null),
  ]),
  order('req-004', 'm3', '박순자', '2026-10-30T16:40:00+09:00', [
    item('c1', '대파 1단', 1, '단', 'CANCELLED'),
  ]),
];

describe('pickBoardVisits', () => {
  const visits = [
    { visit_id: 'V0', visit_date: '2026-11-01', mart_name: 'A', status: st('DONE') },
    { visit_id: 'V1', visit_date: '2026-11-04', mart_name: 'A', status: st('CLOSED') },
    { visit_id: 'VX', visit_date: '2026-11-05', mart_name: 'A', status: st('CANCELLED') },
    { visit_id: 'VB', visit_date: '2026-11-06', mart_name: 'B', status: st('OPEN') },
    { visit_id: 'V2', visit_date: '2026-11-07', mart_name: 'A', status: st('OPEN') },
  ];
  it('오늘 이후 가장 이른 방문이 이번 방문, 같은 마트 다음 방문 (취소 방문 제외)', () => {
    const r = pickBoardVisits(visits, '2026-11-04');
    expect(r.current.visit_id).toBe('V1');
    expect(r.next.visit_id).toBe('V2');
  });
  it('주소로 받은 방문이 이번 방문', () => {
    expect(pickBoardVisits(visits, '2026-11-04', 'VB')).toMatchObject({ current: { visit_id: 'VB' }, next: null });
  });
  it('다가오는 방문이 없으면 가장 최근 지난 방문', () => {
    expect(pickBoardVisits(visits.slice(0, 1), '2026-11-04').current.visit_id).toBe('V0');
  });
  it('방문이 없으면 둘 다 null', () => {
    expect(pickBoardVisits([], '2026-11-04')).toEqual({ current: null, next: null });
  });
});

describe('boardProductRows', () => {
  const rows = boardProductRows(residents);
  it('취소 품목은 빼고, 매장 동선 순서(분류 순 → 가나다)', () => {
    expect(rows.map((r) => r.name)).toEqual(['계란 15구', '우유 1L 팩', '두부 1모']);
  });
  it('같은 주민의 두 주문은 한 번만, 수량 합산 · 주민 순서는 첫 주문 시각', () => {
    const egg = rows[0];
    expect(egg.quantity).toBe(4);
    expect(egg.memberCount).toBe(2);
    expect(egg.perMember.map((m) => [m.bag, m.label, m.qty])).toEqual([[1, '김영수', 2], [2, '이말순', 2]]);
  });
  it('단위는 서버 값 그대로 · 없으면 숫자만', () => {
    expect(qtyText(rows[0].quantity, rows[0].unit)).toBe('4판');
    expect(qtyText(rows[2].quantity, rows[2].unit)).toBe('1');
  });
  it('분류는 서버 값, 비었으면 품목 이름으로(키오스크와 같은 규칙), 못 찾으면 그 밖에', () => {
    expect(rows[0].category).toBe('유제품');   // 서버 값
    expect(rows[1].category).toBe('유제품');   // 서버 값 없음 → 「우유」로 유제품
    expect(rows[2].category).toBe('그 밖에');  // 두부는 분류표에 없음
  });
  it('서버가 「그 밖에」로 준 품목도 이름으로 다시 본다(실서버 계란·우유가 「그 밖에」)', () => {
    const r = boardProductRows([order('r-8', 'm8', '정순이', '2026-10-30T10:00:00+09:00', [
      item('e1', '계란 15구', 1, '판', 'SENT', { category: '그 밖에' }),
      item('e2', '생수 2L', 1, '병', 'SENT', { category: '그 밖에' }),
    ])]);
    expect(r.map((x) => [x.name, x.category])).toEqual([['계란 15구', '유제품'], ['생수 2L', '그 밖에']]);
  });
  it('11/07 매장 동선 순서: 채소 → 과일 → 고기 → 유제품 → 생선 → 그 밖에, 분류 안은 가나다', () => {
    const mixed = [order('r-9', 'm9', '정순이', '2026-10-30T10:00:00+09:00', [
      item('z1', '휴지 30롤', 9, '팩'),          // 그 밖에 (수량이 가장 많아도 맨 뒤)
      item('z2', '고등어 2손', 1, '손'),         // 생선
      item('z3', '양파 3kg', 1, '망'),           // 채소
      item('z4', '대파 1단', 2, '단'),           // 채소
      item('z5', '사과 5개', 1, '봉'),           // 과일
      item('z6', '삼겹살 600g', 1, '팩'),        // 고기
    ])];
    expect(boardProductRows(mixed).map((r) => r.name)).toEqual(
      ['대파 1단', '양파 3kg', '사과 5개', '삼겹살 600g', '고등어 2손', '휴지 30롤']);
    expect(groupRowsByCategory(boardProductRows(mixed)).map((g) => [g.category, g.rows.length])).toEqual(
      [['채소', 2], ['과일', 1], ['고기', 1], ['생선', 1], ['그 밖에', 1]]);
  });
});

describe('boardResidentCards', () => {
  const cards = boardResidentCards(residents);
  it('취소만 있는 주민은 카드 없음 · 같은 품목 합산', () => {
    expect(cards.map((c) => c.label)).toEqual(['김영수', '이말순']);
    expect(cards[0].lines.map((l) => [l.name, l.quantity])).toEqual([['계란 15구', 2], ['우유 1L 팩', 2]]);
  });
  it('주문 건수와 주문 시각(작게)', () => {
    expect(cards[0].orderCount).toBe(2);
    expect(cards[0].orderTimes).toEqual(['10/30 14:05', '10/31 09:12']);
  });
  it('동명이인만 출생 연도', () => {
    const twins = [
      order('r-1', 'x1', '김영수', '2026-10-30T10:00:00+09:00', [item('t1', '쌀', 1)], 1948),
      order('r-2', 'x2', '김영수', '2026-10-30T11:00:00+09:00', [item('t2', '쌀', 1)], 1952),
    ];
    expect(boardResidentCards(twins).map((c) => c.label)).toEqual(['김영수 (1948)', '김영수 (1952)']);
    expect(boardProductRows(twins)[0].perMember.map((m) => m.label)).toEqual(['김영수 (1948)', '김영수 (1952)']);
  });
});

describe('boardCounts', () => {
  it('주문·주민은 취소만 있는 주문을 빼고 셈, 취소 품목은 따로', () => {
    expect(boardCounts(residents)).toEqual({ orders: 3, members: 2, products: 3, cancelled: 2, soldOut: 0 });
  });
});

describe('lateOrders', () => {
  const next = [
    order('n-1', 'm1', '김영수', '2026-11-03T18:10:00+09:00', [item('n1', '계란 15구', 1)]),
    order('n-2', 'm4', '강덕수', '2026-11-03T17:00:00+09:00', [item('n2', '두부 1모', 1)]),
  ];
  it('마감 시각이 없으면 빈 목록 (옛 응답 대비)', () => {
    expect(lateOrders({ visit_id: 'V1' }, next)).toEqual([]);
  });
  it('마감 시각이 있으면 그 뒤 주문만', () => {
    const r = lateOrders({ order_deadline_at: '2026-11-03T18:00:00+09:00' }, next);
    expect(r.map((o) => [o.label, o.time])).toEqual([['김영수', '11/03 18:10']]);
  });
  it('방문 날이 지난 뒤 주문은 넘어온 주문이 아님 (다음 방문을 원래 원한 주문)', () => {
    const later = [...next, order('n-3', 'm5', '최복례', '2026-11-05T09:00:00+09:00', [item('n3', '쌀', 1)])];
    const r = lateOrders({ visit_date: '2026-11-04', order_deadline_at: '2026-11-03T18:00:00+09:00' }, later);
    expect(r.map((o) => o.label)).toEqual(['김영수']);
  });
});

describe('글자 모양', () => {
  it('칩 글자', () => {
    expect(visitChipText({ visit_date: '2026-11-04', status: st('CLOSED') }, [], 'current')).toBe('이번 방문 · 11/04(수) · 마감됨');
    expect(visitChipText({ visit_date: '2026-11-07', status: st('OPEN') }, residents, 'next')).toBe('다음 방문 · 11/07(토) · 받는 중 3건');
  });
  it('시각', () => {
    expect(formatShortTime('2026-10-30T14:05:00+09:00')).toBe('10/30 14:05');
    expect(formatDeadline('2026-11-03T18:00:00+09:00')).toBe('11/03(화) 18:00');
    expect(formatDeadline(null)).toBe('');
  });
  it('쪽 나누기 한 쪽 6명', () => {
    const list = Array.from({ length: 7 }, (_, i) => i);
    expect(pageOf(list, 0)).toMatchObject({ items: [0, 1, 2, 3, 4, 5], page: 0, pageCount: 2 });
    expect(pageOf(list, 5)).toMatchObject({ items: [6], page: 1 });
  });
});

describe('봉지 번호 (11/07)', () => {
  it('첫 주문 시각 순 1부터 · 취소만 있는 주민은 번호 없음', () => {
    const cards = boardResidentCards(residents);
    expect(cards.map((c) => [c.bag, c.label])).toEqual([[1, '김영수'], [2, '이말순']]);
    const bags = bagNumbers(residents);
    expect(bags.get('m1')).toBe(1);
    expect(bags.get('m2')).toBe(2);
    expect(bags.has('m3')).toBe(false);   // 박순자는 취소만
    expect(bagText(3)).toBe('3번');
    expect(bagText(null)).toBe('');
  });
  it('옛 응답(member_id 없음)도 카드와 표의 봉지 번호가 같다', () => {
    const legacy = [{ pickup_label: '김영수 (001)', items: [item('l1', '쌀', 1)] }];
    expect(boardResidentCards(legacy)[0].bag).toBe(1);
    expect(boardProductRows(legacy)[0].perMember[0].bag).toBe(1);
  });
  it('인쇄 ② 칸 글자에 단위를 붙인다(없으면 숫자만)', () => {
    expect(cardLineText(boardResidentCards(residents)[1])).toBe('계란 15구 2판 · 두부 1모 1');
  });
});

describe('visitPlace — 받는 곳·시간 (11/07)', () => {
  it('pickup_place 가 오면 받는 곳과 시간을 나누고 앞 요일은 뗀다', () => {
    expect(visitPlace({ pickup_place: '경로당 앞', arrival_time_text: '금요일 오후 2시부터', visit_date: '2026-11-13' }))
      .toEqual({ place: '경로당 앞', time: '오후 2시부터', text: '경로당 앞 · 오후 2시부터' });
  });
  it('pickup_place 가 없으면 arrival_time_text 한 줄 그대로(옛 서버)', () => {
    expect(visitPlace({ arrival_time_text: '오후 2시부터 경로당 앞에서 상품 수령 가능', visit_date: '2026-11-13' }))
      .toEqual({ place: null, time: '오후 2시부터 경로당 앞에서 상품 수령 가능', text: '오후 2시부터 경로당 앞에서 상품 수령 가능' });
  });
  it('둘 다 없으면 방문 날짜로 대신', () => {
    const r = visitPlace({ arrival_time_text: null, visit_date: '2026-11-13' });
    expect(r.place).toBe(null);
    expect(r.text).toMatch(/방문$/);
  });
  it('받는 곳만 있고 시간이 없으면 받는 곳만', () => {
    expect(visitPlace({ pickup_place: '마을회관 앞', arrival_time_text: null, visit_date: '2026-11-13' }).text).toBe('마을회관 앞');
  });
});

describe('cardPreview — 카드 최대 4줄', () => {
  const card = (n) => ({ lines: Array.from({ length: n }, (_, i) => ({ key: `k${i}`, name: `물건${i}`, quantity: 1, unit: '' })) });
  it('4가지 이하면 전부', () => {
    expect(cardPreview(card(4))).toMatchObject({ more: 0 });
    expect(cardPreview(card(4)).shown).toHaveLength(4);
  });
  it('5가지 이상이면 3줄 + 외 n가지', () => {
    const r = cardPreview(card(6));
    expect(r.shown.map((l) => l.name)).toEqual(['물건0', '물건1', '물건2']);
    expect(r.more).toBe(3);
  });
});

// 11/10: 주민 카드 주문 시각 한 줄 요약
import { orderTimesSummary } from './marketBoard';
describe('품절 빼기 (11/12 FE-F23)', () => {
  const sold = [
    order('req-s1', 'm-ims', '이말순', '2026-11-01T10:00:00+09:00', [
      item('s1', '두부 1모', 1, '모', 'READY'),
    ]),
    order('req-s2', 'm-gds', '강덕수', '2026-11-01T11:00:00+09:00', [
      item('s2', '두부 1모', 1, '모', 'READY'),
      item('s3', '두부 1모', 1, '모', 'OUT_OF_STOCK'),
    ]),
    order('req-s3', 'm-cbl', '최복례', '2026-11-01T12:00:00+09:00', [
      item('s4', '화장지 24롤', 1, '롤', 'OUT_OF_STOCK'),
    ]),
    order('req-s4', 'm-kys', '김영수', '2026-11-01T09:00:00+09:00', [
      item('s5', '계란 15구', 1, '판', 'CANCELLED'),
    ]),
  ];
  const rows = boardProductRows(sold);
  const dubu = rows.find((r) => r.name === '두부 1모');
  const tissue = rows.find((r) => r.name === '화장지 24롤');

  it('가져올 수량은 품절을 빼고, 전량 품절 줄은 남긴다', () => {
    expect(dubu).toMatchObject({ quantity: 2, soldOut: 1, allSoldOut: false, memberCount: 2 });
    expect(tissue).toMatchObject({ quantity: 0, soldOut: 1, allSoldOut: true, memberCount: 1 });
    expect(rows.some((r) => r.name === '계란 15구')).toBe(false);
  });
  it('봉지별 글자: 가져올 것만 · 일부 품절 · 그 사람 전부 품절', () => {
    expect(perMemberText({ bag: 2, label: '이말순', qty: 1, soldOut: 0 })).toBe('2번 이말순 1');
    expect(perMemberText({ bag: 5, label: '강덕수', qty: 1, soldOut: 1 })).toBe('5번 강덕수 1 (품절 1)');
    expect(perMemberText({ bag: 4, label: '최복례', qty: 0, soldOut: 1 })).toBe('4번 최복례 품절 1');
  });
  it('물건 가지 수에서 전량 품절을 빼고, 품절·취소 줄 수를 센다', () => {
    expect(boardCounts(sold)).toMatchObject({ products: 1, soldOut: 2, cancelled: 1 });
  });
  it('카드는 품절만 있는 주민도 남기고, 그 줄 수량은 가져올 것만', () => {
    const cards = boardResidentCards(sold);
    const gang = cards.find((c) => c.label === '강덕수');
    expect(gang.lines.find((l) => l.name === '두부 1모')).toMatchObject({ quantity: 1, soldOut: 1 });
    const choi = cards.find((c) => c.label === '최복례');
    expect(choi).toBeTruthy();
    expect(choi.goodCount).toBe(0);
    expect(choi.bag).toBeGreaterThan(0);
    expect(cards.some((c) => c.label === '김영수')).toBe(false);
  });
  it('인쇄 ② 글자에 품절을 적는다', () => {
    const cards = boardResidentCards(sold);
    expect(cardLineText(cards.find((c) => c.label === '최복례'))).toBe('화장지 24롤 품절');
    expect(cardLineText(cards.find((c) => c.label === '강덕수'))).toBe('두부 1모 1모(품절 1)');
  });
});

describe('orderTimesSummary — 카드 주문 시각 한 줄', () => {
  it('2개까지는 다 쓴다', () => {
    expect(orderTimesSummary(['10/30 16:04', '11/03 11:30'])).toBe('10/30 16:04 · 11/03 11:30');
  });
  it('3개부터는 처음 ~ 마지막', () => {
    expect(orderTimesSummary(['11/02 14:53', '11/02 15:34', '11/02 17:05', '11/03 23:33'])).toBe('11/02 14:53 ~ 11/03 23:33');
  });
  it('비어 있으면 빈 글자', () => { expect(orderTimesSummary([])).toBe(''); });
});

describe('수량·단위 나눔 (11/21)', () => {
  it('「규격 / 세는 단위」는 세는 단위만 수량에 붙이고, 규격은 따로', () => {
    // 11/21 8002: 우유 6 + 「1000mL 1팩 / 팩」 이 「61000mL 1팩 / 팩」으로 보였다
    expect(qtyText(6, '1000mL 1팩 / 팩')).toBe('6팩');
    expect(unitSpec('1000mL 1팩 / 팩')).toBe('1000mL 1팩');
    expect(qtyText(2, '300g 1모 / 모')).toBe('2모');
    expect(nameWithSpec('두부', '300g 1모 / 모')).toBe('두부(300g 1모)');
  });
  it('짧은 단위는 지금처럼, 없으면 숫자만, 「/」 없는 긴 글은 규격으로만', () => {
    expect(qtyText(2, '판')).toBe('2판');
    expect(qtyText(1, '포대')).toBe('1포대');
    expect(qtyText(1, null)).toBe('1');
    expect(splitUnit('300g 1모')).toEqual({ count: '', spec: '300g 1모' });
    expect(qtyText(2, '300g 1모')).toBe('2');
    expect(nameWithSpec('계란 15구', '판')).toBe('계란 15구');
  });
});
