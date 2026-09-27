import { useEffect, useState } from 'react';
import AccessibleText from '../AccessibleText';
import {
  getHelpRequests, getIdlePanel, getMyHelpApplications, getMyMarketRequests, getNotices, getWelfarePrograms,
} from '../api/kiosk';
import { isMember } from '../guestAccess';
import { slotLabel, toKoreanDate, weekdayShort } from '../helpFormat';
import { MEMBER_NAME_KEY } from '../kioskSession';
import { formatMarketSummary, formatVisitDay } from '../marketSummary';
import { goToScreen } from '../screenFlow';
import { ensureSession } from '../ensureSession';
import { finishSession } from '../sessionEnd';
import usePressFeedback from '../usePressFeedback';
import HelpPress from './HelpPress';
import KioskBar from './KioskBar';
import TopBarActions from './TopBarActions';

function IconNoticeMini() {
  return (
    <svg className="home-stat-icon" viewBox="0 0 48 48" aria-hidden="true">
      <rect x="10" y="8" width="28" height="34" rx="3" fill="none" stroke="currentColor" strokeWidth="2.4" />
      <path d="M16 18h16M16 26h16M16 34h10" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  );
}

function IconHelpMini() {
  return (
    <svg className="home-stat-icon" viewBox="0 0 48 48" aria-hidden="true">
      <circle cx="24" cy="14" r="6" fill="none" stroke="currentColor" strokeWidth="2.4" />
      <circle cx="12" cy="18" r="4.5" fill="none" stroke="currentColor" strokeWidth="2.4" />
      <circle cx="36" cy="18" r="4.5" fill="none" stroke="currentColor" strokeWidth="2.4" />
      <path d="M8 38c2-8 8-12 16-12s14 4 16 12" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  );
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
    <svg className="home-tile-icon" viewBox="0 0 160 120" aria-hidden="true">
      <path d="M46 38v44l28-12h18a22 22 0 0 0 0-44H74L46 38Z" fill="none" stroke="currentColor" strokeWidth="5.5" strokeLinejoin="round" />
      <path d="M112 48c10 8 10 28 0 36" fill="none" stroke="currentColor" strokeWidth="5.5" strokeLinecap="round" />
      <path d="M124 38c16 12 16 44 0 56" fill="none" stroke="currentColor" strokeWidth="5.5" strokeLinecap="round" />
    </svg>
  );
}

function IconHelp() {
  return (
    <svg className="home-tile-icon" viewBox="0 0 160 120" aria-hidden="true">
      <circle cx="80" cy="34" r="14" fill="none" stroke="currentColor" strokeWidth="5.5" />
      <circle cx="46" cy="42" r="11" fill="none" stroke="currentColor" strokeWidth="5.5" />
      <circle cx="114" cy="42" r="11" fill="none" stroke="currentColor" strokeWidth="5.5" />
      <path d="M42 96c4-22 16-32 38-32s34 10 38 32" fill="none" stroke="currentColor" strokeWidth="5.5" strokeLinecap="round" />
      <path d="M24 98c4-16 12-24 26-26M136 98c-4-16-12-24-26-26" fill="none" stroke="currentColor" strokeWidth="5.5" strokeLinecap="round" />
    </svg>
  );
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

function MenuTile({ label, caption, icon, onActivate }) {
  const { pressed, handlers } = usePressFeedback(onActivate);

  return (
    <button
      type="button"
      className={`home-tile${pressed ? ' is-pressed' : ''}`}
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

function CloseButton({ onActivate }) {
  const { pressed, handlers } = usePressFeedback(onActivate);

  return (
    <button
      type="button"
      className={`home-modal-close${pressed ? ' is-pressed' : ''}`}
      aria-busy={pressed || undefined}
      {...handlers}
    >
      <AccessibleText as="span">닫기</AccessibleText>
    </button>
  );
}

const STAT_ICONS = {
  notice: <IconNoticeMini />,
  help: <IconHelpMini />,
  market: <IconMarketMini />,
};

/** next_cursor가 있으면 이번 페이지 길이를 전체 개수로 쓰면 안 된다. */
function countListed(res) {
  if (!res) return null;
  if (res.next_cursor) return null;
  if (res.is_empty) return 0;
  return Array.isArray(res.items) ? res.items.length : null;
}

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
      countLine(data.noticeCount, '새 공지'),
      countLine(data.welfareCount, '지원 사업'),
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
      lines: [countLine(countRequests(data.marketReqs), '요청 접수'), formatVisitDay(data.panel?.next_visit)].filter(Boolean),
    },
  ];
}

const TILES = [
  { id: 'notice', label: '공지', icon: <IconNotice /> },
  { id: 'help', label: '품앗이', icon: <IconHelp /> },
  { id: 'market', label: '공동구매', icon: <IconMarket /> },
  { id: 'utility', label: '편의기능', caption: '준비 중', icon: <IconUtility /> },
];

export default function HomeMenuScreen({ mode, fontSizeMode, onToggleFontSize }) {
  const [name] = useState(() => window.sessionStorage.getItem(MEMBER_NAME_KEY) || '');
  const [utilityOpen, setUtilityOpen] = useState(false);
  const [ending, setEnding] = useState(false);
  const [cardData, setCardData] = useState({
    panel: null, noticeCount: null, welfareCount: null, nearest: null,
    latestNoticeTitle: '', helpApps: null, marketReqs: null,
  });
  const endOpen = mode === 'end';
  const cardMode = isMember() ? 'member' : 'guest';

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
      const [notices, welfare, help] = await Promise.all([
        getNotices({ limit: 50 }).catch(() => null),
        getWelfarePrograms({ limit: 50 }).catch(() => null),
        getHelpRequests({ limit: 50, include_full: false }).catch(() => null),
      ]);
      if (!alive) return;
      setCardData({
        panel,
        noticeCount: countListed(notices),
        welfareCount: countListed(welfare),
        nearest: nearestRecruit(help?.items),
        latestNoticeTitle: '',
        helpApps: null,
        marketReqs: null,
      });
    };
    load();
    return () => { alive = false; };
  }, [cardMode]);

  const greeting = cardMode === 'guest'
    ? '어서 오세요! 마을 소식이에요'
    : (name ? `${name} 님, 안녕하세요!` : '안녕하세요!');
  const stats = summaryCards(cardMode, cardData);

  const confirmEnd = async () => {
    if (ending) return;
    setEnding(true);
    await finishSession();
    goToScreen('A-01', { reset: true });
  };

  const handleTile = (label) => {
    if (label === '편의기능') {
      setUtilityOpen(true);
      return;
    }
    window.dispatchEvent(new CustomEvent('kiosk-action', {
      detail: { screen: 'A-05', label },
    }));
  };

  return (
    <div className="idle-shell">
      <header className="idle-topbar">
        <AccessibleText className="idle-brand">마을이</AccessibleText>
        <TopBarActions />
      </header>

      <section className="home-stage" data-geometry-lock aria-label="로그인 후 메뉴">
        <section className="home-summary" data-geometry-lock aria-label={cardMode === 'guest' ? '마을 소식' : '내 현황'}>
          <AccessibleText className={`home-hello${cardMode === 'guest' ? ' home-hello--guest' : ''}`}>{greeting}</AccessibleText>
          <div className="home-stats">
            {stats.map((stat) => (
              <div className="home-stat" key={stat.id}>
                <div className="home-stat-head">
                  {STAT_ICONS[stat.id]}
                  <AccessibleText className="home-stat-title">{stat.title}</AccessibleText>
                </div>
                {stat.lines.map((line) => (
                  <AccessibleText key={line} className="home-stat-line">{line}</AccessibleText>
                ))}
              </div>
            ))}
          </div>
          {cardMode === 'guest' ? (
            <AccessibleText className="home-guest-note">자세히 보기·신청은 본인 확인 후</AccessibleText>
          ) : null}
        </section>

        <div className="home-grid">
          {TILES.map((tile) => (
            <MenuTile
              key={tile.id}
              label={tile.label}
              caption={tile.caption}
              icon={tile.icon}
              onActivate={() => handleTile(tile.label)}
            />
          ))}
        </div>

        {endOpen ? (
          <div className="home-modal-layer" role="presentation">
            <div className="home-modal" data-geometry-lock role="dialog" aria-modal="true" aria-labelledby="end-title">
              <AccessibleText id="end-title" className="home-modal-title">이용을 마칠까요?</AccessibleText>
              <AccessibleText className="home-modal-guide">개인정보와 임시 입력 내용을 지우고 대기화면으로 돌아갑니다</AccessibleText>
              <div className="common-modal-actions">
                <HelpPress className="notice-ghost common-outline" label="계속 이용" onActivate={() => goToScreen('A-05')} />
                <HelpPress className="notice-primary" label="이용 종료" disabled={ending} onActivate={confirmEnd} />
              </div>
            </div>
          </div>
        ) : null}

        {utilityOpen && !endOpen ? (
          <div className="home-modal-layer" role="presentation">
            <div className="home-modal" data-geometry-lock role="dialog" aria-modal="true" aria-labelledby="utility-title">
              <AccessibleText id="utility-title" className="home-modal-title">편의기능</AccessibleText>
              <AccessibleText className="home-modal-guide">쓰실 기능을 골라 주세요</AccessibleText>
              <div className="home-menu-list">
                <HelpPress className="home-menu-option" label="복지 정보" onActivate={() => goToScreen('W-01')} />
                <HelpPress className="home-menu-option" label="택시 부르기 · 준비 중" disabled onActivate={() => {}} />
                <HelpPress className="home-menu-option" label="영상 통화 · 준비 중" disabled onActivate={() => {}} />
              </div>
              <CloseButton onActivate={() => setUtilityOpen(false)} />
            </div>
          </div>
        ) : null}
      </section>

      <KioskBar screen="A-05" fontSizeMode={fontSizeMode} onToggleFontSize={onToggleFontSize} />
    </div>
  );
}
