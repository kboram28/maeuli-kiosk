import { useEffect, useRef, useState } from 'react';
import AccessibleText from '../AccessibleText';
import { ApiError } from '../api/client';
import { deleteFaceRegistration, getCategoryValues, getMyHelpBalance, getMyMarketRequests, getMyProfile, getNotice, removeNoticeInterest, removeWelfareInterest, saveCategoryValue, saveConsent } from '../api/kiosk';
import { reopenIdentity } from '../guestAccess';
import { toKoreanDate, weekdayFromIso, weekdayShort } from '../helpFormat';
import { FACE_ON } from '../kiosk/face/faceConfig';
import { loadMyApplicationBundle } from '../kiosk/face/myApplications';
import { applicationCounts, filterRows, formatWon, marketRowTitle, marketVisitBox, nearestUpcoming, WHEN_SUFFIX } from '../kiosk/face/myApplicationRows';
import { MY_INFO_PANEL_EVENT, MY_INFO_PANEL_KEY, myInfoBackTarget, setMyInfoBackHandler, setMyInfoInner } from '../kiosk/face/myInfoNav';
import { faceManageEntry, myInfoView } from '../kiosk/face/myInfoView';
import { helpBalanceFromApi, profileFromApi } from '../kiosk/face/myInfoFacts';
import { pageWindow } from '../kiosk/market/marketLine';
import { answerOf, answerPayload, chipOf, findFact, hasWelfareConsent, mergeFact, rememberWelfareConsent, WELFARE_FACTS } from '../kiosk/face/welfareFacts'; // 11/25 S-35r [바꾸기]
import { planPinRequired } from '../kiosk/face/pinRequired';
import { BUTTON_ONLY_LINE } from '../kiosk/ai/keywordConfig';
import { announce, useEntryGuide, useSpokenLines } from '../kiosk/speech/announce';
import { AFTER_LOGIN_KEY, FACE_REGISTERED_KEY, IDENTITY_METHOD_KEY, MEMBER_NAME_KEY, NOTICE_ID_KEY, NOTICE_RETURN_KEY, NOTICE_VERSION_KEY, SESSION_ID_KEY, WELFARE_ID_KEY, WELFARE_RETURN_KEY } from '../kioskSession';
import { goToScreen } from '../screenFlow';
import FaceDeletePopup from './FaceDeletePopup';
import HelpPress from './HelpPress';
import MyMarketDetail from './MyMarketDetail';
import MyPumasiDetail from './MyPumasiDetail';
import PhotoShell from './PhotoShell';
import { WelfareAnswerPopup, WelfareConsentPopup } from './WelfareFactPopup';
import { qtyText } from '../marketCart'; // 왜(11/24): 계란은 「1판」

// A-09 내 정보. 화면 번호는 하나고, 안쪽 패널만 바꾼다. (S-35 1382:8379)
// hub → edit(S-35n) → editList(S-35p) → profile(S-35q) · help(S-35t)
// hub → history · welfare(S-35r). 얼굴 관리는 edit 안에서 face 로 연다.
// 다른 화면을 갔다 오면 이 패널만 복원한다. 얼굴 등록 뒤는 edit, 복지 상세 뒤는 welfare.
const RETURN_PANELS = new Set(['face', 'history', 'edit', 'welfare']);

const TABS = [
  { id: 'ALL', label: '전체' },
  { id: 'PUMASI', label: '품앗이' },
  { id: 'MARKET', label: '공동구매' },
  { id: 'EQUIPMENT', label: '농기계' },
];

// 왜(11/19 큰글씨): 줄이 112 → 196 으로 커져 한 쪽에 3줄 (내 품앗이·함께하기 큰글씨와 같은 장수)
const HISTORY_PAGE = 3;
const WELFARE_PAGE = 2;
// 왜: 방문 본문 1136에서 위아래 32를 빼면 1072. 품목 카드 178에 간격 32를 더하면 210, 쪽 넘김 128. 4장=968이라 들어가고 5장=1178이라 넘친다.
const VISIT_PAGE_SIZE = 4;

// S-35r 맞춤 안내 줄(WELFARE_FACTS)은 kiosk/face/welfareFacts.js — 11/25 [바꾸기] 구현 때 옮김

const CHIP = { PUMASI: '품앗이', MARKET: '공동구매', EQUIPMENT: '농기계' };

function takeReturnPanel() {
  const value = window.sessionStorage.getItem(MY_INFO_PANEL_KEY);
  window.sessionStorage.removeItem(MY_INFO_PANEL_KEY);
  return RETURN_PANELS.has(value) ? value : 'hub';
}

function kstToday() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date());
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

// S-35 저장한 소식. 허브 세 번째 칸만 북마크.
function BookmarkMark() {
  return (
    <svg viewBox="0 0 96 96" aria-hidden="true">
      <path d="M28 16h40a6 6 0 0 1 6 6v58L48 64 22 80V22a6 6 0 0 1 6-6z" fill="none" stroke="currentColor" strokeWidth="6" strokeLinejoin="round" />
    </svg>
  );
}

// 11/25 저장한 소식 카드의 종류 글자 (공지·복지가 한 목록에 섞인다)
const SAVED_KIND = { NOTICE: '공지', WELFARE: '복지' };

function interestSavedLabel(savedAt) {
  const text = String(savedAt || '');
  const day = text.replace(/ 관심 등록$/, '');
  if (day && day !== text) return `관심 등록 ${day}`;
  return text || '관심 등록';
}

function lineAmount(line) {
  const qty = line.quantity != null ? qtyText(line.name, line.quantity) : '';
  return [line.unit, qty].filter(Boolean).join(' · ');
}

// 11/19 큰글씨 (Figma S-35h 큰글씨 · 내 품앗이 E-10 카드와 같은 결)
// 줄 952×196 — 날짜 칸 150×164(월·일·요일) · 분류·상태 칩 26 · 제목 46 · 일정 34 · [상세 내역] 208×96 입체
function HistoryRow({ row, onOpen }) {
  // 왜: 품앗이·공동구매만 상세 팝업을 연다. 농기계는 상세가 없어 버튼을 비활성으로 둔다.
  const canOpen = (row.category === 'MARKET' || row.category === 'PUMASI') && onOpen;
  const day = String(row.referenceDate || '').slice(0, 10);
  const [, m, d] = day.includes('-') ? day.split('-') : [];
  const title = row.category === 'MARKET' ? marketRowTitle(row) : row.title;
  return (
    <article className="my-hist-row">
      <span className="tg-big-date my-hist-date" aria-hidden="true">
        <span className="tg-big-date-month">{m ? `${Number(m)}월` : ''}</span>
        <span className="tg-big-date-day">{d ? Number(d) : '–'}</span>
        <span className="tg-big-date-week">{d ? weekdayFromIso(day) : ''}</span>
      </span>
      <span className="my-hist-copy">
        <span className="my-hist-tags">
          <AccessibleText as="span" className="my-hist-kind">{CHIP[row.category]}</AccessibleText>
          {row.statusLabel ? <AccessibleText as="span" className="my-hist-state">{row.statusLabel}</AccessibleText> : null}
        </span>
        <AccessibleText as="strong">{title}</AccessibleText>
        {whenLine(row) ? <AccessibleText as="span">{whenLine(row)}</AccessibleText> : null}
      </span>
      <HelpPress className="my-hist-detail" label="상세 내역" disabled={!canOpen} onActivate={canOpen ? onOpen : undefined} />
    </article>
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
  // true 면 P-20(등록되어 있음). false 면 P-17 기본 문구.
  const [faceNotice, setFaceNotice] = useState(false);
  const [busy, setBusy] = useState(false);
  const [deleteError, setDeleteError] = useState(false);
  const isSubmittingRef = useRef(false);
  const [method, setMethod] = useState(() => window.sessionStorage.getItem(IDENTITY_METHOD_KEY));
  const [panel, setPanel] = useState(takeReturnPanel);
  const [filter, setFilter] = useState('ALL');
  const [histPage, setHistPage] = useState(0);
  const [rows, setRows] = useState(null);
  const [listError, setListError] = useState(false);
  const [welfareRows, setWelfareRows] = useState(null);
  const [welfarePage, setWelfarePage] = useState(0);
  const [welfareError, setWelfareError] = useState(false);
  const [removeErrorId, setRemoveErrorId] = useState(''); // 11/25 공지·복지가 섞여 row.key(「NOTICE:id」)를 담는다
  const [openErrorKey, setOpenErrorKey] = useState(''); // 11/25 저장한 공지가 게시 끝남 등으로 안 열릴 때 그 카드
  const openingRef = useRef(false);
  // 11/25 S-35r 맞춤 안내 값 (GET /api/me/category-values). null = 아직 안 받음
  const [facts, setFacts] = useState(null);
  const [factsFailed, setFactsFailed] = useState(false); // S-35rb 불러오지 못함 → [바꾸기] 잠금
  const [consentFor, setConsentFor] = useState(null); // P-21 을 연 줄 (동의 뒤 P-22 로 이어짐)
  const [consentError, setConsentError] = useState(false);
  const [pickFor, setPickFor] = useState(null); // P-22 를 연 줄
  const [factBusy, setFactBusy] = useState(false);
  const [factErrorCode, setFactErrorCode] = useState(''); // S-35ra 저장 실패 줄 (field_code)
  const factBusyRef = useRef(false); // 연타 막기 (setState 보다 먼저 막는다)
  const [visit, setVisit] = useState(null);
  const [visitPage, setVisitPage] = useState(0);
  const [marketVisits, setMarketVisits] = useState(null);
  const [profile, setProfile] = useState(null);
  const [profileError, setProfileError] = useState(false);
  const [balance, setBalance] = useState(null);
  const [balanceError, setBalanceError] = useState(false);
  // 신청 내역과 복지 관심이 같은 GET /api/me/applications 를 한 번만 쓴다.
  const bundleRef = useRef(null);
  const detailBackRef = useRef(null);
  const [detail, setDetail] = useState(null);
  const [historyTick, setHistoryTick] = useState(0);
  const bundleFlight = useRef(null);
  const removingRef = useRef(false);
  const panelRef = useRef(panel);
  panelRef.current = panel;
  // 신청 내역을 연 곳. sessionStorage 는 쓰지 않는다. 도움 기록에서만 'help'.
  const historyFrom = useRef('hub');
  const name = window.sessionStorage.getItem(MEMBER_NAME_KEY) || '';
  const view = myInfoView({ faceOn: FACE_ON, method, registered });
  const shown = rows ? filterRows(rows, filter) : [];
  const counts = applicationCounts(rows || []);
  const nearest = rows ? nearestUpcoming(shown, kstToday()) : null;
  const marketBox = rows && filter === 'MARKET' ? marketVisitBox(rows, marketVisits, kstToday()) : null;
  const pageCount = Math.max(1, Math.ceil(shown.length / HISTORY_PAGE));
  const safePage = Math.min(histPage, pageCount - 1);
  const pageRows = shown.slice(safePage * HISTORY_PAGE, safePage * HISTORY_PAGE + HISTORY_PAGE);
  const welfareCount = Math.max(1, Math.ceil((welfareRows || []).length / WELFARE_PAGE));
  const welfareSafe = Math.min(welfarePage, welfareCount - 1);
  const welfareShown = (welfareRows || []).slice(welfareSafe * WELFARE_PAGE, welfareSafe * WELFARE_PAGE + WELFARE_PAGE);
  const welfarePaged = !welfareError && (welfareRows || []).length > WELFARE_PAGE;
  const visitView = pageWindow(visit?.items || [], visitPage, VISIT_PAGE_SIZE);

  useEffect(() => {
    if (!window.sessionStorage.getItem(MEMBER_NAME_KEY)) reopenIdentity('A-09');
  }, []);

  const openHistory = (from) => {
    const fromHelp = from === 'help';
    historyFrom.current = fromHelp ? 'help' : 'hub';
    setFilter(fromHelp ? 'PUMASI' : 'ALL');
    setHistPage(0);
    setPanel('history');
  };

  // 왜(11/16): 내 정보 화면에서 말로 「신청 내역 보여줘」 하면 화면은 그대로, 칸만 바꾼다
  useEffect(() => {
    const onPanel = (event) => {
      const next = event.detail?.panel;
      if (!['hub', 'history', 'welfare'].includes(next)) return; // 왜(11/16): 수정 칸(edit)은 AI 가 열지 않는다(member_request 대화로 감)
      setDetail(null); // 왜(11/16): 상세 팝업이 열려 있으면 닫고 칸을 바꾼다
      if (next === 'history') openHistory('hub'); // 왜(11/16): 버튼 [내 신청 내역]과 같게 「전체」 탭 1쪽부터, [뒤로]는 첫 화면
      else setPanel(next);
    };
    window.addEventListener(MY_INFO_PANEL_EVENT, onPanel);
    return () => window.removeEventListener(MY_INFO_PANEL_EVENT, onPanel);
  }, []);

  useEffect(() => {
    // 왜: 패널이 바뀌면 방문 상세는 1쪽부터 다시 보여 준다.
    window.scrollTo(0, 0);
    document.scrollingElement?.scrollTo(0, 0);
    document.querySelectorAll('.kiosk-frame, .photo-shell').forEach((el) => {
      el.scrollTop = 0;
    });
    setVisitPage(0);
    setMyInfoInner(panel !== 'hub');
    return setMyInfoBackHandler(() => {
      // 왜: 상세·확인 팝업이 열려 있으면 패널은 그대로 두고 팝업만 한 단계 닫는다.
      if (detailBackRef.current?.()) return true;
      const parent = myInfoBackTarget(panelRef.current, historyFrom.current);
      if (!parent) return false;
      setPanel(parent);
      return true;
    });
  }, [panel]);

  useEffect(() => () => setMyInfoInner(false), []);

  useEffect(() => {
    if (panel !== 'history' && panel !== 'welfare') return undefined;
    let gone = false;
    setListError(false);
    setWelfareError(false);
    const ready = bundleRef.current
      ? Promise.resolve(bundleRef.current)
      : (bundleFlight.current || (bundleFlight.current = loadMyApplicationBundle()
        .finally(() => { bundleFlight.current = null; })));
    ready
      .then((bundle) => {
        if (gone) return;
        bundleRef.current = bundle;
        setRows(bundle.rows);
        setWelfareRows(bundle.saved || bundle.welfare); // 11/25 저장한 소식 = 공지 + 복지
      })
      .catch((err) => {
        if (gone) return;
        if (err instanceof ApiError && (err.code === 'SESSION_INVALID' || err.code === 'IDENTITY_REQUIRED')) return;
        setRows([]);
        setWelfareRows([]);
        setListError(true);
        setWelfareError(true);
      });
    return () => {
      gone = true;
    };
  }, [panel, historyTick]);

  // 11/25 S-35r 맞춤 안내 값 읽기 — 복지 관심을 열 때마다 새로 받는다. 실패하면 S-35rb(칩 「불러오지 못함」·[바꾸기] 잠금)
  useEffect(() => {
    if (panel !== 'welfare') return undefined;
    let gone = false;
    setFactsFailed(false);
    setFactErrorCode('');
    getCategoryValues()
      .then((res) => { if (!gone) setFacts(res?.items || []); })
      .catch((err) => {
        if (gone) return;
        if (err instanceof ApiError && (err.code === 'SESSION_INVALID' || err.code === 'IDENTITY_REQUIRED')) return;
        setFacts(null);
        setFactsFailed(true);
      });
    return () => { gone = true; };
  }, [panel]);

  // [바꾸기] — 이번 세션에 동의가 없으면 P-21 동의 먼저, 있으면 바로 P-22
  const openFactChange = (fact) => {
    setFactErrorCode('');
    if (hasWelfareConsent()) setPickFor(fact);
    else { setConsentError(false); setConsentFor(fact); }
  };

  // P-21 [네, 받을래요] → POST /api/me/consents → 이 세션에 기억 → 같은 줄 P-22
  const agreeWelfare = async () => {
    if (factBusyRef.current || !consentFor) return;
    factBusyRef.current = true;
    setFactBusy(true);
    try {
      await saveConsent({ purpose: 'welfare_matching', agreed: true });
      rememberWelfareConsent();
      const fact = consentFor;
      setConsentFor(null);
      setPickFor(fact);
    } catch (err) {
      if (!(err instanceof ApiError && (err.code === 'SESSION_INVALID' || err.code === 'IDENTITY_REQUIRED'))) setConsentError(true);
    } finally {
      factBusyRef.current = false;
      setFactBusy(false);
    }
  };

  // P-22 답 누름 → 바로 PUT. 성공이면 칩만 바꾸고 닫음, 실패면 닫고 그 줄 아래 빨간 줄(S-35ra)
  const pickFactAnswer = async (answerId) => {
    if (factBusyRef.current || !pickFor) return;
    const fact = pickFor;
    factBusyRef.current = true;
    setFactBusy(true);
    try {
      const saved = await saveCategoryValue(answerPayload(fact, answerId));
      setFacts((prev) => mergeFact(prev, saved));
      setFactErrorCode('');
    } catch (err) {
      if (!(err instanceof ApiError && (err.code === 'SESSION_INVALID' || err.code === 'IDENTITY_REQUIRED'))) setFactErrorCode(fact.fieldCode);
    } finally {
      factBusyRef.current = false;
      setFactBusy(false);
      setPickFor(null);
    }
  };

  useEffect(() => {
    if (panel !== 'history') return undefined;
    let gone = false;
    getMyMarketRequests({ limit: 20 })
      .then((data) => { if (!gone) setMarketVisits(data?.visits || []); })
      .catch(() => { if (!gone) setMarketVisits([]); });
    return () => { gone = true; };
  }, [panel]);

  useEffect(() => {
    if (panel !== 'profile') return undefined;
    let gone = false;
    setProfileError(false);
    getMyProfile()
      .then((data) => {
        if (!gone) setProfile(profileFromApi(data));
      })
      .catch((err) => {
        if (gone) return;
        if (err instanceof ApiError && (err.code === 'SESSION_INVALID' || err.code === 'IDENTITY_REQUIRED')) return;
        setProfile(null);
        setProfileError(true);
      });
    return () => { gone = true; };
  }, [panel]);

  useEffect(() => {
    if (panel !== 'help') return undefined;
    let gone = false;
    setBalanceError(false);
    getMyHelpBalance(3)
      .then((data) => {
        if (!gone) setBalance(helpBalanceFromApi(data));
      })
      .catch((err) => {
        if (gone) return;
        if (err instanceof ApiError && (err.code === 'SESSION_INVALID' || err.code === 'IDENTITY_REQUIRED')) return;
        setBalance(null);
        setBalanceError(true);
      });
    return () => { gone = true; };
  }, [panel]);

  // 왜: 내 정보는 버튼으로만 쓴다(11/15 PM 확정 C안). 들어와서 처음 읽는 칸 멘트 끝에 안내를 한 번만 붙인다.
  //     칸을 오가거나 팝업을 닫아도 다시 읽지 않는다. 화면을 나갔다 다시 들어오면 새로 한 번 읽는다
  const entry = useEntryGuide(BUTTON_ONLY_LINE);
  const hello = name ? `${name}님, 안녕하세요!` : '안녕하세요!';
  const faceCopy = facePanelCopy(view);
  useSpokenLines(panel === 'hub', [hello, '얼굴 등록을 관리하고', '신청한 내역을 확인하는 곳이에요.'], { entry });
  useSpokenLines(panel === 'edit', ['내 정보 수정', '무엇을 할지 골라 주세요.'], { entry });
  useSpokenLines(panel === 'editList', ['내 정보 수정하기', '보거나 고칠 곳을 눌러 주세요.'], { entry });
  useSpokenLines(panel === 'profile', [
    '기본 프로필',
    '등록된 내 정보를 확인해요.',
    ...(profile?.name ? [`이름 ${profile.name}`] : []),
    ...(profile?.village ? [`사는 마을 ${profile.village}`] : []),
    ...(profile?.statusLabel ? [`가입 상태 ${profile.statusLabel}`] : []),
    '바꿀 내용은 마을 담당자에게 말씀해 주세요.',
    ...(profileError ? ['내 정보를 불러오지 못했어요.'] : []),
  ], { entry });
  useSpokenLines(panel === 'help', [
    '도움 기록',
    '품앗이로 주고받은 도움이에요.',
    ...(balance ? [`도와준 일 ${balance.given}번`, `도움 받은 일 ${balance.received}번`] : []),
    ...(balance?.sentence ? [balance.sentence] : []),
    ...(balance?.recent || []).flatMap((row) => [row.task, row.when].filter(Boolean)),
    ...(balance && balance.recent.length === 0 && !balanceError ? ['아직 주고받은 품앗이가 없어요.'] : []),
    ...(balanceError ? ['도움 기록을 불러오지 못했어요.'] : []),
  ], { entry });
  useSpokenLines(panel === 'welfare', [
    '저장한 소식',
    '저장한 공지와 복지를 다시 보거나 뺄 수 있어요.',
    ...(welfareRows && welfareRows.length === 0 && !welfareError ? ['아직 저장한 소식이 없어요.'] : []),
    '맞춤 안내에 쓰는 정보',
    ...WELFARE_FACTS.map((fact) => fact.label),
  ], { entry });
  useSpokenLines(panel === 'history' && !detail, [
    '내 신청 내역',
    '신청한 내용과 진행 상태를 확인해요.',
    ...(marketBox ? [
      marketBox.when,
      '총 예상 내역',
      `총 주문 ${marketBox.orderCount}건, 총 예상금액${marketBox.amount == null ? '' : ` ${formatWon(marketBox.amount)}`}`,
      '가격은 좀 달라질 수 있어요.',
    ] : (nearest ? [nearest.title] : [])),
    ...(rows && shown.length === 0 && !listError ? ['아직 신청한 내역이 없어요.'] : []),
  ], { entry });
  useSpokenLines(panel === 'face', faceCopy.spoken, { entry });
  useSpokenLines(panel === 'visit' && Boolean(visit), [
    visit?.title || '',
    '이날 주문한 장바구니예요.',
  ], { entry });

  const reloadApplications = () => {
    // 왜: 캐시를 비워야 취소·수량 변경 뒤 신청 내역이 서버 상태를 다시 받는다.
    bundleRef.current = null;
    setHistoryTick((tick) => tick + 1);
  };

  const openSavedWelfare = (programId) => {
    window.sessionStorage.setItem(WELFARE_ID_KEY, programId);
    window.sessionStorage.setItem(MY_INFO_PANEL_KEY, 'welfare');
    window.sessionStorage.removeItem(WELFARE_RETURN_KEY); // 왜(11/16): 저장한 소식에서 연 상세가 검색 결과(W-03)로 돌아가지 않게
    goToScreen('W-02');
  };

  // 11/25 저장한 공지 열기. 공지 상세(C-02)는 버전 번호가 있어야 연다.
  // 왜(11/25 BE 191ed06): 저장 목록 notice[] 에 최신 버전 번호(version_no)가 온다 → 그 번호로 바로 연다(물어보기 없음).
  //   아래 latestNoticeVersion 은 version_no 가 없는 서버(아직 191ed06 배포 전)에서만 쓰는 예비 길이다.
  //   1번 버전으로 한 번 물어 최신 버전(latest_version_no)을 받는다. 1번이 없으면 410 의 details.latest_version.
  const latestNoticeVersion = async (noticeId) => {
    try {
      const data = await getNotice(noticeId, { versionNo: 1 });
      return data?.latest_version_no ?? data?.version_no ?? 1;
    } catch (err) {
      const latest = err instanceof ApiError ? err.details?.latest_version : null;
      if (err instanceof ApiError && err.code === 'NOTICE_UNAVAILABLE' && Number.isFinite(latest) && latest !== 1) return latest;
      throw err;
    }
  };

  const openSavedNotice = async (row) => {
    if (openingRef.current) return;
    openingRef.current = true;
    setOpenErrorKey('');
    try {
      const versionNo = row.versionNo ?? await latestNoticeVersion(row.id); // 11/25 version_no 가 오면 바로 연다
      window.sessionStorage.setItem(NOTICE_ID_KEY, row.id);
      window.sessionStorage.setItem(NOTICE_VERSION_KEY, String(versionNo));
      window.sessionStorage.setItem(NOTICE_RETURN_KEY, 'A-09'); // [뒤로] → 내 정보 (kioskBack.js)
      window.sessionStorage.setItem(MY_INFO_PANEL_KEY, 'welfare'); // 돌아오면 저장한 소식 칸
      goToScreen('C-02');
    } catch (err) {
      if (err instanceof ApiError && err.code === 'SESSION_INVALID') return;
      // 게시가 끝난 공지 등 — 카드 아래에 「지금은 볼 수 없는 공지예요」. [빼기]로 지울 수 있다.
      setOpenErrorKey(row.key);
    } finally {
      openingRef.current = false;
    }
  };

  const openSaved = (row) => (row.kind === 'NOTICE' ? openSavedNotice(row) : openSavedWelfare(row.programId));

  // 11/25 공지·복지 모두. 종류에 맞는 해제 API 를 부르고, 성공하면 그 카드만 뺀다.
  const removeSaved = async (row) => {
    if (removingRef.current) return;
    removingRef.current = true;
    setRemoveErrorId('');
    setOpenErrorKey('');
    try {
      const res = row.kind === 'NOTICE' ? await removeNoticeInterest(row.id) : await removeWelfareInterest(row.programId);
      if (res?.interested !== false) throw new Error('SAVED_REMOVE_FAILED');
      const next = (bundleRef.current?.saved || welfareRows || []).filter((item) => item.key !== row.key);
      if (bundleRef.current) bundleRef.current = { ...bundleRef.current, saved: next };
      setWelfareRows(next);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'SESSION_INVALID') return;
      if (err instanceof ApiError && (err.code === 'IDENTITY_REQUIRED' || err.code === 'IDENTITY_NOT_VERIFIED')) {
        window.sessionStorage.setItem(MY_INFO_PANEL_KEY, 'welfare');
        reopenIdentity('A-09');
        return;
      }
      setRemoveErrorId(row.key);
    } finally {
      removingRef.current = false;
    }
  };

  const goRegister = () => {
    // 동의(A-07)·등록(A-08)을 마치거나 그만두어도 S-35n 으로 돌아온다.
    window.sessionStorage.setItem(MY_INFO_PANEL_KEY, 'edit');
    window.sessionStorage.setItem(AFTER_LOGIN_KEY, 'A-09');
    goToScreen('A-07');
  };

  const openFaceManage = () => {
    if (faceManageEntry(view) === 'popup') {
      setDeleteError(false);
      setFaceNotice(true);
      setDeleteOpen(true);
      return;
    }
    setPanel('face');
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
      setPanel('face'); // 지운 뒤에는 S-35o 미등록 화면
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
            {/* 11/25 Figma S-35: 설명 줄 띄어쓰기 「얼굴 등록 관리」 */}
            <HubRow icon={<FaceMark />} title="내 정보 수정" guide="얼굴 등록 관리, 내 정보 수정" onActivate={() => setPanel('edit')} />
            <HubRow icon={<ListMark />} title="내 신청 내역" guide="신청한 내용과 진행 상태를 봐요" onActivate={() => openHistory('hub')} />
            <HubRow icon={<BookmarkMark />} title="저장한 소식" guide="저장해 둔 소식을 다시 봐요" onActivate={() => setPanel('welfare')} />
          </div>
        </div>
      ) : null}

      {panel === 'edit' ? (
        // S-35n. 얼굴 관리는 허브에서 빠지고 여기서 연다.
        <div className="my-hub my-edit-pick">
          <AccessibleText className="my-hist-title">내 정보 수정</AccessibleText>
          <AccessibleText className="my-hub-guide">무엇을 할지 골라 주세요.</AccessibleText>
          <div className="my-hub-list">
            <HubRow icon={<FaceMark />} title="얼굴 등록 관리" guide="등록한 얼굴을 확인하고 바꿔요" onActivate={openFaceManage} />
            <HubRow icon={<PencilMark />} title="내 정보 수정하기" guide="수정할 항목을 골라요" onActivate={() => setPanel('editList')} />
          </div>
        </div>
      ) : null}

      {panel === 'editList' ? (
        // S-35p 2211:18414. 제목 64,260 · 952×78. 목록 박스 64,540 · 952×776. 줄 952×176, 사이 24.
        // 후기·동의는 목록 API와 기획이 없어 누르지 않는다. 복지 관심은 저장한 소식으로 빠졌다.
        <div className="my-edit">
          <AccessibleText as="h1" className="my-hist-title">내 정보 수정하기</AccessibleText>
          <AccessibleText className="my-hub-guide">보거나 고칠 곳을 눌러 주세요.</AccessibleText>
          <div className="my-edit-box">
            <HubRow icon={<PencilMark />} title="기본 프로필" guide="이름·마을·가입 상태" onActivate={() => setPanel('profile')} />
            <HubRow icon={<ListMark />} title="품앗이 이용 후기" guide="준비 중" disabled />
            <HubRow icon={<ListMark />} title="도움 기록" guide="도와준 일 · 도움 받은 일" onActivate={() => setPanel('help')} />
            <HubRow icon={<PencilMark />} title="동의 관리" guide="준비 중" disabled />
          </div>
        </div>
      ) : null}

      {panel === 'profile' ? (
        // S-35q 2212:18315. 생년월일·전화번호는 BE /me/profile 응답 추가 요청 중이라 줄을 만들지 않는다.
        <section className="my-hist" aria-label="기본 프로필">
          <AccessibleText as="h1" className="my-hist-title">기본 프로필</AccessibleText>
          <AccessibleText className="my-hist-guide">등록된 내 정보를 확인해요.</AccessibleText>
          {profileError ? (
            <AccessibleText className="my-empty my-welfare-empty">내 정보를 불러오지 못했어요.</AccessibleText>
          ) : null}
          {profile && (profile.name || profile.village || profile.statusLabel) ? (
            <div className="my-profile-card">
              {profile.name ? <ProfileRow label="이름" value={profile.name} /> : null}
              {profile.village ? <ProfileRow label="사는 마을" value={profile.village} /> : null}
              {profile.statusLabel ? (
                <div className="my-profile-row">
                  <AccessibleText as="span">가입 상태</AccessibleText>
                  <AccessibleText as="span" className="my-pill">{profile.statusLabel}</AccessibleText>
                </div>
              ) : null}
            </div>
          ) : null}
          <HelpPress className="photo-teal my-welfare-more my-profile-talk" label="바뀐 내용 말하기" disabled />
          <AccessibleText className="my-profile-note">바꿀 내용은 마을 담당자에게 말씀해 주세요.</AccessibleText>
        </section>
      ) : null}
      {panel === 'help' ? (
        // S-35t 2212:18821. 참여 완료만 오므로 칩은 참여 완료.
        <section className="my-hist" aria-label="도움 기록">
          <AccessibleText as="h1" className="my-hist-title">도움 기록</AccessibleText>
          <AccessibleText className="my-hist-guide">품앗이로 주고받은 도움이에요.</AccessibleText>
          {balanceError ? (
            <AccessibleText className="my-empty my-welfare-empty">도움 기록을 불러오지 못했어요.</AccessibleText>
          ) : null}
          {balance ? (
            <>
              <div className="my-help-counts">
                <div className="my-help-count">
                  <AccessibleText as="span">도와준 일</AccessibleText>
                  <AccessibleText as="strong">{`${balance.given}번`}</AccessibleText>
                </div>
                <div className="my-help-count">
                  <AccessibleText as="span">도움 받은 일</AccessibleText>
                  <AccessibleText as="strong">{`${balance.received}번`}</AccessibleText>
                </div>
              </div>
              {balance.sentence ? (
                <AccessibleText className="my-help-sentence">{balance.sentence}</AccessibleText>
              ) : null}
              <AccessibleText className="my-help-recent">최근 기록</AccessibleText>
              {balance.recent.length === 0 ? (
                <AccessibleText className="my-empty my-welfare-empty">아직 주고받은 품앗이가 없어요.</AccessibleText>
              ) : (
                <div className="my-profile-card">
                  {balance.recent.map((row, index) => (
                    <div className="my-profile-row" key={`${row.id}-${index}`}>
                      <span className="my-help-copy">
                        <AccessibleText as="strong">{row.task}</AccessibleText>
                        {row.when ? <AccessibleText as="span">{row.when}</AccessibleText> : null}
                      </span>
                      <AccessibleText as="span" className="my-pill">참여 완료</AccessibleText>
                    </div>
                  ))}
                </div>
              )}
            </>
          ) : null}
          <HelpPress className="my-help-all" label="내 신청 내역 전체 보기" onActivate={() => openHistory('help')} />
        </section>
      ) : null}
      {panel === 'welfare' ? (
        // S-35r 2212:18481. 목록 이동은 관심 목록만. 맞춤 안내와 더 보기는 아래에 둔다.
        // 11/25 공지 저장이 생겨 제목을 「복지 관심」 → 「저장한 소식」(허브 칸 이름과 같게). 공지·복지를 한 목록에 저장한 때 최근 순.
        <section className={`my-welfare${welfarePaged ? ' is-paged' : ''}`} aria-label="저장한 소식">
          <AccessibleText as="h1" className="my-hist-title">저장한 소식</AccessibleText>
          <AccessibleText className="my-hist-guide">저장한 공지와 복지를 다시 보거나 뺄 수 있어요.</AccessibleText>
          <div className="my-welfare-list">
            {welfareError ? (
              <AccessibleText className="my-empty my-welfare-empty">저장한 소식을 불러오지 못했어요.</AccessibleText>
            ) : null}
            {!welfareError && welfareRows && welfareRows.length === 0 ? (
              <AccessibleText className="my-empty my-welfare-empty">아직 저장한 소식이 없어요.</AccessibleText>
            ) : null}
            {!welfareError && welfareShown.map((row) => (
              <article className="my-welfare-card" key={row.key || row.programId}>
                <div className="my-welfare-copy">
                  <AccessibleText as="strong">{row.title}</AccessibleText>
                  {/* 「공지 · 관심 등록 11월 25일」 — 공지·복지가 섞여 있어 종류를 앞에 붙인다 */}
                  <AccessibleText as="span">{[SAVED_KIND[row.kind], interestSavedLabel(row.savedAt)].filter(Boolean).join(' · ')}</AccessibleText>
                  {removeErrorId === row.key ? (
                    <AccessibleText className="my-welfare-error">빼지 못했어요. 다시 눌러 주세요.</AccessibleText>
                  ) : openErrorKey === row.key ? (
                    <AccessibleText className="my-welfare-error">지금은 볼 수 없는 공지예요.</AccessibleText>
                  ) : null}
                </div>
                <div className="my-welfare-actions">
                  <HelpPress className="photo-teal" label="보기" onActivate={() => openSaved(row)} />
                  <HelpPress className="my-welfare-drop" label="빼기" onActivate={() => removeSaved(row)} />
                </div>
              </article>
            ))}
          </div>
          {welfarePaged ? (
            <div className="my-welfare-pager">
              <HelpPress className="photo-notice-page" label="이전" disabled={welfareSafe <= 0} onActivate={() => setWelfarePage(welfareSafe - 1)} />
              <AccessibleText className="photo-notice-page-label">{`${welfareSafe + 1} / ${welfareCount}쪽`}</AccessibleText>
              <HelpPress className="photo-notice-page" label="다음" disabled={welfareSafe >= welfareCount - 1} onActivate={() => setWelfarePage(welfareSafe + 1)} />
            </div>
          ) : null}
          <div className="my-welfare-tail">
            <AccessibleText as="h2" className="my-welfare-facts-title">맞춤 안내에 쓰는 정보</AccessibleText>
            <div className="my-welfare-facts">
              {WELFARE_FACTS.map((fact) => {
                // 11/25 저장값 칩 (S-35r·S-35ra·S-35rb) — 불러오기 실패면 [바꾸기] 잠금
                const chip = chipOf(findFact(facts, fact), factsFailed);
                return (
                  <div className="my-welfare-fact" key={fact.fieldCode}>
                    <div className="my-welfare-fact-text">
                      <AccessibleText as="span" className="my-welfare-fact-label">{fact.label}</AccessibleText>
                      {factErrorCode === fact.fieldCode ? (
                        <AccessibleText as="span" className="my-welfare-fact-error">바꾸지 못했어요. 다시 눌러 주세요.</AccessibleText>
                      ) : null}
                    </div>
                    <AccessibleText as="span" className={`my-welfare-chip ${chip.tone}`}>{chip.text}</AccessibleText>
                    <HelpPress className="my-welfare-change" label="바꾸기" disabled={factsFailed || facts === null} onActivate={() => openFactChange(fact)} />
                  </div>
                );
              })}
            </div>
            <HelpPress className="photo-teal my-welfare-more" label="복지 혜택 더 보기" onActivate={() => goToScreen('W-01')} />
          </div>
        </section>
      ) : null}

      {panel === 'history' ? (
        // S-35h 1382:8418 · S-35i 1382:8499 · S-35j 1382:8550. 예시 줄(할 일·모이는 곳·준비물)은 만들지 않는다.
        // 11/19 큰글씨: is-big — 흰 박스 300 · 탭 글자 38 · 줄 196 한 쪽 3줄 · 쪽 넘김 110
        <section className="my-hist is-big" aria-label="내 신청 내역">
          <AccessibleText as="h1" className="my-hist-title">내 신청 내역</AccessibleText>
          <AccessibleText className="my-hist-guide">신청한 내용과 진행 상태를 확인해요.</AccessibleText>
          {rows ? (
            // S-35h 1382:8418 흰 박스. 탭마다 같은 952×445. 그 탭의 가장 가까운 신청만 담는다.
            <div className={`my-next${filter === 'MARKET' ? ' my-next--market' : ''}`}>
              {filter === 'MARKET' && marketBox ? (
                <>
                  <AccessibleText className="my-next-when">{marketBox.when}</AccessibleText>
                  <AccessibleText as="strong" className="my-next-title">총 예상 내역</AccessibleText>
                  <AccessibleText className="my-next-guide">{`총 주문 ${marketBox.orderCount}건, 총 예상금액${marketBox.amount == null ? '' : ` ${formatWon(marketBox.amount)}`}`}</AccessibleText>
                  <AccessibleText className="my-next-note">가격은 좀 달라질 수 있어요.</AccessibleText>
                </>
              ) : nearest ? (
                <>
                  <AccessibleText className="my-next-kicker">가장 가까운 일</AccessibleText>
                  <AccessibleText className="my-next-guide">가장 가까운 날짜의 신청을 먼저 보여드려요.</AccessibleText>
                  {/* 왜(11/19): 공동구매 줄 제목은 방문일이라 아래 일정 줄과 같은 글이 두 번 보였다 → 물건 이름으로 */}
                  <AccessibleText as="strong" className="my-next-title">{nearest.category === 'MARKET' ? marketRowTitle(nearest) : nearest.title}</AccessibleText>
                  {whenLine(nearest) ? <AccessibleText className="my-next-when">{whenLine(nearest)}</AccessibleText> : null}
                </>
              ) : (
                <>
                  <AccessibleText className="my-next-kicker">내 신청 안내</AccessibleText>
                  <AccessibleText className="my-next-guide">신청한 내용과 진행 상태를 이곳에서 확인해요.</AccessibleText>
                </>
              )}
            </div>
          ) : null}
          {rows ? (
            <div className="my-filter" role="tablist" aria-label="신청 분류">
              {TABS.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  className={filter === tab.id ? 'is-on' : ''}
                  aria-selected={filter === tab.id}
                  onClick={() => { setFilter(tab.id); setHistPage(0); }}
                >
                  <AccessibleText as="span">{`${tab.label} ${counts[tab.id] || 0}`}</AccessibleText>
                </button>
              ))}
            </div>
          ) : null}
          {rows || listError ? (
            <div className="my-hist-list">
              {listError ? (
                <AccessibleText className="my-empty">신청 내역을 불러오지 못했어요.</AccessibleText>
              ) : null}
              {!listError && shown.length === 0 ? (
                <AccessibleText className="my-empty">아직 신청한 내역이 없어요.</AccessibleText>
              ) : null}
              {!listError && pageRows.map((row, index) => (
                <HistoryRow
                  key={`${row.category}-${row.id || index}-${index}`}
                  row={row}
                  onOpen={() => setDetail(row)}
                />
              ))}
            </div>
          ) : null}
          {!listError && shown.length > HISTORY_PAGE ? (
            <div className="photo-notice-pager">
              <HelpPress className="photo-notice-page" label="이전" disabled={safePage <= 0} onActivate={() => setHistPage(safePage - 1)} />
              <AccessibleText className="photo-notice-page-label">{`${safePage + 1} / ${pageCount}쪽`}</AccessibleText>
              <HelpPress className="photo-notice-page" label="다음" disabled={safePage >= pageCount - 1} onActivate={() => setHistPage(safePage + 1)} />
            </div>
          ) : null}
        </section>
      ) : null}

      {/* 11/02 상세 내역 팝업으로 대체. 방문 패널 코드는 남겨 둔다. */}
      {panel === 'visit' && visit ? (
        <div className="my-hist">
          <AccessibleText className="my-hist-title">{visit.title}</AccessibleText>
          <AccessibleText className="my-hist-guide">이날 주문한 장바구니예요.</AccessibleText>
          <div className="my-visit-body">
            <div className="my-file-page">
              {(visit.items || []).length === 0 ? (
                <AccessibleText className="my-empty">이날 주문한 품목이 없어요.</AccessibleText>
              ) : visitView.items.map((line, index) => (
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
              {visitView.count > 1 ? (
                <div className="photo-notice-pager">
                  <HelpPress className="photo-notice-page" label="이전" disabled={visitView.page <= 0} onActivate={() => setVisitPage(visitView.page - 1)} />
                  <AccessibleText className="photo-notice-page-label">{`${visitView.page + 1} / ${visitView.count}쪽`}</AccessibleText>
                  <HelpPress className="photo-notice-page" label="다음" disabled={visitView.page >= visitView.count - 1} onActivate={() => setVisitPage(visitView.page + 1)} />
                </div>
              ) : null}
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
            {/* 10/23 P-20 흐름으로 대체. S-35n 에서 얼굴이 있으면 이 두 버튼 대신 팝업만 연다. */}
            {view === 'manage' ? (
              <div className="my-face-actions">
                <HelpPress className="photo-teal" label="다시 등록하기" onActivate={goRegister} />
                <HelpPress className="photo-teal" label="지우기" onActivate={() => { setFaceNotice(false); setDeleteError(false); setDeleteOpen(true); }} />
              </div>
            ) : null}
            {view === 'register' ? (
              <div className="my-face-actions is-single">
                <HelpPress className="photo-teal" label="얼굴 등록하기" onActivate={goRegister} />
              </div>
            ) : null}
            {/* 11/25 Figma S-35o 2211:18256 도움말 상자 888×144 (버튼 아래 24) — 미등록일 때만 */}
            {view === 'register' && faceCopy.note ? (
              <AccessibleText className="my-face-note">{faceCopy.note}</AccessibleText>
            ) : null}
          </div>
        </div>
      ) : null}

      {detail?.category === 'PUMASI' ? (
        <MyPumasiDetail
          row={detail}
          backRef={detailBackRef}
          onClose={() => setDetail(null)}
          onCancelled={() => { setDetail(null); reloadApplications(); }}
        />
      ) : null}
      {detail?.category === 'MARKET' ? (
        <MyMarketDetail
          row={detail}
          backRef={detailBackRef}
          onClose={() => setDetail(null)}
          onChanged={reloadApplications}
        />
      ) : null}

      {/* 11/25 S-35r [바꾸기] — P-21 동의 먼저 · P-22 답 고르기 */}
      <WelfareConsentPopup
        open={panel === 'welfare' && Boolean(consentFor)}
        busy={factBusy}
        error={consentError}
        onNo={() => setConsentFor(null)}
        onYes={agreeWelfare}
      />
      <WelfareAnswerPopup
        fact={panel === 'welfare' ? pickFor : null}
        current={pickFor ? answerOf(findFact(facts, pickFor)) : null}
        busy={factBusy}
        onPick={pickFactAnswer}
        onCancel={() => setPickFor(null)}
      />
      <FaceDeletePopup
        open={deleteOpen}
        busy={busy}
        error={deleteError}
        title={faceNotice ? '얼굴이 등록되어 있어요' : undefined}
        body={faceNotice ? '필요 없으시면 다음에 언제든 지울 수 있어요.' : undefined}
        cancelLabel={faceNotice ? '확인' : undefined}
        confirmLabel={faceNotice ? '지금 지우기' : undefined}
        icon={faceNotice ? <FaceMark /> : null} /* P-20 은 얼굴 아이콘 카드(2206:53384), P-17 은 공통 팝업 */
        onCancel={() => { if (!busy) setDeleteOpen(false); }}
        onConfirm={confirmDelete}
      />
    </PhotoShell>
  );
}

function ProfileRow({ label, value }) {
  return (
    <div className="my-profile-row">
      <AccessibleText as="span">{label}</AccessibleText>
      <AccessibleText as="strong">{value}</AccessibleText>
    </div>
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
  // 왜(11/25 담당 「S-35o는 Figma 화면으로」): 안내 문장과 사진 저장 안내 줄을 Figma S-35o 그대로
  return {
    guide: '등록한 얼굴의 상태를 확인해요.',
    note: '얼굴 사진은 저장하지 않아요.\n등록한 얼굴은 다음에 언제든 지울 수 있어요.',
    lead: '아직 얼굴을 등록하지 않았어요',
    sub: '등록하면 다음부터\n카메라만 보면 확인돼요',
    spoken: ['아직 얼굴을 등록하지 않았어요', '등록하면 다음부터 카메라만 보면 확인돼요'],
  };
}
