import { toKoreanDate } from './helpFormat';

/** 한국 날짜(YYYY-MM-DD)와 시. 요일은 여기서 적지 않고 날짜로만 계산한다. */
function kstParts(now) {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const parts = Object.fromEntries(fmt.formatToParts(now).map((part) => [part.type, part.value]));
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    hour: Number(parts.hour),
    minute: Number(parts.minute),
  };
}

/** 달력 날짜를 days만큼 이동. UTC 자정 기준으로 더해 시차 때문에 하루가 밀리지 않게 한다. */
function shiftIso(iso, days) {
  const [year, month, day] = iso.split('-').map(Number);
  const moved = new Date(Date.UTC(year, month - 1, day + days));
  const mm = String(moved.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(moved.getUTCDate()).padStart(2, '0');
  return `${moved.getUTCFullYear()}-${mm}-${dd}`;
}

function dayDiff(fromIso, toIso) {
  const from = Date.parse(`${fromIso}T00:00:00Z`);
  const to = Date.parse(`${toIso}T00:00:00Z`);
  return Math.round((to - from) / 86400000);
}

/**
 * 마감 시각(ms). 서버 order_deadline_at 을 쓰고, 없거나 못 읽으면 방문 2일 전 18:00(KST).
 * @param {{ order_deadline_at?: string } | null} nextVisit
 * @param {string} visitDate YYYY-MM-DD
 */
function deadlineOf(nextVisit, visitDate) {
  const parsed = Date.parse(nextVisit?.order_deadline_at); // 왜(11/10): 서버가 내려준 마감 시각을 그대로 쓴다
  if (Number.isFinite(parsed)) return parsed;
  return Date.parse(`${shiftIso(visitDate, -2)}T18:00:00+09:00`); // 왜(11/10): 값이 없거나 못 읽으면 방문 2일 전 18시(KST)로 대신 계산한다
}

/**
 * 공동구매 칸·대기 슬라이드가 같이 쓰는 문구.
 * 왜(11/10): 마감 시각은 서버 order_deadline_at 을 쓴다. 없거나 못 읽으면 방문 2일 전 18:00(한국 시간).
 * 마감 당일이면 "오늘 마감", 그 시각이 지나면 마감 줄은 빼고 방문일만 남긴다.
 * @param {{ visit_date?: string, order_deadline_at?: string } | null} nextVisit SES-06 next_visit
 * @param {Date} [now]
 * @returns {string[]}
 */
export function formatMarketSummary(nextVisit, now = new Date()) {
  const visitDate = nextVisit?.visit_date?.slice(0, 10);
  if (!visitDate) return [];

  const lines = [];
  const deadlineAt = deadlineOf(nextVisit, visitDate); // 왜(11/10): 방문 3일 전으로 직접 계산하지 않고 서버 값(없으면 2일 전)을 쓴다
  const deadlineDate = kstParts(new Date(deadlineAt)).date; // 왜(11/10): UTC(Z) 문자열 앞 10글자는 한국 날짜보다 하루 전이라, 한국 날짜로 뽑는다
  const today = kstParts(now).date;

  if (now.getTime() < deadlineAt) {
    lines.push(today === deadlineDate ? '오늘 마감' : `마감 ${dayDiff(today, deadlineDate)}일 전`);
  }
  lines.push(`${toKoreanDate(visitDate)} 방문`);
  return lines;
}

/** 마감일까지 남은 날. 지났으면 빈 문자열, 당일이면 "오늘 마감". */
export function formatDeadlineCountdown(deadlineIso, now = new Date()) {
  const day = String(deadlineIso || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return '';
  const today = kstParts(now).date;
  if (today > day) return '';
  if (today === day) return '오늘 마감';
  return `마감 ${dayDiff(today, day)}일 전`;
}

/** 방문일 아래에 붙는 마감 줄. 마감 시각이 지나면 null. */
export function formatMarketDueLine(nextVisit, now = new Date()) {
  const due = formatMarketSummary(nextVisit, now).find((line) => line === '오늘 마감' || line.startsWith('마감 '));
  return due || null;
}

/** 방문일 한 줄. 방문일이 없으면 null. */
export function formatVisitDay(nextVisit) {
  const visitDate = nextVisit?.visit_date?.slice(0, 10);
  if (!visitDate) return null;
  return `${toKoreanDate(visitDate)} 방문`;
}
