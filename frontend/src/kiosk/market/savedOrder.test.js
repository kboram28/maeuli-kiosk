// @vitest-environment jsdom
// INT-007 — 보내기 전에 있던 줄은 이번 주문으로 세지 않는다.
import { describe, expect, it } from 'vitest';
import { findSavedOrder } from './savedOrder';

const visitId = 'v1';
const egg = { productId: 'p1', name: '계란' };
const milk = { productId: 'p2', name: '우유' };

function row(itemId, productId, name, status = { code: 'REQUESTED', label: '요청 접수' }) {
  return { item_id: itemId, product_id: productId, product_name: name, status };
}

function data(items) {
  return { visits: [{ visit_id: visitId, items }] };
}

describe('findSavedOrder — 옛 주문 줄 제외', () => {
  it('옛 줄만 있고 beforeIds 에 들어 있으면 저장됨이 아니다', () => {
    const found = findSavedOrder(data([row('A', 'p1', '계란')]), visitId, [egg], ['A']);
    expect(found).toBeNull();
  });

  it('옛 줄 A 와 새 줄 B 가 있으면 새 줄만 보고 저장됨이다', () => {
    const group = data([row('A', 'p1', '계란'), row('B', 'p1', '계란')]);
    expect(findSavedOrder(group, visitId, [egg], ['A'])?.visit_id).toBe(visitId);
  });

  it('beforeIds 를 안 넘기면 옛 줄도 저장됨으로 본다', () => {
    expect(findSavedOrder(data([row('A', 'p1', '계란')]), visitId, [egg])?.visit_id).toBe(visitId);
  });

  it('새로 생긴 줄이 취소면 세지 않는다', () => {
    const items = [
      row('A', 'p1', '계란'),
      row('B', 'p1', '계란', { code: 'CANCELLED', label: '취소' }),
    ];
    expect(findSavedOrder(data(items), visitId, [egg], ['A'])).toBeNull();
  });

  it('여러 품목 중 한 품목만 새로 생기면 저장됨이 아니다', () => {
    const items = [
      row('old-egg', 'p1', '계란'),
      row('new-egg', 'p1', '계란'),
      row('old-milk', 'p2', '우유'),
    ];
    expect(findSavedOrder(data(items), visitId, [egg, milk], ['old-egg', 'old-milk'])).toBeNull();
  });
});
