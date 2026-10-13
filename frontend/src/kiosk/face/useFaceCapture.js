// 얼굴 화면이 카메라 클라이언트를 쓰는 훅.
// 숫자 배열은 콜백으로만 넘기고, 화면을 떠나면 지운다.
import { useCallback, useEffect, useRef, useState } from 'react';
import { announce } from '../speech/announce';
import { createCameraClient } from './cameraClient';
import { SPEAK_GAP_MS } from './faceConfig';
import { lineCopy, statusCopy } from './faceMessages';

const REGISTER_STEPS = ['front', 'left', 'right'];

export function useFaceCapture({ mode, onEmbedding, onFail }) {
  const [phase, setPhase] = useState('connecting');
  const [statusCode, setStatusCode] = useState('');
  const [progress, setProgress] = useState(0);
  const [step, setStep] = useState(mode === 'register' ? 'front' : '');
  const clientRef = useRef(null);
  const stepTimer = useRef(null);
  const pendingRef = useRef(null);
  const spokenRef = useRef({ text: '', at: 0, holding: false });
  const onEmbeddingRef = useRef(onEmbedding);
  const onFailRef = useRef(onFail);
  onEmbeddingRef.current = onEmbedding;
  onFailRef.current = onFail;

  const speak = useCallback((text, { holding = false } = {}) => {
    if (!text) return;
    const now = Date.now();
    const prev = spokenRef.current;
    // 유지 안내는 한 번만. 진행 숫자가 바뀔 때마다 다시 읽지 않는다.
    if (holding && prev.holding) return;
    if (text === prev.text && now - prev.at < SPEAK_GAP_MS) return;
    spokenRef.current = { text, at: now, holding: prev.holding || holding };
    announce([text], { caption: false, listenAfter: false });
  }, []);

  const giveEmbedding = useCallback((value) => {
    pendingRef.current = null;
    if (!value) return;
    onEmbeddingRef.current?.(value);
  }, []);

  useEffect(() => {
    const client = createCameraClient({
      onStatus(code, nextProgress) {
        setPhase((current) => (current === 'done' || current === 'error' || current === 'stepDone' ? current : 'capturing'));
        setStatusCode(code || '');
        if (typeof nextProgress === 'number') setProgress(nextProgress);
        const copy = statusCopy(code);
        speak(copy.title, { holding: code === 'HOLDING' });
      },
      onStepDone(doneStep) {
        setPhase('stepDone');
        setStatusCode('');
        speak(lineCopy('STEP_DONE').title);
        stepTimer.current = setTimeout(() => {
          const next = REGISTER_STEPS[REGISTER_STEPS.indexOf(doneStep) + 1];
          if (next) {
            setStep(next);
            setProgress(0);
            setStatusCode('');
            setPhase('capturing');
            speak(lineCopy(`STEP_${next}`).title);
            client.start('register', next);
            return;
          }
          setPhase('done');
          giveEmbedding(pendingRef.current);
        }, 1000);
      },
      onResult(embedding) {
        if (mode === 'verify') {
          setPhase('done');
          onEmbeddingRef.current?.(embedding);
          return;
        }
        // 오른쪽 단계의 「잘 됐어요」가 끝난 뒤에 넘기려고 잠깐만 둔다.
        pendingRef.current = embedding;
      },
      onError(code) {
        setPhase('error');
        setStatusCode(code || 'CAMERA_ERROR');
        onFailRef.current?.(code || 'CAMERA_ERROR');
      },
    });
    clientRef.current = client;
    return () => {
      clearTimeout(stepTimer.current);
      pendingRef.current = null;
      client.cancel();
      client.close();
      clientRef.current = null;
    };
  }, [giveEmbedding, mode, speak]);

  const start = useCallback(() => {
    spokenRef.current = { text: '', at: 0, holding: false };
    pendingRef.current = null;
    setProgress(0);
    setStatusCode('');
    setPhase('connecting');
    if (mode === 'register') {
      setStep('front');
      speak(lineCopy('STEP_front').title);
      clientRef.current?.start('register', 'front');
      return;
    }
    clientRef.current?.start('verify');
  }, [mode, speak]);

  const cancel = useCallback(() => {
    clearTimeout(stepTimer.current);
    pendingRef.current = null;
    clientRef.current?.cancel();
  }, []);

  return { phase, statusCode, progress, step, start, cancel };
}
