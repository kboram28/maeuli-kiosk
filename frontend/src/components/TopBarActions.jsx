import { useEffect, useState } from 'react';
import { AUDIO_ON } from '../api/fallbackText';
import statusDone from '../assets/ai-status/done.svg';
import statusIdle from '../assets/ai-status/idle.svg';
import statusListen from '../assets/ai-status/listen.svg';
import statusProcess from '../assets/ai-status/process.svg';
import statusRecheck from '../assets/ai-status/recheck.svg';
import statusSpeak from '../assets/ai-status/speak.svg';
import logoutIcon from '../assets/dock/logout.svg';
import { getScreenFromUrl, goToScreen } from '../screenFlow';

/* 상단 오른쪽 AI 상태. 누르면 다음 색으로만 바뀌고 화면은 이동하지 않는다. */
const AI_STATES = [
  { id: 'idle', label: '대기', icon: statusIdle },
  { id: 'listen', label: '듣는 중', icon: statusListen },
  { id: 'process', label: '처리 중', icon: statusProcess },
  { id: 'speak', label: '말하는 중', icon: statusSpeak },
  { id: 'done', label: '완료', icon: statusDone },
  { id: 'recheck', label: '다시 확인', icon: statusRecheck },
];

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

  const cycleStatus = () => {
    setStatusIndex((current) => (current + 1) % AI_STATES.length);
    if (!AUDIO_ON) return;
    window.dispatchEvent(new CustomEvent('kiosk-action', {
      detail: { screen: getScreenFromUrl(), label: '소리 크게' },
    }));
  };

  return (
    <button
      type="button"
      className="idle-ai-status"
      aria-label={`AI 상태 ${status.label}`}
      onClick={cycleStatus}
    >
      <img src={status.icon} alt="" width="105.6" height="72" />
    </button>
  );
}

function EndButton() {
  return (
    <button type="button" className="idle-end-btn" aria-label="이용 종료" onClick={() => goToScreen('F-03')}>
      <img src={logoutIcon} alt="" width="88" height="88" />
    </button>
  );
}

export default function TopBarActions() {
  return (
    <div className="idle-top-actions">
      <AiStatusButton />
      <EndButton />
    </div>
  );
}
