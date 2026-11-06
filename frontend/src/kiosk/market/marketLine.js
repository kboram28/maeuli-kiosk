// 장바구니·신청내역이 같이 쓰는 수량·쪽 계산. 화면은 이 결과만 그린다.

export const CART_PAGE_SIZE = 4;
// ── 신청내역(D-06) PM b안 (11/06) ──
// 왜: 칸 자리를 고정해 쪽 넘김이 생겨도 다른 칸이 움직이지 않는다(Figma S-24t1~t4 · S-24e1~e6)
export const HISTORY_VIEW_PER_PAGE = 3; // 보기 화면 한 쪽 물건 3줄(줄 100) — 4가지부터 「물건 1 / 2쪽」
export const HISTORY_EDIT_PER_PAGE = 3; // 주문 고치기 팝업 한 쪽 물건 3줄(줄 120)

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
