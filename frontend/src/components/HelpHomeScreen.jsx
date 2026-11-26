import { useEffect, useMemo, useRef, useState } from 'react';
// RUN008 타일 아이콘 — Figma 'Centered symbol / 224' 그대로 내보낸 224×224 SVG
// 11/19: 달력보기 타일을 「내 품앗이」(E-10 입구)로 바꿈 — 달력 아이콘 대신 확인표 아이콘
import mineIcon from '../assets/photo/tile-mine.svg';
import handshakeIcon from '../assets/photo/tile-together.svg';
import recruitIcon from '../assets/photo/tile-recruit.svg'; // 시안: 사람+플러스 (확성기 아님)
import AccessibleText from '../AccessibleText';
import { cancelHelpApplication, cancelHelpRequest, getHelpRequests, getMyHelpApplications, getMyHelpRequest, getMyHelpRequests } from '../api/kiosk';
import { ensureSession } from '../ensureSession';
// 자막·넘김 값은 키오스크 AI 에 있다. 화면이 시연 폴더를 가져오지 않는다.
import { addCaption } from '../kiosk/ai/captions';
import { clearAiHandoff, readAiHandoff } from '../kiosk/ai/aiHandoff';
import { clearHelpDraft } from '../draftGuard';
import { goIfMember, isMember } from '../guestAccess';
import { helpCancelErrorView } from '../kiosk/face/helpCancelError';
import { canCancelHelp, canCorrectHelpResult, dateWithWeekday, helpCancelDeadline, helpTimeText, isPastWorkDate, toKoreanDate, toKstMonthDay, weekdayFromIso } from '../helpFormat';
import { HELP_CREATED_KEY } from '../kioskSession';
import { BUTTON_ONLY_LINE } from '../kiosk/ai/keywordConfig';
import { useEntryGuide, useSpokenLines } from '../kiosk/speech/announce';
import { isSaveUnknown, recheckSave } from '../kiosk/saveFailure';
import { setMineReportOpen } from '../kiosk/help/mineBack';
import { mineSpokenLines } from '../kiosk/help/mineSpeech';
import usePressFeedback from '../usePressFeedback';
import { PinIcon, StatusPopup } from './HelpTogetherScreen';
import { pageWindow } from '../kiosk/market/marketLine';
import HelpPress from './HelpPress';
import HelpResultReport from './HelpResultReport';
import MyPumasiDetail from './MyPumasiDetail';
import NoticeShell from './NoticeShell';
import SaveFailedPopup from './SaveFailedPopup';

function TileIcon({ src }) {
  return <img className="help-tile-icon" src={src} alt="" />;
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

export function HelpBoard() {
  const [items, setItems] = useState([]);
  const [failed, setFailed] = useState(false);
  useSpokenLines(failed, ['품앗이를 불러오지 못했어요. 잠시 뒤 다시 눌러 주세요.']);

  useEffect(() => {
    let alive = true;
    // 왜(11/19): 달력보기를 뺐으므로 달력 표시용 내 지원 목록은 더 받지 않는다. 타일 숫자는 모집 목록만 쓴다.
    ensureSession()
      .then(() => getHelpRequests({ limit: 20, include_full: true }))
      .then((list) => {
        if (!alive) return;
        setItems(list?.items ?? []);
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
  const applied = active.reduce((sum, item) => sum + (Number(item.applied_count) || 0), 0);

  return (
    <>
      <div className="help-tiles-plate" aria-hidden="true" />
      <div className="help-tiles help-tiles--three">
        <HelpTile
          label="모집하기"
          caption={member ? `품앗이 ${active.length}건` : '일손을 구해요'}
          icon={<TileIcon src={recruitIcon} />}
          // 새 모집은 빈 초안부터 — 지난 입력(예: 심기·11월 11일)이 남지 않게 한다. ISSUE-018 (11/09)
          onActivate={() => { clearHelpDraft(); goIfMember('E-02', { entry: 'help' }); }} // 취소하면 품앗이 홈
        />
        <HelpTile
          label="함께하기"
          caption={member ? `참여 ${applied}명` : '이웃을 도와요'}
          icon={<TileIcon src={handshakeIcon} />}
          onActivate={() => goIfMember('E-06', { entry: 'help' })} // 취소하면 품앗이 홈
        />
        {/* 11/19 동윤 결정: 달력보기 → 「내 품앗이 / 확인해요」. 내 품앗이(E-10)에 터치로 들어갈 입구가 없었다.
            비회원은 다른 타일과 같이 본인 확인 뒤 E-10 으로 간다(goIfMember). */}
        <HelpTile
          label="내 품앗이"
          caption="확인해요"
          icon={<TileIcon src={mineIcon} />}
          onActivate={() => goIfMember('E-10', { entry: 'help' })}
        />
      </div>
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

function supportCount(item) {
  if (typeof item?.applied_count === 'number') return item.applied_count;
  if (Array.isArray(item?.applicants)) return item.applicants.length;
  return null;
}

function attendedCount(item) {
  if (typeof item?.attended_count === 'number') return item.attended_count;
  if (!Array.isArray(item?.applicants)) return null;
  const known = item.applicants.filter((row) => row.attended === true);
  return known.length ? known.length : null;
}

function cameLine(item) {
  const came = attendedCount(item);
  const day = toKstMonthDay(item?.reported_at || item?.completed_at || item?.result_reported_at);
  const head = came == null ? '결과를 알렸어요' : `${came}분 오셨어요`;
  return day ? `${head} (${day} 알림)` : head;
}

// 왜: 시안 S-18c 는 카드 오른쪽에 상태 버튼 하나만 둔다
function recruitView(item) {
  const slot = helpTimeText(item); // 11/12: 시작·끝 시간이 있으면 그 시간, 없으면 오전·오후·하루
  const place = typeof item.place === 'string' ? item.place : '';
  const meta = [toKoreanDate(item.work_date), slot, place].filter(Boolean).join(' · ');
  const support = supportCount(item);
  const supportLine = support == null ? '' : `지원 ${support}분`;
  if (canCorrectHelpResult(item)) {
    return {
      meta,
      line: cameLine(item),
      label: '고치기',
      go: true,
      kind: 'correct',
      until: toKstMonthDay(item.correctable_until) ? `${toKstMonthDay(item.correctable_until)}까지` : '',
    };
  }
  if (item.status?.code === 'COMPLETED') {
    return { meta, line: cameLine(item), label: '알림 완료', go: false };
  }
  if (isPastWorkDate(item.work_date)) {
    return {
      meta,
      line: ['작업일이 지났어요', supportLine].filter(Boolean).join(' · '),
      label: '결과 알리기',
      go: true,
      kind: 'report',
    };
  }
  return {
    meta,
    line: [supportLine, '작업일 전'].filter(Boolean).join(' · '),
    label: '모집 중',
    go: false,
  };
}

function togetherCopy(item) {
  const slot = helpTimeText(item); // 11/12: 시작·끝 시간이 있으면 그 시간, 없으면 오전·오후·하루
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

// 왜: Figma S-18c 큰글씨(11/13) 한 쪽 3장(888×240). 함께할 일도 같은 장수·카드 크기다.
const RECRUIT_PAGE_SIZE = 3;
const TOGETHER_PAGE_SIZE = 3;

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

function MineScreen({ fontSizeMode, onToggleFontSize }) {
  // 음성으로 연 탭·결과 보고는 처음 한 번만 읽고 지운다.
  const [tab, setTab] = useState(() => (readMineHandoff()?.tab === 'together' ? 'together' : 'recruit'));
  const [minePage, setMinePage] = useState(0);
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
    ? `${confirmItem.task} · ${toKoreanDate(confirmItem.work_date)} ${helpTimeText(confirmItem)}`.trim()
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
  // 11/13 큰글씨(Figma S-18-C_N7): 취소 완료는 팝업 대신 목록 아래 띠로 잠깐 보여 준다
  useEffect(() => {
    if (!cancelDone) return undefined;
    const timer = window.setTimeout(() => setCancelDone(null), 6000);
    return () => window.clearTimeout(timer);
  }, [cancelDone]);
  useSpokenLines(Boolean(errorKind), [errorTitle, errorGuide]);
  useSpokenLines(failed, ['품앗이를 불러오지 못했어요. 잠시 뒤 다시 눌러 주세요.']);
  const [cancelling, setCancelling] = useState(false);
  // setState 는 비동기라 연타가 cancelling 보다 먼저 들어온다. 동기 잠금으로 막는다.
  const isSubmittingRef = useRef(false);
  // 저장 실패 팝업. checking 동안은 버튼을 잠근다.
  const [saveFail, setSaveFail] = useState(null);
  // 왜: 내 품앗이는 버튼으로만 쓴다(11/15 PM 확정 C안). 들어오면 안내 한 줄을 한 번만 읽는다.
  //     팝업(취소 확인·실패·결과 알리기)이 떠 있으면 그 멘트가 먼저다. 팝업이 닫힌 뒤 아직 못 읽었으면 그때 한 번 읽는다
  const entry = useEntryGuide(BUTTON_ONLY_LINE);
  // 왜(11/19): 카드를 누르면 그 품앗이 상세 팝업(내 정보 신청 내역과 같은 팝업)을 띄운다. { kind: 'recruit'|'together', item }
  const [detailItem, setDetailItem] = useState(null);
  const detailBackRef = useRef(null);
  // 왜: 상세 팝업은 row 가 바뀌면 다시 불러온다. 그릴 때마다 새 객체를 만들면 「불러오고 있어요」에서 멈춘다 → 한 번만 만든다.
  const detailRow = useMemo(() => (detailItem?.kind === 'together' ? {
    id: detailItem.item.application_id || '',
    title: detailItem.item.task || '',
    referenceDate: detailItem.item.work_date || '',
  } : null), [detailItem]);
  // 왜(11/26): 아래 탭·쪽 안내로 바꿈 — 예전엔 들어올 때 버튼 안내 한 줄만 읽었다
  // 다시 보낼 때 처음 보낸 취소를 그대로 쓴다.
  const pendingRef = useRef(null);
  const [reportItem, setReportItem] = useState(null);
  // 결과 알리기·상세 팝업이 열려 있는 동안 [뒤로]는 목록으로만 (kiosk/help/mineBack)
  useEffect(() => {
    const open = Boolean(reportItem || detailItem);
    setMineReportOpen(open);
    if (!open) return undefined;
    // 상세 팝업은 안의 확인 팝업부터 한 단계씩 닫는다(backRef). 결과 알리기는 목록으로.
    const back = () => {
      if (detailItem) {
        if (!detailBackRef.current?.()) setDetailItem(null);
        return;
      }
      setReportItem(null);
    };
    window.addEventListener('kiosk-mine-report-back', back);
    return () => {
      window.removeEventListener('kiosk-mine-report-back', back);
      setMineReportOpen(false);
    };
  }, [reportItem, detailItem]);
  const [ready, setReady] = useState(false);
  // 왜(11/26): 방금 바뀐 것이 탭인지 쪽인지 — 탭이면 탭 건수, 쪽이면 「3쪽 중 2쪽이에요」만 읽는다
  const [speakWhat, setSpeakWhat] = useState('tab');

  useEffect(() => {
    const onTab = (event) => {
      const detail = event.detail || {};
      if (detail.tab === 'recruit' || detail.tab === 'together') { setTab(detail.tab); setSpeakWhat('tab'); }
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
    const view = helpCancelErrorView(error);
    if (!view) return;
    setConfirmItem(null);
    setErrorText(view.guide);
    setErrorKind(view.kind);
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
  const pageSize = tab === 'recruit' ? RECRUIT_PAGE_SIZE : TOGETHER_PAGE_SIZE;
  const view = pageWindow(rows, minePage, pageSize);
  const pageRows = view.items;

  // 11/26 내 품앗이 읽어 주는 말 — 화면 이름·설명(처음 한 번) → 탭 건수 → 버튼 안내(처음 한 번, entry)
  // 왜: 버튼으로만 쓰는 화면이라 무엇이 있는지 소리로 알려 준다. 카드 내용은 옆 사람이 들을 수 있어 개수만(동동 결정)
  const reportCount = recruit.filter((item) => {
    const card = recruitView(item);
    return card.go && card.kind === 'report';
  }).length;
  // 왜: 탭·쪽이 바뀔 때만 새로 만든다. 취소 뒤 목록을 다시 받아 건수가 바뀌어도 다시 읽지 않는다
  //     (「신청을 취소했어요」 소리를 끊지 않게). 다음에 탭을 누르면 새 건수로 읽는다
  const mineLines = useMemo(() => (ready && !failed ? mineSpokenLines({
    tab,
    count: rows.length,
    reportCount,
    page: view.page,
    pageCount: view.count,
    what: speakWhat,
    intro: !entry.done, // 들어와 처음 안내를 아직 못 읽었으면 화면 이름·설명을 앞에 붙임
  }) : []), [ready, failed, tab, view.page, speakWhat]); // eslint-disable-line react-hooks/exhaustive-deps
  // 왜: 결과 알리기 전체 화면이 떠 있으면 그 화면 멘트가 먼저 — 목록 안내는 닫힌 뒤 읽는다.
  //     상세·취소 확인 팝업은 넣지 않는다 — 넣으면 팝업을 닫을 때마다 건수를 다시 읽는다(팝업 소리가 알아서 앞선다)
  //     목록을 받기 전(ready 전)에 켜면 버튼 안내만 먼저 읽혀 버린다 → 목록을 받은 뒤 한 번에 읽는다. 불러오기 실패면 실패 멘트가 따로 읽는다
  useSpokenLines(ready && !failed && !reportItem && !reportAsk, mineLines, { entry });

  // 결과 알리기·고치기는 내 품앗이 목록 대신 전체 화면으로 연다 (Figma ⑦ S-18-R 큰글씨)
  if (reportItem) {
    return (
      <HelpResultReport
        request={reportItem.item}
        correcting={reportItem.correcting}
        fontSizeMode={fontSizeMode}
        onToggleFontSize={onToggleFontSize}
        onClose={() => setReportItem(null)}
        onReload={() => { setReportItem(null); setReloadKey((key) => key + 1); }}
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
    );
  }

  const switchTab = (next) => { setTab(next); setMinePage(0); setCancelDone(null); setDetailItem(null); setSpeakWhat('tab'); };
  // 왜(11/26): 쪽을 넘기면 「3쪽 중 2쪽이에요」를 읽는다
  const turnPage = (next) => { setMinePage(next); setSpeakWhat('page'); };

  return (
    <NoticeShell
      screen="E-10"
      tone="together"
      title="내 품앗이"
      guide="내가 모집한 일과 함께할 일을 봐요."
      fontSizeMode={fontSizeMode}
      onToggleFontSize={onToggleFontSize}
      overlay={(
        <>
          {/* 11/19 카드를 누르면 품앗이 상세 — 내 정보 > 내 신청 내역 [상세 내역]과 같은 팝업(S-35h1) */}
          {detailItem ? (
            <MyPumasiDetail
              row={detailRow}
              recruitId={detailItem.kind === 'recruit' ? detailItem.item.help_request_id : null}
              backRef={detailBackRef}
              onClose={() => setDetailItem(null)}
              onCancelled={() => {
                // 상세에서 신청을 취소하면 목록 아래 띠로 알리고 목록을 다시 받는다(목록 [신청 취소]와 같은 결과)
                setCancelDone({ ...detailItem.item, kind: 'apply' });
                setDetailItem(null);
                setReloadKey((key) => key + 1);
              }}
            />
          ) : null}
          {/* S-18-C_N4 신청을 취소할까요? — 저장 확인 팝업이 떠 있는 동안은 숨긴다 */}
          {confirmItem && !saveFail ? (
            <StatusPopup
              mark={false}
              title={cancelTitle}
              desc={`${cancelGuide}\n${cancelCaption}`}
              actions={[
                { label: '아니요', light: true, onActivate: () => setConfirmItem(null) },
                { label: '네, 취소할래요', danger: true, disabled: cancelling, onActivate: confirmCancel },
              ]}
            />
          ) : null}
          {/* S-18-Cd 마감 지남 · S-18-Cp 이미 처리 · 그 밖의 취소 실패 */}
          {errorKind ? (
            <StatusPopup
              title={errorTitle}
              desc={errorKind === 'deadline' && !errorText ? '작업일 전날 저녁 6시가 지났어요.\n이장님께 말씀해 주세요.' : (errorKind === 'processed' && !errorText ? '완료된 내용은 다시 처리할 수 없어요.\n현재 상태를 확인해 주세요.' : errorGuide)}
              actions={[{
                label: errorKind === 'processed' ? '현재 상태 보기' : '확인',
                onActivate: () => {
                  setErrorKind('');
                  setErrorText('');
                  setReloadKey((key) => key + 1);
                },
              }]}
            />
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
        </>
      )}
    >
      {/* 11/13 큰글씨 (Figma ⑦ S-18c·S-18c2·S-18d): 탭 434×96 · 카드 888×240 한 쪽 3장 · 안내 한 줄 · 쪽 넘김 110 */}
      <section className="tg-card tg-big mine-big" data-geometry-lock>
        <div className="mine-tabs">
          <HelpPress
            className={tab === 'recruit' ? 'mine-tab is-on' : 'mine-tab'}
            label="내가 모집한 일"
            onActivate={() => switchTab('recruit')}
          />
          <HelpPress
            className={tab === 'together' ? 'mine-tab is-on' : 'mine-tab'}
            label="내가 함께할 일"
            onActivate={() => switchTab('together')}
          />
        </div>
        <ul className="mine-list">
          {tab === 'recruit' ? pageRows.map((item) => {
            const card = recruitView(item);
            return (
              <MineCard
                key={item.help_request_id}
                item={item}
                onOpen={() => setDetailItem({ kind: 'recruit', item })}
                action={card.go ? { label: card.label, onActivate: () => setReportItem({ item, correcting: card.kind === 'correct' }) } : null}
                state={card.go ? '' : card.label}
                until={card.until}
              />
            );
          }) : pageRows.map((item) => {
            const copy = togetherCopy(item);
            return (
              <MineCard
                key={item.application_id || item.help_request_id}
                item={item}
                onOpen={() => setDetailItem({ kind: 'together', item })}
                action={copy.cancel ? { label: '신청 취소', light: true, onActivate: () => setConfirmItem({ ...item, kind: 'apply' }) } : null}
                state={copy.cancel ? '' : copy.badge}
                until={copy.until}
              />
            );
          })}
        </ul>
        {!failed && ready && rows.length === 0 ? (
          <AccessibleText className="mine-empty">
            {tab === 'recruit' ? '아직 모집한 품앗이가 없어요' : '아직 함께할 품앗이가 없어요'}
          </AccessibleText>
        ) : null}
        {failed ? (
          <AccessibleText className="mine-empty">{'품앗이를 불러오지 못했어요.\n잠시 뒤 다시 눌러 주세요.'}</AccessibleText>
        ) : null}
        {cancelDone ? (
          <AccessibleText className="mine-toast" role="status">{`✓ ${doneTitle}`}</AccessibleText>
        ) : (
          <AccessibleText className="mine-note">
            {tab === 'recruit'
              ? '결과 알리기는 작업일이 지난 뒤 · 고치기는 알린 뒤 7일 안'
              : '신청 취소는 작업일 전날 저녁 6시까지예요'}
          </AccessibleText>
        )}
        <div className="tg-actions mine-pager">
          <HelpPress className="tg-btn is-light" label="◀ 앞 쪽" disabled={view.page <= 0} onActivate={() => turnPage(view.page - 1)} />
          <AccessibleText className="mine-page">{`${view.page + 1} / ${Math.max(1, view.count)}쪽`}</AccessibleText>
          <HelpPress className="tg-btn is-light" label="다음 쪽 ▶" disabled={view.page >= view.count - 1} onActivate={() => turnPage(view.page + 1)} />
        </div>
      </section>
    </NoticeShell>
  );
}

// 일 카드 888×240 (Figma ⑦ S-18c) — 날짜 칸 180×208 · 할 일 52 · 장소 38 · 오른쪽 버튼 236×100 또는 상태 알약
// 왜: 함께하기 목록 카드(TogetherCard)와 같은 결. 오른쪽 버튼(결과 알리기·고치기·신청 취소)은 따로 누른다.
// 11/19: 왼쪽(날짜·할 일·장소)을 누르면 그 품앗이 상세가 열린다 — 예전엔 눌러도 아무 일이 없었다.
function MineCard({ item, action, state, until, onOpen }) {
  const day = String(item.work_date || '').slice(0, 10);
  const [, m, d] = day.split('-');
  const place = typeof item.place === 'string' ? item.place : '';
  const label = [item.task, day ? dateWithWeekday(day) : '', place, state].filter(Boolean).join(', ');
  const { pressed, handlers } = usePressFeedback(onOpen);
  return (
    <li className="mine-item">
      <article className="mine-card">
        <button
          type="button"
          className={`mine-open${pressed ? ' is-pressed' : ''}`}
          aria-label={`${label}, 자세히 보기`}
          disabled={!onOpen}
          {...handlers}
        >
          <span className="tg-big-date mine-date" aria-hidden="true">
            <span className="tg-big-date-month">{m ? `${Number(m)}월` : ''}</span>
            <span className="tg-big-date-day">{d ? Number(d) : ''}</span>
            <span className="tg-big-date-week">{day ? weekdayFromIso(day) : ''}</span>
          </span>
          <span className="mine-copy">
            <AccessibleText as="span" className="mine-task">{item.task}</AccessibleText>
            {place ? <span className="tg-big-place mine-place"><PinIcon /><AccessibleText as="span">{place}</AccessibleText></span> : null}
          </span>
        </button>
        <span className={`mine-side${until ? ' has-until' : ''}`}>
          {action ? (
            <HelpPress className={`tg-btn mine-go${action.light ? ' is-light' : ''}`} label={action.label} onActivate={action.onActivate} />
          ) : (
            <span className="mine-state">{state}</span>
          )}
          {action && until ? <AccessibleText className="mine-until">{until}</AccessibleText> : null}
        </span>
      </article>
    </li>
  );
}

export default function HelpHomeScreen({ mode = 'home', fontSizeMode, onToggleFontSize }) {
  const isMine = mode === 'mine';

  useEffect(() => {
    if (isMine && !isMember()) goIfMember('E-10');
  }, [isMine]);

  // 11/13 큰글씨: 내 품앗이는 품앗이 첫 화면 위 팝업이 아니라 함께하기처럼 전체 화면이다 (Figma ⑦)
  if (isMine) return <MineScreen fontSizeMode={fontSizeMode} onToggleFontSize={onToggleFontSize} />;

  return (
    <NoticeShell
      screen="E-01"
      tone="tiles"
      title="품앗이"
      guide="이웃과 일손을 나눠보세요."
      note={isMember() ? '' : '자세히 보기와 신청은\n로그인 후 이용할 수 있어요.'}
      fontSizeMode={fontSizeMode}
      onToggleFontSize={onToggleFontSize}
    >
      <div className="help-home">
        <HelpBoard />
      </div>
    </NoticeShell>
  );
}
