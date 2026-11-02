import { toKoreanDate, weekdayShort } from '../../helpFormat';
import { visitTitle } from '../face/myApplicationRows';
import { isHistoryLineLocked, isHistoryVisitLocked } from './historyQty';
import { pageWindow } from './marketLine';
import { splitVisitRows, visitSummary } from './marketHistory';

// 왜: 신청 내역 구매 팝업은 한 쪽에 4줄만 두고, 줄이 적어도 합계·닫기 자리를 움직이지 않는다.
export const MARKET_POPUP_PAGE_SIZE = 4;

function hourText(hour) {
  const n = hour % 12 === 0 ? 12 : hour % 12;
  if (hour < 12) return `오전 ${n}시`;
  if (hour < 18) return `오후 ${n}시`;
  return `저녁 ${n}시`;
}

/**
 * 내 주문(visits[])에서 신청 내역 줄이 가리키는 방문을 찾는다.
 * 왜: 같은 날 방문이 둘 이상이면 날짜만으로는 다른 방문이 열릴 수 있다. visit_id 가 있으면 그걸 먼저 본다.
 * @param visits 내 주문 목록(getMyMarketRequests().visits)
 * @param row    신청 내역 공동구매 줄. row.id = visit_id(없으면 날짜) · row.referenceDate = 방문일
 */
export function findDetailVisit(visits, row) {
  const list = visits || [];
  const id = row?.id;
  if (id) {
    const byId = list.find((item) => item?.visit_id && item.visit_id === id);
    if (byId) return byId;
  }
  const day = String(row?.referenceDate || '').slice(0, 10);
  if (!day) return null;
  return list.find((item) => String(item?.visit_date || '').slice(0, 10) === day) || null;
}

export function marketDeadlineParts(visit, visitList, visitLocked) {
  if (visitLocked) {
    return { locked: true, due: '', rest: '', text: '마감이 지나 마트에 전달했어요 · 이제 고칠 수 없어요' };
  }
  const known = (visitList || []).find((item) => item.visit_id && item.visit_id === visit?.visit_id) || visit;
  if (!known?.order_deadline_at) return { locked: false, due: '', rest: '', text: '' };
  const due = new Date(known.order_deadline_at);
  if (Number.isNaN(due.getTime())) return { locked: false, due: '', rest: '', text: '' };
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: 'numeric',
    hourCycle: 'h23',
  }).formatToParts(due);
  const num = (type) => parts.find((part) => part.type === type)?.value;
  const iso = `${num('year')}-${num('month')}-${num('day')}`;
  const dueText = `${toKoreanDate(iso)} (${weekdayShort(iso)}) ${hourText(Number(num('hour')))} 마감`;
  return { locked: false, due: dueText, rest: ' · 그때까지 고칠 수 있어요', text: `${dueText} · 그때까지 고칠 수 있어요` };
}

export function marketDetailModel(visit, visitList, today, page = 0, now = Date.now()) {
  const visitLocked = isHistoryVisitLocked(visit, visitList, today, now);
  const items = visit?.items || [];
  const { active, soldOut } = splitVisitRows(visit || { items: [] });
  const rows = [...active, ...soldOut].map((row) => ({
    ...row,
    lineLocked: isHistoryLineLocked(row, visitLocked, items),
  }));
  const view = pageWindow(rows, page, MARKET_POPUP_PAGE_SIZE);
  const slots = Array.from({ length: MARKET_POPUP_PAGE_SIZE }, (_, index) => view.items[index] || null);
  const summary = visitSummary(visit || { items: [] });
  const amount = typeof visit?.expected_total?.amount === 'number' ? visit.expected_total.amount : summary.total;
  const day = String(visit?.visit_date || '').slice(0, 10);
  return {
    visitLocked,
    title: visitTitle(day),
    deadline: marketDeadlineParts(visit, visitList, visitLocked),
    rows,
    slots,
    page: view.page,
    pageCount: rows.length ? view.count : 1,
    showPager: rows.length > MARKET_POPUP_PAGE_SIZE,
    summary,
    amount,
    spoken: [
      visitTitle(day),
      marketDeadlineParts(visit, visitList, visitLocked).text,
      `물건 ${summary.kinds}가지, 총 예상 금액 ${Number(amount || 0).toLocaleString('ko-KR')}원`,
    ].filter(Boolean),
  };
}
