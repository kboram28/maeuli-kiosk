import { describe, expect, it, vi } from 'vitest';

// marketCart 가 세션 모듈을 가져오므로, 브라우저 없이 시험할 때 빈 저장소를 먼저 둔다.
vi.hoisted(() => {
  const storage = {
    getItem: () => null,
    setItem: () => {},
    removeItem: () => {},
  };
  globalThis.window = { sessionStorage: storage, localStorage: storage };
});

import { applyServerCart, isCatalogEmpty } from './marketCart';

describe('isCatalogEmpty', () => {
  it('빈 배열은 비어 있다', () => {
    expect(isCatalogEmpty([])).toBe(true);
  });

  it('가격 없는 상품만 있으면 비어 있다', () => {
    expect(isCatalogEmpty([{ product_id: 'P-1', expected_unit_price: null }])).toBe(true);
  });

  it('가격 있는 상품이 하나라도 있으면 비어 있지 않다', () => {
    expect(isCatalogEmpty([
      { product_id: 'P-1', expected_unit_price: null },
      { product_id: 'P-2', expected_unit_price: 1000 },
    ])).toBe(false);
  });
});

describe('applyServerCart', () => {
  it('requested_name 줄은 무시한다', () => {
    const next = applyServerCart({
      visitId: 'V-1',
      cartId: '',
      qtys: { 'P-1': 4 },
      itemIds: {},
    }, {
      cart: { visit_id: 'V-2', cart_id: 'C-2' },
      items: [
        { product_id: 'P-9', quantity: 2, cart_item_id: 'CI-1' },
        { requested_name: '라텍스 장갑', quantity: 3, cart_item_id: 'CI-2' },
      ],
    });
    expect(next.qtys).toEqual({ 'P-9': 2 });
    expect(next.itemIds).toEqual({ 'P-9': 'CI-1' });
    expect(next.visitId).toBe('V-2');
    expect(next.cartId).toBe('C-2');
  });
});
