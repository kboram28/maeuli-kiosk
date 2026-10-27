import { describe, expect, it } from 'vitest';
import { categoryOf } from './marketCategories';

// Figma 예시 상품이 어느 분류로 가는지. 짧은 낱말(김)은 넣지 않아 김치·조미김은 그 밖에다.
const EXPECTED = {
  쌀: 'etc',
  신라면: 'etc',
  식용유: 'etc',
  세탁세제: 'etc',
  계란: 'dairy',
  화장지: 'etc',
  두부: 'etc',
  우유: 'dairy',
  돼지고기: 'meat',
  고등어: 'fish',
  김치: 'etc',
  조미김: 'etc',
  양파: 'veg',
  감자: 'veg',
  진간장: 'etc',
  참치캔: 'etc',
  주방세제: 'etc',
  치약: 'etc',
  생수: 'etc',
  믹스커피: 'etc',
};

describe('categoryOf', () => {
  it('예시 상품 이름으로 6분류에 넣는다', () => {
    for (const [productName, key] of Object.entries(EXPECTED)) {
      expect(categoryOf({ product_name: productName }), productName).toBe(key);
    }
  });

  it('서버 category 가 분류 이름이면 이름보다 먼저 쓴다', () => {
    expect(categoryOf({ category: '채소', product_name: '쌀' })).toBe('veg');
    expect(categoryOf({ category: 'fish', product_name: '김치' })).toBe('fish');
  });

  it('어느 낱말에도 없으면 그 밖에다', () => {
    expect(categoryOf({ product_name: '라텍스 장갑' })).toBe('etc');
  });
});
