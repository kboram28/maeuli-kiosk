// 장바구니·신청내역이 같이 쓰는 수량·쪽 계산. 화면은 이 결과만 그린다.

export const CART_PAGE_SIZE = 4;
// 왜: 신청내역 방문 카드 한 장에 들어가는 물건 줄. 칸 716 높이에 맞춘 수.
export const HISTORY_CARD_LINES = 7;
// 왜: 방문 목록 칸 716에 높이로 묶을 때 한 쪽 최대 장수. 칸보다 큰 방문은 혼자 한 쪽.
export const HISTORY_PAGE_SIZE = 5;
export const HISTORY_LIST_GAP = 20;
// 왜: 신청내역 방문 목록 칸(856)에서 여러 쪽일 때만 비워 두는 쪽 넘김 자리 = 쪽 넘김 56 + 간격 20 (Figma S-24 · 11/06)
export const HISTORY_PAGER_RESERVE = 76;
// 왜: 상세 칸 940. 안내 40 + 카드 120×4 + 간격 36 + 쪽 넘김 56 + 합계 40 + 가격 안내 40 + 목록으로 72.
export const RECORD_DETAIL_PAGE_SIZE = 4;

// D-01 수량 버튼과 같다. 20을 넘기지 않는다.
export const QTY_MAX = 20;

export function pageWindow(items, page, size) {
  const count = Math.max(1, Math.ceil(items.length / size));
  const safe = Math.min(Math.max(0, page), count - 1);
  const start = safe * size;
  return { page: safe, count, items: items.slice(start, start + size) };
}

export function lineAmount(unitPrice, quantity) {
  if (unitPrice == null || Number.isNaN(Number(unitPrice))) return null;
  return Number(unitPrice) * Number(quantity);
}

// 1에서 줄이면 0으로 만들지 않고 빼기 확인으로 보낸다.
export function stepDown(quantity) {
  if (Number(quantity) <= 1) return { remove: true, next: Number(quantity) || 0 };
  return { remove: false, next: Number(quantity) - 1 };
}

export function stepUp(quantity, max = QTY_MAX) {
  return Math.min(max, Number(quantity) + 1);
}

export function canEditLine({ editable, locked, cancelled, extra }) {
  // 지난 방문·취소 줄·별도 물품은 개수만 보여 준다.
  return Boolean(editable) && !locked && !cancelled && !extra;
}
