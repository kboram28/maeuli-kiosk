import AccessibleText from '../AccessibleText';
import { daysInMonth, isoPlus, monthTitle, slotLabel } from '../helpFormat';
import HelpPress from './HelpPress';

export function marksFromRequests(items, mineIds = new Set()) {
  const marks = {};
  items.forEach((item) => {
    const date = item.work_date;
    if (!date) return;
    if (!marks[date]) marks[date] = { morning: false, afternoon: false, mine: false };
    const code = item.time_slot?.code;
    if (code === 'AFTERNOON') marks[date].afternoon = true;
    else if (code === 'ALL_DAY') {
      marks[date].morning = true;
      marks[date].afternoon = true;
    } else {
      marks[date].morning = true;
    }
    if (mineIds.has(item.help_request_id)) marks[date].mine = true;
  });
  return marks;
}

export default function HelpCalendar({
  marks = {},
  selectedDate,
  onSelectDate,
  onMine,
}) {
  const today = isoPlus(0);
  const count = daysInMonth(today);
  const [year, month] = today.split('-');
  const days = Array.from({ length: count }, (_, index) => {
    const day = String(index + 1).padStart(2, '0');
    return `${year}-${month}-${day}`;
  });

  return (
    <section className="help-cal">
      <div className="help-cal-head">
        <AccessibleText className="help-cal-title">{monthTitle(today)}</AccessibleText>
        {onMine ? (
          <HelpPress className="help-cal-legend" label="내 품앗이" onActivate={onMine} />
        ) : (
          <AccessibleText className="help-cal-legend">내 품앗이</AccessibleText>
        )}
      </div>
      <div className="help-cal-grid">
        {days.map((iso) => {
          const mark = marks[iso] || {};
          const selected = selectedDate === iso;
          const content = (
            <>
              <AccessibleText as="span" className="help-day-num">{Number(iso.slice(-2))}일</AccessibleText>
              <span className="help-day-chips">
                {mark.morning ? <span className={`help-dot help-dot--am${mark.mine ? ' is-mine' : ''}`}>{slotLabel('MORNING')}</span> : null}
                {mark.afternoon ? <span className={`help-dot help-dot--pm${mark.mine ? ' is-mine' : ''}`}>{slotLabel('AFTERNOON')}</span> : null}
              </span>
            </>
          );

          if (onSelectDate) {
            const past = iso <= today;
            return (
              <button
                key={iso}
                type="button"
                className={`help-day${selected ? ' is-selected' : ''}${mark.mine ? ' is-mine' : ''}${past ? ' is-past' : ''}`}
                data-geometry-lock
                disabled={past || undefined}
                onClick={() => onSelectDate(iso)}
              >
                {content}
              </button>
            );
          }

          return (
            <div key={iso} className={`help-day${mark.mine ? ' is-mine' : ''}`}>
              {content}
            </div>
          );
        })}
      </div>
    </section>
  );
}
