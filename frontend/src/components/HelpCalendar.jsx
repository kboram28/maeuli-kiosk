import { useEffect, useMemo, useState } from 'react';
import AccessibleText from '../AccessibleText';
import { dateWithWeekday, isoPlus, monthTitle, slotLabel } from '../helpFormat';
import { normalizeTime, toMinutes } from '../recruitTime';
import HelpPress from './HelpPress';

export function marksFromRequests(items, mineIds = new Set()) {
  const marks = {};
  items.forEach((item) => {
    const date = item.work_date;
    if (!date) return;
    if (!marks[date]) {
      marks[date] = { morning: false, afternoon: false, mine: false, recruit: 0, together: 0 };
    }
    // 11/12: 점은 오전·오후 두 개. 저녁(EVENING)은 오후 점. 시간이 있으면 시작·끝으로 칠한다
    const code = item.time_slot?.code || (typeof item.time_slot === 'string' ? item.time_slot : '');
    const start = normalizeTime(item.start_time);
    const end = normalizeTime(item.end_time);
    if (start && end) {
      if (toMinutes(start) < 12 * 60) marks[date].morning = true;
      if (toMinutes(end) > 12 * 60 || code === 'EVENING') marks[date].afternoon = true;
    } else if (code === 'AFTERNOON' || code === 'EVENING') marks[date].afternoon = true;
    else if (code === 'ALL_DAY') {
      marks[date].morning = true;
      marks[date].afternoon = true;
    } else {
      marks[date].morning = true;
    }
    marks[date].recruit += 1;
    if (mineIds.has(item.help_request_id)) marks[date].mine = true;
    else marks[date].together += 1;
  });
  return marks;
}

function addDays(iso, days) {
  const [year, month, day] = String(iso).slice(0, 10).split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function weekdayIndex(iso) {
  const [year, month, day] = String(iso).slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

/** 2주 창은 그 날이 속한 주의 일요일부터 연다. 칸 순서가 일~토와 같다. */
function windowStartFor(iso) {
  return addDays(iso, -weekdayIndex(iso));
}

function IconChevron({ direction }) {
  const path = direction === 'left' ? 'M16 6 8 14l8 8' : 'M8 6l8 8-8 8';
  return (
    <svg viewBox="0 0 24 28" aria-hidden="true">
      <path d={path} fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

function shiftMonth(yearMonth, delta) {
  const [year, month] = yearMonth.split('-').map(Number);
  const date = new Date(year, month - 1 + delta, 1);
  const nextMonth = String(date.getMonth() + 1).padStart(2, '0');
  return `${date.getFullYear()}-${nextMonth}`;
}

function monthCells(yearMonth) {
  const [year, month] = yearMonth.split('-').map(Number);
  const pad = new Date(year, month - 1, 1).getDay();
  const count = new Date(year, month, 0).getDate();
  const cells = Array.from({ length: pad }, () => null);
  for (let day = 1; day <= count; day += 1) {
    cells.push(`${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`);
  }
  while (cells.length % 7) cells.push(null);
  return cells;
}

/** 이번 달은 오늘이 있는 주부터. 오늘보다 앞은 비우고, 오늘은 흐리게 둔다. (S-10d 2041:12292 · RUN090) */
function visibleMonthCells(yearMonth, today) {
  const cells = monthCells(yearMonth);
  if (today.slice(0, 7) !== yearMonth) return cells;
  const todayIndex = cells.indexOf(today);
  if (todayIndex < 0) return cells;
  const weekStart = todayIndex - (todayIndex % 7);
  return cells.slice(weekStart).map((cell) => (cell && cell < today ? null : cell));
}

function pageOf(cells, selectedDate) {
  const index = cells.findIndex((cell) => cell === selectedDate);
  if (index < 0) return 0;
  return Math.floor(Math.floor(index / 7) / 2);
}

/** RUN090. 모집 날짜 팝업. 한 번에 두 줄. 넘치면 쪽 표시로 넘긴다. (2111:37189) */
export function MonthDatePicker({ selectedDate, onSelectDate, caption }) {
  const today = isoPlus(0);
  const [month, setMonth] = useState(() => String(selectedDate || today).slice(0, 7));
  const [page, setPage] = useState(0);

  useEffect(() => {
    if (selectedDate) setMonth(String(selectedDate).slice(0, 7));
  }, [selectedDate]);

  const cells = useMemo(() => visibleMonthCells(month, today), [month, today]);
  const pageCount = Math.max(1, Math.ceil(cells.length / 14));
  const safePage = Math.min(page, pageCount - 1);
  const shown = cells.slice(safePage * 14, safePage * 14 + 14);
  const [year, monthNum] = month.split('-').map(Number);

  useEffect(() => {
    setPage(pageOf(cells, selectedDate));
  }, [month]); // 달을 바꿀 때만 쪽을 맞춘다. 날짜를 눌러도 쪽은 그대로다.

  return (
    <div className="help-month">
      <div className="help-month-bar">
        <button type="button" className="help-month-nav" aria-label="이전 달" disabled={month <= today.slice(0, 7)} onClick={() => setMonth((current) => shiftMonth(current, -1))}>
          〈
        </button>
        <span className="help-month-title">{year}년 {monthNum}월</span>
        <button type="button" className="help-month-nav" aria-label="다음 달" onClick={() => setMonth((current) => shiftMonth(current, 1))}>
          〉
        </button>
      </div>
      <div className="help-month-week">
        {WEEKDAYS.map((label) => <span key={label}>{label}</span>)}
      </div>
      <div className="help-month-grid">
        {shown.map((iso, index) => {
          if (!iso) return <span key={`empty-${safePage}-${index}`} />;
          const past = iso <= today;
          const selected = selectedDate === iso;
          return (
            <button
              key={iso}
              type="button"
              className={`help-month-day${selected ? ' is-selected' : ''}${past ? ' is-past' : ''}`}
              disabled={past || undefined}
              onClick={() => onSelectDate?.(iso)}
            >
              {Number(iso.slice(-2))}
            </button>
          );
        })}
      </div>
      {caption ? <p className="recruit-popup-note is-center">{caption}</p> : null}
      {/* 고른 날짜와 아래 버튼 사이 가운데. 두 줄이면 비워 둔다. (2111:37189 · RUN090) */}
      <div className="recruit-date-pages">
        {pageCount > 1 ? (
          <>
            <button type="button" className="recruit-date-page" disabled={safePage === 0} onClick={() => setPage((current) => Math.max(0, current - 1))}>이전</button>
            <span className="recruit-date-page-label">{safePage + 1}/{pageCount}쪽</span>
            <button type="button" className="recruit-date-page" disabled={safePage >= pageCount - 1} onClick={() => setPage((current) => Math.min(pageCount - 1, current + 1))}>다음</button>
          </>
        ) : null}
      </div>
    </div>
  );
}

export default function HelpCalendar({
  marks = {},
  selectedDate,
  onSelectDate,
  onMine,
}) {
  const today = isoPlus(0);
  const [start, setStart] = useState(() => windowStartFor(selectedDate || today));

  useEffect(() => {
    if (!selectedDate) return;
    setStart((current) => {
      const end = addDays(current, 13);
      if (selectedDate >= current && selectedDate <= end) return current;
      return windowStartFor(selectedDate);
    });
  }, [selectedDate]);
  const [tipDate, setTipDate] = useState(null);
  const days = useMemo(
    () => Array.from({ length: 14 }, (_, index) => addDays(start, index)),
    [start],
  );

  const shift = (amount) => {
    setTipDate(null);
    setStart((current) => addDays(current, amount));
  };

  const openDay = (iso) => {
    if (onSelectDate) {
      onSelectDate(iso);
      return;
    }
    setTipDate((current) => (current === iso ? null : iso));
  };

  return (
    <section className="help-cal">
      <div className="help-cal-head">
        <AccessibleText className="help-cal-title">{monthTitle(start)}</AccessibleText>
        {onMine ? (
          <HelpPress className="help-cal-legend" label="내 품앗이" onActivate={onMine} />
        ) : (
          <span className="help-cal-legend">내 품앗이</span>
        )}
      </div>
      <div className="help-cal-board">
        <button type="button" className="help-cal-nav" aria-label="이전 2주" onClick={() => shift(-14)}>
          <IconChevron direction="left" />
        </button>
        <div className="help-cal-days">
          <div className="help-week">
            {WEEKDAYS.map((label) => <span key={label}>{label}</span>)}
          </div>
          <div className="help-cal-grid">
            {days.map((iso, index) => {
              const mark = marks[iso] || {};
              const selected = selectedDate === iso;
              const past = Boolean(onSelectDate) && iso < today;
              return (
                <div key={iso} className={`help-day-slot${index % 7 >= 4 ? ' is-end' : ''}`}>
                  {tipDate === iso ? (
                    <div className="help-tip" role="status">
                      <p className="help-tip-date">{dateWithWeekday(iso)}</p>
                      <p className="help-tip-count">모집 {mark.recruit || 0}건</p>
                      <p className="help-tip-count">함께하기 {mark.together || 0}건</p>
                    </div>
                  ) : null}
                  <button
                    type="button"
                    className={`help-day${selected ? ' is-selected' : ''}${mark.mine ? ' is-mine' : ''}${past ? ' is-past' : ''}`}
                    disabled={past || undefined}
                    onClick={() => openDay(iso)}
                  >
                    <span className={`help-day-num${index % 7 === 0 ? ' is-sun' : ''}${index % 7 === 6 ? ' is-sat' : ''}`}>{Number(iso.slice(-2))}일</span>
                    <span className="help-day-chips">
                      <span className={`help-dot${mark.morning ? ' help-dot--am' : ' help-dot--off'}${mark.mine && mark.morning ? ' is-mine' : ''}`}>{slotLabel('MORNING')}</span>
                      <span className={`help-dot${mark.afternoon ? ' help-dot--pm' : ' help-dot--off'}${mark.mine && mark.afternoon ? ' is-mine' : ''}`}>{slotLabel('AFTERNOON')}</span>
                    </span>
                  </button>
                </div>
              );
            })}
          </div>
        </div>
        <button type="button" className="help-cal-nav" aria-label="다음 2주" onClick={() => shift(14)}>
          <IconChevron direction="right" />
        </button>
      </div>
    </section>
  );
}
