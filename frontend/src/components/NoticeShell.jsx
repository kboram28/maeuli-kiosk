import AccessibleText from '../AccessibleText';
import { AUDIO_ON } from '../api/fallbackText';
import { goToScreen } from '../screenFlow';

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

export default function NoticeShell({
  screen,
  fontSizeMode,
  onToggleFontSize,
  label,
  children,
}) {
  const goHome = () => goToScreen('A-05');

  const handleAudio = () => {
    if (!AUDIO_ON) return;
    window.dispatchEvent(new CustomEvent('kiosk-action', {
      detail: { screen, label: '소리 크게' },
    }));
  };

  return (
    <div className="idle-shell">
      <header className="idle-topbar">
        <AccessibleText className="idle-brand">마을정보</AccessibleText>
        <button type="button" className="idle-home-btn" aria-label="메뉴로" onClick={goHome}>
          <IconHome />
        </button>
      </header>

      <section className="notice-stage" data-geometry-lock aria-label={label}>
        {children}
      </section>

      <footer className="idle-dock">
        <button type="button" className="idle-dock-btn" aria-label="소리 크게" onClick={handleAudio}>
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
