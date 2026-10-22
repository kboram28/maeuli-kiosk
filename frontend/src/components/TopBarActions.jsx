import { useEffect, useState } from 'react';
import { getAiStatusIcon, normalizeAiStatus } from '../kiosk/aiStatusIcon';
import { emit, VOICE_TOGGLE } from '../kiosk/events';
import { goToScreen } from '../screenFlow';
import AIStatusIcon from './AIStatusIcon';
import LoginIcon from './icons/LoginIcon';
import LogoutIcon from './icons/LogoutIcon';

/* 상단 오른쪽 AI 상태. 누르면 듣기 신호만 보낸다. 마이크 판단은 voice 가 한다. */
/* done·recheck 는 normalizeAiStatus 에서 idle·process 로 바뀜. 이 목록은 4개만 둔다. */
const AI_STATES = [
  { id: 'idle', label: '대기' },
  { id: 'listen', label: '듣는 중' },
  { id: 'process', label: '처리 중' },
  { id: 'speak', label: '말하는 중' },
];

/* 기존 짧은 이름 → 옛 아이콘이 받는 상태값. 이벤트 id(listen 등)는 그대로 둔다. */
/* done·recheck 는 normalizeAiStatus 에서 idle·process 로 바뀜. */
const ICON_STATUS = {
  idle: 'idle',
  listen: 'listening',
  process: 'processing',
  speak: 'speaking',
};

function voiceButtonLabel(id) {
  if (id === 'listen') return '듣는 중, 누르면 보내기';
  if (id === 'speak') return '말하는 중, 누르면 끊고 듣기';
  if (id === 'process') return '처리 중';
  if (id === 'done') return '완료, 누르면 듣기';
  if (id === 'recheck') return '다시 확인, 누르면 듣기';
  return '대기, 누르면 말하기';
}

/* 사진 시안 머리줄. 대기만 시안 문장이다. 792:1928 */
/* done·recheck 는 normalizeAiStatus 에서 idle·process 로 바뀌므로 글자도 대기 중·처리 중이 된다. */
const PHOTO_LABEL = {
  idle: '대기 중',
  listen: '듣는 중',
  process: '처리 중',
  speak: '말하는 중',
};

export function PhotoAiStatus() {
  // 받은 값은 4개로 맞춘 뒤 저장해서 글자와 그림이 같은 상태를 보게 한다.
  const [statusId, setStatusId] = useState('idle');

  useEffect(() => {
    const onStatus = (event) => {
      setStatusId(normalizeAiStatus(event.detail?.id));
    };
    window.addEventListener('kiosk-ai-status', onStatus);
    return () => window.removeEventListener('kiosk-ai-status', onStatus);
  }, []);

  return (
    <button
      type="button"
      className="idle-ai-status photo-ai"
      data-voice-control=""
      aria-label={voiceButtonLabel(statusId)}
      onClick={() => emit(VOICE_TOGGLE)}
    >
      {/* 자리는 예전 새싹과 같은 100×112. 그림만 그 자리에서 크게 겹친다. */}
      <span className="ai-status-icon-slot">
        <img
          className="ai-status-icon-img"
          src={getAiStatusIcon(statusId)}
          alt=""
          aria-hidden="true"
          draggable={false}
        />
      </span>
      <span>{PHOTO_LABEL[statusId] || '대기 중'}</span>
    </button>
  );
}

function AiStatusButton() {
  const [statusIndex, setStatusIndex] = useState(0);
  const status = AI_STATES[statusIndex];

  useEffect(() => {
    const onStatus = (event) => {
      const index = AI_STATES.findIndex((item) => item.id === event.detail?.id);
      if (index >= 0) setStatusIndex(index);
    };
    window.addEventListener('kiosk-ai-status', onStatus);
    return () => window.removeEventListener('kiosk-ai-status', onStatus);
  }, []);

  return (
    <button
      type="button"
      className="idle-ai-status"
      data-voice-control=""
      aria-label={voiceButtonLabel(status.id)}
      onClick={() => emit(VOICE_TOGGLE)}
    >
      <AIStatusIcon status={ICON_STATUS[status.id]} />
    </button>
  );
}

// 오른쪽 자리 하나. 대기(세션 없음)는 로그인, 세션이 있으면 이용 종료.
function AuthButton({ authAction, onLogin, onExit }) {
  if (authAction === 'login') {
    return (
      <button
        type="button"
        className="idle-end-btn"
        aria-label="본인 확인하고 들어가기"
        onClick={(event) => {
          event.stopPropagation();
          onLogin?.(event);
        }}
      >
        <LoginIcon />
      </button>
    );
  }

  return (
    <button
      type="button"
      className="idle-end-btn"
      aria-label="이용 종료"
      onClick={(event) => {
        event.stopPropagation();
        // 종료 확인(F-03)은 예전과 같다. 넘긴 동작이 없으면 그 화면으로 간다.
        if (onExit) onExit(event);
        else goToScreen('F-03');
      }}
    >
      <LogoutIcon />
    </button>
  );
}

export default function TopBarActions({ authAction = 'logout', onLogin, onExit }) {
  return (
    <div className="idle-top-actions">
      <AiStatusButton />
      <AuthButton authAction={authAction} onLogin={onLogin} onExit={onExit} />
    </div>
  );
}
