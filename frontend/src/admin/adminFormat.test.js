// src/admin/adminFormat.test.js — 관리자 화면 계산 함수·주소·메뉴 확인 (npm test)
import { describe, expect, it } from 'vitest';
import {
  buildReceiptRecords, buildReplies, filterMembers, formatOrderTime, formatVisitShort, groupItemsByProduct,
  groupMembersByVillage, hasLooseItems, isReceiptDone, isReceiptTarget, pinProblem, receiptDefaults,
  splitVisitSections, todaySeoul,
} from './adminFormat';
import { activeMenuKey, canOpenRoute, homePathFor, menuItems, parseRoute } from './adminRoutes';

// pickup-list 응답 예시 (서버 market_admin.pickup_list 모양 그대로)
const S = (code, label) => ({ code, label });
const residents = [
  { pickup_label: '김영수 (3fa)', items: [
    { item_id: 'i1', product_name: '계란 15구', requested_name: null, quantity: 1, package_unit: '판', status: S('SENT', '마트 전달'), receipt_note: null },
    { item_id: 'i2', product_name: '쌀 10kg', requested_name: null, quantity: 1, package_unit: '포대', status: S('READY', '준비 완료'), receipt_note: null },
  ] },
  { pickup_label: '이말순 (c07)', items: [
    { item_id: 'i3', product_name: '계란 15구', requested_name: null, quantity: 2, package_unit: '판', status: S('SENT', '마트 전달'), receipt_note: null },
    { item_id: 'i4', product_name: null, requested_name: '대파 1단', quantity: 1, package_unit: null, status: S('OUT_OF_STOCK', '품절 — 요청 취소'), receipt_note: '재고 없음' },
    { item_id: 'i5', product_name: '두부 1모', requested_name: null, quantity: 1, package_unit: '모', status: S('RECEIVED', '수령 완료'), receipt_note: '수령 1개' },
  ] },
];

describe('날짜 글자', () => {
  it('방문일은 PM 시안 형식 「11/04(수)」', () => { expect(formatVisitShort('2026-11-04')).toBe('11/04(수)'); });
  it('시각은 서울 기준', () => { expect(formatOrderTime('2026-10-23T05:07:00Z')).toBe('10월 23일 14시 07분'); });
  it('오늘(서울) — 한국 자정 직후도 같은 날', () => { expect(todaySeoul(new Date('2026-11-03T15:30:00Z'))).toBe('2026-11-04'); });
});

describe('09a 방문 나누기', () => {
  const v = (id, d) => ({ visit_id: id, visit_date: d });
  it('오늘 / 다가오는(가까운 날 위) / 지난(최근 위)', () => {
    const s = splitVisitSections([v('a', '2026-11-18'), v('t', '2026-11-04'), v('b', '2026-11-11'), v('p1', '2026-10-21'), v('p2', '2026-10-28')], '2026-11-04');
    expect(s.today.map((x) => x.visit_id)).toEqual(['t']);
    expect(s.upcoming.map((x) => x.visit_id)).toEqual(['b', 'a']);
    expect(s.past.map((x) => x.visit_id)).toEqual(['p2', 'p1']);
  });
});

describe('09b 품목별 묶기·회신', () => {
  it('product_name 으로 묶고, requested_name 만 있는 줄은 따로', () => {
    const rows = groupItemsByProduct(residents);
    const egg = rows.find((r) => r.name === '계란 15구');
    expect(egg).toMatchObject({ itemIds: ['i1', 'i3'], totalQuantity: 3, residentCount: 2 });
    expect(rows.find((r) => r.name === '대파 1단')).toMatchObject({ loose: true, itemIds: ['i4'] });
  });
  it('주민 요청 품목이 섞이면 주민별이 기본', () => {
    expect(hasLooseItems(residents)).toBe(true);
    expect(hasLooseItems([residents[0]])).toBe(false);
  });
  it('수령 기록이 끝난 품목은 회신 불가', () => {
    expect(isReceiptDone(residents[1].items[2])).toBe(true);
    expect(isReceiptDone(residents[0].items[0])).toBe(false);
  });
  it('안 고른 줄은 보내지 않고, 같은 상태·메모끼리 묶는다 · reorder false', () => {
    const r = buildReplies({ i1: 'READY', i3: 'READY', i4: 'OUT_OF_STOCK', i2: undefined }, { i4: ' 다음 방문에 ' });
    expect(r).toEqual([
      { item_ids: ['i1', 'i3'], status: 'READY', mart_note: null, reorder: false },
      { item_ids: ['i4'], status: 'OUT_OF_STOCK', mart_note: '다음 방문에', reorder: false },
    ]);
    expect(buildReplies({})).toEqual([]);
  });
});

describe('09c 수령 기록', () => {
  it('기록 대상 = 준비 완료·품절', () => {
    expect(flatCodes().filter((c) => isReceiptTarget({ status: { code: c } }))).toEqual(['READY', 'OUT_OF_STOCK']);
  });
  it('기본값: 받은 수량 = 요청 수량, 품절은 못 받음·0', () => {
    expect(receiptDefaults({ quantity: 3, status: S('READY') })).toEqual({ result: 'received', quantity: 3, note: '' });
    expect(receiptDefaults({ quantity: 2, status: S('OUT_OF_STOCK') })).toEqual({ result: 'not_received', quantity: 0, note: '' });
  });
  it('보낼 내용 — 못 받음은 수량 0, 빈 메모는 null, reorder false', () => {
    expect(buildReceiptRecords({ a: { result: 'received', quantity: '2', note: ' 1병 파손 ' }, b: { result: 'not_received', quantity: 5, note: '' } })).toEqual([
      { item_id: 'a', result: 'received', received_quantity: 2, note: '1병 파손', reorder: false },
      { item_id: 'b', result: 'not_received', received_quantity: 0, note: null, reorder: false },
    ]);
  });
});
function flatCodes() { return ['REQUESTED', 'SENT', 'READY', 'OUT_OF_STOCK', 'CANCELLED', 'RECEIVED', 'NOT_RECEIVED']; }

describe('마을별 회원 · 비밀번호', () => {
  const villages = [{ village_id: 'v1', village_name: '가상마을' }, { village_id: 'v2', village_name: '용산마을' }];
  const members = [{ member_id: 'a', name: '김영수', village_name: '가상마을', locked: false }, { member_id: 'b', name: '정갑수', village_name: '용산마을', locked: true }];
  it('담당 마을 순서대로 묶기', () => {
    expect(groupMembersByVillage(villages, members).map((g) => [g.village.village_name, g.members.length])).toEqual([['가상마을', 1], ['용산마을', 1]]);
  });
  it('잠긴 회원만', () => { expect(filterMembers(members, { lockedOnly: true }).map((m) => m.member_id)).toEqual(['b']); });
  it('쉬운 번호 미리 막기', () => { expect(pinProblem('1234')).toMatch('쉬운 번호'); expect(pinProblem('3947')).toBeNull(); });
});

describe('주소', () => {
  it('마트 3화면', () => {
    expect(parseRoute('/admin/market', '')).toMatchObject({ name: 'market' });
    expect(parseRoute('/admin/market/visits/VS-1', '')).toMatchObject({ name: 'marketVisit', params: { visitId: 'VS-1' } });
    expect(parseRoute('/admin/market/visits/VS-1/receipts', '')).toMatchObject({ name: 'marketReceipts', params: { visitId: 'VS-1' } });
    expect(parseRoute('/admin/market/zzz', '')).toMatchObject({ name: 'notFound' });
  });
  it('그 밖', () => {
    expect(parseRoute('/admin', '')).toMatchObject({ name: 'home' });
    expect(parseRoute('/admin/members/new', '')).toMatchObject({ name: 'memberNew' });
    expect(parseRoute('/admin/members/abc', '?unlock=1')).toMatchObject({ name: 'memberDetail', params: { id: 'abc' }, query: { unlock: '1' } });
  });
});

describe('08b 메뉴 = menus[] 순서 · 화면 없는 값은 G4 이후', () => {
  // 서버 core/admin_auth.py ROLE_MENUS / ROLE_ACTIONS 그대로
  const mart = { role: { code: 'MART_STAFF' }, menus: ['market_dashboard', 'notifications'], actions: ['market_visit_manage', 'market_reply', 'market_receipt'] };
  const gov = { role: { code: 'LOCAL_GOV' }, menus: ['members', 'info_change_requests', 'notices', 'programs', 'member_feedbacks', 'notifications', 'audit_logs'], actions: ['member_register'] };
  it('마트 담당자: 마트 · 알림(G4 이후), 대시보드 없음, 첫 화면 = 방문 목록', () => {
    expect(menuItems(mart).map((m) => [m.label, m.ready])).toEqual([['마트', true], ['알림', false]]);
    expect(homePathFor(mart)).toBe('/admin/market');
    expect(canOpenRoute('marketReceipts', mart)).toBe(true);
    expect(canOpenRoute('members', mart)).toBe(false);
    expect(activeMenuKey('marketVisit', mart)).toBe('market_dashboard');
  });
  it('지자체 담당자: 대시보드(요약) + menus[] 순서, 마트는 못 엶', () => {
    expect(menuItems(gov).map((m) => m.label)).toEqual(['대시보드', '회원', '잠금 해제', '공지', '복지 프로그램', '이용 후기', '알림', '감사 기록']);
    expect(homePathFor(gov)).toBe('/admin');
    expect(canOpenRoute('market', gov)).toBe(false);
    expect(canOpenRoute('memberNew', gov)).toBe(true);
  });
  it('모르는 메뉴 값도 이름 그대로 흐리게', () => {
    expect(menuItems({ menus: ['new_thing'] })).toEqual([expect.objectContaining({ label: 'new_thing', ready: false })]);
  });
});
