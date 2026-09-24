import { useEffect, useState } from 'react';
import AccessibleText from '../AccessibleText';
import { getHelpRequests, getMyHelpApplications } from '../api/kiosk';
import { ensureSession } from '../ensureSession';
import { goIfMember, isMember } from '../guestAccess';
import { slotLabel, toKoreanDate } from '../helpFormat';
import { HELP_CREATED_KEY, HELP_ID_KEY } from '../kioskSession';
import { goToScreen } from '../screenFlow';
import usePressFeedback from '../usePressFeedback';
import HelpCalendar, { marksFromRequests } from './HelpCalendar';
import HelpPress from './HelpPress';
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

function HelpTile({ label, caption, guestHint, icon, onActivate }) {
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
      <span>{label}</span>
      {caption ? <span className="help-tile-caption">{caption}</span> : null}
      {guestHint ? <span className="help-tile-lock">본인 확인 후 이용</span> : null}
    </button>
  );
}

export function HelpBoard({ onMine }) {
  const [items, setItems] = useState([]);
  const [mine, setMine] = useState([]);
  const [failed, setFailed] = useState(false);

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

  const member = isMember();
  const recruiting = items.filter((item) => item.status?.code !== 'FULL' && item.status?.code !== 'COMPLETED');
  const headcount = recruiting.reduce((sum, item) => sum + (Number(item.headcount) || 0), 0);
  const applied = recruiting.reduce((sum, item) => sum + (Number(item.applied_count) || 0), 0);
  const left = Math.max(headcount - applied, 0);
  const mineIds = new Set(mine.map((item) => item.help_request_id));
  const marks = marksFromRequests(items, mineIds);

  return (
    <>
      <div className="help-tiles">
        <HelpTile
          label="모집하기"
          caption={member ? `모집인원 ${headcount}명 / 잔여 ${left}석` : '일손이 필요할 때'}
          guestHint={!member}
          icon={<IconRecruit />}
          onActivate={() => goIfMember('E-02')}
        />
        <HelpTile
          label="함께하기"
          caption={member ? `참여인원 ${applied}명 / 대기인원 ${left}명` : `모집 중 ${recruiting.length}건`}
          guestHint={!member}
          icon={<IconTogether />}
          onActivate={() => goIfMember('E-06')}
        />
      </div>
      <HelpCalendar marks={marks} onMine={onMine || (() => goIfMember('E-10'))} />
      {failed ? (
        <AccessibleText className="notice-empty">품앗이를 불러오지 못했어요. 잠시 뒤 다시 눌러 주세요.</AccessibleText>
      ) : null}
    </>
  );
}

function readCreatedIds() {
  try {
    const ids = JSON.parse(window.sessionStorage.getItem(HELP_CREATED_KEY) || '[]');
    return new Set(Array.isArray(ids) ? ids : []);
  } catch {
    return new Set();
  }
}

function openDetail(requestId) {
  if (!requestId) return;
  window.sessionStorage.setItem(HELP_ID_KEY, requestId);
  goToScreen('E-07');
}

function MinePopup() {
  const [tab, setTab] = useState('recruit');
  const [recruit, setRecruit] = useState([]);
  const [together, setTogether] = useState([]);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    ensureSession()
      .then(() => Promise.all([
        getHelpRequests({ limit: 20, include_full: true }),
        getMyHelpApplications({ limit: 20 }).catch(() => ({ items: [] })),
      ]))
      .then(([list, myList]) => {
        if (!alive) return;
        const created = readCreatedIds();
        setRecruit((list?.items ?? []).filter((item) => created.has(item.help_request_id)));
        setTogether((myList?.items ?? []).filter((item) => item.status?.code !== 'CANCELLED'));
        setFailed(false);
      })
      .catch(() => {
        if (!alive) return;
        setFailed(true);
      });
    return () => { alive = false; };
  }, []);

  const rows = tab === 'recruit' ? recruit : together;

  return (
    <div className="help-scrim">
      <div className="help-popup help-popup--mine" data-geometry-lock>
        <div className="help-mine-head">
          <AccessibleText className="help-modal-title">내 품앗이</AccessibleText>
          <button type="button" className="help-mine-edit" disabled>수정</button>
        </div>
        <div className="help-mine-tabs">
          <HelpPress
            className={tab === 'recruit' ? 'notice-primary' : 'notice-ghost'}
            label="내가 모집한 일"
            onActivate={() => setTab('recruit')}
          />
          <HelpPress
            className={tab === 'together' ? 'notice-primary' : 'notice-ghost'}
            label="내가 함께할 일"
            onActivate={() => setTab('together')}
          />
        </div>
        <div className="help-mine-list">
          {rows.map((item) => (
            <button
              type="button"
              className="help-mine-card"
              key={item.application_id || item.help_request_id}
              onClick={() => openDetail(item.help_request_id)}
            >
              <AccessibleText className="help-mine-title">{item.task}</AccessibleText>
              <span className={`help-status${item.status?.code === 'IN_PROGRESS' ? ' help-status--progress' : ''}`}>
                {item.status?.label || '확인 중'}
              </span>
              <AccessibleText className="help-mine-meta">
                {toKoreanDate(item.work_date)} {slotLabel(item.time_slot?.code)}
              </AccessibleText>
              <AccessibleText className="help-mine-more">상세 내용을 눌러 확인</AccessibleText>
            </button>
          ))}
          {!failed && rows.length === 0 ? (
            <AccessibleText className="notice-empty">
              {tab === 'recruit' ? '아직 모집한 품앗이가 없어요' : '아직 함께할 품앗이가 없어요'}
            </AccessibleText>
          ) : null}
          {failed ? (
            <AccessibleText className="notice-empty">품앗이를 불러오지 못했어요. 잠시 뒤 다시 눌러 주세요.</AccessibleText>
          ) : null}
        </div>
        <AccessibleText className="help-hint">※ MVP 시연에서는 조회만 가능하며 수정은 다음 단계에서 연결합니다</AccessibleText>
        <div className="help-mine-close">
          <HelpPress className="notice-ghost" label="닫기" onActivate={() => goToScreen('E-01')} />
        </div>
      </div>
    </div>
  );
}

export default function HelpHomeScreen({ mode = 'home', fontSizeMode, onToggleFontSize }) {
  const isMine = mode === 'mine';

  useEffect(() => {
    if (isMine && !isMember()) goIfMember('E-10');
  }, [isMine]);

  return (
    <NoticeShell
      screen={isMine ? 'E-10' : 'E-01'}
      brand="품앗이"
      fontSizeMode={fontSizeMode}
      onToggleFontSize={onToggleFontSize}
      label={isMine ? '내 품앗이' : '품앗이 홈'}
    >
      <div className="help-home">
        <HelpBoard />
        {isMine ? <MinePopup /> : null}
      </div>
    </NoticeShell>
  );
}
