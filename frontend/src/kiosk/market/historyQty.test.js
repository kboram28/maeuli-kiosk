import { describe, expect, it, vi } from 'vitest';

// 왜: historyQty 가 api/kiosk 를 불러 window 를 찾는다 → 시험에서는 API 를 가짜로 둔다
vi.mock('../../api/kiosk', () => ({ patchMarketRequestItem: vi.fn() }));

import { historySourceStamp, historySourcesMoved } from './historyQty';

// 11/06 주문 고치기 가드레일 — 고치는 사이 말로 주문이 바뀌었는지 알아본다
const row = { sources: [{ item_id: 'A', quantity: 2, item_version: 3 }, { item_id: 'B', quantity: 1, item_version: 1 }] };
const groups = (items) => [{ items }];

describe('historySourceStamp', () => {
  it('서버 줄 순서가 달라도 같은 도장이다', () => {
    const flipped = { sources: [...row.sources].reverse() };
    expect(historySourceStamp(flipped)).toBe(historySourceStamp(row));
  });
  it('수량이 바뀌면 도장이 달라진다', () => {
    const changed = { sources: [{ ...row.sources[0], quantity: 1 }, row.sources[1]] };
    expect(historySourceStamp(changed)).not.toBe(historySourceStamp(row));
  });
});

describe('historySourcesMoved', () => {
  it('서버가 그대로면 false', () => {
    expect(historySourcesMoved(groups([{ item_id: 'A', quantity: 2, item_version: 3 }, { item_id: 'B', quantity: 1, item_version: 1 }]), row)).toBe(false);
  });
  it('말로 수량이 바뀌어 버전이 올라가면 true', () => {
    expect(historySourcesMoved(groups([{ item_id: 'A', quantity: 1, item_version: 4 }, { item_id: 'B', quantity: 1, item_version: 1 }]), row)).toBe(true);
  });
  it('말로 취소돼 줄이 없어지거나 취소 상태면 true', () => {
    expect(historySourcesMoved(groups([{ item_id: 'A', quantity: 2, item_version: 3 }]), row)).toBe(true);
    expect(historySourcesMoved(groups([
      { item_id: 'A', quantity: 2, item_version: 3 },
      { item_id: 'B', quantity: 1, item_version: 1, status: { code: 'CANCELLED' } },
    ]), row)).toBe(true);
  });
});
