import { useEffect, useRef, useState } from 'react';
import AccessibleText from '../AccessibleText';
import { ApiError } from '../api/client';
import { verifyIdentityFace } from '../api/kiosk';
import { cancelIdentity } from '../guestAccess';
import { useFaceCapture } from '../kiosk/face/useFaceCapture';
import { LOGIN_TIMEOUT_MS } from '../kiosk/face/faceConfig';
import { nextFaceAttempt } from '../kiosk/face/faceFail';
import { lineCopy, statusCopy, WARN_CODES } from '../kiosk/face/faceMessages';
import { applyVerified } from '../kiosk/identitySuccess';
import { announce } from '../kiosk/speech/announce';
import { FACE_FAIL_COUNT_KEY, FACE_PAUSED_KEY, SESSION_ID_KEY } from '../kioskSession';
import { goToScreen } from '../screenFlow';
import { markAlreadyVerifiedToast } from './AlreadyVerifiedToast';
import FacePreview from './FacePreview';
import HelpPress from './HelpPress';
import KioskBar from './KioskBar';
import TopBarActions from './TopBarActions';

// A-06 얼굴로 본인 확인. 번호 확인은 항상 남겨 둔다.
const WAIT_MS = 2000;

function wait(ms) {
  return new Promise((resolve) => { window.setTimeout(resolve, ms); });
}

function readFailCount() {
  return Number(window.sessionStorage.getItem(FACE_FAIL_COUNT_KEY) || '0') || 0;
}

export default function FaceLoginScreen({ fontSizeMode, onToggleFontSize }) {
  const [copy, setCopy] = useState(() => lineCopy('LOGIN_START'));
  const [tone, setTone] = useState('normal');
  const [showCount, setShowCount] = useState(false);
  const busyRef = useRef(false);
  const ticketRef = useRef(0);
  const timerRef = useRef(null);

  const goPinNow = () => {
    ticketRef.current += 1;
    window.clearTimeout(timerRef.current);
    cancel();
    goToScreen('A-02');
  };

  const leaveToPin = async (key) => {
    const ticket = ticketRef.current + 1;
    ticketRef.current = ticket;
    window.clearTimeout(timerRef.current);
    cancel();
    const next = lineCopy(key);
    setCopy(next);
    setTone('warn');
    setShowCount(false);
    await announce([next.title], { caption: false, listenAfter: false });
    await wait(WAIT_MS);
    if (ticket !== ticketRef.current) return;
    goToScreen('A-02');
  };

  const retryCapture = async () => {
    const ticket = ticketRef.current + 1;
    ticketRef.current = ticket;
    window.clearTimeout(timerRef.current);
    cancel();
    busyRef.current = false;
    const next = lineCopy('FACE_RETRY');
    setCopy(next);
    setTone('warn');
    setShowCount(false);
    await announce([next.title], { caption: false, listenAfter: false });
    await wait(WAIT_MS);
    if (ticket !== ticketRef.current) return;
    start();
  };

  const onEmbedding = async (embedding) => {
    if (busyRef.current) return;
    busyRef.current = true;
    window.clearTimeout(timerRef.current);
    // 호출에 넘긴 뒤 이 화면의 참조는 바로 끊는다.
    let payload = embedding;
    const verifying = lineCopy('VERIFYING');
    setCopy(verifying);
    setShowCount(false);
    announce([verifying.title], { caption: false, listenAfter: false });
    try {
      const sessionId = window.sessionStorage.getItem(SESSION_ID_KEY);
      const res = await verifyIdentityFace(sessionId, payload);
      payload = null;
      window.sessionStorage.removeItem(FACE_FAIL_COUNT_KEY);
      applyVerified(res, 'FACE');
      goToScreen('A-04');
    } catch (err) {
      payload = null;
      busyRef.current = false;
      if (err instanceof ApiError && err.code === 'SESSION_INVALID') return;
      if (err instanceof ApiError && err.code === 'ALREADY_VERIFIED') {
        // 성공과 같이 완료 화면으로 가고, 그 위에 토스트를 잠깐 띄운다. 1143:4429
        markAlreadyVerifiedToast();
        goToScreen('A-04');
        return;
      }
      const outcome = nextFaceAttempt(readFailCount(), {
        code: err instanceof ApiError ? err.code : '',
        reason: err instanceof ApiError ? err.details?.fallback_reason : '',
      });
      if (outcome.action === 'retry' || outcome.action === 'pin') {
        window.sessionStorage.setItem(FACE_FAIL_COUNT_KEY, String(outcome.count));
      }
      if (outcome.action === 'retry') {
        retryCapture();
        return;
      }
      if (outcome.action === 'pin') {
        window.sessionStorage.setItem(FACE_PAUSED_KEY, '1');
        leaveToPin('FACE_FAILED');
        return;
      }
      // 카메라 오류 · 숫자 형식 오류 · 연결 실패 · 서버 오류는 횟수에 넣지 않는다.
      leaveToPin('CAMERA_ERROR');
    }
  };

  const { phase, statusCode, progress, step, runId, start, cancel } = useFaceCapture({
    mode: 'verify',
    onEmbedding,
    onFail: (code) => {
      if (busyRef.current) return;
      // 연결이 안 되면 문구 없이 바로 번호로 간다.
      if (code === 'CAMERA_OFF') {
        goPinNow();
        return;
      }
      leaveToPin('CAMERA_ERROR');
    },
  });

  useEffect(() => {
    announce([lineCopy('LOGIN_START').title], { caption: false, listenAfter: false });
    start();
    return () => {
      window.clearTimeout(timerRef.current);
      ticketRef.current += 1;
    };
    // 들어올 때 한 번만. start 는 훅이 클라이언트를 만든 뒤에 부른다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    // 15초는 카메라 ready 뒤에만 센다. 다시 찍으면 runId 가 바뀌어 새로 센다.
    if (phase !== 'capturing') return undefined;
    const ticket = ticketRef.current;
    timerRef.current = window.setTimeout(() => {
      if (busyRef.current || ticket !== ticketRef.current) return;
      leaveToPin('LOGIN_TIMEOUT');
    }, LOGIN_TIMEOUT_MS);
    return () => window.clearTimeout(timerRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, runId]);

  useEffect(() => {
    if (busyRef.current) return;
    if (phase === 'preparing') {
      setCopy(lineCopy('PREPARING'));
      setTone('normal');
      setShowCount(false);
      return;
    }
    if (!statusCode) return;
    setCopy(statusCopy(statusCode, step || 'front'));
    setTone(WARN_CODES.has(statusCode) ? 'warn' : 'normal');
    setShowCount(statusCode === 'HOLDING');
  }, [statusCode, phase, step]);

  return (
    <div className="idle-shell">
      <header className="idle-topbar">
        <AccessibleText className="idle-brand">마을이</AccessibleText>
        <TopBarActions authAction="logout" onExit={() => goToScreen('F-03')} />
      </header>
      <section className="idle-stage" aria-label="얼굴로 본인 확인">
        <div className="confirm-hero face-hero">
          <FacePreview progress={progress} tone={tone} preparing={phase === 'preparing'} showCount={showCount} />
          <AccessibleText className="confirm-title">{copy.title}</AccessibleText>
          {copy.sub ? <AccessibleText className="confirm-guide">{copy.sub}</AccessibleText> : null}
          {/* 준비·재시도 중에도 막지 않는다. 카메라가 늦게 떠도 번호로 바로 갈 수 있게. 10/14 */}
          <HelpPress className="notice-ghost face-alt" label="번호로 확인하기" onActivate={goPinNow} />
        </div>
      </section>
      <KioskBar screen="A-06" fontSizeMode={fontSizeMode} onToggleFontSize={onToggleFontSize} />
    </div>
  );
}
