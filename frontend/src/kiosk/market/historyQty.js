import { patchMarketRequestItem } from '../../api/kiosk';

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

// 화면 수량만 먼저 바꾼다. 같은 방문의 다른 품목은 그대로 둔다.
export function applyHistoryQuantity(groups, row, nextQty) {
  const calls = planHistoryQuantity(row?.sources || [], nextQty);
  const byId = new Map(calls.map((call) => [call.item_id, call]));
  if (!byId.size) return groups;
  return (groups || []).map((group) => ({
    ...group,
    items: (group.items || []).map((item) => {
      const call = byId.get(item.item_id);
      if (!call) return item;
      if (call.action === 'cancel') {
        return { ...item, quantity: 0, status: { ...(item.status || {}), code: 'CANCELLED', label: '취소' } };
      }
      return { ...item, quantity: call.quantity };
    }),
  }));
}

// 일정에 실린 마감 시각이 지났으면 수량 변경·삭제를 막는다.
export function deadlineClosed(item, visitList, now = Date.now()) {
  const known = (visitList || []).find((visit) => visit.visit_id && visit.visit_id === item?.visit_id);
  if (!known?.order_deadline_at) return false;
  const when = new Date(known.order_deadline_at);
  return !Number.isNaN(when.getTime()) && now >= when.getTime();
}

// 왜: 마감 시각만 보면, 방문이 닫혔거나 품목이 요청 접수가 아닐 때도 고칠 수 있는 것처럼 보인다.
export function isHistoryVisitLocked(visit, visitList, today, now = Date.now()) {
  const day = String(visit?.visit_date || '').slice(0, 10);
  if (day && today && day < today) return true;
  if (deadlineClosed(visit, visitList, now)) return true;
  const known = (visitList || []).find((item) => item.visit_id && item.visit_id === visit?.visit_id) || visit;
  const raw = known?.visit_status;
  if (raw == null || raw === '') return false;
  const code = String(typeof raw === 'string' ? raw : raw.code || '').toUpperCase();
  if (!code) return false;
  return code !== 'OPEN';
}

function statusCodeOf(source, items) {
  const found = (items || []).find((item) => item?.item_id && item.item_id === source?.item_id);
  return String(found?.status?.code || source?.status?.code || '').toUpperCase();
}

// 왜: 서버(develop_v2 5befa16, 11/02)는 마감 전이면 요청 접수·마트 전달·준비 완료(REQUESTED·SENT·READY)도
//     수량 변경·빼기를 받는다. 진짜 끝난 상태만 거절하므로 화면도 같은 상태만 잠근다.
//     (예전에는 요청 접수가 아니면 모두 잠가, 서버가 받는 준비 완료 물건도 못 고쳤다.)
export const HISTORY_DONE_CODES = new Set(['CANCELLED', 'OUT_OF_STOCK', 'RECEIVED', 'NOT_RECEIVED']);

// 왜: 합친 줄은 서버 줄이 하나라도 끝난 상태면 그 줄 전체를 고치지 않는다(나눠 보낼 때 일부만 거절되는 것을 막음).
export function isHistoryLineLocked(row, visitLocked, items = []) {
  if (visitLocked || row?.soldOut) return true;
  const sources = row?.sources?.length ? row.sources : [];
  const codes = (sources.length ? sources : [row]).map((source) => statusCodeOf(source, items)).filter(Boolean);
  if (!codes.length) return false;
  return codes.some((code) => HISTORY_DONE_CODES.has(code));
}

export async function syncHistoryQuantity(row, nextQty) {
  const calls = planHistoryQuantity(row?.sources || [], nextQty);
  for (const call of calls) {
    await patchMarketRequestItem(call.item_id, {
      expectedVersion: call.expectedVersion,
      action: call.action,
      ...(call.action === 'change_quantity' ? { quantity: call.quantity } : {}),
    });
  }
}

// ---- 11/06 주문 고치기 가드레일 ----
// 키오스크는 말이 먼저라 고치기 팝업이 떠 있어도 말로 주문이 바뀔 수 있다.
// 줄의 서버 모양(item_id · 수량 · 버전)을 도장처럼 찍어 두고, 손으로 고칠 때 그 도장을 같이 적는다.
// 도장이 달라졌으면 「그사이 서버(말)가 바꿨다」는 뜻 → 그 줄의 손 고침은 버리고 새 서버 값을 보여 준다.
export function historySourceStamp(row) {
  return (row?.sources || [])
    .map((source) => `${source.item_id}:${Number(source.quantity) || 0}:${versionOf(source)}`)
    .sort()
    .join('|');
}

// 저장 직전 서버에서 다시 받은 신청(groups)과 비교 — 줄의 서버 줄이 없어지거나 수량·버전이 다르면 true.
export function historySourcesMoved(groups, row) {
  const items = new Map();
  (groups || []).forEach((group) => (group.items || []).forEach((item) => { if (item?.item_id) items.set(item.item_id, item); }));
  return (row?.sources || []).some((source) => {
    const now = items.get(source.item_id);
    if (!now) return true;
    if (String(now.status?.code || '').toUpperCase() === 'CANCELLED') return true;
    return (Number(now.quantity) || 0) !== (Number(source.quantity) || 0) || versionOf(now) !== versionOf(source);
  });
}
