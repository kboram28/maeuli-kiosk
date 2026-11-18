// 앱에 붙이는 얇은 훅. 듣기 판단은 voiceLoop 에 있고, 여기는 신호만 잇는다.
import { useEffect } from 'react';
import {
  LISTEN_REQUEST,
  PRESENCE,
  SESSION_ENDED,
  SPEAKING,
  VOICE_ARM,
  VOICE_TOGGLE,
  on,
} from '../events';
import { onTouch } from './touchGuard';
import { VOICE_ON } from './voiceConfig';
import { startConversation } from './startConversation';
import {
  armLoop,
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
        startConversation({
          trigger: event.detail?.trigger || 'presence',
          // 왜(11/17 선 멘트): 얼굴 확인이 안 되고 이미 G-00 을 읽었으면 인사를 다시 읽지 않는다.
          skipGreeting: event.detail?.skipGreeting === true,
        });
      }),
      on(LISTEN_REQUEST, () => requestListen()),
      // 왜(11/18 목서버 1번): 얼굴 자동 로그인·번호 로그인은 startConversation 을 안 타서, 확인 화면이 이 신호로 고리를 켠다.
      on(VOICE_ARM, () => armLoop()),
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
