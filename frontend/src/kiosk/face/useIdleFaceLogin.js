// 대기 화면이 터치 없이 얼굴을 지켜보다가, 3초 잡히면 세션을 열고 본인 확인을 시도한다.
import { useCallback, useEffect, useRef } from 'react';
import { feText } from '../../api/fallbackText';
import { ApiError, clearSessionToken } from '../../api/client';
import { startSession, verifyIdentityFace } from '../../api/kiosk';
import { announce } from '../speech/announce';
import { markAlreadyVerifiedToast } from '../../components/AlreadyVerifiedToast';
import { setIdentityEntry } from '../../guestAccess';
import { applyVerified } from '../identitySuccess';
import { AFTER_LOGIN_KEY, FACE_FAIL_COUNT_KEY, SESSION_ID_KEY } from '../../kioskSession';
import { goToScreen } from '../../screenFlow';
import { emit, PRESENCE } from '../events';
import { unlockAudio } from '../speech/speak';
import { VOICE_ON } from '../voice/voiceConfig';
import {
  FACE_NEED_LEAVE_KEY,
  IDLE_CAMERA_RETRY_MS,
  IDLE_ERROR_PAUSE_MS,
  IDLE_LEAVE_MS,
} from './faceConfig';
import { hasIdleGreeted, markIdleGreeted } from './idleGreeting';
import { createIdleFaceGate } from './idleFaceGate';
import { useFaceCapture } from './useFaceCapture';

export function useIdleFaceLogin({ enabled, lockRef }) {
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const aliveRef = useRef(true);
  const retryRef = useRef(null);
  const startRef = useRef(() => {});
  // 같은 훅 인스턴스에서는 게이트를 한 번만 만든다. 세션 종료 표시는 마운트 때 읽는다.
  const gateRef = useRef(null);
  if (!gateRef.current) {
    gateRef.current = createIdleFaceGate({
      needLeave: window.sessionStorage.getItem(FACE_NEED_LEAVE_KEY) === '1',
      leaveMs: IDLE_LEAVE_MS,
    });
  }

  const clearRetry = useCallback(() => {
    if (retryRef.current == null) return;
    window.clearTimeout(retryRef.current);
    retryRef.current = null;
  }, []);

  // 카메라가 꺼졌거나 서버가 실패했을 때, 대기 화면을 떠나지 않고 나중에 다시 지켜본다.
  const scheduleStart = useCallback((ms) => {
    clearRetry();
    retryRef.current = window.setTimeout(() => {
      retryRef.current = null;
      if (!aliveRef.current || !enabledRef.current) return;
      startRef.current();
    }, ms);
  }, [clearRetry]);

  const onEmbedding = useCallback(async (value) => {
    // 얼굴 숫자는 이 변수에만 둔다. 끝나면 null. 저장하거나 출력하지 않는다.
    let embedding = value;
    const gate = gateRef.current;
    if (!enabledRef.current || lockRef.current || !gate.canUse()) {
      embedding = null;
      // 터치가 이미 잠갔으면 카메라를 다시 켜지 않는다. 손으로 누른 사람이 우선이다.
      if (aliveRef.current && enabledRef.current && !lockRef.current) startRef.current();
      return;
    }
    // 터치 로그인과 동시에 세션을 두 번 열지 않게 먼저 잠근다.
    lockRef.current = true;
    try {
      unlockAudio();
      const res = await startSession({ trigger: 'seat_detected' });
      if (!res?.session_id) throw new Error('세션이 없어요');
      window.sessionStorage.setItem(SESSION_ID_KEY, res.session_id);
      // 성공하면 회원 홈. 터치 로그인(handleLogin)과 같은 값.
      setIdentityEntry('login');
      window.sessionStorage.setItem(AFTER_LOGIN_KEY, 'A-05');
      const verified = await verifyIdentityFace(res.session_id, embedding);
      window.sessionStorage.removeItem(FACE_FAIL_COUNT_KEY);
      applyVerified(verified, 'FACE');
      goToScreen('A-04');
    } catch (err) {
      if (err instanceof ApiError && err.code === 'ALREADY_VERIFIED') {
        // 이미 확인된 세션은 얼굴 로그인 화면과 같이 완료로 보낸다.
        markAlreadyVerifiedToast();
        goToScreen('A-04');
        return;
      }
      if (err instanceof ApiError && err.code === 'IDENTITY_FAILED' && err.details?.fallback_reason === 'FACE_FAILED') {
        // 이번 세션 실패 1회. 등록 안 된 사람은 번호 화면 대신 비회원 홈으로 보낸다.
        window.sessionStorage.setItem(FACE_FAIL_COUNT_KEY, '1');
        if (VOICE_ON) {
          // 왜(11/17 선 멘트): 이미 G-00 을 읽었으면 startConversation 이 인사를 건너뛰고 듣기만 켠다.
          emit(PRESENCE, { trigger: 'presence', skipGreeting: hasIdleGreeted() });
        } else {
          goToScreen('A-05');
        }
        return;
      }
      // 네트워크·서버·세션 실패는 대기 화면에 그대로 두고 말하지 않는다.
      clearSessionToken();
      window.sessionStorage.removeItem(SESSION_ID_KEY);
      gate.requireLeave();
      scheduleStart(IDLE_ERROR_PAUSE_MS);
    } finally {
      lockRef.current = false;
      embedding = null;
    }
  }, [lockRef, scheduleStart]);

  const onFail = useCallback(() => {
    // 말하지 않는다. 카메라가 꺼져 있으면 한참 뒤에 조용히 다시 붙는다.
    scheduleStart(IDLE_CAMERA_RETRY_MS);
  }, [scheduleStart]);

  const { statusCode, start, cancel } = useFaceCapture({
    mode: 'verify',
    silent: true,
    onEmbedding,
    onFail,
  });
  startRef.current = start;

  useEffect(() => {
    // 왜(11/17 선 멘트): 사람이 잡힌 첫 HOLDING 에만 G-00 을 읽는다. 세션은 아직 없어 듣기는 켜지 않는다.
    // 왜(11/18 목서버 5번): 방금 「안녕히 가세요」를 들은 사람에게 다시 인사하지 않는다. 자리를 떠나기 전에는 읽지도, 읽었다고 표시하지도 않는다.
    if (statusCode !== 'HOLDING' || !VOICE_ON || hasIdleGreeted() || !gateRef.current.canUse()) return undefined;
    markIdleGreeted();
    const { screen, speech } = feText('G-00');
    announce(screen, { speech, listenAfter: false });
    return undefined;
  }, [statusCode]);

  useEffect(() => {
    const gate = gateRef.current;
    // 같은 NO_FACE 는 화면이 다시 그리지 않는다. 그 동안만 시간을 확인한다.
    const watch = () => {
      gate.onStatus(statusCode);
      if (gate.canUse()) window.sessionStorage.removeItem(FACE_NEED_LEAVE_KEY);
    };
    watch();
    if (statusCode !== 'NO_FACE') return undefined;
    const timer = window.setInterval(watch, 200);
    return () => window.clearInterval(timer);
  }, [statusCode]);

  useEffect(() => {
    if (!enabled) {
      clearRetry();
      cancel();
      return undefined;
    }
    start();
    return () => {
      clearRetry();
      cancel();
    };
  }, [cancel, clearRetry, enabled, start]);

  useEffect(() => () => {
    aliveRef.current = false;
    clearRetry();
  }, [clearRetry]);

  const stop = useCallback(() => {
    // 터치 로그인이 먼저면 카메라 결과를 더 받지 않는다.
    clearRetry();
    cancel();
  }, [cancel, clearRetry]);

  return { stop };
}
