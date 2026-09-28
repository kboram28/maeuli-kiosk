// 키오스크 창이 조종 창의 글자를 받아 AI·소리·화면 이동을 한다.
// VITE_DEMO 가 아니면 App 이 이 파일을 불러오지 않는다.
import { useEffect } from 'react';
import { getSessionToken } from '../api/client';
import { postAiChat } from '../api/kiosk';
import { SESSION_ID_KEY } from '../kioskSession';
import { speak, stopSpeaking } from '../kiosk/speech/speak';
import { resetKiosk } from '../kiosk/session/resetKiosk';
import { addCaption } from './captions';
import { handleAiResponse } from './handleAiResponse';

const CHANNEL_NAME = 'maeuli-demo';
const THREAD_KEY = 'kiosk-ai-thread';
const ALIVE_MS = 3000;

function setAiStatus(id) {
  window.dispatchEvent(new CustomEvent('kiosk-ai-status', { detail: { id } }));
}

export default function useOperatorChannel() {
  useEffect(() => {
    const channel = new BroadcastChannel(CHANNEL_NAME);
    let busy = false;

    const alive = window.setInterval(() => {
      channel.postMessage({ type: 'alive' });
    }, ALIVE_MS);
    channel.postMessage({ type: 'alive' });

    const onEnded = () => channel.postMessage({ type: 'ended' });
    window.addEventListener('kiosk-demo-ended', onEnded);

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
      if (message.type !== 'prompt' || busy) return;
      const text = String(message.text || '').trim();
      if (!text) return;
      busy = true;
      try {
        setAiStatus('listen');
        addCaption('user', `나 : ${text}`);
        let threadId = window.sessionStorage.getItem(THREAD_KEY) || '';
        if (!threadId) {
          threadId = crypto.randomUUID?.() || `th-${Date.now()}`;
          window.sessionStorage.setItem(THREAD_KEY, threadId);
        }
        const res = await postAiChat({
          message: text,
          threadId,
          sessionId: window.sessionStorage.getItem(SESSION_ID_KEY) || '',
          sessionToken: getSessionToken() || '',
        });
        const nextThread = res?.thread_id || res?.threadId;
        if (nextThread) window.sessionStorage.setItem(THREAD_KEY, nextThread);
        const answer = res?.response || '';
        addCaption('ai', `마을이 : ${answer}`);
        setAiStatus('speak');
        await speak([answer]);
        setAiStatus('idle');
        await handleAiResponse(res || {});
        channel.postMessage({ type: 'reply', text: answer, screen: res?.screen || null });
      } catch (error) {
        setAiStatus('idle');
        const sentence = error?.sentences?.[0] || '답을 가져오지 못했어요.';
        addCaption('ai', `마을이 : ${sentence}`);
        channel.postMessage({ type: 'reply', text: sentence, screen: null });
      } finally {
        busy = false;
      }
    };

    return () => {
      window.clearInterval(alive);
      window.removeEventListener('kiosk-demo-ended', onEnded);
      channel.close();
    };
  }, []);
}
