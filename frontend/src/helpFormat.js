export function isoPlus(days) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function weekdayFromIso(isoDate) {
  if (!isoDate) return '';
  const day = new Date(`${isoDate}T00:00:00+09:00`).getDay();
  return ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'][day];
}

export function toKoreanDate(isoDate) {
  if (!isoDate) return '';
  // 서버가 「2026-10-11T00:00:00Z」처럼 시각까지 주면 날짜 10자리만 쓴다 (W-02 「10월 NaN일」 방지)
  const [, m, d] = String(isoDate).slice(0, 10).split('-');
  if (!m || !d) return isoDate;
  return `${Number(m)}월 ${Number(d)}일`;
}

export function dateWithWeekday(isoDate) {
  return [toKoreanDate(isoDate), weekdayFromIso(isoDate)].filter(Boolean).join(' ');
}

export function monthTitle(isoDate = isoPlus(0)) {
  const [, m] = String(isoDate).split('-');
  return `${Number(m)}월 품앗이 일정`;
}

export function daysInMonth(isoDate = isoPlus(0)) {
  const [year, month] = String(isoDate).split('-').map(Number);
  return new Date(year, month, 0).getDate();
}

export function slotLabel(code) {
  if (code === 'AFTERNOON') return '오후';
  if (code === 'ALL_DAY') return '하루';
  return '오전';
}

function slotCode(value) {
  if (!value) return '';
  return typeof value === 'string' ? value : (value.code || '');
}

/** 하루는 오전·오후와 모두 겹친다. */
export function slotsOverlap(a, b) {
  const left = slotCode(a);
  const right = slotCode(b);
  if (!left || !right) return false;
  return left === 'ALL_DAY' || right === 'ALL_DAY' || left === right;
}

/** 내가 이미 모집 중인 일 가운데 같은 날·같은 시간인 것. 취소·완료는 빼 둔다. */
export function findRecruitOverlap(items, { workDate, timeSlot }) {
  const day = String(workDate || '').slice(0, 10);
  return (items || []).find((item) => {
    const status = item?.status?.code;
    if (status === 'CANCELLED' || status === 'COMPLETED') return false;
    return String(item?.work_date || '').slice(0, 10) === day && slotsOverlap(item?.time_slot, timeSlot);
  }) || null;
}

/** 목·금처럼 짧은 요일. 날짜로 계산하고 화면 문구에 요일을 적지 않는다. */
export function weekdayShort(isoDate) {
  if (!isoDate) return '';
  const day = new Date(`${String(isoDate).slice(0, 10)}T00:00:00+09:00`).getDay();
  return ['일', '월', '화', '수', '목', '금', '토'][day];
}

function shiftIso(iso, days) {
  const [year, month, day] = String(iso).slice(0, 10).split('-').map(Number);
  const moved = new Date(Date.UTC(year, month - 1, day + days));
  const mm = String(moved.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(moved.getUTCDate()).padStart(2, '0');
  return `${moved.getUTCFullYear()}-${mm}-${dd}`;
}

/** 서버 시각을 한국 날짜 「M월 D일」로. 없으면 null이라 화면은 그 줄을 숨긴다. */
export function toKstMonthDay(iso) {
  if (!iso) return null;
  const when = new Date(iso);
  if (Number.isNaN(when.getTime())) return null;
  const parts = new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul',
    month: 'numeric',
    day: 'numeric',
  }).formatToParts(when);
  const month = parts.find((part) => part.type === 'month')?.value;
  const day = parts.find((part) => part.type === 'day')?.value;
  if (!month || !day) return null;
  return `${month}월 ${day}일`;
}

/**
 * 취소 마감. apply_deadline_at이 있으면 그 시각, 없으면 작업일 전날 18:00(한국).
 * 18:00 정각부터는 마감이다.
 */
export function helpCancelDeadline(item) {
  const fromServer = item && typeof item === 'object' ? item.apply_deadline_at : null;
  if (fromServer) {
    const at = Date.parse(fromServer);
    if (!Number.isNaN(at)) return { at };
  }
  const workDate = typeof item === 'string' ? item : item?.work_date;
  if (!workDate) return null;
  const date = shiftIso(workDate, -1);
  return { date, at: Date.parse(`${date}T18:00:00+09:00`) };
}

/** 지원 완료이고 마감 시각 전일 때만 신청 취소를 연다. */
export function canCancelHelp(item, now = new Date()) {
  if (item?.status?.code !== 'APPLIED') return false;
  const deadline = helpCancelDeadline(item);
  if (!deadline || Number.isNaN(deadline.at)) return false;
  return now.getTime() < deadline.at;
}

/** 내가 올린 모집. 취소·완료가 아니고 마감 전일 때만 모집 취소를 연다. */
export function canCancelRecruit(item, now = new Date()) {
  const code = item?.status?.code;
  if (!code || code === 'CANCELLED' || code === 'COMPLETED') return false;
  if (isPastWorkDate(item?.work_date, now)) return false;
  const deadline = helpCancelDeadline(item);
  if (!deadline || Number.isNaN(deadline.at)) return false;
  return now.getTime() < deadline.at;
}

function kstToday(now) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/** 모집 날짜는 내일 이후만 된다. */
export function isFutureWorkDate(iso, now = new Date()) {
  const day = String(iso || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  return day > kstToday(now);
}

/** 작업일이 한국 날짜로 오늘보다 앞이면 지났다. */
export function isPastWorkDate(iso, now = new Date()) {
  const day = String(iso || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  return day < kstToday(now);
}

/**
 * 고치기 버튼. 완료된 모집만.
 * correctable_until이 없으면(9/29 전) 버튼은 열고 날짜 줄만 숨긴다.
 * 값이 있으면 그 시각 전까지만 연다. 7일은 화면에서 더하지 않는다.
 */
export function canCorrectHelpResult(item, now = new Date()) {
  if (item?.status?.code !== 'COMPLETED') return false;
  if (!item.correctable_until) return true;
  const until = new Date(item.correctable_until);
  if (Number.isNaN(until.getTime())) return true;
  return now < until;
}
