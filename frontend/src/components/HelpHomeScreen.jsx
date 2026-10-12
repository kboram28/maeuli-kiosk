import { useEffect, useRef, useState } from 'react';
import helpIcon from '../assets/idle-help.png';
import AccessibleText from '../AccessibleText';
import { cancelHelpApplication, cancelHelpRequest, getHelpRequests, getMyHelpApplications, getMyHelpRequest, getMyHelpRequests } from '../api/kiosk';
import { ensureSession } from '../ensureSession';
// 자막·넘김 값은 키오스크 AI 에 있다. 화면이 시연 폴더를 가져오지 않는다.
import { addCaption } from '../kiosk/ai/captions';
import { clearAiHandoff, readAiHandoff } from '../kiosk/ai/aiHandoff';
import { goIfMember, isMember } from '../guestAccess';
import { canCancelHelp, canCancelRecruit, canCorrectHelpResult, helpCancelDeadline, isPastWorkDate, slotLabel, toKoreanDate, toKstMonthDay } from '../helpFormat';
import { HELP_CREATED_KEY, HELP_ID_KEY } from '../kioskSession';
import { goToScreen } from '../screenFlow';
import { useSpokenLines } from '../kiosk/speech/announce';
import { isSaveUnknown, recheckSave } from '../kiosk/saveFailure';
import usePressFeedback from '../usePressFeedback';
import HelpCalendar, { marksFromRequests } from './HelpCalendar';
import HelpPress from './HelpPress';
import HelpResultReport from './HelpResultReport';
import NoticeShell from './NoticeShell';
import SaveFailedPopup from './SaveFailedPopup';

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
  return <img className="help-tile-icon help-tile-icon--help" src={helpIcon} alt="" />;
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
  useSpokenLines(failed, ['품앗이를 불러오지 못했어요. 잠시 뒤 다시 눌러 주세요.']);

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
  // 진행 중인 품앗이 — 다 찬 것(FULL)은 넣고, 마감·취소·완료는 뺀다.
  const active = items.filter((item) => !['CLOSED', 'CANCELLED', 'COMPLETED'].includes(item.status?.code));
  // 남은 품앗이 — 진행 중 가운데 아직 자리가 있는 것(다 찬 것 제외).
  const recruiting = active.filter((item) => item.status?.code !== 'FULL');
  // 참여인원·모집인원은 진행 중인 품앗이 전체를 더한다.
  const headcount = active.reduce((sum, item) => sum + (Number(item.headcount) || 0), 0);
  const applied = active.reduce((sum, item) => sum + (Number(item.applied_count) || 0), 0);
  const mineIds = new Set(mine.map((item) => item.help_request_id));
  const marks = marksFromRequests(items, mineIds);

  return (
    <>
      <div className="help-tiles">
        <HelpTile
          label="모집하기"
          caption={member ? `품앗이 ${active.length}건 / 남은 품앗이 ${recruiting.length}건` : '일손이 필요할 때'} // 10/12 문구 통일 (Figma S-09b)
          guestHint={!member}
          icon={<IconRecruit />}
          onActivate={() => goIfMember('E-02', { entry: 'help' })} // 취소하면 품앗이 홈
        />
        <HelpTile
          label="함께하기"
          caption={member ? `참여인원 ${applied}명 / 모집인원 ${headcount}명` : `모집 중 ${recruiting.length}건`} // 10/12 문구 통일 (Figma S-09b)
          guestHint={!member}
          icon={<IconTogether />}
          onActivate={() => goIfMember('E-06', { entry: 'help' })} // 취소하면 품앗이 홈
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

function togetherCopy(item) {
  const slot = item.time_slot?.label || (item.time_slot?.code ? slotLabel(item.time_slot.code) : '');
  const when = [toKoreanDate(item.work_date), slot].filter(Boolean).join(' ');
  const place = typeof item.place === 'string' ? item.place : '';
  const meta = [when, place].filter(Boolean).join(' · ');
  if (item.status?.code === 'COMPLETED') {
    return { badge: '참여 완료', line: '작업이 끝났어요', meta, cancel: false };
  }
  if (canCancelHelp(item)) {
    const deadline = helpCancelDeadline(item);
    const untilDay = deadline?.date ? toKoreanDate(deadline.date) : toKstMonthDay(item.apply_deadline_at);
    return {
      badge: '지원 완료',
      line: '지원 완료 · 취소할 수 있어요',
      meta,
      cancel: true,
      until: untilDay ? `${untilDay} 저녁 6시까지` : '',
    };
  }
  if (item.status?.code === 'APPLIED') {
    return { badge: '지원 완료', line: '취소 마감이 지났어요', meta, cancel: false };
  }
  return { badge: item.status?.label || '확인 중', line: item.status?.label || '', meta, cancel: false };
}

let stagedMineHandoff = null;

function readMineHandoff() {
  // Strict Mode 가 초기화를 두 번 해도 같은 값을 쓰게, 읽은 뒤 잠시 보관한다.
  if (stagedMineHandoff) return stagedMineHandoff.value;
  const handoff = readAiHandoff();
  const useful = Boolean(handoff && (handoff.tab || Object.prototype.hasOwnProperty.call(handoff, 'openReport')));
  if (useful) clearAiHandoff();
  stagedMineHandoff = { value: useful ? handoff : null };
  window.setTimeout(() => { stagedMineHandoff = null; }, 0);
  return stagedMineHandoff.value;
}

function MinePopup() {
  // 음성으로 연 탭·결과 보고는 처음 한 번만 읽고 지운다.
  const [tab, setTab] = useState(() => (readMineHandoff()?.tab === 'together' ? 'together' : 'recruit'));
  const [reportAsk, setReportAsk] = useState(() => {
    const handoff = readMineHandoff();
    if (!handoff || !Object.prototype.hasOwnProperty.call(handoff, 'openReport')) return null;
    return { id: handoff.openReport };
  });
  const [recruit, setRecruit] = useState([]);
  const [together, setTogether] = useState([]);
  const [failed, setFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [confirmItem, setConfirmItem] = useState(null);
  const [cancelDone, setCancelDone] = useState(null);
  const [errorKind, setErrorKind] = useState('');
  const [errorText, setErrorText] = useState('');
  const cancelTitle = confirmItem
    ? (confirmItem.kind === 'recruit' ? '모집을 취소할까요?' : '신청을 취소할까요?')
    : '';
  const cancelGuide = confirmItem
    ? `${confirmItem.task} · ${toKoreanDate(confirmItem.work_date)} ${confirmItem.time_slot?.code ? slotLabel(confirmItem.time_slot.code) : ''}`.trim()
    : '';
  const cancelCaption = confirmItem
    ? (confirmItem.kind === 'recruit' ? '취소하면 모집 글이 내려가요' : '취소하면 다른 분이 신청할 수 있어요')
    : '';
  const doneTitle = cancelDone
    ? (cancelDone.kind === 'recruit' ? '모집을 취소했어요' : '신청을 취소했어요')
    : '';
  const doneGuide = cancelDone ? `${cancelDone.task} · ${toKoreanDate(cancelDone.work_date)}`.trim() : '';
  const errorTitle = !errorKind
    ? ''
    : errorKind === 'processed'
      ? '이미 처리된 일이에요'
      : errorKind === 'deadline'
        ? '취소 마감이 지났어요'
        : errorKind === 'version'
          ? '그사이 내용이 바뀌었어요'
          : '신청을 취소하지 못했어요';
  const errorGuide = !errorKind
    ? ''
    : (errorText || (errorKind === 'processed'
      ? '완료된 내용을 다시 처리할 수 없어요.'
      : errorKind === 'deadline'
        ? '작업일 전날 저녁 6시가 지났어요.'
        : errorKind === 'version'
          ? '목록을 다시 확인한 뒤 취소해 주세요.'
          : '잠시 뒤 다시 눌러 주세요.'));
  // 취소 확인·완료·실패 팝업의 제목과 안내만 읽는다.
  useSpokenLines(Boolean(confirmItem), [cancelTitle, cancelGuide, cancelCaption]);
  useSpokenLines(Boolean(cancelDone), [doneTitle, doneGuide]);
  useSpokenLines(Boolean(errorKind), [errorTitle, errorGuide]);
  useSpokenLines(failed, ['품앗이를 불러오지 못했어요. 잠시 뒤 다시 눌러 주세요.']);
  const [cancelling, setCancelling] = useState(false);
  // setState 는 비동기라 연타가 cancelling 보다 먼저 들어온다. 동기 잠금으로 막는다.
  const isSubmittingRef = useRef(false);
  // 저장 실패 팝업. checking 동안은 버튼을 잠근다.
  const [saveFail, setSaveFail] = useState(null);
  // 다시 보낼 때 처음 보낸 취소를 그대로 쓴다.
  const pendingRef = useRef(null);
  const [reportItem, setReportItem] = useState(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const onTab = (event) => {
      const detail = event.detail || {};
      if (detail.tab === 'recruit' || detail.tab === 'together') setTab(detail.tab);
      if (Object.prototype.hasOwnProperty.call(detail, 'openReport')) setReportAsk({ id: detail.openReport });
    };
    window.addEventListener('kiosk-help-tab', onTab);
    return () => window.removeEventListener('kiosk-help-tab', onTab);
  }, []);

  useEffect(() => {
    let alive = true;
    ensureSession()
      .then(() => Promise.all([
        getMyHelpRequests({ limit: 20 }).catch(() => ({ items: [] })),
        getMyHelpApplications({ limit: 20 }).catch(() => ({ items: [] })),
      ]))
      .then(async ([mineRequests, myList]) => {
        if (!alive) return;
        const fromServer = mineRequests?.items ?? mineRequests?.requests ?? [];
        let recruitItems = fromServer;
        if (!recruitItems.length) {
          const created = readCreatedIds();
          if (created.size) {
            const list = await getHelpRequests({ limit: 20, include_full: true });
            recruitItems = (list?.items ?? []).filter((item) => created.has(item.help_request_id));
          }
        }
        if (!alive) return;
        setRecruit(recruitItems.filter((item) => item.status?.code !== 'CANCELLED'));
        setTogether((myList?.items ?? []).filter((item) => item.status?.code !== 'CANCELLED'));
        setFailed(false);
        setReady(true);
      })
      .catch(() => {
        if (!alive) return;
        setFailed(true);
        setReady(true);
      });
    return () => { alive = false; };
  }, [reloadKey]);

  useEffect(() => {
    // 목록을 받은 뒤에 그 모집의 결과 알리기를 연다. 없으면 고르라고만 말한다.
    if (!ready || !reportAsk) return;
    const id = reportAsk.id;
    const item = id ? recruit.find((row) => String(row.help_request_id) === String(id)) : null;
    if (item) setReportItem({ item, correcting: false });
    else addCaption('ai', '마을이 : 어떤 모집인지 골라 주세요');
    setReportAsk(null);
  }, [ready, recruit, reportAsk]);

  const openCancelError = (error) => {
    // 세션이 끝났으면 전역 팝업이 대기 화면으로 보냈다.
    if (error?.code === 'SESSION_INVALID') return;
    setConfirmItem(null);
    setErrorText(error?.sentences?.[0] || '');
    if (error?.code === 'HELP_DEADLINE_PASSED') setErrorKind('deadline');
    else if (error?.code === 'ALREADY_PROCESSED') setErrorKind('processed');
    else if (error?.code === 'VERSION_CONFLICT') setErrorKind('version');
    else setErrorKind('failed');
  };

  // 취소가 저장된 뒤의 처리. 처음 취소와 저장 실패 뒤 확인이 같이 쓴다.
  const finishCancel = (done) => {
    setConfirmItem(null);
    setCancelDone(done);
    setReloadKey((key) => key + 1);
  };

  // 같은 취소를 한 번 보낸다. 모집 취소는 그때 정한 버전을 그대로 쓴다.
  const sendCancel = (pending) => (pending.kind === 'recruit'
    ? cancelHelpRequest(pending.help_request_id, { expectedVersion: pending.version || 1, reason: null })
    : cancelHelpApplication(pending.application_id, { reason: null }));

  const confirmCancel = async () => {
    if (!confirmItem || isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setCancelling(true);
    // 취소 요청을 보낸 뒤의 실패만 저장 실패 팝업으로 본다. 앞의 조회 실패는 저장과 상관없다.
    let posted = false;
    let pending = null;
    try {
      let version = confirmItem.request_version;
      if (confirmItem.kind === 'recruit' && !version) {
        const detail = await getMyHelpRequest(confirmItem.help_request_id);
        version = detail?.request_version;
      }
      pending = { ...confirmItem, version };
      posted = true;
      await sendCancel(pending);
      finishCancel(confirmItem);
    } catch (error) {
      if (posted && isSaveUnknown(error)) {
        // 확인 팝업은 숨기고 그대로 둔다. [나중에 하기]면 다시 보인다.
        pendingRef.current = pending;
        setSaveFail({ checking: false });
        return;
      }
      openCancelError(error);
    } finally {
      isSubmittingRef.current = false;
      setCancelling(false);
    }
  };

  // [다시 확인하기]. 이미 취소돼 있으면 다시 보내지 않는다.
  const recheckCancel = async () => {
    const pending = pendingRef.current;
    if (isSubmittingRef.current || !pending) return;
    isSubmittingRef.current = true;
    setSaveFail({ checking: true });
    const out = await recheckSave({
      check: async () => {
        if (pending.kind === 'recruit') {
          const detail = await getMyHelpRequest(pending.help_request_id);
          return detail?.status?.code === 'CANCELLED' ? detail : null;
        }
        // 기본 limit 이 5라 꼭 넘긴다.
        const mine = await getMyHelpApplications({ limit: 20 });
        return (mine?.items || []).find((item) => (
          item.application_id === pending.application_id && item.status?.code === 'CANCELLED'
        )) || null;
      },
      resend: () => sendCancel(pending),
    });
    isSubmittingRef.current = false;
    if (out.kind === 'unknown') {
      setSaveFail({ checking: false });
      return;
    }
    setSaveFail(null);
    pendingRef.current = null;
    if (out.kind === 'error') openCancelError(out.error);
    else finishCancel(pending);
  };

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
          {tab === 'recruit' ? rows.map((item) => (
            <article className="help-mine-card" key={item.help_request_id}>
              <button type="button" className="help-mine-open" onClick={() => openDetail(item.help_request_id)}>
                <AccessibleText className="help-mine-title">{item.task}</AccessibleText>
                <span className={`help-status${item.status?.code === 'IN_PROGRESS' ? ' help-status--progress' : ''}`}>
                  {item.status?.label || '확인 중'}
                </span>
                <AccessibleText className="help-mine-meta">
                  {toKoreanDate(item.work_date)} {item.time_slot?.code ? slotLabel(item.time_slot.code) : ''}
                </AccessibleText>
                <AccessibleText className="help-mine-more">상세 내용을 눌러 확인</AccessibleText>
              </button>
              {canCancelRecruit(item) ? (
                <div className="help-mine-cancel">
                  <HelpPress className="notice-ghost" label="신청 취소" onActivate={() => setConfirmItem({ ...item, kind: 'recruit' })} />
                  <AccessibleText className="help-mine-until">
                    {`${toKoreanDate(helpCancelDeadline(item)?.date) || toKstMonthDay(item.apply_deadline_at) || ''} 저녁 6시까지`.trim()}
                  </AccessibleText>
                </div>
              ) : null}
              {isPastWorkDate(item.work_date) && item.status?.code !== 'COMPLETED' ? (
                <HelpPress className="notice-primary help-mine-report" label="결과 알리기" onActivate={() => setReportItem({ item, correcting: false })} />
              ) : null}
              {canCorrectHelpResult(item) ? (
                <HelpPress className="notice-ghost help-mine-report" label="고치기" onActivate={() => setReportItem({ item, correcting: true })} />
              ) : null}
              {canCorrectHelpResult(item) && toKstMonthDay(item.correctable_until) ? (
                <AccessibleText className="help-mine-until">{toKstMonthDay(item.correctable_until)}까지</AccessibleText>
              ) : null}
            </article>
          )) : rows.map((item) => {
            const copy = togetherCopy(item);
            return (
              <article className="help-mine-card" key={item.application_id || item.help_request_id}>
                <AccessibleText className="help-mine-title">{item.task}</AccessibleText>
                <span className="help-status">{copy.badge}</span>
                <AccessibleText className="help-mine-meta">{copy.meta}</AccessibleText>
                {copy.line ? <AccessibleText className="help-mine-more">{copy.line}</AccessibleText> : null}
                {copy.cancel ? (
                  <div className="help-mine-cancel">
                    <HelpPress className="notice-ghost" label="신청 취소" onActivate={() => setConfirmItem({ ...item, kind: 'apply' })} />
                    <AccessibleText className="help-mine-until">{copy.until}</AccessibleText>
                  </div>
                ) : null}
              </article>
            );
          })}
          {!failed && rows.length === 0 ? (
            <AccessibleText className="notice-empty">
              {tab === 'recruit' ? '아직 모집한 품앗이가 없어요' : '아직 함께할 품앗이가 없어요'}
            </AccessibleText>
          ) : null}
          {failed ? (
            <AccessibleText className="notice-empty">품앗이를 불러오지 못했어요. 잠시 뒤 다시 눌러 주세요.</AccessibleText>
          ) : null}
        </div>
        <AccessibleText className="help-hint">※ [신청 취소]는 작업일 전날 저녁 6시까지 · 그 뒤에는 이장님께 말씀해 주세요</AccessibleText>
        <div className="help-mine-close">
          <HelpPress className="notice-ghost" label="닫기" onActivate={() => goToScreen('E-01')} />
        </div>
      </div>
      {/* 저장 실패 팝업이 떠 있는 동안은 확인 팝업을 숨긴다. 대화창이 겹치면 무응답 시간을 세지 않는다. */}
      {confirmItem && !saveFail ? (
        <div className="help-dialog-layer" role="presentation">
          <div className="home-modal" role="dialog" aria-modal="true">
            <AccessibleText className="home-modal-title">
              {confirmItem.kind === 'recruit' ? '모집을 취소할까요?' : '신청을 취소할까요?'}
            </AccessibleText>
            <AccessibleText className="home-modal-guide">
              {`${confirmItem.task} · ${toKoreanDate(confirmItem.work_date)} ${confirmItem.time_slot?.code ? slotLabel(confirmItem.time_slot.code) : ''}`.trim()}
            </AccessibleText>
            <AccessibleText className="home-modal-caption">
              {confirmItem.kind === 'recruit' ? '취소하면 모집 글이 내려가요' : '취소하면 다른 분이 신청할 수 있어요'}
            </AccessibleText>
            <div className="common-modal-actions">
              <HelpPress className="notice-ghost common-outline" label="아니요" onActivate={() => setConfirmItem(null)} />
              <HelpPress className="notice-primary" label="네, 취소할래요" disabled={cancelling} onActivate={confirmCancel} />
            </div>
          </div>
        </div>
      ) : null}
      {/* [나중에 하기]는 팝업만 닫는다. 취소 확인 팝업으로 돌아간다. */}
      <SaveFailedPopup
        open={Boolean(saveFail)}
        checking={Boolean(saveFail?.checking)}
        onCheck={recheckCancel}
        onLater={() => {
          setSaveFail(null);
          pendingRef.current = null;
        }}
      />
      {reportItem ? (
        <HelpResultReport
          request={reportItem.item}
          correcting={reportItem.correcting}
          onClose={() => setReportItem(null)}
          onSaved={(saved) => {
            if (!saved?.help_request_id) return;
            setRecruit((list) => list.map((item) => (
              item.help_request_id === saved.help_request_id
                ? {
                  ...item,
                  status: { code: 'COMPLETED', label: '완료' },
                  correctable_until: saved.correctable_until ?? null,
                }
                : item
            )));
          }}
        />
      ) : null}
      {cancelDone ? (
        <div className="help-dialog-layer" role="presentation">
          <div className="home-modal" role="dialog" aria-modal="true">
            <AccessibleText className="home-modal-title">
              {cancelDone.kind === 'recruit' ? '모집을 취소했어요' : '신청을 취소했어요'}
            </AccessibleText>
            <AccessibleText className="home-modal-guide">
              {`${cancelDone.task} · ${toKoreanDate(cancelDone.work_date)}`.trim()}
            </AccessibleText>
            <HelpPress className="notice-primary" label="확인" onActivate={() => setCancelDone(null)} />
          </div>
        </div>
      ) : null}
      {errorKind ? (
        <div className="help-dialog-layer" role="presentation">
          <div className="home-modal" role="dialog" aria-modal="true">
            <AccessibleText className="home-modal-title">
              {errorKind === 'processed' ? '이미 처리된 일이에요' : errorKind === 'deadline' ? '취소 마감이 지났어요' : errorKind === 'version' ? '그사이 내용이 바뀌었어요' : '신청을 취소하지 못했어요'}
            </AccessibleText>
            <AccessibleText className="home-modal-guide">
              {errorText || (errorKind === 'processed'
                ? '완료된 내용을 다시 처리할 수 없어요.'
                : errorKind === 'deadline'
                  ? '작업일 전날 저녁 6시가 지났어요.'
                  : errorKind === 'version'
                    ? '목록을 다시 확인한 뒤 취소해 주세요.'
                    : '잠시 뒤 다시 눌러 주세요.')}
            </AccessibleText>
            <HelpPress
              className="notice-primary"
              label={errorKind === 'processed' ? '현재 상태 보기' : '확인'}
              onActivate={() => {
                setErrorKind('');
                setErrorText('');
                setReloadKey((key) => key + 1);
              }}
            />
          </div>
        </div>
      ) : null}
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
