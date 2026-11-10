// src/admin/adminFormat.test.js — 관리자 화면 계산 함수·주소·메뉴 확인 (npm test)
import { describe, expect, it } from 'vitest';
import {
  buildReceiptRecords, buildReplies, categoriesOf, countCancelled, filterMemberOrders, filterMembers,
  filterProductRows, formatOrderTime, formatVisitShort, groupItemsByProduct, groupMembersByVillage,
  groupOrdersByMember, hasLooseItems, isReceiptDone, isReceiptTarget, itemStatusText, maskPhone, matchStatus,
  phoneProblem, pinProblem, receiptDefaults, registrationStatus, splitVisitSections, todaySeoul,
} from './adminFormat';
import { activeMenuKey, canOpenRoute, helpQueryFrom, helpQueryString, homePathFor, menuItems, parseRoute } from './adminRoutes';
import { refreshDelayMs } from './adminClient';
import { deviceLabel, faceLockLeftText } from './screens/FaceLockCard';

// pickup-list 응답 예시 (서버 market_admin.pickup_list 모양 그대로)
const S = (code, label) => ({ code, label });
const residents = [
  { pickup_label: '김영수 (3fa)', items: [
    { item_id: 'i1', product_name: '계란 15구', requested_name: null, quantity: 1, package_unit: '판', status: S('SENT', '마트 전달'), receipt_note: null, category: '그 밖에' },
    { item_id: 'i2', product_name: '쌀 10kg', requested_name: null, quantity: 1, package_unit: '포대', status: S('READY', '준비 완료'), receipt_note: null, category: '그 밖에' },
  ] },
  { pickup_label: '이말순 (c07)', items: [
    { item_id: 'i3', product_name: '계란 15구', requested_name: null, quantity: 2, package_unit: '판', status: S('SENT', '마트 전달'), receipt_note: null, category: '그 밖에' },
    { item_id: 'i4', product_name: null, requested_name: '대파 1단', quantity: 1, package_unit: null, status: S('OUT_OF_STOCK', '품절 — 요청 취소'), receipt_note: '재고 없음', category: '채소' },
    { item_id: 'i5', product_name: '두부 1모', requested_name: null, quantity: 1, package_unit: '모', status: S('RECEIVED', '수령 완료'), receipt_note: '수령 1개', category: '그 밖에' },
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

// ── 10/30 G4-05 주민→주문 묶기 · 취소 · 필터 · 상태 글자 ─────────────────────
const orderResidents = [
  {
    pickup_label: '김영수 (3fa)', request_id: 'r1', submitted_at: '2026-10-30T14:05:00+09:00',
    member_id: 'm-kys', member_name: '김영수', birth_year: 1952,
    items: [
      { item_id: 'a1', product_name: '계란 15구', quantity: 1, status: S('SENT', '마트 전달'), category: '그 밖에' },
      { item_id: 'a2', product_name: '쌀 10kg', quantity: 1, status: S('CANCELLED', '취소'), category: '그 밖에' },
    ],
  },
  {
    pickup_label: '김영수 (3fb)', request_id: 'r2', submitted_at: '2026-10-31T09:12:00+09:00',
    member_id: 'm-kys', member_name: '김영수', birth_year: 1952,
    items: [
      { item_id: 'a3', product_name: '계란 15구', quantity: 1, status: S('SENT', '마트 전달'), category: '그 밖에' },
      { item_id: 'a4', product_name: '우유 1L 팩', quantity: 2, status: S('SENT', '마트 전달'), category: '유제품' },
    ],
  },
  {
    pickup_label: '박순자 (b21)', request_id: 'r3', submitted_at: '2026-10-30T16:40:00+09:00',
    member_id: 'm-psj', member_name: '박순자', birth_year: 1946,
    items: [
      { item_id: 'b1', product_name: '생수 2L', quantity: 3, status: S('READY', '준비 완료'), category: '그 밖에' },
      { item_id: 'b2', product_name: null, requested_name: '대파 1단', quantity: 1, status: S('CANCELLED', '취소'), category: '채소' },
    ],
  },
];

describe('09b 주민→주문 묶기', () => {
  it('같은 member_id 주문 2건 → 주민 1명 · orders 2건 · submitted_at 순서', () => {
    const g = groupOrdersByMember(orderResidents);
    expect(g).toHaveLength(2);
    const kys = g.find((x) => x.key === 'm-kys');
    expect(kys.orders.map((o) => o.requestId)).toEqual(['r1', 'r2']);
    expect(kys.orders[0].timeText).toBe('10월 30일 14시 05분');
  });
  it('같은 물건(계란)이 두 주문에 따로 남는다', () => {
    const kys = groupOrdersByMember(orderResidents).find((x) => x.key === 'm-kys');
    const eggs = kys.orders.flatMap((o) => o.items.filter((i) => i.product_name === '계란 15구'));
    expect(eggs.map((i) => i.item_id)).toEqual(['a1', 'a3']);
  });
  it('동명이인(이름 같고 member_id 다름) → 주민 2명, label 에 출생 연도 / 없으면 안 붙음', () => {
    const twin = [
      { pickup_label: '김영수 (aaa)', request_id: 't1', submitted_at: '2026-10-30T10:00:00+09:00',
        member_id: 'm1', member_name: '김영수', birth_year: 1952, items: [{ item_id: 'x1', product_name: '쌀 10kg', quantity: 1, status: S('SENT') }] },
      { pickup_label: '김영수 (bbb)', request_id: 't2', submitted_at: '2026-10-30T11:00:00+09:00',
        member_id: 'm2', member_name: '김영수', birth_year: 1948, items: [{ item_id: 'x2', product_name: '쌀 10kg', quantity: 1, status: S('SENT') }] },
    ];
    const g = groupOrdersByMember(twin);
    expect(g).toHaveLength(2);
    expect(g.map((x) => x.label).sort()).toEqual(['김영수 (1948)', '김영수 (1952)']);
    // 동명이인 없으면 출생 연도 안 붙음
    const one = groupOrdersByMember([twin[0]]);
    expect(one[0].label).toBe('김영수');
  });
  it('member_id·submitted_at 없으면 pickup_label 로 주문마다 따로 + timeText 주문 시각 준비 중', () => {
    const legacy = [
      { pickup_label: '김영수 (3fa)', items: [{ item_id: 'l1', product_name: '계란 15구', quantity: 1, status: S('SENT') }] },
      { pickup_label: '김영수 (3fb)', items: [{ item_id: 'l2', product_name: '우유 1L 팩', quantity: 1, status: S('SENT') }] },
    ];
    const g = groupOrdersByMember(legacy);
    expect(g).toHaveLength(2);
    expect(g.every((x) => x.legacy && x.orders[0].timeText === '주문 시각 준비 중')).toBe(true);
    expect(g.map((x) => x.label)).toEqual(['김영수 (3fa)', '김영수 (3fb)']);
  });
  it('itemCount 는 취소 제외 · cancelledCount 는 취소 수', () => {
    const kys = groupOrdersByMember(orderResidents).find((x) => x.key === 'm-kys');
    expect(kys.orders[0]).toMatchObject({ itemCount: 1, cancelledCount: 1 });
    expect(kys.orders[1]).toMatchObject({ itemCount: 2, cancelledCount: 0 });
  });
});

describe('09b 주민 취소', () => {
  it("matchStatus('ALL') 은 취소 품목 false · matchStatus('CANCELLED') 은 취소만", () => {
    const cancelled = { status: S('CANCELLED') };
    const sent = { status: S('SENT') };
    expect(matchStatus(cancelled, 'ALL')).toBe(false);
    expect(matchStatus(sent, 'ALL')).toBe(true);
    expect(matchStatus(cancelled, 'CANCELLED')).toBe(true);
    expect(matchStatus(sent, 'CANCELLED')).toBe(false);
  });
  it('groupItemsByProduct 합계·주민 수에 취소 품목 안 들어감', () => {
    const rows = groupItemsByProduct(orderResidents);
    const rice = rows.find((r) => r.name === '쌀 10kg');
    expect(rice.items).toHaveLength(0);
    expect(rice.cancelledItems).toHaveLength(1);
    expect(rice.totalQuantity).toBe(0);
    expect(rice.residentCount).toBe(0);
    const egg = rows.find((r) => r.name === '계란 15구');
    expect(egg.totalQuantity).toBe(2);
    expect(egg.itemIds).toEqual(['a1', 'a3']);
  });
  it('buildReplies 는 취소 품목 id 를 보내지 않음 · countCancelled', () => {
    const byId = { a1: orderResidents[0].items[0], a2: orderResidents[0].items[1] };
    expect(buildReplies({ a1: 'READY', a2: 'OUT_OF_STOCK' }, {}, byId)).toEqual([
      { item_ids: ['a1'], status: 'READY', mart_note: null, reorder: false },
    ]);
    expect(countCancelled(orderResidents)).toBe(2);
  });
});

describe('09b 필터', () => {
  it('「계란15」 → 「계란 15구」 · category+status 함께 · 결과 0', () => {
    const rows = groupItemsByProduct(orderResidents);
    expect(filterProductRows(rows, { q: '계란15' }).map((r) => r.name)).toEqual(['계란 15구']);
    expect(filterProductRows(rows, { q: '계란', category: '유제품', status: 'ALL' })).toEqual([]);
    expect(filterProductRows(rows, { category: '유제품', status: 'PENDING' }).map((r) => r.name)).toEqual(['우유 1L 팩']);
    expect(filterProductRows(rows, { q: '없는물건' })).toEqual([]);
  });
  it('「김영」 → 김영수 · categoriesOf · ALL 필터 뒤에도 cancelledCount 유지', () => {
    const groups = groupOrdersByMember(orderResidents);
    const hit = filterMemberOrders(groups, { q: '김영' });
    expect(hit).toHaveLength(1);
    expect(hit[0].name).toBe('김영수');
    expect(hit[0].orders).toHaveLength(2);
    // 취소 품목은 목록에서 빠져도 주문 줄 「주민 취소 n개 뺌」용 수는 남긴다
    expect(hit[0].orders[0].cancelledCount).toBe(1);
    expect(hit[0].orders[0].items.every((i) => i.status.code !== 'CANCELLED')).toBe(true);
    // 두 김영수 동명이인 시나리오는 묶기 테스트에서 확인. 여기는 이름 필터
    const twinGroups = groupOrdersByMember([
      { pickup_label: '김영수 (a)', request_id: '1', submitted_at: '2026-10-30T10:00:00+09:00',
        member_id: 'm1', member_name: '김영수', birth_year: 1952, items: [{ item_id: 'x1', product_name: '쌀', quantity: 1, status: S('SENT') }] },
      { pickup_label: '김영수 (b)', request_id: '2', submitted_at: '2026-10-30T11:00:00+09:00',
        member_id: 'm2', member_name: '김영수', birth_year: 1948, items: [{ item_id: 'x2', product_name: '쌀', quantity: 1, status: S('SENT') }] },
    ]);
    expect(filterMemberOrders(twinGroups, { q: '김영' })).toHaveLength(2);
    expect(categoriesOf(groupItemsByProduct(orderResidents))).toEqual(['채소', '유제품', '그 밖에']);
    expect(categoriesOf([])).toEqual([]);
  });
});

describe('상태 글자', () => {
  it("itemStatusText: SENT→'회신 전' · OUT_OF_STOCK→'품절' · 모르는 code 는 label", () => {
    expect(itemStatusText(S('SENT', '마트 전달'))).toBe('회신 전');
    expect(itemStatusText(S('OUT_OF_STOCK', '품절 — 요청 취소'))).toBe('품절');
    expect(itemStatusText({ code: 'X', label: 'Y' })).toBe('Y');
  });
});

describe('회원 등록 상태', () => {
  it("REGISTERED → '등록 완료' / 모르는 코드 'X' → 'X'", () => {
    expect(registrationStatus('REGISTERED')).toEqual({ label: '등록 완료', tone: 'blue' });
    expect(registrationStatus('X')).toEqual({ label: 'X', tone: 'gray' });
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
  it('품앗이 목록·상세', () => {
    expect(parseRoute('/admin/help', '')).toMatchObject({ name: 'helpList', params: {} });
    expect(parseRoute('/admin/help/hr-1', '?from=2026-11-01&status=CLOSED')).toMatchObject({
      name: 'helpDetail', params: { helpRequestId: 'hr-1' }, query: { from: '2026-11-01', status: 'CLOSED' },
    });
  });
});

describe('품앗이 조회조건 주소', () => {
  it('빈 값은 빠지고, 문자열로 다시 읽으면 같은 조건이다', () => {
    const raw = { from: '2026-11-01', to: '', status: 'CLOSED', flag: 'underfilled', cursor: '9' };
    const text = helpQueryString(raw);
    expect(text.startsWith('?')).toBe(true);
    expect(text).not.toMatch(/to=|cursor=/);
    const back = helpQueryFrom(Object.fromEntries(new URLSearchParams(text.slice(1))));
    expect(back).toEqual({ from: '2026-11-01', status: 'CLOSED', flag: 'underfilled' });
    expect(helpQueryString({})).toBe('');
    expect(helpQueryString({ from: '', to: null, status: undefined })).toBe('');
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
  it('이장님: 품앗이 메뉴가 열리고, 공지는 그대로 흐리다', () => {
    const head = {
      role: { code: 'VILLAGE_HEAD' },
      menus: ['notices', 'help_schedule', 'member_feedbacks', 'market_dashboard', 'notifications'],
    };
    const help = menuItems(head).find((item) => item.key === 'help_schedule');
    expect(help).toMatchObject({ label: '품앗이', ready: true, path: '/admin/help' });
    expect(menuItems(head).find((item) => item.key === 'notices').ready).toBe(false);
    expect(canOpenRoute('helpDetail', head)).toBe(true);
  });
  it('모르는 메뉴 값도 이름 그대로 흐리게', () => {
    expect(menuItems({ menus: ['new_thing'] })).toEqual([expect.objectContaining({ label: 'new_thing', ready: false })]);
  });
});

// BE 261030 — 회원 상세 phone(전체 번호) · 회원 등록 phone 필수 · 토큰 갱신
describe('전화번호 가리기·검사 (회원 상세·등록)', () => {
  it('11자리 휴대전화는 가운데 4자리를 가린다 (하이픈 있어도 같음)', () => {
    expect(maskPhone('01012345678')).toBe('010-****-5678');
    expect(maskPhone('010-1234-5678')).toBe('010-****-5678');
  });
  it('10자리는 가운데 3자리, 그 밖은 끝 4자리만', () => {
    expect(maskPhone('0311234567')).toBe('031-***-4567');
    expect(maskPhone('123456789')).toBe('*****6789');
  });
  it('값이 없으면 빈 글자 (화면은 「등록 안 됨」)', () => {
    expect(maskPhone(null)).toBe('');
    expect(maskPhone(undefined)).toBe('');
  });
  it('등록: 빈칸·너무 짧음·글자 섞임은 막고, 정상 번호는 통과', () => {
    expect(phoneProblem('')).toMatch(/넣어 주세요/);
    expect(phoneProblem('010-123')).toMatch(/다시 확인/);
    expect(phoneProblem('010-1234-567a')).toMatch(/숫자와 하이픈/);
    expect(phoneProblem('010-1234-5678')).toBeNull();
    expect(phoneProblem('01012345678')).toBeNull();
  });
});

describe('관리자 로그인 자동 연장 시점', () => {
  const now = Date.parse('2026-10-31T09:00:00Z');
  it('만료 5분 전에 연장한다', () => {
    expect(refreshDelayMs('2026-10-31T10:00:00Z', now)).toBe(55 * 60 * 1000);
  });
  it('5분도 안 남았으면 바로 연장', () => {
    expect(refreshDelayMs('2026-10-31T09:03:00Z', now)).toBe(0);
  });
  it('만료 시각을 모르면 연장하지 않는다(null)', () => {
    expect(refreshDelayMs(undefined, now)).toBeNull();
    expect(refreshDelayMs('엉뚱한 값', now)).toBeNull();
  });
});

describe('단말 얼굴 잠금 카드 (ADM-10 아래)', () => {
  it('단말 이름 = 마을 + 키오스크 + 번호 끝 4자리', () => {
    expect(deviceLabel({ device_id: '10000000-0000-4000-8000-000000000001', village_name: '가상마을' })).toBe('가상마을 키오스크 ·0001');
    expect(deviceLabel({ device_id: '', village_name: '' })).toBe('마을 미상 키오스크');
  });
  it('남은 시간 글자', () => {
    expect(faceLockLeftText(420)).toBe('약 7분 남음');
    expect(faceLockLeftText(61)).toBe('약 2분 남음');
    expect(faceLockLeftText(30)).toBe('1분 안에 풀려요');
    expect(faceLockLeftText(null)).toBe('');
  });
});

// 11/10 손질: 화면에 보이는 마트 이름에서 관리 코드만 뗀다
import { martDisplayName } from './adminFormat';
describe('martDisplayName — 마트 이름의 (MART-001) 떼기', () => {
  it('끝의 관리 코드만 뗀다', () => {
    expect(martDisplayName('가상마트(MART-001)')).toBe('가상마트');
    expect(martDisplayName('가상마트 (MART-012)')).toBe('가상마트');
  });
  it('코드가 없거나 비어 있으면 그대로·빈 글자', () => {
    expect(martDisplayName('행복마트')).toBe('행복마트');
    expect(martDisplayName(null)).toBe('');
  });
});
