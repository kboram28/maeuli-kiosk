import { describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  const storage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
  globalThis.window = { sessionStorage: storage, localStorage: storage };
});

import {
  HISTORY_LIST_HEIGHT,
  RECORD_DETAIL_PAGE_SIZE,
  canEditLine,
  clipVisitRows,
  lineAmount,
  pageWindow,
  stepDown,
  stepUp,
} from './marketLine';
import { planHistoryQuantity } from './historyQty';
import { cartLines, cartTotals } from '../../marketCart';

describe('물건 카드 수량', () => {
  it('고칠 수 없을 때는 버튼 없이 개수만 보여 준다', () => {
    expect(canEditLine({ editable: true, locked: false, cancelled: false, extra: false })).toBe(true);
    expect(canEditLine({ editable: false, locked: false, cancelled: false, extra: false })).toBe(false);
    expect(canEditLine({ editable: true, locked: true, cancelled: false, extra: false })).toBe(false);
    expect(canEditLine({ editable: true, locked: false, cancelled: true, extra: false })).toBe(false);
  });

  it('1에서 줄이면 빼기이고, 가격이 없으면 금액이 없다', () => {
    expect(stepDown(1)).toEqual({ remove: true, next: 1 });
    expect(stepDown(2)).toEqual({ remove: false, next: 1 });
    expect(stepUp(20)).toBe(20);
    expect(lineAmount(null, 2)).toBeNull();
    expect(lineAmount(2500, 2)).toBe(5000);
  });
});

describe('장바구니 쪽과 합계', () => {
  const products = [1, 2, 3, 4, 5].map((n) => ({
    product_id: `p${n}`,
    product_name: `물건${n}`,
    expected_unit_price: 1000 * n,
  }));

  it('수량을 바꾸면 줄 금액과 총액이 바뀌고, 5개면 2쪽이다', () => {
    const cart = { qtys: { p1: 1, p2: 2, p3: 1, p4: 1, p5: 1 } };
    const lines = cartLines(products, cart);
    expect(lines.find((line) => line.product.product_id === 'p2').amount).toBe(4000);
    expect(cartTotals(lines).amount).toBe(1000 + 4000 + 3000 + 4000 + 5000);
    const view = pageWindow(lines, 0, 4);
    expect(view.count).toBe(2);
    expect(view.items).toHaveLength(4);
    expect(pageWindow(lines, 1, 4).items).toHaveLength(1);
  });
});

describe('신청내역 수량 나누기', () => {
  it('합친 두 줄을 줄이면 뒤 줄부터 취소와 수량 변경으로 나뉜다', async () => {
    const calls = planHistoryQuantity([
      { item_id: 'a', item_version: 1, quantity: 2 },
      { item_id: 'b', item_version: 3, quantity: 2 },
    ], 1);
    expect(calls).toEqual([
      { item_id: 'b', expectedVersion: 3, action: 'cancel' },
      { item_id: 'a', expectedVersion: 1, action: 'change_quantity', quantity: 1 },
    ]);
  });

  it('상세 한 쪽(4줄)을 넘기면 2쪽이고 둘째 쪽은 1줄', () => {
    const rows = [1, 2, 3, 4, 5].map((n) => ({ key: n }));
    expect(RECORD_DETAIL_PAGE_SIZE).toBe(4);
    expect(pageWindow(rows, 0, RECORD_DETAIL_PAGE_SIZE).count).toBe(2);
    expect(pageWindow(rows, 1, RECORD_DETAIL_PAGE_SIZE).items).toHaveLength(1);
  });

  it('방문 카드가 칸보다 크면 보이는 줄만 두고 나머지는 외 n', () => {
    const rows = Array.from({ length: 20 }, (_, index) => ({ key: index }));
    const clipped = clipVisitRows(rows, HISTORY_LIST_HEIGHT);
    expect(clipped.shown.length + clipped.more).toBe(20);
    expect(clipped.more).toBeGreaterThan(0);
    expect(clipped.shown.length).toBeGreaterThan(0);
  });

  it('짧은 방문은 모두 보인다', () => {
    const rows = [{ key: 1 }, { key: 2 }];
    expect(clipVisitRows(rows, HISTORY_LIST_HEIGHT)).toEqual({ shown: rows, more: 0 });
  });
});
