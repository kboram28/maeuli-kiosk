import { useEffect, useState } from 'react';
import AccessibleText from '../AccessibleText';
import { getHelpRequests, getMyHelpApplications } from '../api/kiosk';
import { ensureSession } from '../ensureSession';
import { dateWithWeekday, slotLabel } from '../helpFormat';
import { HELP_ID_KEY } from '../kioskSession';
import { goToScreen } from '../screenFlow';
import usePressFeedback from '../usePressFeedback';
import HelpCalendar, { marksFromRequests } from './HelpCalendar';
import NoticeShell from './NoticeShell';

function IconRecruit() {
  return (
    <svg className="help-tile-icon" viewBox="0 0 160 120" aria-hidden="true">
      <path d="M46 38v44l28-12h18a22 22 0 0 0 0-44H74L46 38Z" fill="none" stroke="currentColor" strokeWidth="5.5" strokeLinejoin="round" />
      <path d="M112 48c10 8 10 28 0 36" fill="none" stroke="currentColor" strokeWidth="5.5" strokeLinecap="round" />
      <path d="M124 38c16 12 16 44 0 56" fill="none" stroke="currentColor" strokeWidth="5.5" strokeLinecap="round" />
    </svg>
  );
}

function IconTogether() {
  return (
    <svg className="help-tile-icon" viewBox="0 0 160 120" aria-hidden="true">
      <circle cx="80" cy="34" r="14" fill="none" stroke="currentColor" strokeWidth="5.5" />
      <circle cx="46" cy="42" r="11" fill="none" stroke="currentColor" strokeWidth="5.5" />
      <circle cx="114" cy="42" r="11" fill="none" stroke="currentColor" strokeWidth="5.5" />
      <path d="M28 96c4-18 18-28 52-28s48 10 52 28" fill="none" stroke="currentColor" strokeWidth="5.5" strokeLinecap="round" />
    </svg>
  );
}

function HelpTile({ label, caption, icon, onActivate }) {
  const { pressed, handlers } = usePressFeedback(onActivate);

  return (
    <button
      type="button"
      className={`help-tile${pressed ? ' is-pressed' : ''}`}
      data-geometry-lock
      aria-busy={pressed || undefined}
      {...handlers}
    >
      {icon}
      <AccessibleText as="span">{label}</AccessibleText>
      {caption ? <AccessibleText as="span" className="help-tile-caption">{caption}</AccessibleText> : null}
    </button>
  );
}

export default function HelpHomeScreen({ mode = 'home', fontSizeMode, onToggleFontSize }) {
  const [items, setItems] = useState([]);
  const [mine, setMine] = useState([]);
  const [failed, setFailed] = useState(false);
  const isMine = mode === 'mine';

  useEffect(() => {
    let alive = true;
    ensureSession()
      .then(() => Promise.all([
        getHelpRequests({ limit: 20, include_full: true }),
        getMyHelpApplications({ limit: 20 }).catch(() => ({ items: [] })),
      ]))
      .then(([list, myList]) => {
        if (!alive) return;
        setItems(list?.items ?? []);
        setMine((myList?.items ?? []).filter((item) => item.status?.code !== 'CANCELLED'));
        setFailed(false);
      })
      .catch(() => {
        if (!alive) return;
        setFailed(true);
      });
    return () => { alive = false; };
  }, []);

  const openCount = items.filter((item) => item.status?.code === 'RECRUITING').length;
  const mineIds = new Set(mine.map((item) => item.help_request_id));
  const marks = marksFromRequests(items, mineIds);

  return (
    <NoticeShell
      screen={isMine ? 'E-10' : 'E-01'}
      brand="품앗이"
      fontSizeMode={fontSizeMode}
      onToggleFontSize={onToggleFontSize}
      label={isMine ? '내 품앗이' : '품앗이 홈'}
    >
      <div className="help-tiles">
        <HelpTile
          label="모집하기"
          caption={mine.length ? `내 신청 ${mine.length}건` : '사람을 모아요'}
          icon={<IconRecruit />}
          onActivate={() => goToScreen('E-02')}
        />
        <HelpTile
          label="함께하기"
          caption={openCount ? `함께할 일 ${openCount}개` : '일손을 보태요'}
          icon={<IconTogether />}
          onActivate={() => goToScreen('E-06')}
        />
      </div>

      {isMine ? (
        <section className="help-list">
          <AccessibleText className="help-section-title">내 품앗이</AccessibleText>
          {mine.map((item) => (
            <button
              key={item.application_id}
              type="button"
              className="help-card"
              data-geometry-lock
              onClick={() => {
                window.sessionStorage.setItem(HELP_ID_KEY, item.help_request_id);
                goToScreen('E-07');
              }}
            >
              <AccessibleText className="help-card-title">{item.task}</AccessibleText>
              <AccessibleText className="help-card-meta">
                {dateWithWeekday(item.work_date)} {slotLabel(item.time_slot?.code)} · {item.place}
              </AccessibleText>
            </button>
          ))}
          {!failed && mine.length === 0 ? (
            <AccessibleText className="notice-empty">아직 신청한 품앗이가 없어요</AccessibleText>
          ) : null}
        </section>
      ) : (
        <HelpCalendar marks={marks} onMine={() => goToScreen('E-10')} />
      )}

      {failed ? (
        <AccessibleText className="notice-empty">품앗이를 불러오지 못했어요. 잠시 뒤 다시 눌러 주세요.</AccessibleText>
      ) : null}
    </NoticeShell>
  );
}
