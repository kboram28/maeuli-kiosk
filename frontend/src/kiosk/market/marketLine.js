// 장바구니·신청내역이 같이 쓰는 수량·쪽 계산. 화면은 이 결과만 그린다.

export const CART_PAGE_SIZE = 4;
// 왜: 방문 목록 칸 716에 높이로 묶을 때 한 쪽 최대 장수. 칸보다 큰 방문은 혼자 한 쪽.
export const HISTORY_PAGE_SIZE = 5;
export const HISTORY_LIST_HEIGHT = 716;
export const HISTORY_LIST_GAP = 20;
// 왜: 상세 칸 940. 안내 40 + 카드 120×4 + 간격 36 + 쪽 넘김 140 + 합계 40 + 가격 안내 40 + 목록으로 72 = 848. 5장이면 980이라 칸을 넘는다.
export const RECORD_DETAIL_PAGE_SIZE = 4;

// 왜: 목록은 고르는 곳. 카드 고정 칸(패딩·날짜·안내·줄·합계)을 빼고 남는 높이에 물건 줄만 넣는다.
const VISIT_CARD_FIXED = 202;
const VISIT_LINE_FIRST = 72;
const VISIT_LINE_NEXT = 74;
const VISIT_MORE_LINE = 40;

export function clipVisitRows(rows, boxHeight = HISTORY_LIST_HEIGHT) {
  const list = Array.isArray(rows) ? rows : [];
  if (!list.length) return { shown: [], more: 0 };
  const full = list.reduce((sum, _, index) => sum + (index === 0 ? VISIT_LINE_FIRST : VISIT_LINE_NEXT), 0);
  if (VISIT_CARD_FIXED + full <= boxHeight) return { shown: list, more: 0 };
  // 왜: 넘치면 「외 n」 한 줄을 남기고, 칸에 들어가는 물건까지만 보인다
  const room = boxHeight - VISIT_CARD_FIXED - VISIT_MORE_LINE;
  if (room < VISIT_LINE_FIRST) return { shown: [], more: list.length };
  let used = VISIT_LINE_FIRST;
  let count = 1;
  while (count < list.length && used + VISIT_LINE_NEXT <= room) {
    used += VISIT_LINE_NEXT;
    count += 1;
  }
  return { shown: list.slice(0, count), more: list.length - count };
}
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
