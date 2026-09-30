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

// 대화도 화면 사용으로 본다 (2026-09-30 테스트 결과).
function markActivity() {
  window.dispatchEvent(new Event('kiosk-activity'));
}

function markBusy(busy) {
  window.dispatchEvent(new CustomEvent('kiosk-busy', { detail: { busy } }));
}

function answerSentences(res, answer) {
  const list = res?.response_sentences;
  if (Array.isArray(list) && list.length) return list;
  return [answer];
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
      if (message.type !== 'prompt') return;
      const text = String(message.text || '').trim();
      if (!text) return;
      if (busy) {
        channel.postMessage({ type: 'busy', text: '앞 답변을 읽는 중이에요. 끝난 뒤 다시 보내 주세요.' });
        return;
      }
      busy = true;
      markActivity();
      markBusy(true);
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
        // 종료는 인사를 끝까지 들은 뒤에 대기 화면으로 간다.
        const shouldEnd = res?.shouldEnd === true || res?.should_end === true || res?.screen === 'F-03';
        if (shouldEnd) {
          setAiStatus('speak');
          await speak(answerSentences(res, answer));
          setAiStatus('idle');
          await handleAiResponse(res || {});
        } else {
          // 화면을 먼저 열고, 그 위에서 답을 읽는다.
          const moving = handleAiResponse(res || {}, { fromAi: true }).catch((error) => {
            console.warn('[ai] 화면 이동 실패', error);
          });
          setAiStatus('speak');
          await speak(answerSentences(res, answer));
          setAiStatus('idle');
          await moving;
        }
        channel.postMessage({ type: 'reply', text: answer, screen: res?.screen || null });
      } catch (error) {
        setAiStatus('idle');
        const sentence = error?.sentences?.[0] || '답을 가져오지 못했어요.';
        addCaption('ai', `마을이 : ${sentence}`);
        channel.postMessage({ type: 'reply', text: sentence, screen: null });
      } finally {
        busy = false;
        markBusy(false);
        markActivity();
      }
    };

    return () => {
      window.clearInterval(alive);
      window.removeEventListener('kiosk-demo-ended', onEnded);
      channel.close();
    };
  }, []);
}
