import { useState } from 'react';
import AccessibleText from '../AccessibleText';
import { AUDIO_ON } from '../api/fallbackText';
import HelpPress from './HelpPress';

const DEFAULT_LINES = [{ role: 'ai', text: '화면의 버튼을 눌러 주세요.' }];

/* Figma v0.4 AIState. 누르면 다음 상태로만 바뀌고 화면은 이동하지 않는다. */
const AI_STATES = [
  { id: 'idle', label: '대기' },
  { id: 'listen', label: '듣는 중' },
  { id: 'process', label: '처리 중' },
  { id: 'speak', label: '말하는 중' },
  { id: 'done', label: '완료' },
  { id: 'recheck', label: '다시 확인' },
];

function IconAiStatus() {
  return (
    <svg className="kiosk-ai-icon" viewBox="0 0 72 72" aria-hidden="true">
      <path d="M24 16c-12 10-12 30 0 40" fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round" />
      <circle cx="36" cy="36" r="8" fill="currentColor" />
      <path d="M48 16c12 10 12 30 0 40" fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round" />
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
  const [statusIndex, setStatusIndex] = useState(0);
  const chat = (lines && lines.length ? lines : DEFAULT_LINES).filter((line) => line?.text);
  const status = AI_STATES[statusIndex];

  const cycleStatus = () => {
    setStatusIndex((current) => (current + 1) % AI_STATES.length);
    // 소리 크기 동작은 지우지 않고, 소리를 켤 때만 같이 보낸다.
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
          className={`kiosk-ai-btn kiosk-ai-status kiosk-ai-status--${status.id}`}
          aria-label={`AI 상태 ${status.label}`}
          onClick={cycleStatus}
        >
          <IconAiStatus />
          <span className="idle-sr-only">{status.label}</span>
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
