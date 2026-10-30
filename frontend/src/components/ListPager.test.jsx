import { describe, expect, it } from 'vitest';
import { pageWindow } from '../kiosk/market/marketLine';

// 왜: ListPager 가 쓰는 쪽 계산(pageWindow)을 0개·딱 맞춤·넘침·범위 밖으로 고정한다.
describe('ListPager 쪽 계산(pageWindow)', () => {
  it('0개면 1 / 1쪽의 빈 목록', () => {
    expect(pageWindow([], 0, 3)).toEqual({ page: 0, count: 1, items: [] });
  });

  it('정확히 n개면 1쪽', () => {
    const items = [1, 2, 3];
    expect(pageWindow(items, 0, 3)).toEqual({ page: 0, count: 1, items });
  });

  it('n+1개면 2쪽이고 둘째 쪽은 1개', () => {
    const view = pageWindow([1, 2, 3, 4], 1, 3);
    expect(view.count).toBe(2);
    expect(view.items).toEqual([4]);
  });

  it('범위를 넘는 쪽 번호는 마지막 쪽', () => {
    const view = pageWindow([1, 2, 3, 4], 9, 3);
    expect(view.page).toBe(1);
    expect(view.items).toEqual([4]);
  });
});
