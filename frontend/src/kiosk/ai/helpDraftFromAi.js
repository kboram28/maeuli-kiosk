// 서버가 수집 중인 모집 값을 화면 초안 키로 바꾼다. 필드 이름이 바뀌어도 여기만 고친다.

const STATE_KEYS = ['pumasi_request_state', 'pumasiRequestState', 'help_draft', 'helpDraft'];

const SLOT_CODES = {
  MORNING: 'MORNING',
  AFTERNOON: 'AFTERNOON',
  ALL_DAY: 'ALL_DAY',
  오전: 'MORNING',
  오후: 'AFTERNOON',
  하루: 'ALL_DAY',
};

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

function asSlot(value) {
  if (value == null) return null;
  const text = String(value).trim();
  return SLOT_CODES[text] || SLOT_CODES[text.toUpperCase()] || null;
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
  const timeSlot = asSlot(firstValue(source, ['time_slot', 'timeSlot']));
  const place = firstValue(source, ['place', 'place_name', 'location']);
  const headcount = asCount(firstValue(source, ['headcount', 'needed_count', 'count']));
  const equipment = firstValue(source, ['equipment', 'supplies']);

  if (task) draft.task = String(task).trim();
  if (workDate) draft.workDate = workDate;
  if (timeSlot) draft.timeSlot = timeSlot;
  if (place) draft.place = String(place).trim();
  if (headcount != null) draft.headcount = headcount;
  if (equipment) draft.equipment = String(equipment).trim();

  return Object.keys(draft).length ? draft : null;
}
