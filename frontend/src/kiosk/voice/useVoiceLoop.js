// 앱에 붙이는 얇은 훅. 듣기 판단은 voiceLoop 에 있고, 여기는 신호만 잇는다.
import { useEffect } from 'react';
import {
  LISTEN_REQUEST,
  PRESENCE,
  SESSION_ENDED,
  SPEAKING,
  VOICE_TOGGLE,
  on,
} from '../events';
import { onTouch } from './touchGuard';
import { VOICE_ON } from './voiceConfig';
import { startConversation } from './startConversation';
import {
  noteScreen,
  noteSpeaking,
  noteTouch,
  onVoiceToggle,
  requestListen,
  stop,
} from './voiceLoop';

/** 앱 맨 위에서 한 번만 부른다. 스위치가 꺼져 있으면 아무것도 하지 않는다. */
export function useVoiceLoop() {
  useEffect(() => {
    if (!VOICE_ON) return undefined;
    noteScreen();
    const offs = [
      on(PRESENCE, (event) => {
        startConversation({ trigger: event.detail?.trigger || 'presence' });
      }),
      on(LISTEN_REQUEST, () => requestListen()),
      on(VOICE_TOGGLE, () => onVoiceToggle()),
      on(SPEAKING, (event) => noteSpeaking(Boolean(event.detail?.on))),
      on(SESSION_ENDED, () => stop()),
      onTouch(() => noteTouch()),
    ];
    const onPop = () => noteScreen();
    const onHide = () => {
      if (document.visibilityState === 'hidden') stop();
    };
    window.addEventListener('popstate', onPop);
    document.addEventListener('visibilitychange', onHide);
    return () => {
      offs.forEach((off) => off());
      window.removeEventListener('popstate', onPop);
      document.removeEventListener('visibilitychange', onHide);
      stop();
    };
  }, []);
}
