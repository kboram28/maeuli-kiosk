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
 * 공동구매 칸·대기 슬라이드가 같이 쓰는 문구.
 * 마감 시각은 방문일 3일 전 18:00(한국 시간). 서버의 order_deadline_at을 그대로 읽지 않는다.
 * 마감 당일이면 "오늘 마감", 그 시각이 지나면 마감 줄은 빼고 방문일만 남긴다.
 * @param {{ visit_date?: string } | null} nextVisit SES-06 next_visit
 * @param {Date} [now]
 * @returns {string[]}
 */
export function formatMarketSummary(nextVisit, now = new Date()) {
  const visitDate = nextVisit?.visit_date?.slice(0, 10);
  if (!visitDate) return [];

  const lines = [];
  const deadlineDate = shiftIso(visitDate, -3);
  const deadlineAt = Date.parse(`${deadlineDate}T18:00:00+09:00`);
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
