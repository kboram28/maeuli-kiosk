import { useEffect, useRef, useState } from 'react';
import AccessibleText from '../AccessibleText';
import { ApiError } from '../api/client';
import { registerFace } from '../api/kiosk';
import { consumeAfterLogin, reopenIdentity } from '../guestAccess';
import { clearConsentDraft, readConsentDraft } from '../kiosk/face/consentDraft';
import { planPinRequired } from '../kiosk/face/pinRequired';
import { STEP_TIMEOUT_MS } from '../kiosk/face/faceConfig';
import { lineCopy, statusCopy, WARN_CODES } from '../kiosk/face/faceMessages';
import { useFaceCapture } from '../kiosk/face/useFaceCapture';
import { announce, useSpokenLines } from '../kiosk/speech/announce';
import { AFTER_LOGIN_KEY, FACE_DECLINED_KEY, FACE_REGISTERED_KEY, IDENTITY_METHOD_KEY, SESSION_ID_KEY } from '../kioskSession';
import { goToScreen } from '../screenFlow';
import FacePreview from './FacePreview';
import HelpPress from './HelpPress';
import KioskBar from './KioskBar';
import TopBarActions from './TopBarActions';

// A-08 얼굴 등록 촬영. 동의 화면을 거치지 않으면 여기 두지 않는다.
const STEP_LABEL = { front: '1/3', left: '2/3', right: '3/3' };
const STEP_ORDER = ['front', 'left', 'right'];

export default function FaceRegisterScreen({ fontSizeMode, onToggleFontSize }) {
  const [copy, setCopy] = useState(() => lineCopy('STEP_front'));
  const [popup, setPopup] = useState('');
  const [registered, setRegistered] = useState(false);
  const [doneKey, setDoneKey] = useState('REGISTERED');
  const embeddingRef = useRef(null);
  const savingRef = useRef(false);
  const leftRef = useRef(false);

  const leaveNext = () => {
    if (leftRef.current) return;
    leftRef.current = true;
    embeddingRef.current = null;
    clearConsentDraft();
    goToScreen(consumeAfterLogin('A-05'));
  };

  const decline = () => {
    cancel();
    // 내 정보에서 다시 찍다 그만두면 이미 있는 얼굴은 그대로 둔다.
    const backToInfo = window.sessionStorage.getItem(AFTER_LOGIN_KEY) === 'A-09';
    if (!backToInfo) window.sessionStorage.setItem(FACE_DECLINED_KEY, '1');
    leaveNext();
  };

  const save = async () => {
    const payload = embeddingRef.current;
    if (!payload || savingRef.current) return;
    savingRef.current = true;
    const saving = lineCopy('SAVING');
    setCopy(saving);
    setPopup('');
    announce([saving.title], { caption: false, listenAfter: false });
    try {
      const sessionId = window.sessionStorage.getItem(SESSION_ID_KEY);
      const res = await registerFace(sessionId, { embedding: payload, consent: true });
      if (!res?.registered) throw new Error('FACE_SAVE_FAILED');
      embeddingRef.current = null;
      clearConsentDraft();
      const again = window.sessionStorage.getItem(FACE_REGISTERED_KEY) === 'true';
      const key = again ? 'REREGISTERED' : 'REGISTERED';
      window.sessionStorage.setItem(FACE_REGISTERED_KEY, 'true');
      setDoneKey(key);
      setRegistered(true);
      setCopy(lineCopy(key));
    } catch (err) {
      if (err?.message === 'FACE_EMBEDDING_INVALID') {
        embeddingRef.current = null;
        setPopup('camera');
        return;
      }
      if (err instanceof ApiError && err.code === 'SESSION_INVALID') return;
      // 얼굴로 들어온 세션이다. 저장 실패 팝업을 띄우지 않고 내 정보 안내로 보낸다. 10/14
      const blocked = err instanceof ApiError ? planPinRequired(err) : null;
      if (blocked) {
        embeddingRef.current = null;
        clearConsentDraft();
        goToScreen(blocked.screen, { replace: blocked.replace });
        return;
      }
      if (err instanceof ApiError && err.code === 'IDENTITY_REQUIRED') {
        embeddingRef.current = null;
        clearConsentDraft();
        reopenIdentity();
        return;
      }
      if (err instanceof ApiError && err.code === 'CONSENT_REQUIRED') {
        embeddingRef.current = null;
        clearConsentDraft();
        goToScreen('A-07');
        return;
      }
      const retryable = err instanceof ApiError && (
        err.code === 'NETWORK'
        || err.code === 'INTERNAL_ERROR'
        || err.status >= 500
      );
      if (retryable || !(err instanceof ApiError)) setPopup('save');
      else setPopup('save');
    } finally {
      savingRef.current = false;
    }
  };

  const onEmbedding = (embedding) => {
    embeddingRef.current = embedding;
    save();
  };

  const { phase, statusCode, progress, step, start, cancel } = useFaceCapture({
    mode: 'register',
    onEmbedding,
    onFail: () => {
      cancel();
      embeddingRef.current = null;
      setPopup('camera');
    },
  });

  useEffect(() => {
    // 주소로 바로 열어도 얼굴 로그인 세션에서는 등록을 막는다.
    if (window.sessionStorage.getItem(IDENTITY_METHOD_KEY) !== 'PIN') {
      goToScreen('A-09', { replace: true });
      return undefined;
    }
    if (!readConsentDraft()) {
      goToScreen('A-07', { replace: true });
      return undefined;
    }
    start();
    return () => {
      embeddingRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (registered || savingRef.current || popup) return undefined;
    if (phase !== 'capturing') return undefined;
    const timer = window.setTimeout(() => {
      cancel();
      setPopup('slow');
    }, STEP_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [phase, step, popup, registered, cancel]);

  useEffect(() => {
    if (registered || savingRef.current) return;
    // 카메라 프로그램이 늦게 뜨면 재시도하는 동안 이 문장을 유지한다. 10/14
    if (phase === 'preparing') {
      setCopy(lineCopy('PREPARING'));
      return;
    }
    if (phase === 'stepDone') {
      setCopy(lineCopy('STEP_DONE'));
      return;
    }
    if (statusCode) setCopy(statusCopy(statusCode, step));
    else if (step) setCopy(lineCopy(`STEP_${step}`));
  }, [phase, statusCode, step, registered]);

  useEffect(() => {
    if (!registered) return undefined;
    const timer = window.setTimeout(leaveNext, 3000);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [registered]);

  useSpokenLines(popup === 'save', [lineCopy('SAVE_FAILED').title, lineCopy('SAVE_FAILED').sub]);
  useSpokenLines(popup === 'slow', [lineCopy('STEP_SLOW').title, lineCopy('STEP_SLOW').sub]);
  useSpokenLines(popup === 'camera', [lineCopy('CAMERA_ERROR').title]);
  useSpokenLines(registered, [lineCopy(doneKey).title, lineCopy(doneKey).sub]);

  const tone = phase === 'stepDone' ? 'ok' : (WARN_CODES.has(statusCode) ? 'warn' : 'normal');
  const arrow = step === 'left' || step === 'right' ? step : null;
  const popupCopy = popup === 'slow' ? lineCopy('STEP_SLOW') : popup === 'camera' ? lineCopy('CAMERA_ERROR') : lineCopy('SAVE_FAILED');

  // 저장이 안 됐거나 단계가 너무 길면, 아까 숫자를 다시 보내지 않고 정면(1/3)부터 다시 찍는다.
  const restart = () => {
    cancel();
    embeddingRef.current = null;
    savingRef.current = false;
    setPopup('');
    setCopy(lineCopy('STEP_front'));
    start();
  };

  return (
    <div className="idle-shell">
      <header className="idle-topbar">
        <AccessibleText className="idle-brand">마을이</AccessibleText>
        <TopBarActions authAction="logout" onExit={() => goToScreen('F-03')} />
      </header>
      <section
        className="idle-stage"
        aria-label="얼굴 등록"
        onClick={registered ? leaveNext : undefined}
      >
        <div className="confirm-hero face-hero">
          <div className="face-steps" aria-label="등록 단계">
            {STEP_ORDER.map((name) => (
              <AccessibleText
                as="span"
                key={name}
                className={`face-step${step === name ? ' is-current' : ''}`}
              >
                {STEP_LABEL[name]}
              </AccessibleText>
            ))}
          </div>
          <FacePreview
            progress={progress}
            tone={tone}
            arrow={arrow}
            preparing={phase === 'preparing'}
            showCount={statusCode === 'HOLDING' && phase === 'capturing'}
          />
          <AccessibleText className="confirm-title">{copy.title}</AccessibleText>
          {copy.sub ? <AccessibleText className="confirm-guide">{copy.sub}</AccessibleText> : null}
          <HelpPress className="notice-ghost face-alt" label="다음에 할게요" onActivate={decline} />
        </div>
      </section>
      {popup ? (
        <div className="home-modal-layer" role="presentation">
          <div className="home-modal" data-allow-idle role="dialog" aria-modal="true" aria-labelledby="face-popup-title">
            <AccessibleText id="face-popup-title" className="home-modal-title">{popupCopy.title}</AccessibleText>
            {popupCopy.sub ? <AccessibleText className="home-modal-guide">{popupCopy.sub}</AccessibleText> : null}
            <div className="face-actions">
              {popup === 'camera' ? (
                <HelpPress className="notice-primary" label="확인" onActivate={leaveNext} />
              ) : null}
              {popup === 'slow' ? (
                <>
                  <HelpPress className="notice-secondary" label="다음에 할게요" onActivate={decline} />
                  <HelpPress className="notice-primary" label="처음부터 다시" onActivate={restart} />
                </>
              ) : null}
              {popup === 'save' ? (
                <>
                  <HelpPress className="notice-secondary" label="다음에 할게요" onActivate={decline} />
                  <HelpPress className="notice-primary" label="다시 보내기" onActivate={restart} />
                </>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
      <KioskBar screen="A-08" fontSizeMode={fontSizeMode} onToggleFontSize={onToggleFontSize} />
    </div>
  );
}
