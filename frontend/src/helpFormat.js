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
