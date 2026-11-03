import { describe, expect, it } from 'vitest';
import { buildReplies, filterMemberOrders, groupOrdersByMember, mergeMemberItems } from './adminFormat';

const item = (id, quantity, code = 'SENT', extra = {}) => ({ item_id: id, product_name: '계란 15구', quantity,
  status: { code, label: code }, package_unit: '판', ...extra });
const resident = (id, items, request = id) => ({ member_id: id, member_name: '김영수', request_id: request, items });
const grouped = (residents, status = 'ALL') => filterMemberOrders(groupOrdersByMember(residents), { status });

describe('G4-05 주민별 중복 품목 합산', () => {
  it('여러 주문을 합치고 취소를 제외하며 회신은 원본 ID 모두로 보낸다', () => {
    const [group] = grouped([resident('m1', [item('a', 1), item('cancel', 10, 'CANCELLED')], 'r1'),
      resident('m1', [item('b', 2)], 'r2')]);
    const rows = mergeMemberItems(group);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ quantity: 3, itemIds: ['a', 'b'] });
    const choice = Object.fromEntries(rows[0].replyItems.map((i) => [i.item_id, 'READY']));
    expect(buildReplies(choice)).toEqual([{ item_ids: ['a', 'b'], status: 'READY', mart_note: null, reorder: false }]);
  });
  it('동명이인과 다른 단위를 합치지 않는다', () => {
    const groups = grouped([resident('m1', [item('a', 1), item('b', 2, 'SENT', { package_unit: '상자' })]),
      resident('m2', [item('c', 4)])]);
    expect(groups).toHaveLength(2);
    expect(mergeMemberItems(groups[0]).map((r) => r.quantity)).toEqual([1, 2]);
    expect(mergeMemberItems(groups[1])[0].quantity).toBe(4);
  });
  it('상태 필터와 취소 내역을 일반 합계와 섞지 않는다', () => {
    const residents = [resident('m1', [item('a', 1), item('b', 2, 'READY'), item('c', 9, 'CANCELLED')])];
    expect(mergeMemberItems(grouped(residents, 'READY')[0])[0].quantity).toBe(2);
    const cancelled = grouped(residents, 'CANCELLED')[0];
    expect(mergeMemberItems(cancelled)).toEqual([]);
    expect(mergeMemberItems(cancelled, true)[0]).toMatchObject({ quantity: 9, replyItems: [] });
  });
  it('수령이 끝난 품목은 합산하되 다시 회신하지 않는다', () => {
    const [group] = grouped([resident('m1', [item('a', 1, 'RECEIVED'), item('b', 2)])]);
    const [row] = mergeMemberItems(group);
    expect(row.quantity).toBe(3);
    expect(row.replyItems.map((i) => i.item_id)).toEqual(['b']);
  });
  it('요청명은 같고 단위도 같은 경우 합치며 상품 행과는 구분한다', () => {
    const [group] = grouped([resident('m1', [item('a', 1, 'SENT', { product_name: null, requested_name: '대파' }),
      item('b', 2, 'SENT', { product_name: null, requested_name: '대파' }), item('c', 4, 'SENT', { product_name: '대파' })])]);
    expect(mergeMemberItems(group).map((r) => r.quantity)).toEqual([3, 4]);
  });
  it('회원 ID가 없는 응답은 이름만으로 서로 합치지 않는다', () => {
    const groups = grouped([{ pickup_label: '김영수 (a)', items: [item('a', 1)] },
      { pickup_label: '김영수 (b)', items: [item('b', 2)] }]);
    expect(groups.map((g) => mergeMemberItems(g)[0].quantity)).toEqual([1, 2]);
  });
});
