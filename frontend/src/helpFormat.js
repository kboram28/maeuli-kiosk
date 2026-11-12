import { normalizeTime, rangeText, toMinutes } from './recruitTime';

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

function slotCode(value) {
  if (!value) return '';
  return typeof value === 'string' ? value : (value.code || '');
}

/**
 * 화면 시간대 글자. 서버 label(저녁·종일)은 쓰지 않는다.
 * 저녁(EVENING)은 오후로 보여 준다. 모르는 값은 빈 글자. (11/12 · BE cd915cc)
 */
export function slotLabel(code) {
  const value = slotCode(code);
  if (value === 'MORNING') return '오전';
  if (value === 'AFTERNOON' || value === 'EVENING') return '오후';
  if (value === 'ALL_DAY') return '하루';
  return '';
}

/**
 * 화면에 보이는 시간. 시작·끝이 둘 다 있으면 실제 시간, 아니면 시간대 글자만.
 * 시간대에 기본 범위를 붙이지 않는다. (11/12 · BE cd915cc·46c238b)
 */
export function helpTimeText(item) {
  if (!item || typeof item !== 'object') return '';
  const start = normalizeTime(item.start_time ?? item.startTime);
  const end = normalizeTime(item.end_time ?? item.endTime);
  if (start && end) return rangeText(start, end);
  return slotLabel(item.time_slot ?? item.timeSlot);
}

/** 하루는 오전·오후와 겹친다. 하루와 저녁은 겹치지 않는다. 저녁끼리는 겹친다. (11/12 서버와 같음) */
export function slotsOverlap(a, b) {
  const left = slotCode(a);
  const right = slotCode(b);
  if (!left || !right) return false;
  if ((left === 'ALL_DAY' && right === 'EVENING') || (left === 'EVENING' && right === 'ALL_DAY')) return false;
  return left === 'ALL_DAY' || right === 'ALL_DAY' || left === right;
}

function clockSpan(start, end) {
  const begin = toMinutes(start);
  let finish = toMinutes(end);
  if (finish <= begin) finish += 24 * 60; // 자정을 넘기면 끝을 다음날로
  return [begin, finish];
}

/**
 * 같은 날 두 모집의 시간이 겹치는가. 둘 다 시작·끝이 있으면 실제 시간, 하나라도 없으면 시간대.
 * 끝과 시작이 같으면 겹치지 않는다. (11/12 · 서버 help_rules.pumasi_times_overlap)
 */
export function helpTimesOverlap(a, b) {
  const aStart = normalizeTime(a?.start_time ?? a?.startTime);
  const aEnd = normalizeTime(a?.end_time ?? a?.endTime);
  const bStart = normalizeTime(b?.start_time ?? b?.startTime);
  const bEnd = normalizeTime(b?.end_time ?? b?.endTime);
  if (aStart && aEnd && bStart && bEnd) {
    const [as, ae] = clockSpan(aStart, aEnd);
    const [bs, be] = clockSpan(bStart, bEnd);
    return as < be && bs < ae;
  }
  return slotsOverlap(a?.time_slot ?? a?.timeSlot, b?.time_slot ?? b?.timeSlot);
}

/**
 * 내가 이미 모집 중인 일 가운데 같은 날·겹치는 시간인 것. 취소·완료는 빼 둔다.
 * startTime·endTime 이 없으면 예전처럼 timeSlot 만으로 비교한다.
 */
export function findRecruitOverlap(items, { workDate, timeSlot, startTime, endTime } = {}) {
  const day = String(workDate || '').slice(0, 10);
  const probe = { start_time: startTime, end_time: endTime, time_slot: timeSlot };
  return (items || []).find((item) => {
    const status = item?.status?.code;
    if (status === 'CANCELLED' || status === 'COMPLETED') return false;
    return String(item?.work_date || '').slice(0, 10) === day && helpTimesOverlap(item, probe);
  }) || null;
}

/** 같은 날 정렬용 분. 시작 시간이 없으면 시간대 대표 시각. 화면 글자에는 쓰지 않는다. (11/12) */
const SORT_START = { MORNING: 7 * 60, ALL_DAY: 7 * 60, AFTERNOON: 13 * 60, EVENING: 18 * 60 };
export function helpSortMinutes(item) {
  const start = normalizeTime(item?.start_time ?? item?.startTime);
  if (start) return toMinutes(start);
  return SORT_START[slotCode(item?.time_slot ?? item?.timeSlot)] ?? 24 * 60;
}

/**
 * 모집 초안. 시간대만 있는 옛 초안은 시간을 비워 시간 단계에서 다시 정하게 한다.
 * HelpRecruitScreen readDraft 가 쓴다. (11/12 · 시간대로 7~12시를 채우지 않음)
 */
export function applySavedRecruitDraft(defaults, saved = {}) {
  const draft = { ...defaults, ...saved };
  if (saved.timeSlot && !(saved.startTime && saved.endTime)) {
    draft.startTime = '';
    draft.endTime = '';
  }
  return draft;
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
