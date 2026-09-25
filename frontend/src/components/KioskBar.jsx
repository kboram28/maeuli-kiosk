import { useState } from 'react';
import AccessibleText from '../AccessibleText';
import { AUDIO_ON } from '../api/fallbackText';
import HelpPress from './HelpPress';

const DEFAULT_LINES = [{ role: 'ai', text: '화면의 버튼을 눌러 주세요.' }];

function IconAudio() {
  return (
    <svg className="kiosk-ai-icon" viewBox="0 0 72 72" aria-hidden="true">
      <path d="M22 20c-12 10-12 30 0 40" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
      <circle cx="36" cy="40" r="5" fill="currentColor" />
      <path d="M50 20c12 10 12 30 0 40" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
    </svg>
  );
}

function IconChat() {
  return (
    <svg className="kiosk-ai-icon" viewBox="0 0 72 72" aria-hidden="true">
      <path d="M16 18h40a8 8 0 0 1 8 8v22a8 8 0 0 1-8 8H34l-12 10v-10H16a8 8 0 0 1-8-8V26a8 8 0 0 1 8-8Z" fill="none" stroke="currentColor" strokeWidth="4" strokeLinejoin="round" />
      <path d="M26 38h4M36 38h4M46 38h4" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
    </svg>
  );
}

/**
 * 하단 AI바 + AI 대화창.
 * 글씨 크게는 하단 버튼이 아니라 대화창 안에만 둔다.
 */
export default function KioskBar({ screen, fontSizeMode, onToggleFontSize, lines }) {
  const [open, setOpen] = useState(false);
  const chat = (lines && lines.length ? lines : DEFAULT_LINES).filter((line) => line?.text);

  const handleAudio = () => {
    if (!AUDIO_ON) return;
    window.dispatchEvent(new CustomEvent('kiosk-action', {
      detail: { screen, label: '소리 크게' },
    }));
  };

  return (
    <>
      {open ? (
        <div className="ai-chat" role="presentation">
          <button type="button" className="ai-chat-scrim" aria-label="대화창 닫기" onClick={() => setOpen(false)} />
          <div className="ai-chat-sheet" data-geometry-lock role="dialog" aria-modal="true" aria-label="AI 대화 내용">
            <div className="caption-handle" aria-hidden="true" />
            <div className="caption-head">
              <AccessibleText className="caption-title">AI 대화 내용</AccessibleText>
              <HelpPress className="caption-close" label="닫기" onActivate={() => setOpen(false)} />
            </div>
            <div className="caption-log">
              {chat.map((line, index) => (
                <AccessibleText
                  key={`${line.role}-${index}`}
                  className={`caption-bubble caption-bubble--${line.role === 'user' ? 'user' : 'ai'}`}
                >
                  {line.text}
                </AccessibleText>
              ))}
            </div>
            <AccessibleText className="caption-hint">위로 밀어 이전 대화를 볼 수 있습니다</AccessibleText>
            <HelpPress
              className={`notice-ghost caption-font${fontSizeMode === 'large' ? ' is-selected' : ''}`}
              label={fontSizeMode === 'large' ? '글씨 보통' : '글씨 크게'}
              onActivate={onToggleFontSize}
            />
          </div>
        </div>
      ) : null}

      <footer className="kiosk-ai-bar">
        <button
          type="button"
          className="kiosk-ai-btn"
          aria-label="소리 크게"
          onClick={handleAudio}
        >
          <IconAudio />
          <span className="idle-sr-only">소리 크게</span>
        </button>
        <button
          type="button"
          className={`kiosk-ai-btn${open ? ' is-selected' : ''}`}
          aria-label="AI 대화창"
          aria-pressed={open}
          onClick={() => setOpen((current) => !current)}
        >
          <IconChat />
          <span className="idle-sr-only">AI 대화창</span>
        </button>
      </footer>
    </>
  );
}
