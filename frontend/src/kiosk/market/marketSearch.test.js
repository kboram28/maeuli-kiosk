// @vitest-environment jsdom
// 장터 상품 검색 결과 저장 — searched_product_ids (11/25)
import { beforeEach, describe, expect, it } from 'vitest';
import { clearMarketSearch, productsByIds, readMarketSearch, saveMarketSearch } from './marketSearch';
import { goToScreen } from '../../screenFlow';

describe('장터 검색 결과 저장', () => {
  beforeEach(() => window.sessionStorage.clear());

  it('읽어 준 순서 그대로 저장하고, 같은 ID는 첫 자리만 남긴다', () => {
    saveMarketSearch(['p_015', 'p_012', 'p_015']);
    expect(readMarketSearch().ids).toEqual(['p_015', 'p_012']);
  });

  it('null 은 지난 결과를 지우지 않고, 빈 배열은 0건으로 저장한다', () => {
    saveMarketSearch(['p_012']);
    saveMarketSearch(null);
    expect(readMarketSearch().ids).toEqual(['p_012']);
    saveMarketSearch([]);
    expect(readMarketSearch().ids).toEqual([]);
    clearMarketSearch();
    expect(readMarketSearch()).toBeNull();
  });

  it('공동구매(D-01~D-05) 안에서는 남고, 밖으로 가면 지운다', () => {
    goToScreen('D-01');
    saveMarketSearch(['p_012', 'p_015']);
    goToScreen('D-02');
    goToScreen('D-04');
    goToScreen('D-01');
    expect(readMarketSearch().ids).toEqual(['p_012', 'p_015']);
    goToScreen('D-00');
    expect(readMarketSearch()).toBeNull();
  });

  it('상품은 검색 순서대로 고르고, 받아 온 목록에 없는 ID 는 뺀다', () => {
    const products = [{ product_id: 'p_012', name: '신라면' }, { product_id: 'p_015', name: '진라면' }];
    expect(productsByIds(['p_015', 'p_099', 'p_012'], products).map((p) => p.name)).toEqual(['진라면', '신라면']);
    expect(productsByIds([], products)).toEqual([]);
  });
});
