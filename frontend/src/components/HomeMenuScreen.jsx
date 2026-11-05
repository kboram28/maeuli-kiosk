import { useEffect, useState } from 'react';
import helpIcon from '../assets/idle-help.png';
import AccessibleText from '../AccessibleText';
import {
  getHelpRequests, getIdlePanel, getMyHelpApplications, getMyMarketRequests, getNotices,
} from '../api/kiosk';
import { isMember } from '../guestAccess';
import { slotLabel, toKoreanDate, weekdayShort } from '../helpFormat';
import { MEMBER_NAME_KEY } from '../kioskSession';
import { formatMarketDueLine, formatMarketSummary, formatVisitDay } from '../marketSummary';
import houseIcon from '../assets/photo/house.svg';
import gridIcon from '../assets/photo/grid.svg';
import { goToScreen } from '../screenFlow';
import { ensureSession } from '../ensureSession';
import { announce, useSpokenLines } from '../kiosk/speech/announce';
import { getPlayToken, stopSpeaking } from '../kiosk/speech/speak';
import { endSession } from '../kiosk/session/endSession';
import usePressFeedback from '../usePressFeedback';
import CommonUiLayer from './CommonUiLayer';
import HelpPress from './HelpPress';
import PhotoShell from './PhotoShell';

function IconNoticeMini() {
  return (
    <svg className="home-stat-icon" viewBox="0 0 48 48" aria-hidden="true">
      <rect x="10" y="8" width="28" height="34" rx="3" fill="none" stroke="currentColor" strokeWidth="2.4" />
      <path d="M16 18h16M16 26h16M16 34h10" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  );
}

function IconHelpMini() {
  return <img className="home-stat-icon home-stat-icon--help" src={helpIcon} alt="" />;
}

function IconMarketMini() {
  return (
    <svg className="home-stat-icon" viewBox="0 0 48 48" aria-hidden="true">
      <path d="M10 14h6l6 22h16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinejoin="round" strokeLinecap="round" />
      <path d="M18 18h20l-3 12H22L18 18Z" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinejoin="round" />
      <circle cx="24" cy="38" r="2.6" fill="currentColor" />
      <circle cx="34" cy="38" r="2.6" fill="currentColor" />
    </svg>
  );
}

function IconNotice() {
  return (
    <svg className="home-tile-icon" viewBox="0 0 180 180" aria-hidden="true">
      {/* Figma Icon/mega 확성기 (180×180) — 공지 아이콘 통일 */}
      <g fill="none" stroke="currentColor" strokeWidth="12.6" strokeLinecap="round" strokeLinejoin="round">
        <path d="M21.6 72H54l61.2-39.6v115.2L54 108H21.6V72Z" />
        <path d="M54 72v36" />
        <path d="M36 108l10.8 43.2h18L57.6 108" />
        <path d="M136.8 61.2l21.6-10.8" />
        <path d="M140.4 90h25.2" />
        <path d="M136.8 118.8l21.6 10.8" />
      </g>
    </svg>
  );
}

function IconHelp() {
  return <img className="home-tile-icon home-tile-icon--help" src={helpIcon} alt="" />;
}

function IconMarket() {
  return (
    <svg className="home-tile-icon" viewBox="0 0 160 120" aria-hidden="true">
      <path d="M36 32h16l16 62h62" fill="none" stroke="currentColor" strokeWidth="5.5" strokeLinejoin="round" strokeLinecap="round" />
      <path d="M58 48h70l-8 36H68L58 48Z" fill="none" stroke="currentColor" strokeWidth="5.5" strokeLinejoin="round" />
      <circle cx="78" cy="98" r="8" fill="none" stroke="currentColor" strokeWidth="5.5" />
      <circle cx="114" cy="98" r="8" fill="none" stroke="currentColor" strokeWidth="5.5" />
    </svg>
  );
}

function IconUtility() {
  return (
    <svg className="home-tile-icon" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <path
        d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09A1.65 1.65 0 0 0 15 4.6a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.32 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09A1.65 1.65 0 0 0 19.4 15Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function MenuTile({ label, caption, icon, disabled, onActivate }) {
  const { pressed, handlers } = usePressFeedback(onActivate, { enabled: !disabled });

  return (
    <button
      type="button"
      className={`home-tile${pressed ? ' is-pressed' : ''}`}
      disabled={disabled || undefined}
      data-geometry-lock
      aria-busy={pressed || undefined}
      {...handlers}
    >
      {icon}
      <AccessibleText as="span">{label}</AccessibleText>
      {caption ? <AccessibleText as="span" className="home-tile-caption">{caption}</AccessibleText> : null}
    </button>
  );
}

const STAT_ICONS = {
  notice: <IconNoticeMini />,
  help: <IconHelpMini />,
  market: <IconMarketMini />,
};

const SLOT_RANK = { MORNING: 0, ALL_DAY: 1, AFTERNOON: 2 };

/** 오늘 이후 모집 중 가장 가까운 일정. 지난 날짜는 가까운 일정으로 쓰지 않는다. */
function nearestRecruit(items) {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date());
  return [...(items || [])]
    .filter((item) => item.work_date && item.work_date >= today)
    .sort((a, b) => (
      a.work_date.localeCompare(b.work_date)
      || (SLOT_RANK[a.time_slot?.code] ?? 9) - (SLOT_RANK[b.time_slot?.code] ?? 9)
    ))[0] || null;
}

function countLine(count, label) {
  if (count == null) return null;
  return `${label} ${count}건`;
}

function countRequests(res) {
  if (!res || res.next_cursor) return null;
  if (res.is_empty) return 0;
  return Array.isArray(res.requests) ? res.requests.length : null;
}

/** 지원 완료만 센다. 다음 페이지가 있으면 이번 페이지 길이를 전체로 쓰지 않는다. */
function appliedCount(res) {
  if (!res || res.next_cursor) return null;
  if (res.is_empty) return 0;
  if (!Array.isArray(res.items)) return null;
  return res.items.filter((item) => item.status?.code === 'APPLIED').length;
}

function nearestApplied(items) {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date());
  return [...(items || [])]
    .filter((item) => item.status?.code === 'APPLIED' && item.work_date && item.work_date >= today)
    .sort((a, b) => (
      a.work_date.localeCompare(b.work_date)
      || (SLOT_RANK[a.time_slot?.code] ?? 9) - (SLOT_RANK[b.time_slot?.code] ?? 9)
    ))[0] || null;
}

/** 로그인 홈 흰 카드. 공동구매 방문일과 내가 지원한 품앗이만 올린다. 예시 문장은 쓰지 않는다. */
function memberNewsRows(data) {
  const rows = [];
  const visitDate = data.panel?.next_visit?.visit_date?.slice(0, 10);
  if (visitDate) {
    rows.push({
      title: '공동구매',
      detail: `${toKoreanDate(visitDate)} (${weekdayShort(visitDate)}) 방문`,
    });
  }
  const help = nearestApplied(data.helpApps?.items);
  if (help?.work_date) {
    const slot = help.time_slot?.label || (help.time_slot?.code ? slotLabel(help.time_slot.code) : '');
    rows.push({
      title: help.task ? `품앗이 · ${help.task}` : '품앗이',
      detail: [toKoreanDate(help.work_date), `(${weekdayShort(help.work_date)})`, slot].filter(Boolean).join(' '),
    });
  }
  return rows.slice(0, 2);
}

function memberHelpLines(res) {
  const lines = [countLine(appliedCount(res), '지원 완료')].filter(Boolean);
  const nearest = nearestApplied(res?.items);
  if (!nearest?.work_date) return lines;
  const when = nearest.time_slot?.label || (nearest.time_slot?.code ? slotLabel(nearest.time_slot.code) : '');
  lines.push([toKoreanDate(nearest.work_date), weekdayShort(nearest.work_date), when].filter(Boolean).join(' '));
  return lines;
}

/**
 * 회원·비회원이 같은 3칸 카드를 쓴다. mode로 칸 제목과 줄만 바꾼다.
 * 비회원은 /api/me/... 를 부르지 않고, 없는 값은 줄을 만들지 않는다.
 */
function summaryCards(cardMode, data) {
  const marketLines = formatMarketSummary(data.panel?.next_visit);

  if (cardMode === 'guest') {
    const noticeLines = [
      countLine(data.panel?.notice_count ?? null, '공지'),
      countLine(data.panel?.welfare_program_count ?? null, '지원 사업'),
    ].filter(Boolean);
    const helpLines = [
      countLine(data.panel ? (data.panel.help_open_count ?? null) : null, '모집 중'),
    ].filter(Boolean);
    const nearest = data.nearest;
    if (nearest?.work_date) helpLines.push(`다음 일 ${toKoreanDate(nearest.work_date)}`);
    return [
      { id: 'notice', title: '공지·지원', lines: noticeLines },
      { id: 'help', title: '품앗이', lines: helpLines },
      { id: 'market', title: '공동구매', lines: marketLines },
    ];
  }

  const noticeLines = data.latestNoticeTitle ? [`최근 공지 ${data.latestNoticeTitle}`] : [];
  return [
    { id: 'notice', title: '공지', lines: noticeLines },
    { id: 'help', title: '내 품앗이', lines: memberHelpLines(data.helpApps) },
    {
      id: 'market',
      title: '공동구매',
      lines: [
        countLine(countRequests(data.marketReqs), '요청 접수'),
        formatVisitDay(data.panel?.next_visit),
        // 방문일 아래 마감. 글씨는 홈 칸에서 빨간 줄로 그린다.
        formatMarketDueLine(data.panel?.next_visit),
      ].filter(Boolean),
    },
  ];
}

const TILES = [
  { id: 'notice', label: '공지', icon: <IconNotice /> },
  { id: 'help', label: '품앗이', icon: <IconHelp /> },
  { id: 'market', label: '공동구매', icon: <IconMarket /> },
  { id: 'utility', label: '편의기능', caption: '준비 중', icon: <IconUtility />, disabled: true },
];

export default function HomeMenuScreen({ mode, fontSizeMode, onToggleFontSize }) {
  const [name] = useState(() => window.sessionStorage.getItem(MEMBER_NAME_KEY) || '');
  const [ending, setEnding] = useState(false);
  const [cardData, setCardData] = useState({
    panel: null, noticeCount: null, welfareCount: null, nearest: null,
    latestNoticeTitle: '', helpApps: null, marketReqs: null,
  });
  const endOpen = mode === 'end';
  const cardMode = isMember() ? 'member' : 'guest';

  // 왜: 회원 홈은 아래쪽 로그아웃 안내(Figma S-00b 350,1615)를 말풍선이 덮지 않게
  //     키워드창을 접힌 동그라미로 고정한다(26번 · 11/05 보충). 대기 화면 얼굴 확인 잠금과 같은 방식.
  useEffect(() => {
    if (cardMode !== 'member') return undefined;
    const root = document.querySelector('.photo-shell');
    if (!root) return undefined;
    root.setAttribute('data-keyword-lock', '');
    return () => root.removeAttribute('data-keyword-lock');
  }, [cardMode]);

  // 홈 안내는 세션당 한 번. 탭을 옮기거나 홈으로 돌아와도 다시 읽지 않는다.
  // 첫 인사(G-00)가 들어 있을 때만 다 읽은 뒤에 듣기를 켠다.
  useEffect(() => {
    if (mode === 'end') return undefined;
    const said = (key) => window.sessionStorage.getItem(key) === '1';
    const keyOf = (id) => (id === 'G-06' ? 'kiosk-said-g06' : id === 'G-05' ? 'kiosk-said-g05' : 'kiosk-said-g00');
    const parts = [];
    if (cardMode === 'guest' && !said('kiosk-said-g06')) parts.push('G-06');
    if (!said('kiosk-said-g05')) parts.push('G-05');
    if (!said('kiosk-said-g00')) parts.push('G-00');
    if (!parts.length) return undefined;
    // 왜: 세 번 따로 읽으면 앞 인사와 뒷 인사가 겹친다. 아직 안 읽은 것만 한 번에 잇는다. 10/15
    parts.forEach((id) => window.sessionStorage.setItem(keyOf(id), '1'));
    // 보이는 인사·안내를 읽는다. 듣기 시작은 예전처럼 첫 인사(G-00)가 들어 있을 때만.
    const hello = cardMode === 'guest'
      ? '안녕하세요!'
      : (name ? `${name}님, 안녕하세요!` : '안녕하세요!');
    const noteLines = cardMode === 'guest'
      ? ['자세히 보기와 신청은', '로그인 후 이용할 수 있어요.']
      : ['이용을 마치면 메뉴에서', '로그아웃해주세요.'];
    const screen = [hello, '원하는 메뉴를 눌러주세요.', ...noteLines];
    const speech = screen;
    let myToken = null;
    announce(screen, {
      speech,
      listenAfter: parts.includes('G-00'),
      onToken: (token) => { myToken = token; },
    });
    return () => {
      if (myToken != null && getPlayToken() === myToken) {
        // 왜: 내 cleanup이 인사를 끊는 경우(StrictMode 두 번 실행 등)에만 표시를 지워서 다시 읽게 한다.
        // 버튼으로 화면을 옮겨 이미 끊긴 경우(토큰이 바뀜)는 표시를 남긴다. 홈에 돌아와도 다시 안 읽는다. 10/15
        parts.forEach((id) => window.sessionStorage.removeItem(keyOf(id)));
        stopSpeaking(myToken);
      }
    };
  }, [mode, cardMode, name]);

  useSpokenLines(endOpen, [
    '마치실까요?',
    '개인정보와 임시 입력 내용을 지우고 대기화면으로 돌아갑니다',
  ]);

  useEffect(() => {
    let alive = true;
    // 비회원 칸은 세션만 있으면 되는 목록을 쓴다. 본인 확인(/api/me)은 부르지 않는다.
    const load = async () => {
      const panel = await getIdlePanel().catch(() => null);
      if (cardMode !== 'guest') {
        // 회원 칸만 /api/me 를 본다. 실패하면 그 줄은 비운다.
        const [notices, helpApps, marketReqs] = await Promise.all([
          getNotices({ limit: 5 }).catch(() => null),
          getMyHelpApplications({ limit: 20 }).catch(() => null),
          getMyMarketRequests({ limit: 20 }).catch(() => null),
        ]);
        if (!alive) return;
        setCardData({
          panel,
          noticeCount: null,
          welfareCount: null,
          nearest: null,
          latestNoticeTitle: notices?.items?.[0]?.title || '',
          helpApps,
          marketReqs,
        });
        return;
      }
      await ensureSession().catch(() => {});
      const help = await getHelpRequests({ limit: 50, include_full: false }).catch(() => null);
      if (!alive) return;
      setCardData({
        panel,
        noticeCount: null,
        welfareCount: null,
        nearest: nearestRecruit(help?.items),
        latestNoticeTitle: '',
        helpApps: null,
        marketReqs: null,
      });
    };
    load();
    return () => { alive = false; };
  }, [cardMode]);

  const news = cardMode === 'member' ? memberNewsRows(cardData) : [];
  const greeting = cardMode === 'guest'
    ? '안녕하세요!'
    : (name ? `${name}님, 안녕하세요!` : '안녕하세요!');
  const footNote = cardMode === 'guest'
    ? '자세히 보기와 신청은\n로그인 후 이용할 수 있어요.'
    : '이용을 마치면 메뉴에서\n로그아웃해주세요.';
  // 10/15 화면에서만 뺌 — 다시 쓸 수 있음. 불러온 값으로 칸을 만들되 그리지 않는다.
  summaryCards(cardMode, cardData);

  const confirmEnd = async () => {
    if (ending) return;
    setEnding(true);
    try {
      await endSession({ reason: 'button' });
    } finally {
      setEnding(false);
    }
  };

  const handleTile = (label) => {
    window.dispatchEvent(new CustomEvent('kiosk-action', {
      detail: { screen: 'A-05', label },
    }));
  };

  return (
    <PhotoShell
      scene="intro"
      screen="A-05"
      member={cardMode === 'member'}
      menuBlur
      title={greeting}
      guide="원하는 메뉴를 눌러주세요."
      note={footNote}
      noteInset={cardMode === 'member'}
      fontSizeMode={fontSizeMode}
      onToggleFontSize={onToggleFontSize}
    >
      {cardMode === 'member' ? (
        <section className="home-news" aria-label="내 소식">
          <div className="home-news-head">
            <AccessibleText className="home-news-title">{news.length ? `내 소식 ${news.length}건` : '내 소식'}</AccessibleText>
            <AccessibleText className="home-news-sms">문자로도 보내요</AccessibleText>
          </div>
          {news.length === 0 ? <AccessibleText className="home-news-empty">새 소식이 없어요</AccessibleText> : null}
          {news.map((row) => (
            <div className="home-news-item" key={`${row.title}-${row.detail}`}>
              <AccessibleText className="home-news-name">{row.title}</AccessibleText>
              <AccessibleText className="home-news-when">{row.detail}</AccessibleText>
            </div>
          ))}
        </section>
      ) : null}
      <div className="photo-vrow photo-vrow--two">
        <VillageCard icon={houseIcon} label="내 마을이" caption="마을공지 · 품앗이 · 공동구매" onActivate={() => goToScreen('A-10')} />
        <VillageCard icon={gridIcon} label="편의기능" caption="준비 중" disabled />
      </div>

      <section className="home-stage" aria-label="로그인 후 메뉴">
        {endOpen ? (
          <CommonUiLayer>
            <div className="home-modal common-ui-popup is-split" data-geometry-lock role="dialog" aria-modal="true" aria-labelledby="end-title">
              <AccessibleText id="end-title" className="home-modal-title">마치실까요?</AccessibleText>
              {/* 왜: 마치는 동안(서버 종료·작별 인사 약 3~7초) 안내를 바꾸고 두 버튼을 잠근다. 안내는 작별 인사(G-07)와 같은 줄 */}
              <AccessibleText className="home-modal-guide">{ending ? '안녕히 가세요. 또 오세요.' : '개인정보와 임시 입력 내용을 지우고\n대기화면으로 돌아갑니다'}</AccessibleText>
              <div className="common-modal-actions">
                <HelpPress className="notice-ghost common-outline" label="계속 이용" disabled={ending} onActivate={() => goToScreen('A-05')} />
                <HelpPress className="notice-primary" label="마칠래요" disabled={ending} onActivate={confirmEnd} />
              </div>
            </div>
          </CommonUiLayer>
        ) : null}
      </section>
    </PhotoShell>
  );
}

function VillageCard({ icon, label, caption, disabled, onActivate }) {
  const { pressed, handlers } = usePressFeedback(onActivate, { enabled: !disabled });
  return (
    <button
      type="button"
      className={`photo-vcard photo-card-shadow${pressed ? ' is-pressed' : ''}`}
      disabled={disabled || undefined}
      {...handlers}
    >
      <img src={icon} alt="" width="224" height="224" />
      <AccessibleText as="strong">{label}</AccessibleText>
      <AccessibleText as="em">{caption}</AccessibleText>
    </button>
  );
}
