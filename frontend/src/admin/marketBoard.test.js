// 마트 준비 게시판(MB-01~04) 계산 함수 검사 — PM 11/03 v3
import { describe, expect, it } from 'vitest';
import {
  boardCounts, boardProductRows, cardPreview, boardResidentCards, formatDeadline, formatShortTime, lateOrders,
  pageOf, pickBoardVisits, qtyText, visitChipText,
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
  it('취소 품목은 빼고, 수량 많은 순', () => {
    expect(rows.map((r) => r.name)).toEqual(['계란 15구', '우유 1L 팩', '두부 1모']);
  });
  it('같은 주민의 두 주문은 한 번만, 수량 합산 · 주민 순서는 첫 주문 시각', () => {
    const egg = rows[0];
    expect(egg.quantity).toBe(4);
    expect(egg.memberCount).toBe(2);
    expect(egg.perMember.map((m) => [m.label, m.qty])).toEqual([['김영수', 2], ['이말순', 2]]);
  });
  it('단위는 서버 값 그대로 · 없으면 숫자만', () => {
    expect(qtyText(rows[0].quantity, rows[0].unit)).toBe('4판');
    expect(qtyText(rows[2].quantity, rows[2].unit)).toBe('1');
  });
  it('분류는 서버 값, 없으면 그 밖에', () => {
    expect(rows[0].category).toBe('유제품');
    expect(rows[1].category).toBe('그 밖에');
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
    expect(boardCounts(residents)).toEqual({ orders: 3, members: 2, products: 3, cancelled: 2 });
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
