// 팝업 버튼이 고른 말을 같은 AI 대화로 보낸다. 화면은 듣기 코드를 가져오지 않는다.
import { useEffect } from 'react';
import { AI_REPLY, BUSY, on } from '../events';
import { stopSpeaking } from '../speech/speak';
import { runAiTurn } from './runAiTurn';

export function useAiReply() {
  useEffect(() => on(AI_REPLY, (event) => {
    const text = String(event.detail?.text || '').trim();
    if (!text) return;
    // 질문을 읽는 중이면 그 소리를 끊고, 잠금이 풀린 뒤에 버튼 답을 보낸다.
    stopSpeaking();
    const send = () => {
      runAiTurn(text, { source: 'operator' }).then((result) => {
        if (!result?.busy) return;
        const stop = on(BUSY, (busyEvent) => {
          if (busyEvent.detail?.busy) return;
          stop();
          runAiTurn(text, { source: 'operator' });
        });
      });
    };
    send();
  }), []);
}
