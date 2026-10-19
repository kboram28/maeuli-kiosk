import { useEffect, useMemo, useState } from 'react';
import AccessibleText from '../AccessibleText';
import { dateWithWeekday, isoPlus, monthTitle, slotLabel } from '../helpFormat';
import HelpPress from './HelpPress';

export function marksFromRequests(items, mineIds = new Set()) {
  const marks = {};
  items.forEach((item) => {
    const date = item.work_date;
    if (!date) return;
    if (!marks[date]) {
      marks[date] = { morning: false, afternoon: false, mine: false, recruit: 0, together: 0 };
    }
    const code = item.time_slot?.code;
    if (code === 'AFTERNOON') marks[date].afternoon = true;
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

/** RUN079. 모집 날짜는 한 달 달력에서 고른다. 홈의 2주 일정표와는 다른 화면이다. */
export function MonthDatePicker({ selectedDate, onSelectDate }) {
  const today = isoPlus(0);
  const [month, setMonth] = useState(() => String(selectedDate || today).slice(0, 7));

  useEffect(() => {
    if (selectedDate) setMonth(String(selectedDate).slice(0, 7));
  }, [selectedDate]);

  const cells = useMemo(() => monthCells(month), [month]);
  const [year, monthNum] = month.split('-').map(Number);

  return (
    <div className="help-month">
      <div className="help-month-bar">
        <button type="button" className="help-month-nav" aria-label="이전 달" onClick={() => setMonth((current) => shiftMonth(current, -1))}>
          <IconChevron direction="left" />
        </button>
        <span className="help-month-title">{year}년 {monthNum}월</span>
        <button type="button" className="help-month-nav" aria-label="다음 달" onClick={() => setMonth((current) => shiftMonth(current, 1))}>
          <IconChevron direction="right" />
        </button>
      </div>
      <div className="help-month-week">
        {WEEKDAYS.map((label) => <span key={label}>{label}</span>)}
      </div>
      <div className="help-month-grid">
        {cells.map((iso, index) => {
          if (!iso) return <span key={`empty-${index}`} />;
          const weekday = index % 7;
          const past = iso <= today;
          const selected = selectedDate === iso;
          return (
            <button
              key={iso}
              type="button"
              className={`help-month-day${selected ? ' is-selected' : ''}${weekday === 0 ? ' is-sun' : ''}${weekday === 6 ? ' is-sat' : ''}${past ? ' is-past' : ''}`}
              disabled={past || undefined}
              onClick={() => onSelectDate?.(iso)}
            >
              {Number(iso.slice(-2))}
            </button>
          );
        })}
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
