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
  const [, m, d] = String(isoDate).split('-');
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

/** 지원 취소 마감은 작업일 전날 저녁 6시(한국 시간). */
export function helpCancelDeadline(workDate) {
  const date = shiftIso(workDate, -1);
  return { date, at: Date.parse(`${date}T18:00:00+09:00`) };
}

/** 지원 완료이고 마감 전일 때만 신청 취소를 연다. */
export function canCancelHelp(item, now = new Date()) {
  if (item?.status?.code !== 'APPLIED' || !item.work_date) return false;
  return now.getTime() < helpCancelDeadline(item.work_date).at;
}
