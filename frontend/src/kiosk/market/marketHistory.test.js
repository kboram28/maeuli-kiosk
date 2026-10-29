import { describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  const storage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
  globalThis.window = { sessionStorage: storage, localStorage: storage };
});

import { cartLines } from '../../marketCart';
import { planHistoryQuantity } from './historyQty';
import {
  historyListPhrase,
  lastOrderNames,
  mergeHistoryRows,
  splitVisitRows,
  visitSummary,
} from './marketHistory';

function row(fields) {
  return {
    item_id: fields.item_id,
    item_version: fields.item_version ?? 1,
    product_id: fields.product_id ?? 'p',
    product_name: fields.product_name,
    quantity: fields.quantity,
    expected_unit_price: fields.price === undefined ? 1000 : fields.price,
    status: fields.status || { code: 'OPEN', label: '요청 접수' },
  };
}

describe('신청내역 같은 물건 한 줄', () => {
  it('같은 이름 두 줄은 수량을 더하고 서버 줄을 모두 남긴다', () => {
    const [line] = mergeHistoryRows([
      row({ item_id: 'a', product_name: '신라면', quantity: 6, status: { label: '요청 접수' } }),
      row({ item_id: 'b', item_version: 4, product_name: '신라면', quantity: 7, status: { label: '마트 전달' } }),
    ]);
    expect(line.quantity).toBe(13);
    expect(line.sources).toEqual([
      { item_id: 'a', item_version: 1, quantity: 6 },
      { item_id: 'b', item_version: 4, quantity: 7 },
    ]);
    expect(line.status.label).toBe('마트 전달');
    expect(historyListPhrase([line])).toBe('신라면 13');
  });

  it('서버 이름이 달라도 화면 이름이 같으면 한 줄이다', () => {
    const pairs = [
      ['봉지라면', '신라면', '신라면'],
      ['생고등어', '고등어', '고등어'],
      ['쌀', '쌀 10kg', '쌀'],
      ['액체 세탁세제', '세탁세제 3L', '세탁세제'],
    ];
    for (const [left, right, name] of pairs) {
      const [line] = mergeHistoryRows([
        row({ item_id: 'a', product_name: left, quantity: 6 }),
        row({ item_id: 'b', product_name: right, quantity: 7 }),
      ]);
      expect(line.quantity, name).toBe(13);
      expect(line.sources, name).toHaveLength(2);
      expect(historyListPhrase([line]), name).toContain(name);
    }
  });

  it('단위가 다르면 따로 둔다', () => {
    const lines = mergeHistoryRows([
      row({ item_id: 'a', product_name: '우유 1L 팩', quantity: 1 }),
      row({ item_id: 'b', product_name: '우유 2L', quantity: 2 }),
    ]);
    expect(lines).toHaveLength(2);
  });

  it('취소된 같은 물건은 한 줄이고 합계에 넣지 않는다', () => {
    const visit = {
      items: [
        row({ item_id: 'a', product_name: '신라면', quantity: 2, price: 1500 }),
        row({ item_id: 'b', product_name: '봉지라면', quantity: 1, status: { code: 'CANCELLED', label: '취소' }, price: 1500 }),
        row({ item_id: 'c', product_name: '신라면', quantity: 4, status: { code: 'CANCELLED', label: '취소' }, price: 1500 }),
      ],
    };
    const { active, cancelled } = splitVisitRows(visit);
    expect(active).toHaveLength(1);
    expect(cancelled).toHaveLength(1);
    expect(cancelled[0].quantity).toBe(5);
    expect(cancelled[0].cancelled).toBe(true);
    expect(visitSummary(visit)).toEqual({ kinds: 1, count: 2, total: 3000 });
  });

  it('가격이 없는 줄은 같은 물건의 가격을 채운다', () => {
    const visit = {
      items: [
        row({ item_id: 'a', product_name: '감자', quantity: 1, price: null }),
        row({ item_id: 'b', product_name: '감자', quantity: 2, price: 1000 }),
      ],
    };
    const [line] = mergeHistoryRows(visit.items);
    expect(line.expected_unit_price).toBe(1000);
    expect(line.quantity).toBe(3);
    expect(visitSummary(visit).total).toBe(3000);
  });

  it('별도 물품은 같은 이름이어도 따로 둔다', () => {
    const lines = mergeHistoryRows([
      row({ item_id: 'a', product_name: '신라면', quantity: 2 }),
      { item_id: 'local-extra', requested_name: '신라면', quantity: 1, expected_unit_price: null, status: { label: '요청 접수' } },
    ]);
    expect(lines).toHaveLength(2);
    expect(lines.find((line) => line.item_id === 'local-extra').sources).toEqual([]);
  });

  it('합친 줄을 줄이면 뒤 서버 줄부터 수량을 줄인다', () => {
    const [line] = mergeHistoryRows([
      row({ item_id: 'a', product_name: '봉지라면', quantity: 6 }),
      row({ item_id: 'b', item_version: 2, product_name: '신라면', quantity: 7 }),
    ]);
    expect(planHistoryQuantity(line.sources, 10)).toEqual([
      { item_id: 'b', expectedVersion: 2, action: 'change_quantity', quantity: 4 },
    ]);
  });

  it('지난번 안내는 합친 화면 이름으로 카탈로그 상품을 찾는다', () => {
    const names = lastOrderNames({
      items: [
        row({ item_id: 'a', product_id: '', product_name: '봉지라면', quantity: 6 }),
        row({ item_id: 'b', product_id: '', product_name: '신라면', quantity: 7 }),
      ],
    }, [
      { product_id: 'ramen', product_name: '봉지라면', expected_unit_price: 4500 },
    ]);
    expect(names).toEqual(['신라면']);
  });
});

describe('장바구니 같은 상품', () => {
  it('같은 product_id 는 한 줄만 나온다', () => {
    const products = [
      { product_id: 'ramen', product_name: '봉지라면', expected_unit_price: 4500 },
      { product_id: 'ramen', product_name: '신라면', expected_unit_price: 4500 },
      { product_id: 'egg', product_name: '계란', expected_unit_price: 7250 },
    ];
    const lines = cartLines(products, { qtys: { ramen: 2, egg: 1 } });
    expect(lines.map((line) => line.product.product_id)).toEqual(['ramen', 'egg']);
  });
});
