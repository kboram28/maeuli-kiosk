import { isCancelledHistoryItem } from './marketHistory';

// 저장 실패 뒤 내 주문에서 찾을 줄. 보내기 직전 장바구니로 만든다.
// 실서버 내 주문 품목에는 product_id 가 없어 상품 이름(product_name)으로도 맞춘다.
export function orderKeys(lines, extraName) {
  return [
    ...lines.map((line) => ({ productId: line.product.product_id, name: line.product.product_name })),
    ...(extraName ? [{ productId: null, name: extraName }] : []),
  ];
}

/**
 * 같은 방문에 보낸 줄이 모두 있으면 저장된 것으로 본다. 취소된 줄은 세지 않는다.
 * 왜(INT-007 11/10): 보내기 전에 있던 줄(beforeIds)은 옛 주문이라, 같은 품목이어도 이번 주문으로 세지 않는다.
 */
export function findSavedOrder(data, visitId, keys, beforeIds = []) {
  const group = (data?.visits ?? data?.requests ?? []).find((item) => item.visit_id === visitId);
  if (!group || !keys.length) return null;
  const known = new Set(beforeIds);
  const rows = (group.items || []).filter((row) => !isCancelledHistoryItem(row) && !known.has(row.item_id));
  const has = (key) => rows.some((row) => (
    (key.productId && row.product_id === key.productId)
    || (key.name && (row.product_name === key.name || row.requested_name === key.name))
  ));
  return keys.every(has) ? group : null;
}
