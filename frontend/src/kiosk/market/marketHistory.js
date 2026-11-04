// 신청내역에서 화면에 보이는 이름과 단위가 같은 물건은 한 줄로 합친다.
// 서버 이름이 주문마다 달라도(봉지라면/신라면) 화면에서는 한 줄이어야 한다.

import {
  catalogTitle,
  historyProductName,
  historyUnitLabel,
  isPricedProduct,
} from '../../marketCart';

export function isCancelledHistoryItem(row) {
  const code = String(row?.status?.code || '').toUpperCase();
  const label = String(row?.status?.label || '');
  return code === 'CANCELLED' || label === '취소';
}

export function isSoldOutHistoryItem(row) {
  return String(row?.status?.code || '').toUpperCase() === 'OUT_OF_STOCK';
}

function isExtraHistoryItem(row) {
  return Boolean(row) && row.expected_unit_price == null && !row.product_id;
}

export { isExtraHistoryItem };

function unitOf(row) {
  // 별도 물품은 단위가 없어서, 화면에는 개로만 보여 준다.
  if (isExtraHistoryItem(row) || row?.item_id === 'local-extra') return '개';
  return historyUnitLabel(row);
}

export function historyMergeKey(row) {
  // 별도 물품은 상품 이름과 겹쳐도 카탈로그 줄과 섞지 않는다.
  if (isExtraHistoryItem(row) || row?.item_id === 'local-extra') {
    return `extra:${row?.requested_name || row?.product_name || row?.item_id || ''}`;
  }
  const name = historyProductName(row);
  const unit = historyUnitLabel(row);
  if (name || unit) return `${name}|${unit}`;
  return row?.requested_name || row?.item_id || '';
}

function sourceOf(row) {
  const quantity = Number(row.quantity) || 0;
  if (Array.isArray(row.sources) && row.sources.length) {
    return row.sources.map((source) => ({ ...source, quantity: Number(source.quantity) || 0 }));
  }
  if (row.item_id && row.item_id !== 'local-extra') {
    return [{ item_id: row.item_id, item_version: row.item_version, quantity }];
  }
  return [];
}

export function mergeHistoryRows(rows) {
  const merged = new Map();
  (rows || []).forEach((row) => {
    const key = historyMergeKey(row);
    const quantity = Number(row.quantity) || 0;
    const prev = merged.get(key);
    if (!prev) {
      merged.set(key, {
        ...row,
        key,
        quantity,
        unit: unitOf(row),
        sources: sourceOf(row),
      });
      return;
    }
    prev.quantity += quantity;
    // 같은 물건인데 한쪽만 가격이 있으면 그 가격을 줄에 남긴다.
    if (prev.expected_unit_price == null && row.expected_unit_price != null) {
      prev.expected_unit_price = row.expected_unit_price;
    }
    // 서버가 나중에 보낸 줄의 상태를 화면에 쓴다.
    prev.status = row.status;
    prev.sources.push(...sourceOf(row));
  });
  return [...merged.values()];
}

export function splitVisitRows(visitGroup) {
  const items = visitGroup?.items || [];
  const active = mergeHistoryRows(items.filter((row) => !isCancelledHistoryItem(row) && !isSoldOutHistoryItem(row)));
  // 왜: 같은 물건이라도 한 주문은 준비되고 다른 주문은 품절이면 줄이 하나면 안 된다.
  const soldOut = mergeHistoryRows(items.filter((row) => !isCancelledHistoryItem(row) && isSoldOutHistoryItem(row))).map((row) => ({
    ...row,
    key: `soldout:${row.key}`,
    soldOut: true,
  }));
  const cancelled = mergeHistoryRows(items.filter((row) => isCancelledHistoryItem(row))).map((row) => ({
    ...row,
    // 살아 있는 줄과 키가 겹치면 목록에서 한 칸으로 붙는다.
    key: `cancel:${row.key}`,
    cancelled: true,
  }));
  return { active, soldOut, cancelled };
}

// 방문 카드 한 장에 담을 줄. 줄이 없으면 빈 카드 한 장으로 남겨 모두 취소됨을 보여 준다.
export function splitVisitParts(rows, size) {
  const list = rows || [];
  if (!list.length || size < 1) return [{ rows: [], part: 1, parts: 1 }];
  const parts = Math.ceil(list.length / size);
  return Array.from({ length: parts }, (_, index) => ({
    rows: list.slice(index * size, (index + 1) * size),
    part: index + 1,
    parts,
  }));
}

export function visitSummary(visitGroup) {
  const { active, soldOut } = splitVisitRows(visitGroup);
  const count = active.reduce((sum, row) => sum + Number(row.quantity || 0), 0);
  const total = active.reduce((sum, row) => {
    if (row.expected_unit_price == null) return sum;
    return sum + Number(row.expected_unit_price) * Number(row.quantity || 0);
  }, 0);
  return { kinds: active.length, count, total, soldOutKinds: soldOut.length };
}

export function catalogProductForHistory(row, catalog) {
  // 봉지라면과 신라면은 화면 이름이 같으므로 같은 카탈로그 상품에 담는다.
  const name = historyProductName(row);
  const list = catalog || [];
  // 왜(11/04): 실서버 내 주문 품목에는 product_id 가 없어 이름으로만 찾는다.
  //     이름표 목록(PRODUCT_LABELS)에 없는 상품(대파 등)도 서버 이름으로 맞춘다. 전에는 이름표가 없으면 못 찾아 「이번에 없어요」로 빠졌다
  const byName = list.find((product) => historyProductName(product) === name);
  if (byName) return byName;
  if (row?.product_id) return list.find((product) => product.product_id === row.product_id) || null;
  return null;
}

// 왜(11/04 동윤 결정): 「지난번」은 이미 지난 방문(방문일 < 오늘) 중 가장 최근 1건이다.
//     아직 오지 않은 방문의 주문을 「지난번」으로 쓰면, 지금 신청 중인 주문을 또 담아 두 번 들어간다.
//     방문을 모두 취소해 산 물건이 없는 방문은 지난 주문으로 보지 않는다.
//     방문일이 없는 묶음은 지난 방문인지 알 수 없어서 뺀다.
export function lastPastVisit(groups, today) {
  const dayOf = (group) => String(group?.visit_date || '').slice(0, 10);
  const past = (groups || []).filter((group) => {
    const day = dayOf(group);
    if (!day || !today || day >= today) return false;
    const { active, soldOut } = splitVisitRows(group);
    return active.length + soldOut.length > 0;
  });
  // 방문일이 늦은 것이 앞에 오게 줄 세운다.
  past.sort((a, b) => dayOf(b).localeCompare(dayOf(a)));
  return past[0] || null;
}

/**
 * 지난 방문에서 다시 담을 물건과, 이번 목록에 없는 이름을 고른다.
 */
export function lastOrderLines(groups, catalog, today) {
  const group = lastPastVisit(groups, today);
  if (!group) return { visitDate: '', lines: [], missing: [] };
  // 왜: 노란 칸 글자와 실제로 담는 물건이 같은 함수에서 나와야 글자와 결과가 어긋나지 않는다(29번 2)
  const { active, soldOut } = splitVisitRows(group);
  const rows = [...active, ...soldOut].filter((row) => !isExtraHistoryItem(row));
  const lines = [];
  const missing = [];
  const byId = new Map();
  rows.forEach((row) => {
    const product = catalogProductForHistory(row, catalog);
    if (!product || !isPricedProduct(product) || !product.product_id) {
      const name = historyProductName(row);
      if (name && !missing.includes(name)) missing.push(name);
      return;
    }
    const add = Math.min(20, Math.max(1, Number(row.quantity) || 1));
    const found = byId.get(product.product_id);
    if (found) {
      found.quantity = Math.min(20, found.quantity + add);
      return;
    }
    const line = { product_id: product.product_id, quantity: add, name: catalogTitle(product) };
    byId.set(product.product_id, line);
    lines.push(line);
  });
  return { visitDate: String(group.visit_date || '').slice(0, 10), lines, missing };
}

export function lastOrderNames(visitGroup, catalog) {
  const { active, soldOut } = splitVisitRows(visitGroup);
  const names = [];
  // 품절도 주민이 고른 물건이라 지난번 안내에 넣는다. 취소한 물건은 넣지 않는다.
  for (const row of [...active, ...soldOut]) {
    const product = catalogProductForHistory(row, catalog);
    if (!product) continue;
    const name = catalogTitle(product);
    if (name && !names.includes(name)) names.push(name);
  }
  return names;
}

export function historyListPhrase(rows) {
  return (rows || []).map((row) => {
    const name = historyProductName(row) || '이름 미상';
    const unit = row.unit || historyUnitLabel(row);
    const label = unit ? `${name} ${unit}` : name;
    const qty = Number(row.quantity) || 0;
    return qty ? `${label} ${qty}` : label;
  }).join(' · ');
}
