// 신청내역 방문·품목과 AI 취소 대상을 item_id·visit_id로 맞춰 확인한다.

import { historyProductName, historyUnitLabel } from '../../marketCart';
import { normalizeCancelItemIds } from '../ai/marketCancel';

// 왜: 공백·대소문자만 다른 같은 이름을 다른 상품으로 보지 않게 한다
export function normalizeCancelProductName(name) {
  return String(name || '').replace(/\s+/g, ' ').trim().toLowerCase();
}

function rowName(row) {
  return historyProductName(row) || String(row?.product_name || row?.requested_name || '').trim();
}

function rowNameKey(row) {
  const raw = rowName(row);
  const mapped = normalizeCancelProductName(raw);
  const plain = normalizeCancelProductName(row?.product_name || row?.requested_name || '');
  return { mapped, plain };
}

function sameName(wantRaw, row) {
  const want = normalizeCancelProductName(wantRaw);
  if (!want) return true;
  const mappedWant = normalizeCancelProductName(historyProductName({ product_name: wantRaw }) || wantRaw);
  const { mapped, plain } = rowNameKey(row);
  return mapped === want || plain === want || mapped === mappedWant || plain === mappedWant;
}

function sameIdList(left, right) {
  const a = normalizeCancelItemIds(left);
  const b = normalizeCancelItemIds(right);
  if (a.length !== b.length) return false;
  const set = new Set(b);
  return a.every((id) => set.has(id));
}

function displayItemFromRows(rows, fallback) {
  const phrase = (rows || []).map((row) => {
    const name = rowName(row) || '이름 미상';
    const unit = historyUnitLabel(row);
    const label = unit ? `${name} ${unit}` : name;
    const qty = Number(row.quantity) || 0;
    return qty ? `${label} ${qty}` : label;
  }).join(' · ');
  return phrase || fallback || '';
}

/**
 * AI 취소 확인 detail 을 신청내역 목록과 맞춰 확정한다.
 * 임의로 첫 줄을 고르지 않는다.
 */
export function resolveMarketCancelTarget(detail, requestGroups) {
  const itemIds = normalizeCancelItemIds(detail?.itemIds ?? detail?.item_ids);
  const visitId = String(detail?.visitId ?? detail?.visit_id ?? '').trim();
  const visitDate = String(detail?.visitDate ?? detail?.visit_date ?? '').slice(0, 10);
  const productName = String(detail?.productName ?? detail?.product_name ?? '').trim();

  // 왜: ID가 없으면 문장·상품명만으로 취소 대상을 정하지 않는다
  if (!itemIds.length || !visitId) {
    return { ok: false, reason: 'MISSING_ID' };
  }

  const groups = Array.isArray(requestGroups) ? requestGroups : [];
  const visitsHolding = new Set();
  for (const group of groups) {
    const ids = new Set(
      (group.items || []).map((row) => String(row?.item_id || '').trim()).filter(Boolean),
    );
    if (itemIds.some((id) => ids.has(id))) {
      visitsHolding.add(String(group.visit_id || '').trim());
    }
  }
  const holding = [...visitsHolding].filter(Boolean);
  // 왜: 11월 2일·5일에 같은 상품이 있어도 item_id가 여러 방문에 걸치면 어느 쪽인지 모른다
  if (holding.length > 1) {
    return { ok: false, reason: 'MISMATCH' };
  }

  const group = groups.find((row) => String(row?.visit_id || '').trim() === visitId);
  if (!group) {
    return { ok: false, reason: 'NOT_FOUND' };
  }

  const byId = new Map(
    (group.items || [])
      .map((row) => [String(row?.item_id || '').trim(), row])
      .filter(([id]) => id),
  );
  const found = itemIds.map((id) => byId.get(id));
  if (found.some((row) => !row)) {
    return { ok: false, reason: 'NOT_FOUND' };
  }

  const groupDate = String(group.visit_date || '').slice(0, 10);
  // 왜: visit_id가 맞아도 날짜가 다르면 다른 신청을 건드리는 셈이다
  if (!visitDate || !groupDate || visitDate !== groupDate) {
    return { ok: false, reason: 'MISMATCH' };
  }

  if (productName && !found.every((row) => sameName(productName, row))) {
    return { ok: false, reason: 'MISMATCH' };
  }

  const marketRequestId = String(
    group.market_request_id
    || found.find((row) => row?.market_request_id)?.market_request_id
    || '',
  ).trim();

  const expectedAmount = detail?.expectedAmount ?? detail?.expected_amount
    ?? group.expected_total?.amount
    ?? null;
  const resolvedName = productName || rowName(found[0]) || '';

  return {
    ok: true,
    marketRequestId,
    visitId,
    visitDate: groupDate,
    itemIds,
    productName: resolvedName,
    displayItem: displayItemFromRows(found, detail?.item || resolvedName),
    expectedAmount,
  };
}

/** 확인 팝업에 고정해 둔 대상이 지금 목록과 같은지 본다. */
export function matchesCancelTarget(aiCancel, requestGroups) {
  if (!aiCancel?.itemIds?.length || !aiCancel?.visitId) return false;
  const again = resolveMarketCancelTarget(aiCancel, requestGroups);
  if (!again.ok) return false;
  return again.marketRequestId === String(aiCancel.marketRequestId || '')
    && again.visitId === String(aiCancel.visitId || '')
    && again.visitDate === String(aiCancel.visitDate || '').slice(0, 10)
    && sameIdList(again.itemIds, aiCancel.itemIds)
    && normalizeCancelProductName(again.productName) === normalizeCancelProductName(aiCancel.productName);
}

/**
 * [네, 취소할래요]를 보낼 수 있는지 본다.
 * 왜: 연타·음성·터치가 겹쳐도 확인 응답이 한 번만 나가게 잠금을 먼저 본다
 */
export function canSendCancelYes({ locked, busy, loading, aiCancel, requestGroups }) {
  if (locked || busy || loading) return { ok: false, reason: 'LOCKED' };
  if (!matchesCancelTarget(aiCancel, requestGroups)) return { ok: false, reason: 'MISMATCH' };
  return { ok: true };
}
