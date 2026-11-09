// 품앗이 모집 시간 — 시작·끝 시간(HH:MM)만 쓴다 (11/09 회의: 오전·오후·하루 버튼 삭제)
// 왜: 애매한 시간·밤 작업이 있어 세 칸 버튼으로는 정할 수 없다.
// 서버는 아직 time_slot(MORNING·AFTERNOON·ALL_DAY)만 받으므로, 시작·끝 시간으로 time_slot 을 계산해 함께 보낸다.
// 서버에 start_time·end_time 칸이 생기면 그 값이 그대로 저장된다 (요청서 261109_FE→BE·AI).

// 옛 시간대 → 기본 시간 범위 (AI 가 time_slot 만 보낼 때 시간 상자를 채우는 데 쓴다)
export const SLOT_RANGE = {
  MORNING: ['07:00', '12:00'],
  AFTERNOON: ['13:00', '17:00'],
  ALL_DAY: ['07:00', '17:00'],
};

export const MINUTE_STEP = 10; // ▲▼ 한 번에 10분

// 'H:MM' · 'HH:MM' · 'HH:MM:SS' → 'HH:MM'. 알 수 없으면 null
export function normalizeTime(value) {
  const match = /^(\d{1,2}):(\d{2})/.exec(String(value ?? '').trim());
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return null;
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

export function toMinutes(time) {
  const text = normalizeTime(time);
  if (!text) return null;
  const [hour, minute] = text.split(':').map(Number);
  return hour * 60 + minute;
}

export function fromMinutes(total) {
  const day = 24 * 60;
  const value = ((total % day) + day) % day; // 0시 아래·24시 위는 돌아간다
  return `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`;
}

// 시는 한 시간, 분은 10분씩. 분은 시를 넘기지 않고 그 시 안에서 돈다
export function stepHour(time, delta) {
  const total = toMinutes(time) ?? 0;
  return fromMinutes(total + delta * 60);
}
export function stepMinute(time, delta) {
  const [hour, minute] = (normalizeTime(time) || '00:00').split(':').map(Number);
  const next = (((minute + delta * MINUTE_STEP) % 60) + 60) % 60;
  return `${String(hour).padStart(2, '0')}:${String(next).padStart(2, '0')}`;
}

// 자정을 넘기는 일: 끝 시간이 시작 시간보다 이르면 「다음 날」 끝난다 (11/09 결정안 (가) · Figma 03b)
export function crossesMidnight(start, end) {
  const a = toMinutes(start);
  const b = toMinutes(end);
  return a != null && b != null && b < a;
}

// 다음 날로 넘기는 것은 저녁 6시 이후에 시작하는 밤 일만 — 아침 7시~6시 같은 잘못 맞춘 시간을 막는다
export const NIGHT_START = 18 * 60;

// 시작·끝이 같으면 안 되고, 다음 날로 넘기면 시작이 저녁 6시 이후여야 한다
export function isValidRange(start, end) {
  const a = toMinutes(start);
  const b = toMinutes(end);
  if (a == null || b == null || a === b) return false;
  return b > a || a >= NIGHT_START;
}

// 서버 time_slot 계산 — 끝이 낮 12시 이하면 오전, 시작이 12시 이후면 오후, 그 밖은 하루 (예전 「시간 정하기」 창과 같은 규칙)
export function slotForRange(start, end) {
  const a = toMinutes(start);
  const b = toMinutes(end);
  if (a == null || b == null) return null;
  // 서버에 「저녁」 값이 생기기 전까지 밤 일은 오후로 보낸다 (요청 v3)
  if (crossesMidnight(start, end)) return a >= 12 * 60 ? 'AFTERNOON' : 'ALL_DAY';
  if (b <= 12 * 60) return 'MORNING';
  if (a >= 12 * 60) return 'AFTERNOON';
  return 'ALL_DAY';
}

// 오전·오후 (11/09 결정 — 시간대를 오전 AM · 오후 PM 두 가지로, 「시작 시간」 글자 옆에 · Figma 03 · 03b)
// 12시를 넘으면 저절로 바뀐다: 오전 11시 ▲ → 오후 12시(정오) · 오후 11시 ▲ → 오전 12시(자정)
export function periodOf(time) {
  const text = normalizeTime(time);
  if (!text) return '';
  return Number(text.slice(0, 2)) < 12 ? '오전' : '오후';
}

// 제목 옆 알약 글자: 「오전 AM」 · 「오후 PM」
export function periodLabel(time) {
  const period = periodOf(time);
  if (!period) return '';
  return period === '오전' ? '오전 AM' : '오후 PM';
}

// 오후(PM)면 진한 청록 알약, 오전(AM)이면 연노랑 알약
export function isPm(time) {
  return periodOf(time) === '오후';
}

// 12시간 숫자: 0시 → 12, 13시 → 1
export function hour12(time) {
  const text = normalizeTime(time);
  if (!text) return '';
  const hour = Number(text.slice(0, 2));
  return String(hour === 0 ? 12 : hour > 12 ? hour - 12 : hour);
}

// 읽는 글자(상자 아래 · 확인·완료 화면): 「오전 7시」 · 「오후 7시 30분」
// 단, 12시 두 경우만 평소 말로 — 정오 12:00 → 「낮 12시」, 자정 00:00 → 「밤 12시」 (11/09 결정: 「오후 12시」·「오전 12시」는 어르신이 헷갈림)
export function clockText(time) {
  const text = normalizeTime(time);
  if (!text) return '';
  const hour = Number(text.slice(0, 2));
  const minute = Number(text.slice(3, 5));
  const part = hour === 12 ? '낮' : hour === 0 ? '밤' : periodOf(text);
  return `${part} ${hour12(text)}시${minute ? ` ${minute}분` : ''}`;
}

// 「오전 7시 ~ 낮 12시」 · 자정을 넘기면 「오후 11시 ~ 다음 날 오전 4시」. 둘 중 하나라도 없으면 빈 글
export function rangeText(start, end) {
  if (!normalizeTime(start) || !normalizeTime(end)) return '';
  // 끝이 딱 자정(00:00)이면 그날 「밤 12시」로 끝나는 것이라 「다음 날」을 붙이지 않는다
  const nextDay = crossesMidnight(start, end) && normalizeTime(end) !== '00:00';
  return `${clockText(start)} ~ ${nextDay ? '다음 날 ' : ''}${clockText(end)}`;
}
