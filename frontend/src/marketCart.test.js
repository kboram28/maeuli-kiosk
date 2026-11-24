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

import { applyServerCart, cartAfterOrder, cartLines, catalogTitle, catalogUnitPrice, countUnitOf, hiddenCartItemIds, isCatalogEmpty, qtyText } from './marketCart';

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

describe('cartAfterOrder', () => {
  it('고른 수량·분류는 지우고 방문과 접수 내용만 남긴다', () => {
    const next = cartAfterOrder({
      visitId: 'V-1',
      cartId: 'C-1',
      requestKey: 'rk-1',
      qtys: { 'P-1': 2 },
      itemIds: { 'P-1': 'CI-1' },
      memoName: '장갑',
      memoItemId: 'CI-9',
      memo: '1개',
      memoTouched: true,
      pickCategory: 'grain',
      orderedFresh: false,
    }, { count: 2, amount: 1000, visitDate: '2026-11-10', extra: false });
    expect(next.visitId).toBe('V-1');
    expect(next.qtys).toEqual({});
    expect(next.itemIds).toEqual({});
    expect(next.cartId).toBe('');
    expect(next.pickCategory).toBe('');
    expect(next.memoName).toBe('');
    expect(next.orderedFresh).toBe(true);
    expect(next.receipt).toEqual({ count: 2, amount: 1000, visitDate: '2026-11-10', extra: false });
  });
});

describe('applyServerCart', () => {
  const local = {
    visitId: 'V-1',
    cartId: '',
    memoName: '예전 메모',
    memo: '2개',
    memoItemId: 'old',
    memoTouched: true,
    qtys: { 'P-1': 4 },
    itemIds: {},
  };

  it('켜짐이면 서버에 있는 상품 수량과 별도 물품 이름만 남긴다', () => {
    const next = applyServerCart(local, {
      cart: { visit_id: 'V-2', cart_id: 'C-2' },
      items: [
        { product_id: 'P-9', quantity: 2, cart_item_id: 'CI-1' },
        { requested_name: '라텍스 장갑', quantity: 3, cart_item_id: 'CI-2' },
      ],
    }, true);
    expect(next.qtys).toEqual({ 'P-9': 2 });
    expect(next.memoName).toBe('라텍스 장갑');
    expect(next.memo).toBe('3개');
    expect(next.memoItemId).toBe('CI-2');
    expect(next.visitId).toBe('V-2');
    expect(hiddenCartItemIds({
      items: [{ requested_name: '라텍스 장갑', cart_item_id: 'CI-2' }],
    }, true)).toEqual([]);
  });

  it('켜짐이면 서버에 별도 물품이 없으면 화면에 적어 둔 메모를 지운다', () => {
    const next = applyServerCart(local, {
      cart: { visit_id: 'V-1', cart_id: 'C-1' },
      items: [],
    }, true);
    expect(next.qtys).toEqual({});
    expect(next.memoName).toBe('');
    expect(next.memo).toBe('');
    expect(next.memoItemId).toBe('');
  });

  it('꺼짐이면 requested_name 줄은 무시하고 hiddenCartItemIds 가 그 줄을 고른다', () => {
    const data = {
      cart: { visit_id: 'V-2', cart_id: 'C-2' },
      items: [
        { product_id: 'P-9', quantity: 2, cart_item_id: 'CI-1' },
        { requested_name: '라텍스 장갑', quantity: 3, cart_item_id: 'CI-2' },
      ],
    };
    const next = applyServerCart(local, data, false);
    expect(next.qtys).toEqual({ 'P-9': 2 });
    expect(next.itemIds).toEqual({ 'P-9': 'CI-1' });
    expect(next.memoName).toBe('');
    expect(next.memo).toBe('');
    expect(next.memoItemId).toBe('');
    expect(hiddenCartItemIds(data, false)).toEqual(['CI-2']);
  });
});

// 왜(11/11): 계란 7,250원 고정값 때문에 고르기 화면과 신청내역(서버 8,500원) 금액이 달랐다
describe('catalogUnitPrice — 화면 단가는 서버 값만', () => {
  const egg = { product_id: 'g4_p001', product_name: '계란', spec_package: '10구 1판', expected_unit_price: 8500 };

  it('계란도 서버 예상 단가를 그대로 쓴다 (고정 7,250원 안 씀)', () => {
    expect(catalogUnitPrice(egg)).toBe(8500);
  });

  it('이름 문구는 카탈로그 이름표(계란 15구)를 그대로 쓴다', () => {
    expect(catalogTitle(egg)).toBe('계란 15구');
  });

  it('서버 단가가 없으면 화면도 가격 없음(null/undefined)', () => {
    expect(catalogUnitPrice({ ...egg, expected_unit_price: null })).toBeNull();
  });

  it('장바구니 줄 금액도 서버 단가 × 수량', () => {
    const lines = cartLines([egg], { qtys: { g4_p001: 2 } });
    expect(lines).toHaveLength(1);
    expect(lines[0].unit).toBe(8500);
    expect(lines[0].amount).toBe(17000);
  });
});

// 11/24 PM·FE 결정 — 계란은 「판」으로 주문한다. 다른 물건은 「개」 그대로
describe('수량 세는 말 (countUnitOf · qtyText)', () => {
  it('계란은 이름·이름표 제목·상품 줄 어느 것으로 물어도 「판」', () => {
    expect(countUnitOf('계란')).toBe('판');
    expect(countUnitOf('계란 15구')).toBe('판');
    expect(countUnitOf({ product_name: '계란' })).toBe('판');
    expect(qtyText('계란', 1)).toBe('1판');
  });

  it('이름표에 세는 말이 없는 물건·모르는 물건은 「개」', () => {
    expect(countUnitOf('두부')).toBe('개');
    expect(countUnitOf('대파 1단')).toBe('개');
    expect(qtyText({ product_name: '우유' }, 2)).toBe('2개');
    expect(qtyText('', 3)).toBe('3개');
  });

  it('수량이 숫자가 아니면 0', () => {
    expect(qtyText('계란', undefined)).toBe('0판');
  });
});

