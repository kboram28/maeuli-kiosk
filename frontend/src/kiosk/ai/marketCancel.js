// 취소 확인 문장·응답에서 팝업에 넣을 방문일, 품목, 예상금액·ID를 뽑는다.
import { toKoreanDate, weekdayShort } from '../../helpFormat';

const ASK = '이 주문을 정말 취소할까요?';

function koreanDate(isoDate) {
  const [, month, day] = String(isoDate || '').split('-');
  if (!month || !day) return '';
  return `${Number(month)}월 ${Number(day)}일`;
}

function amountLabel(amount) {
  if (amount == null || amount === '' || Number.isNaN(Number(amount))) return '';
  return `총 예상금액 ${Number(amount).toLocaleString('ko-KR')}원`;
}

// 왜: 빈 값·중복 ID를 빼야 확인 팝업이 같은 줄을 두 번 지우지 않는다
export function normalizeCancelItemIds(raw) {
  const list = Array.isArray(raw) ? raw : [];
  const out = [];
  const seen = new Set();
  for (const value of list) {
    if (value == null) continue;
    const id = String(value).trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

// "10월 15일 방문 - 계란 1판" 과 "(약 8,500원)" 에서 세 줄을 만든다.
// 왜: 문장만 있으면 item_id가 없다. 표시용으로만 쓰고 실제 취소 확인에는 쓰지 않는다
export function marketCancelFromResponse(response) {
  const text = String(response || '');
  if (!text.includes(ASK)) return null;
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const head = lines.find((line) => line.includes('방문') && line.includes(' - ')) || '';
  const money = lines.find((line) => line !== head && /[\d,]+\s*원/.test(line)) || '';
  const visit = (head.match(/^(.*?방문)/) || [])[1]?.trim() || '';
  const item = head.includes(' - ') ? head.split(' - ').slice(1).join(' - ').trim() : '';
  const won = (money.match(/([\d,]+)\s*원/) || [])[1] || '';
  if (!visit && !item && !won) return null;
  return {
    visit,
    item,
    amountLabel: won ? `총 예상금액 ${won}원` : '',
    itemIds: [],
    visitId: '',
    visitDate: '',
    productName: '',
    expectedAmount: null,
    source: 'sentence',
  };
}

// 응답에 market_cancel 이 있으면 그 값을 쓰고, 없으면 읽어 준 문장에서 뽑는다.
export function marketCancelFromChat(res) {
  const raw = res?.market_cancel || res?.marketCancel;
  if (raw && typeof raw === 'object') {
    const visitDate = String(raw.visit_date ?? raw.visitDate ?? '').slice(0, 10);
    const visitId = String(raw.visit_id ?? raw.visitId ?? '').trim();
    const itemIds = normalizeCancelItemIds(raw.item_ids ?? raw.itemIds);
    // 왜: product_name이 있으면 그걸 쓰고, 없을 때만 item 표시문을 상품명 후보로 둔다
    const productName = String(raw.product_name ?? raw.productName ?? '').trim();
    const item = String(raw.item || productName || '').trim();
    const visit = raw.visit || (visitDate ? `${koreanDate(visitDate)} 방문` : '');
    const expectedAmount = raw.expected_amount ?? raw.expectedAmount ?? null;
    const label = raw.amount_label || raw.amountLabel || amountLabel(expectedAmount);
    return {
      itemIds,
      visitId,
      visitDate,
      productName,
      visit,
      item,
      amountLabel: label,
      expectedAmount,
      source: 'structured',
    };
  }
  return marketCancelFromResponse(res?.response);
}

function candidateAmountLabel(amount) {
  if (amount == null || amount === '' || Number.isNaN(Number(amount))) return '';
  return `${Number(amount).toLocaleString('ko-KR')}원`;
}

// 왜: 「신라면 1묶음」처럼 이름과 수량·단위를 붙여야 같은 상품의 다른 방문일과 구분된다.
function candidateItemLabel(productName, quantity, unit) {
  const name = String(productName || '').trim();
  const qty = quantity == null || quantity === '' ? '' : String(quantity).trim();
  const unitText = unit == null || unit === '' ? '' : String(unit).trim();
  return [name, `${qty}${unitText}`].filter(Boolean).join(' ');
}

// 왜: 같은 물건이 여러 방문일에 있으면 짧은 요일로 구분한다. 날짜 글자는 helpFormat과 같다.
function candidateVisitLabel(isoDate) {
  const day = String(isoDate || '').slice(0, 10);
  const text = toKoreanDate(day);
  const week = weekdayShort(day);
  if (!text) return '';
  return week ? `${text} (${week}) 방문` : `${text} 방문`;
}

/**
 * market_cancel_selection 응답의 market_cancel_candidates → 화면용 후보 목록.
 * BE 모양: [{ no, item_ids, visit_id, visit_date, product_name, quantity, unit, expected_amount }]
 * no 는 AI가 말한 번호 그대로 쓴다. 없는 줄은 버리고 no 순으로 정렬한다.
 * 후보가 없거나 배열이 아니면 [] — 화면은 팝업을 열지 않는다.
 */
export function marketCancelCandidatesFromChat(res) {
  const raw = res?.market_cancel_candidates ?? res?.marketCancelCandidates;
  if (!Array.isArray(raw)) return [];
  const rows = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    if (item.no == null || item.no === '') continue;
    const visitDate = String(item.visit_date ?? item.visitDate ?? '').slice(0, 10);
    const productName = String(item.product_name ?? item.productName ?? '').trim();
    const quantity = item.quantity ?? null;
    const unit = item.unit ?? '';
    const expectedAmount = item.expected_amount ?? item.expectedAmount ?? null;
    rows.push({
      no: item.no,
      itemIds: normalizeCancelItemIds(item.item_ids ?? item.itemIds),
      visitId: String(item.visit_id ?? item.visitId ?? '').trim(),
      visitDate,
      productName,
      quantity,
      unit,
      expectedAmount,
      visitLabel: candidateVisitLabel(visitDate),
      itemLabel: candidateItemLabel(productName, quantity, unit),
      amountLabel: candidateAmountLabel(expectedAmount),
    });
  }
  // 왜: 다시 번호를 매기면 주민이 말한 번호와 화면 번호가 어긋난다.
  rows.sort((a, b) => Number(a.no) - Number(b.no));
  return rows;
}
