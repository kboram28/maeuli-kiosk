import { describe, expect, it } from 'vitest';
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
