// 본인 확인된 세션에서 카메라의 「있다/없다」만 보고, 비면 로그아웃한다.
import { useEffect, useRef, useState } from 'react';
import { IDENTITY_METHOD_KEY } from '../../kioskSession';
import { getScreenFromUrl } from '../../screenFlow';
import { ACTIVITY, AI_STATUS, BUSY, on, SPEAKING } from '../events';
import { endSession } from '../session/endSession';
import {
  IDLE_CAMERA_RETRY_MS,
  LEAVE_END_MS,
  LEAVE_HIDE_MS,
  LEAVE_WATCH_ON,
} from './faceConfig';
import { createLeaveWatch } from './leaveWatch';
import { useFaceCapture } from './useFaceCapture';

const SKIP_SCREENS = ['A-01', 'A-06', 'A-07', 'A-08'];

function watchAllowed() {
  if (!LEAVE_WATCH_ON) return false;
  const screen = getScreenFromUrl();
  // 왜: 대기·얼굴 화면은 그 화면이 카메라를 쓴다. 비회원은 가릴 개인 정보가 없다
  if (SKIP_SCREENS.includes(screen)) return false;
  return Boolean(window.sessionStorage.getItem(IDENTITY_METHOD_KEY));
}

export function useLeaveWatch() {
  const [allowed, setAllowed] = useState(watchAllowed);
  const watchRef = useRef(null);
  const allowedRef = useRef(allowed);
  const forcedRef = useRef('');
  const retryRef = useRef(null);
  const startRef = useRef(() => {});
  if (!watchRef.current) {
    watchRef.current = createLeaveWatch({ hideAfterMs: LEAVE_HIDE_MS, endAfterMs: LEAVE_END_MS });
  }
  allowedRef.current = allowed;

  const clearRetry = () => {
    if (retryRef.current == null) return;
    window.clearTimeout(retryRef.current);
    retryRef.current = null;
  };

  const onEmbedding = () => {
    // 왜: 카메라 프로그램에 「얼굴 있나만 알려 주는」 모드가 아직 없다. 숫자는 버리고 다시 지켜본다
    if (!allowedRef.current || forcedRef.current) return;
    startRef.current();
  };

  const onFail = () => {
    // 왜: 연결 실패·꺼짐은 말하지 않고 카메라를 닫았다가 잠시 뒤 다시 붙는다
    if (!allowedRef.current) return;
    watchRef.current.onActivity();
    clearRetry();
    retryRef.current = window.setTimeout(() => {
      retryRef.current = null;
      if (!allowedRef.current || forcedRef.current) return;
      startRef.current();
    }, IDLE_CAMERA_RETRY_MS);
  };

  const { statusCode, start, cancel } = useFaceCapture({
    mode: 'verify',
    silent: true,
    onEmbedding,
    onFail,
  });
  startRef.current = start;

  useEffect(() => {
    const sync = () => setAllowed(watchAllowed());
    sync();
    window.addEventListener('popstate', sync);
    const timer = window.setInterval(sync, 500);
    return () => {
      window.removeEventListener('popstate', sync);
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    if (!allowed) {
      // 왜: 감시 조건이 꺼지면 카메라를 놓고 자리 비움도 푼다
      clearRetry();
      cancel();
      forcedRef.current = '';
      watchRef.current.onActivity();
      return undefined;
    }
    if (!forcedRef.current) start();
    const timer = window.setInterval(() => {
      const next = watchRef.current.tick();
      if (next === 'end') {
        endSession({ reason: 'leave', confirmed: true });
        return;
      }
    }, 200);
    return () => {
      window.clearInterval(timer);
      clearRetry();
      cancel();
    };
  }, [allowed, cancel, start]);

  useEffect(() => {
    if (!allowed || !statusCode || forcedRef.current) return;
    // 왜: 꺼짐·오류는 얼굴이 돌아온 것이 아니다. onFail 이 다시 붙인다
    if (statusCode === 'CAMERA_OFF' || statusCode === 'CAMERA_ERROR') return;
    watchRef.current.onStatus(statusCode);
  }, [allowed, statusCode]);

  useEffect(() => {
    if (!allowed) return undefined;
    let busy = false;
    let ai = 'idle';
    let speaking = false;
    const syncHold = () => {
      // 왜: 마이크만 연 듣기(listen)까지 잡으면 10초가 영원히 안 끝난다. 답을 만드는 중·저장·읽는 중만 보류
      const listening = ai === 'listen';
      watchRef.current.setHold(speaking || ai === 'process' || ai === 'speak' || (busy && !listening));
    };
    syncHold();
    const stopStatus = on(AI_STATUS, (event) => {
      ai = event.detail?.id || 'idle';
      syncHold();
    });
    const stopBusy = on(BUSY, (event) => {
      busy = Boolean(event.detail?.busy);
      syncHold();
    });
    const stopSpeak = on(SPEAKING, (event) => {
      speaking = Boolean(event.detail?.on);
      syncHold();
    });
    const wake = () => watchRef.current.onActivity();
    const stopActivity = on(ACTIVITY, wake);
    window.addEventListener('pointerdown', wake, true);
    return () => {
      stopStatus();
      stopBusy();
      stopSpeak();
      stopActivity();
      window.removeEventListener('pointerdown', wake, true);
    };
  }, [allowed]);

  useEffect(() => {
    if (!import.meta.env.DEV) return undefined;
    window.__maeuliLeaveTest = (mode) => {
      if (!allowedRef.current) return;
      if (mode === 'away') {
        forcedRef.current = 'NO_FACE';
        watchRef.current.onStatus('NO_FACE');
        return;
      }
      if (mode === 'back') {
        forcedRef.current = '';
        watchRef.current.onStatus('FACE');
      }
    };
    return () => {
      delete window.__maeuliLeaveTest;
    };
  }, []);
}
