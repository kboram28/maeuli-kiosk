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

import { isCatalogEmpty } from './marketCart';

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
