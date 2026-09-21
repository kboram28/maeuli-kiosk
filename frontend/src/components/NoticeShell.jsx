import { useState } from 'react';
import AccessibleText from '../AccessibleText';
import { AUDIO_ON } from '../api/fallbackText';
import { hasUnsavedWork, rememberLeaveFrom } from '../draftGuard';
import { goToScreen } from '../screenFlow';
import CaptionPanel from './CaptionPanel';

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

const DEFAULT_CAPTIONS = [{ role: 'ai', text: '화면의 버튼을 눌러 주세요.' }];

export default function NoticeShell({
  screen,
  fontSizeMode,
  onToggleFontSize,
  brand = '마을정보',
  label,
  captions = DEFAULT_CAPTIONS,
  extraOverlay = null,
  children,
}) {
  const [captionOpen, setCaptionOpen] = useState(false);

  const goHome = () => {
    if (hasUnsavedWork(screen)) {
      rememberLeaveFrom(screen);
      goToScreen('F-02');
      return;
    }
    goToScreen('A-05');
  };

  const handleAudio = () => {
    if (!AUDIO_ON) return;
    window.dispatchEvent(new CustomEvent('kiosk-action', {
      detail: { screen, label: '소리 크게' },
    }));
  };

  return (
    <div className="idle-shell">
      <header className="idle-topbar">
        <AccessibleText className="idle-brand">{brand}</AccessibleText>
        <button type="button" className="idle-home-btn" aria-label="메뉴로" onClick={goHome}>
          <IconHome />
        </button>
      </header>

      <section className="notice-stage" data-geometry-lock aria-label={label}>
        {children}
      </section>

      {captionOpen ? (
        <CaptionPanel
          lines={captions.filter((line) => line?.text)}
          fontSizeMode={fontSizeMode}
          onToggleFontSize={onToggleFontSize}
          onClose={() => setCaptionOpen(false)}
        />
      ) : null}

      {extraOverlay}

      <footer className="idle-dock">
        <button type="button" className="idle-dock-btn" aria-label="소리 크게" onClick={handleAudio}>
          <IconAudio />
          <span className="idle-sr-only">소리 크게</span>
        </button>
        <button
          type="button"
          className={`idle-dock-btn${captionOpen || fontSizeMode === 'large' ? ' is-selected' : ''}`}
          aria-label="문자 보기"
          aria-pressed={captionOpen}
          onClick={() => setCaptionOpen((open) => !open)}
        >
          <IconCaption />
          <span className="idle-sr-only">문자 보기</span>
        </button>
      </footer>
    </div>
  );
}
