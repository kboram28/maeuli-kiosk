// 지원 답에서 상세 화면으로 열 품앗이를 뽑는다.

const APPLY_ACTIONS = ['PUMASI_APPLY_LIST', 'PUMASI_APPLY_SELECTED', 'pumasi_apply_confirm'];
const ITEM_LINE = /^(\d+)\.\s*(.+?)\s*\/\s*(\d{4}-\d{2}-\d{2})\b/;

function linesOf(response) {
  return String(response || '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
}

// "1. 마을회관 대청소 / 2026-10-11 / ..." 가 하나뿐이면 그 품앗이다.
function fromList(response) {
  const items = linesOf(response).map((line) => {
    const found = line.match(ITEM_LINE);
    if (!found) return null;
    return { task: found[2].trim(), workDate: found[3] };
  }).filter(Boolean);
  if (items.length !== 1) return null;
  return items[0];
}

// "'마을회관 대청소' 품앗이에 지원하시겠어요?" 와 날짜 줄.
function fromConfirm(response) {
  const text = String(response || '');
  const task = text.match(/'([^']+)'\s*품앗이에 지원하시겠어요/);
  if (!task) return null;
  const date = text.match(/날짜:\s*(\d{4}-\d{2}-\d{2})/);
  return { task: task[1].trim(), workDate: date?.[1] || '' };
}

// 같은 품앗이에 다시 지원한 답. 같은 시간대의 다른 품앗이와 겹친 답은 빼고 본다.
export function helpAlreadyFromChat(res) {
  const action = res?.action || '';
  if (action === 'PUMASI_APPLY_DUPLICATE') return true;
  if (action !== 'PUMASI_APPLY_FAILED') return false;
  const text = String(res?.response || '');
  return /이미/.test(text) && /(지원|신청)/.test(text) && !/같은 시간/.test(text);
}

export function helpApplyFromChat(res) {
  const action = res?.action || '';
  if (!APPLY_ACTIONS.includes(action)) return null;
  const id = res?.help_request_id || res?.helpRequestId || '';
  if (id && action !== 'PUMASI_APPLY_LIST') return { id, task: '', workDate: '' };
  return fromConfirm(res?.response) || fromList(res?.response);
}
