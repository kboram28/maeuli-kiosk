// 합친 신청 줄의 수량을 서버 줄(sources)로 나눈다. 호출 순서는 예전 syncHistoryQuantity 와 같다.

function versionOf(source) {
  return Number.isInteger(source.item_version) ? source.item_version : 1;
}

export function planHistoryQuantity(sources, nextQty) {
  const list = (sources || []).map((source) => ({ ...source }));
  if (nextQty <= 0) {
    return list.map((source) => ({
      item_id: source.item_id,
      expectedVersion: versionOf(source),
      action: 'cancel',
    }));
  }
  const current = list.reduce((sum, source) => sum + source.quantity, 0);
  const delta = nextQty - current;
  if (delta === 0 || !list.length) return [];
  if (delta > 0) {
    const target = list[0];
    return [{
      item_id: target.item_id,
      expectedVersion: versionOf(target),
      action: 'change_quantity',
      quantity: target.quantity + delta,
    }];
  }
  const calls = [];
  let drop = -delta;
  for (const source of [...list].reverse()) {
    if (drop <= 0) break;
    if (source.quantity <= drop) {
      calls.push({
        item_id: source.item_id,
        expectedVersion: versionOf(source),
        action: 'cancel',
      });
      drop -= source.quantity;
    } else {
      calls.push({
        item_id: source.item_id,
        expectedVersion: versionOf(source),
        action: 'change_quantity',
        quantity: source.quantity - drop,
      });
      drop = 0;
    }
  }
  return calls;
}
