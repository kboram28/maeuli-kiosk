// 얼굴 화면이 카메라 클라이언트를 쓰는 훅.
// 숫자 배열은 콜백으로만 넘기고, 화면을 떠나면 지운다.
import { useCallback, useEffect, useRef, useState } from 'react';
import { announce } from '../speech/announce';
import { stopSpeaking } from '../speech/speak';
import { createCameraClient } from './cameraClient';
import { SPEAK_GAP_MS } from './faceConfig';
import { lineCopy, statusCopy } from './faceMessages';

const REGISTER_STEPS = ['front', 'left', 'right'];

export function useFaceCapture({ mode, onEmbedding, onFail, silent = false }) {
  const [phase, setPhase] = useState('connecting');
  const [statusCode, setStatusCode] = useState('');
  const [progress, setProgress] = useState(0);
  const [step, setStep] = useState('front');
  const [runId, setRunId] = useState(0);
  const clientRef = useRef(null);
  const stepTimer = useRef(null);
  const pendingRef = useRef(null);
  const stepRef = useRef('front');
  const phaseRef = useRef('connecting');
  const spokenRef = useRef({ text: '', at: 0, holding: false });
  const tokenRef = useRef(null);
  const onEmbeddingRef = useRef(onEmbedding);
  const onFailRef = useRef(onFail);
  onEmbeddingRef.current = onEmbedding;
  onFailRef.current = onFail;

  const silentRef = useRef(silent);
  silentRef.current = silent;

  const speak = useCallback((text, { holding = false } = {}) => {
    // 대기 화면은 사람이 지나갈 때마다 「얼굴이 안 보여요」를 읽으면 안 된다.
    if (silentRef.current) return;
    if (!text) return;
    const now = Date.now();
    const prev = spokenRef.current;
    // 유지 안내는 같은 구간에서 한 번만. 실패 뒤에 다시 유지가 오면 또 읽는다.
    if (holding && prev.holding) return;
    if (text === prev.text && now - prev.at < SPEAK_GAP_MS) return;
    spokenRef.current = { text, at: now, holding };
    // 왜: 촬영 안내는 화면 순위라 AI 답을 끊지 않는다. 새 안내가 오면 앞 안내는 speak가 끊는다. 10/15
    announce([text], {
      caption: false,
      listenAfter: false,
      priority: 'screen',
      onToken: (token) => { tokenRef.current = token; },
    });
  }, []);

  const giveEmbedding = useCallback((value) => {
    pendingRef.current = null;
    if (!value) return;
    onEmbeddingRef.current?.(value);
  }, []);

  const armCapture = useCallback(() => {
    phaseRef.current = 'capturing';
    setPhase('capturing');
    setRunId((value) => value + 1);
  }, []);

  useEffect(() => {
    const client = createCameraClient({
      onReady() {
        if (phaseRef.current === 'done' || phaseRef.current === 'error') return;
        armCapture();
        if (mode === 'register') speak(lineCopy(`STEP_${stepRef.current || 'front'}`).title);
      },
      onStatus(code, nextProgress, statusStep) {
        // 늦게 온 이전 단계 신호는 버린다. step 이 없으면 구버전이라 받는다.
        if (statusStep && stepRef.current && statusStep !== stepRef.current) return;
        if (phaseRef.current === 'preparing' || phaseRef.current === 'done' || phaseRef.current === 'error' || phaseRef.current === 'stepDone') return;
        if (phaseRef.current !== 'stepDone') {
          phaseRef.current = 'capturing';
          setPhase('capturing');
        }
        setStatusCode(code || '');
        if (typeof nextProgress === 'number') setProgress(nextProgress);
        if (code !== 'HOLDING') {
          spokenRef.current = { ...spokenRef.current, holding: false };
        }
        const copy = statusCopy(code, stepRef.current || statusStep);
        speak(copy.title, { holding: code === 'HOLDING' });
      },
      onStepDone(doneStep) {
        phaseRef.current = 'stepDone';
        setPhase('stepDone');
        setStatusCode('');
        speak(lineCopy('STEP_DONE').title);
        stepTimer.current = setTimeout(() => {
          const next = REGISTER_STEPS[REGISTER_STEPS.indexOf(doneStep) + 1];
          if (next) {
            stepRef.current = next;
            setStep(next);
            setProgress(0);
            setStatusCode('');
            phaseRef.current = 'capturing';
            setPhase('capturing');
            setRunId((value) => value + 1);
            speak(lineCopy(`STEP_${next}`).title);
            client.start('register', next);
            return;
          }
          phaseRef.current = 'done';
          setPhase('done');
          giveEmbedding(pendingRef.current);
        }, 1000);
      },
      onResult(embedding) {
        if (mode === 'verify') {
          phaseRef.current = 'done';
          setPhase('done');
          onEmbeddingRef.current?.(embedding);
          return;
        }
        // 오른쪽 단계의 「잘 됐어요」가 끝난 뒤에 넘기려고 잠깐만 둔다.
        pendingRef.current = embedding;
      },
      onError(code) {
        clearTimeout(stepTimer.current);
        phaseRef.current = 'error';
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
      // 왜: 얼굴 화면을 떠나면 그 화면이 시작한 안내만 끈다. 10/15
      if (tokenRef.current != null) stopSpeaking(tokenRef.current);
    };
  }, [armCapture, giveEmbedding, mode, speak]);

  const start = useCallback(() => {
    spokenRef.current = { text: '', at: 0, holding: false };
    pendingRef.current = null;
    setProgress(0);
    setStatusCode('');
    if (mode === 'register') {
      stepRef.current = 'front';
      setStep('front');
    } else {
      stepRef.current = 'front';
      setStep('front');
    }
    if (clientRef.current?.isReady()) {
      armCapture();
      if (mode === 'register') speak(lineCopy('STEP_front').title);
      clientRef.current.start(mode === 'register' ? 'register' : 'verify', mode === 'register' ? 'front' : undefined);
      return;
    }
    // 연결을 다시 시도하는 동안은 준비 중으로 둔다. 15초 결과 시계는 ready 뒤에만 돈다. 10/14
    phaseRef.current = 'preparing';
    setPhase('preparing');
    speak(lineCopy('PREPARING').title);
    clientRef.current?.start(mode === 'register' ? 'register' : 'verify', mode === 'register' ? 'front' : undefined);
  }, [armCapture, mode, speak]);

  const cancel = useCallback(() => {
    clearTimeout(stepTimer.current);
    pendingRef.current = null;
    clientRef.current?.cancel();
  }, []);

  return { phase, statusCode, progress, step, runId, start, cancel };
}
