import { useState } from 'react';
import AccessibleText from '../AccessibleText';
import { AUDIO_ON } from '../api/fallbackText';
import { MEMBER_NAME_KEY } from '../kioskSession';
import { goToScreen } from '../screenFlow';
import { finishSession } from '../sessionEnd';
import usePressFeedback from '../usePressFeedback';
import HelpPress from './HelpPress';

function IconHome() {
  return (
    <svg className="idle-icon" viewBox="0 0 72 72" aria-hidden="true">
      <path d="M12 32.5 36 12l24 20.5V60a4 4 0 0 1-4 4H16a4 4 0 0 1-4-4V32.5Z" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinejoin="round" />
      <path d="M28 64V42h16v22" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinejoin="round" />
    </svg>
  );
}

function IconAudio() {
  return (
    <svg className="idle-dock-icon" viewBox="0 0 72 72" aria-hidden="true">
      <path d="M22 20c-12 10-12 30 0 40" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
      <circle cx="36" cy="40" r="5" fill="currentColor" />
      <path d="M50 20c12 10 12 30 0 40" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
    </svg>
  );
}

function IconCaption() {
  return (
    <svg className="idle-dock-icon" viewBox="0 0 72 72" aria-hidden="true">
      <path d="M16 18h40a8 8 0 0 1 8 8v22a8 8 0 0 1-8 8H34l-12 10v-10H16a8 8 0 0 1-8-8V26a8 8 0 0 1 8-8Z" fill="none" stroke="currentColor" strokeWidth="4" strokeLinejoin="round" />
      <path d="M26 34h6M36 34h14" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
    </svg>
  );
}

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

function MenuTile({ label, icon, onActivate }) {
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

const STATS = [
  {
    id: 'notice',
    icon: <IconNoticeMini />,
    title: '공지·지원',
    lines: ['안 읽은 공지 2건', '맞춤 지원금 1건'],
  },
  {
    id: 'help',
    icon: <IconHelpMini />,
    title: '내 품앗이',
    lines: ['신청 1건', '남은 시간 2시간', '완료 예정 오후 4시'],
  },
  {
    id: 'market',
    icon: <IconMarketMini />,
    title: '공동구매',
    lines: ['마감 3일 전', '내 상품 4개'],
  },
];

const TILES = [
  { id: 'notice', label: '공지', icon: <IconNotice /> },
  { id: 'help', label: '품앗이', icon: <IconHelp /> },
  { id: 'market', label: '공동구매', icon: <IconMarket /> },
  { id: 'utility', label: '편의기능', icon: <IconUtility /> },
];

export default function HomeMenuScreen({ mode, fontSizeMode, onToggleFontSize }) {
  const [name] = useState(() => window.sessionStorage.getItem(MEMBER_NAME_KEY) || '');
  const [utilityOpen, setUtilityOpen] = useState(false);
  const [ending, setEnding] = useState(false);
  const endOpen = mode === 'end';

  const goHome = () => goToScreen('F-03');
  const greeting = name ? `${name} 님, 안녕하세요!` : '안녕하세요!';

  const confirmEnd = async () => {
    if (ending) return;
    setEnding(true);
    await finishSession();
    goToScreen('A-01');
  };

  const handleAudio = () => {
    if (!AUDIO_ON) return;
    window.dispatchEvent(new CustomEvent('kiosk-action', {
      detail: { screen: 'A-05', label: '소리 크게' },
    }));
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
        <button type="button" className="idle-home-btn" aria-label="이용 종료" onClick={goHome}>
          <IconHome />
        </button>
      </header>

      <section className="home-stage" data-geometry-lock aria-label="로그인 후 메뉴">
        <section className="home-summary" data-geometry-lock aria-label="내 현황">
          <AccessibleText className="home-hello">{greeting}</AccessibleText>
          <div className="home-stats">
            {STATS.map((stat) => (
              <div className="home-stat" key={stat.id}>
                <div className="home-stat-head">
                  {stat.icon}
                  <AccessibleText className="home-stat-title">{stat.title}</AccessibleText>
                </div>
                {stat.lines.map((line) => (
                  <AccessibleText key={line} className="home-stat-line">{line}</AccessibleText>
                ))}
              </div>
            ))}
          </div>
        </section>

        <div className="home-grid">
          {TILES.map((tile) => (
            <MenuTile
              key={tile.id}
              label={tile.label}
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
              <AccessibleText className="home-modal-guide">다음 단계에서 준비됩니다</AccessibleText>
              <AccessibleText className="home-modal-caption">현재 MVP에서는 화면 구성만 확인합니다</AccessibleText>
              <CloseButton onActivate={() => setUtilityOpen(false)} />
            </div>
          </div>
        ) : null}
      </section>

      <footer className="idle-dock">
        <button
          type="button"
          className="idle-dock-btn"
          aria-label="소리 크게"
          onClick={handleAudio}
        >
          <IconAudio />
          <span className="idle-sr-only">소리 크게</span>
        </button>
        <button
          type="button"
          className={`idle-dock-btn${fontSizeMode === 'large' ? ' is-selected' : ''}`}
          aria-label="글씨 크게"
          aria-pressed={fontSizeMode === 'large'}
          onClick={onToggleFontSize}
        >
          <IconCaption />
          <span className="idle-sr-only">글씨 크게</span>
        </button>
      </footer>
    </div>
  );
}
