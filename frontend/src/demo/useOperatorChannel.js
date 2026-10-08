// 조종 창과 글자·신호만 주고받는다. AI 호출과 화면 이동은 kiosk/ai 가 한다.
// 듣기(voice)는 가져오지 않는다. 사람 있음은 PRESENCE 신호만 보낸다.
import { useEffect } from 'react';
import { runAiTurn } from '../kiosk/ai/runAiTurn';
import { BUSY, emit, on, PRESENCE, SESSION_ENDED, setAiStatus } from '../kiosk/events';
import { resetKiosk } from '../kiosk/session/resetKiosk';
import { stopSpeaking } from '../kiosk/speech/speak';

const CHANNEL_NAME = 'maeuli-demo';
const ALIVE_MS = 3000;

export default function useOperatorChannel() {
  useEffect(() => {
    const channel = new BroadcastChannel(CHANNEL_NAME);
    const alive = window.setInterval(() => {
      channel.postMessage({ type: 'alive' });
    }, ALIVE_MS);
    channel.postMessage({ type: 'alive' });

    // 세션 종료는 채널 이름을 모른다. 신호만 받아 조종 창에 알린다.
    const offEnded = on(SESSION_ENDED, () => channel.postMessage({ type: 'ended' }));
    // 45초가 넘어 잠금을 풀면, 조종 창의 「읽는 중」 안내만 지운다.
    const offStall = on(BUSY, (event) => {
      if (!event.detail?.stalled) return;
      channel.postMessage({ type: 'busy', text: '' });
    });

    channel.onmessage = async (event) => {
      const message = event.data || {};
      if (message.type === 'stopAudio') {
        stopSpeaking();
        setAiStatus('idle');
        return;
      }
      if (message.type === 'reset') {
        stopSpeaking();
        resetKiosk();
        return;
      }
      if (message.type === 'presence') {
        emit(PRESENCE, { trigger: 'operator' });
        return;
      }
      if (message.type !== 'prompt') return;
      const text = String(message.text || '').trim();
      if (!text) return;
      const turned = await runAiTurn(text, { source: 'operator' });
      if (turned.busy) {
        channel.postMessage({ type: 'busy', text: '앞 답변을 읽는 중이에요. 끝난 뒤 다시 보내 주세요.' });
        return;
      }
      if (!turned.ok) {
        channel.postMessage({ type: 'reply', text: turned.answer, screen: null });
        return;
      }
      channel.postMessage({
        type: 'result',
        action: turned.action || null,
        screen: turned.screen || null,
        moved: turned.moved || null,
        keys: turned.res && typeof turned.res === 'object' ? Object.keys(turned.res) : [],
        unknown: turned.unknown,
      });
      channel.postMessage({ type: 'reply', text: turned.answer, screen: turned.screen || null });
    };

    return () => {
      window.clearInterval(alive);
      offEnded();
      offStall();
      channel.close();
    };
  }, []);
}
