// 취소 확인 문장·응답에서 팝업에 넣을 방문일, 품목, 예상금액을 뽑는다.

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

// "10월 15일 방문 - 계란 1판" 과 "(약 8,500원)" 에서 세 줄을 만든다.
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
  };
}

// 응답에 market_cancel 이 있으면 그 값을 쓰고, 없으면 읽어 준 문장에서 뽑는다.
export function marketCancelFromChat(res) {
  const raw = res?.market_cancel || res?.marketCancel;
  if (raw && typeof raw === 'object') {
    const visit = raw.visit || (raw.visit_date || raw.visitDate ? `${koreanDate(raw.visit_date || raw.visitDate)} 방문` : '');
    const item = raw.item || '';
    const label = raw.amount_label || raw.amountLabel || amountLabel(raw.expected_amount ?? raw.expectedAmount);
    if (visit || item || label) return { visit, item, amountLabel: label };
  }
  return marketCancelFromResponse(res?.response);
}
