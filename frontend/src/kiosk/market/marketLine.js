// 장바구니·신청내역이 같이 쓰는 수량·쪽 계산. 화면은 이 결과만 그린다.

export const CART_PAGE_SIZE = 4;
// ── 신청내역(D-06) 접기·펼치기 (11/06) ──
// 왜: 화면에서 높이를 재지 않고 숫자로 정한다 → 쪽 넘김이 카드를 덮는 일이 없다(11/06 겹침 버그)
export const HISTORY_AREA_H = 856; // 방문 칸 596 ~ 1452 (Figma S-24)
export const HISTORY_ROW_H = 96; // 접힌 방문 한 줄(날짜 · 물건 수 · 금액 · ▼ 펼치기)
export const HISTORY_GAP = 12;
// 왜: 한 쪽에 방문 3개까지. 4개면 방문 쪽 넘김까지 있을 때 펼친 방문 물건이 한 쪽에 1개만 보였다(11/06 촬영) → 3개면 2개 이상
export const HISTORY_VISITS_PER_PAGE = 3;
export const HISTORY_PAGER_H = 56;
export const HISTORY_LINE_H = 120; // 펼친 칸 물건 한 줄(MarketLineCard)
export const HISTORY_INFO_H = 36; // 「○일 ○시까지 고칠 수 있어요」
export const HISTORY_SUM_H = 40; // 「물건 ○가지 · 총 ○개 · 총 예상금액」
export const HISTORY_ITEMS_MAX = 4;

/** 펼친 방문 칸 높이. k = 한 쪽 물건 수, paged = 칸 안 쪽 넘김이 있나 */
export function historyOpenHeight(k, paged) {
  return HISTORY_ROW_H + HISTORY_GAP + HISTORY_INFO_H + HISTORY_GAP
    + (k * HISTORY_LINE_H + Math.max(0, k - 1) * HISTORY_GAP)
    + (paged ? HISTORY_GAP + HISTORY_PAGER_H : 0)
    + HISTORY_GAP + HISTORY_SUM_H;
}

/**
 * 펼친 방문의 한 쪽 물건 수. 같은 쪽의 다른(접힌) 방문 줄과 바깥 쪽 넘김까지 다 들어가는 가장 큰 수(1~4).
 * @param {{ items: number, others: number, outerPaged: boolean }} args
 */
export function historyItemsPerPage({ items, others, outerPaged }) {
  const room = HISTORY_AREA_H - (outerPaged ? HISTORY_PAGER_H + HISTORY_GAP : 0) - others * (HISTORY_ROW_H + HISTORY_GAP);
  const most = Math.max(1, Math.min(HISTORY_ITEMS_MAX, items));
  for (let k = most; k > 1; k -= 1) {
    if (historyOpenHeight(k, items > k) <= room) return k;
  }
  return 1;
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
