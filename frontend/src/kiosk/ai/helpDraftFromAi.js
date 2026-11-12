// 서버가 수집 중인 모집 값을 화면 초안 키로 바꾼다. 필드 이름이 바뀌어도 여기만 고친다.
import { normalizeTime, slotForRange } from '../../recruitTime';

const STATE_KEYS = ['pumasi_request_state', 'pumasiRequestState', 'help_draft', 'helpDraft'];

function firstValue(source, keys) {
  for (const key of keys) {
    const value = source?.[key];
    if (value == null) continue;
    if (typeof value === 'string' && value.trim() === '') continue;
    return value;
  }
  return null;
}

function localDay(date) {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function asDate(value) {
  if (value == null) return null;
  const text = String(value).trim();
  // 날짜만 오면 그대로 둔다. 시간이 붙으면 UTC 열 글자로 자르지 않고 이 기기 날짜로 맞춘다.
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  if (/^\d{4}-\d{2}-\d{2}T/.test(text)) {
    const parsed = new Date(text);
    return Number.isNaN(parsed.getTime()) ? null : localDay(parsed);
  }
  return null;
}

function asCount(value) {
  if (value == null || String(value).trim() === '') return null;
  const count = Number(String(value).replace(/명/g, '').trim());
  return Number.isFinite(count) ? count : null;
}

export function helpDraftFromAi(res) {
  const source = STATE_KEYS.map((key) => res?.[key]).find((value) => value && typeof value === 'object');
  if (!source) return null;

  const draft = {};
  const task = firstValue(source, ['task', 'work_title', 'title']);
  const workDate = asDate(firstValue(source, ['work_date', 'date']));
  const place = firstValue(source, ['place', 'place_name', 'location']);
  const headcount = asCount(firstValue(source, ['headcount', 'needed_count', 'count']));
  const equipment = firstValue(source, ['equipment', 'supplies']);

  if (task) draft.task = String(task).trim();
  if (workDate) draft.workDate = workDate;
  // 11/12: 시작·끝이 둘 다 있을 때만 시간을 넣는다. 시간대만 오면 7~12시처럼 시간을 지어내지 않는다 (AI 49bf98f)
  const startTime = normalizeTime(firstValue(source, ['start_time', 'startTime']));
  const endTime = normalizeTime(firstValue(source, ['end_time', 'endTime']));
  if (startTime && endTime) {
    draft.startTime = startTime;
    draft.endTime = endTime;
    draft.timeSlot = slotForRange(startTime, endTime);
  }
  if (place) draft.place = String(place).trim();
  if (headcount != null) draft.headcount = headcount;
  if (equipment) draft.equipment = String(equipment).trim();

  return Object.keys(draft).length ? draft : null;
}
