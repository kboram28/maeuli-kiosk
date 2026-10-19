import { useEffect, useRef, useState } from 'react';
import AccessibleText from '../AccessibleText';
import { ApiError } from '../api/client';
import { deleteFaceRegistration } from '../api/kiosk';
import { reopenIdentity } from '../guestAccess';
import { toKoreanDate, weekdayShort } from '../helpFormat';
import { FACE_ON } from '../kiosk/face/faceConfig';
import { loadMyApplicationRows } from '../kiosk/face/myApplications';
import { applicationCounts, filterRows, WHEN_SUFFIX } from '../kiosk/face/myApplicationRows';
import { setMyInfoBackHandler, setMyInfoInner } from '../kiosk/face/myInfoNav';
import { myInfoView } from '../kiosk/face/myInfoView';
import { planPinRequired } from '../kiosk/face/pinRequired';
import { announce, useSpokenLines } from '../kiosk/speech/announce';
import { AFTER_LOGIN_KEY, FACE_REGISTERED_KEY, IDENTITY_METHOD_KEY, MEMBER_NAME_KEY, SESSION_ID_KEY } from '../kioskSession';
import { goToScreen } from '../screenFlow';
import FaceDeletePopup from './FaceDeletePopup';
import HelpPress from './HelpPress';
import PhotoShell from './PhotoShell';

// A-09 내 정보. RUN043~049 (1349:17424 · 17451 · 17520 · 17536 · 17575 · 17595 · 17610)
// 고르는 화면 → 신청 내역 / 얼굴 등록 관리. 내 정보 수정은 시안이 준비 중이라 누르지 않는다.
const PANEL_KEY = 'kiosk-myinfo-panel';

const TABS = [
  { id: 'ALL', label: '전체' },
  { id: 'PUMASI', label: '품앗이' },
  { id: 'MARKET', label: '공동구매' },
  { id: 'EQUIPMENT', label: '농기계' },
];

const CHIP = { PUMASI: '품앗이', MARKET: '공동구매', EQUIPMENT: '농기계' };

function takeReturnPanel() {
  const value = window.sessionStorage.getItem(PANEL_KEY);
  window.sessionStorage.removeItem(PANEL_KEY);
  return value === 'face' || value === 'history' ? value : 'hub';
}

function stackLabel(text) {
  return [...text].join('\n');
}

function whenLine(row) {
  const day = String(row.referenceDate || '').slice(0, 10);
  if (!day || !day.includes('-')) return '';
  const suffix = WHEN_SUFFIX[row.category] || '';
  return `${toKoreanDate(day)} (${weekdayShort(day)}) ${suffix}`.trim();
}

function FaceMark() {
  return (
    <svg viewBox="0 0 96 96" aria-hidden="true">
      <path d="M28 16H18a8 8 0 0 0-8 8v10M68 16h10a8 8 0 0 1 8 8v10M28 80H18a8 8 0 0 1-8-8V62M68 80h10a8 8 0 0 0 8-8V62" fill="none" stroke="currentColor" strokeWidth="6" strokeLinecap="round" />
      <circle cx="36" cy="44" r="4" fill="currentColor" />
      <circle cx="60" cy="44" r="4" fill="currentColor" />
      <path d="M36 60c5 7 19 7 24 0" fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round" />
    </svg>
  );
}

function ListMark() {
  return (
    <svg viewBox="0 0 96 96" aria-hidden="true">
      <rect x="22" y="14" width="52" height="68" rx="8" fill="none" stroke="currentColor" strokeWidth="6" />
      <path d="M34 40l6 6 12-14" fill="none" stroke="currentColor" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M34 62h28" stroke="currentColor" strokeWidth="6" strokeLinecap="round" />
    </svg>
  );
}

function PencilMark() {
  return (
    <svg viewBox="0 0 96 96" aria-hidden="true">
      <path d="M58 20l18 18-34 34H24V54z" fill="none" stroke="currentColor" strokeWidth="6" strokeLinejoin="round" />
      <path d="M52 26l18 18" stroke="currentColor" strokeWidth="6" />
    </svg>
  );
}

function lineAmount(line) {
  const qty = line.quantity != null ? `${line.quantity}개` : '';
  return [line.unit, qty].filter(Boolean).join(' · ');
}

function HistoryCard({ row, onOpen }) {
  const body = (
    <>
      <AccessibleText className="my-chip">{CHIP[row.category]}</AccessibleText>
      <div className="my-card-body">
        <div className="my-card-main">
          <AccessibleText as="strong">{row.title}</AccessibleText>
          {onOpen ? (
            <AccessibleText as="span">{`주문 ${row.items?.length || 0}개`}</AccessibleText>
          ) : (
            whenLine(row) ? <AccessibleText as="span">{whenLine(row)}</AccessibleText> : null
          )}
        </div>
        {row.statusLabel ? <AccessibleText className="my-status">{row.statusLabel}</AccessibleText> : null}
        {onOpen ? <span className="my-chev" aria-hidden="true">›</span> : null}
      </div>
    </>
  );
  if (!onOpen) return <article className="my-card">{body}</article>;
  return (
    <button type="button" className="my-card my-card-open" onClick={onOpen}>
      {body}
    </button>
  );
}

function HubRow({ icon, title, guide, disabled, onActivate }) {
  return (
    <button type="button" className="my-hub-row" aria-disabled={disabled || undefined} onClick={disabled ? undefined : onActivate}>
      <span className="my-hub-icon">{icon}</span>
      <span className="my-hub-copy">
        <AccessibleText as="strong">{title}</AccessibleText>
        <AccessibleText as="span">{guide}</AccessibleText>
      </span>
      <AccessibleText as="span" className="my-hub-arrow">›</AccessibleText>
    </button>
  );
}

export default function MyInfoScreen({ fontSizeMode, onToggleFontSize }) {
  const [registered, setRegistered] = useState(() => window.sessionStorage.getItem(FACE_REGISTERED_KEY) === 'true');
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [deleteError, setDeleteError] = useState(false);
  const isSubmittingRef = useRef(false);
  const [method, setMethod] = useState(() => window.sessionStorage.getItem(IDENTITY_METHOD_KEY));
  const [panel, setPanel] = useState(takeReturnPanel);
  const [filter, setFilter] = useState('ALL');
  const [rows, setRows] = useState(null);
  const [listError, setListError] = useState(false);
  const [visit, setVisit] = useState(null);
  const panelRef = useRef(panel);
  panelRef.current = panel;
  const name = window.sessionStorage.getItem(MEMBER_NAME_KEY) || '';
  const view = myInfoView({ faceOn: FACE_ON, method, registered });
  const shown = rows ? filterRows(rows, filter) : [];
  const counts = applicationCounts(rows || []);

  useEffect(() => {
    if (!window.sessionStorage.getItem(MEMBER_NAME_KEY)) reopenIdentity('A-09');
  }, []);

  useEffect(() => {
    setMyInfoInner(panel !== 'hub');
    return setMyInfoBackHandler(() => {
      if (panelRef.current === 'visit') {
        setPanel('history');
        return true;
      }
      if (panelRef.current === 'hub') return false;
      setPanel('hub');
      return true;
    });
  }, [panel]);

  useEffect(() => () => setMyInfoInner(false), []);

  useEffect(() => {
    if (panel !== 'history') return undefined;
    let gone = false;
    setListError(false);
    loadMyApplicationRows()
      .then((next) => {
        if (!gone) setRows(next);
      })
      .catch((err) => {
        if (gone) return;
        if (err instanceof ApiError && (err.code === 'SESSION_INVALID' || err.code === 'IDENTITY_REQUIRED')) return;
        setRows([]);
        setListError(true);
      });
    return () => {
      gone = true;
    };
  }, [panel]);

  const hello = name ? `${name}님, 안녕하세요!` : '안녕하세요!';
  const faceCopy = facePanelCopy(view);
  useSpokenLines(panel === 'hub', [hello, '얼굴 등록을 관리하고 신청한 내역을 확인하는 곳이에요.']);
  useSpokenLines(panel === 'history', [
    '내 신청 내역',
    '신청한 내용과 진행 상태를 확인해요.',
    ...(rows && shown.length === 0 && !listError ? ['아직 신청한 내역이 없어요.'] : []),
  ]);
  useSpokenLines(panel === 'face', faceCopy.spoken);
  useSpokenLines(panel === 'visit' && Boolean(visit), [
    visit?.title || '',
    '이날 주문한 장바구니예요.',
  ]);

  const goRegister = () => {
    window.sessionStorage.setItem(PANEL_KEY, 'face');
    window.sessionStorage.setItem(AFTER_LOGIN_KEY, 'A-09');
    goToScreen('A-07');
  };

  const confirmDelete = async () => {
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setBusy(true);
    setDeleteError(false);
    try {
      const sessionId = window.sessionStorage.getItem(SESSION_ID_KEY);
      const res = await deleteFaceRegistration(sessionId);
      if (res?.registered !== false) throw new Error('FACE_DELETE_FAILED');
      window.sessionStorage.setItem(FACE_REGISTERED_KEY, 'false');
      setRegistered(false);
      setDeleteOpen(false);
      announce(['얼굴 등록을 지웠어요'], { caption: false, listenAfter: false });
    } catch (err) {
      if (err instanceof ApiError && err.code === 'SESSION_INVALID') return;
      if (err instanceof ApiError && err.code === 'IDENTITY_REQUIRED') {
        setDeleteOpen(false);
        reopenIdentity('A-09');
        return;
      }
      const blocked = err instanceof ApiError ? planPinRequired(err) : null;
      if (blocked) {
        setMethod('FACE');
        if (blocked.closePopup) setDeleteOpen(false);
        return;
      }
      setDeleteError(true);
    } finally {
      isSubmittingRef.current = false;
      setBusy(false);
    }
  };

  return (
    <PhotoShell
      screen="A-09"
      member
      hideWelcome
      hideNote
      fontSizeMode={fontSizeMode}
      onToggleFontSize={onToggleFontSize}
    >
      {panel === 'hub' ? (
        <div className="my-hub">
          <AccessibleText className="my-hub-hello">{hello}</AccessibleText>
          <AccessibleText className="my-hub-guide">{'얼굴 등록을 관리하고\n신청한 내역을 확인하는 곳이에요.'}</AccessibleText>
          <div className="my-hub-list">
            <HubRow icon={<FaceMark />} title="얼굴 등록 관리" guide="등록한 얼굴을 확인하고 바꿔요" onActivate={() => setPanel('face')} />
            <HubRow icon={<ListMark />} title="내 신청 내역" guide="신청한 내용과 진행 상태를 봐요" onActivate={() => setPanel('history')} />
            <HubRow icon={<PencilMark />} title="내 정보 수정하기" guide="준비 중 · 기능 검토 중" disabled />
          </div>
        </div>
      ) : null}

      {panel === 'history' ? (
        <div className="my-hist">
          <AccessibleText className="my-hist-title">내 신청 내역</AccessibleText>
          <AccessibleText className="my-hist-guide">신청한 내용과 진행 상태를 확인해요.</AccessibleText>
          <div className="my-file">
            <div className="my-tabs">
              {TABS.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  className={`my-tab${filter === tab.id ? ' is-on' : ''}`}
                  aria-pressed={filter === tab.id}
                  onClick={() => setFilter(tab.id)}
                >
                  <AccessibleText as="strong">{stackLabel(tab.label)}</AccessibleText>
                  <AccessibleText as="em">{String(counts[tab.id] || 0)}</AccessibleText>
                </button>
              ))}
            </div>
            <div className="my-file-body">
              <div className="my-file-scroll">
                {listError ? (
                  <AccessibleText className="my-empty">신청 내역을 불러오지 못했어요.</AccessibleText>
                ) : null}
                {!listError && rows && shown.length === 0 ? (
                  <AccessibleText className="my-empty">아직 신청한 내역이 없어요.</AccessibleText>
                ) : null}
                {!listError && shown.map((row, index) => (
                  <HistoryCard
                    key={`${row.category}-${row.id || index}-${index}`}
                    row={row}
                    onOpen={row.category === 'MARKET' ? () => { setVisit(row); setPanel('visit'); } : null}
                  />
                ))}
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {panel === 'visit' && visit ? (
        <div className="my-hist">
          <AccessibleText className="my-hist-title">{visit.title}</AccessibleText>
          <AccessibleText className="my-hist-guide">이날 주문한 장바구니예요.</AccessibleText>
          <div className="my-visit-body">
            <div className="my-file-scroll">
              {(visit.items || []).length === 0 ? (
                <AccessibleText className="my-empty">이날 주문한 품목이 없어요.</AccessibleText>
              ) : (visit.items || []).map((line, index) => (
                <article key={`${line.id || line.name}-${index}`} className="my-card">
                  <div className="my-card-body is-plain">
                    <div className="my-card-main">
                      <AccessibleText as="strong">{line.name}</AccessibleText>
                      {lineAmount(line) ? <AccessibleText as="span">{lineAmount(line)}</AccessibleText> : null}
                    </div>
                    {line.statusLabel ? <AccessibleText className="my-status">{line.statusLabel}</AccessibleText> : null}
                  </div>
                </article>
              ))}
            </div>
          </div>
        </div>
      ) : null}

      {panel === 'face' ? (
        <div className="my-face">
          <AccessibleText className="my-face-title">얼굴 등록 관리</AccessibleText>
          <AccessibleText className="my-face-guide">{faceCopy.guide}</AccessibleText>
          <div className={`my-face-card${view === 'register' ? ' is-tall' : ''}`}>
            <span className="my-face-mark"><FaceMark /></span>
            <AccessibleText className="my-face-lead">{faceCopy.lead}</AccessibleText>
            {faceCopy.sub ? <AccessibleText className="my-face-sub">{faceCopy.sub}</AccessibleText> : null}
            {faceCopy.limit ? <AccessibleText className="my-face-sub">{faceCopy.limit}</AccessibleText> : null}
            {view === 'manage' ? (
              <div className="my-face-actions">
                <HelpPress className="photo-teal" label="다시 등록하기" onActivate={goRegister} />
                <HelpPress className="photo-teal" label="지우기" onActivate={() => { setDeleteError(false); setDeleteOpen(true); }} />
              </div>
            ) : null}
            {view === 'register' ? (
              <div className="my-face-actions is-single">
                <HelpPress className="photo-teal" label="얼굴 등록하기" onActivate={goRegister} />
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      <FaceDeletePopup
        open={deleteOpen}
        busy={busy}
        error={deleteError}
        onCancel={() => { if (!busy) setDeleteOpen(false); }}
        onConfirm={confirmDelete}
      />
    </PhotoShell>
  );
}

function facePanelCopy(view) {
  if (view === 'off') {
    return {
      guide: '얼굴 인식을 쓰지 않는 기기예요.',
      lead: '얼굴 인식을 쓰지 않는 기기예요',
      sub: '',
      spoken: ['얼굴 인식을 쓰지 않는 기기예요'],
    };
  }
  if (view === 'face-session') {
    return {
      guide: '등록한 얼굴의 상태를 확인해요.',
      lead: '얼굴이 등록되어 있어요',
      sub: '얼굴로 로그인했어요',
      limit: '얼굴을 바꾸거나 지우려면\n번호로 로그인해 주세요',
      spoken: ['얼굴이 등록되어 있어요', '얼굴을 바꾸거나 지우려면 번호로 로그인해 주세요'],
    };
  }
  if (view === 'manage') {
    return {
      guide: '등록한 얼굴을 확인하고 바꿀 수 있어요.',
      lead: '얼굴이 등록되어 있어요',
      sub: '다음부터 카메라만 보면 확인돼요',
      spoken: ['얼굴이 등록되어 있어요', '다음부터 카메라만 보면 확인돼요'],
    };
  }
  return {
    guide: '얼굴을 등록하면 더 편하게 확인할 수 있어요.',
    lead: '아직 얼굴을 등록하지 않았어요',
    sub: '등록하면 다음부터\n카메라만 보면 확인돼요',
    spoken: ['아직 얼굴을 등록하지 않았어요', '등록하면 다음부터 카메라만 보면 확인돼요'],
  };
}
