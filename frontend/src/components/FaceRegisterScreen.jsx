import { useEffect, useRef, useState } from 'react';
import AccessibleText from '../AccessibleText';
import { ApiError } from '../api/client';
import { registerFace } from '../api/kiosk';
import { afterFaceStep, reopenIdentity } from '../guestAccess';
import { clearConsentDraft, readConsentDraft } from '../kiosk/face/consentDraft';
import { planPinRequired } from '../kiosk/face/pinRequired';
import { STEP_TIMEOUT_MS } from '../kiosk/face/faceConfig';
import { lineCopy, statusCopy, WARN_CODES } from '../kiosk/face/faceMessages';
import { useFaceCapture } from '../kiosk/face/useFaceCapture';
import { announce, useSpokenLines } from '../kiosk/speech/announce';
import { AFTER_LOGIN_KEY, FACE_DECLINED_KEY, FACE_REGISTERED_KEY, IDENTITY_METHOD_KEY, SESSION_ID_KEY } from '../kioskSession';
import { goToScreen } from '../screenFlow';
import stepArrow from '../assets/photo/step-arrow.svg';
import stepCheck from '../assets/photo/step-check.svg';
import FacePreview from './FacePreview';
import HelpPress from './HelpPress';
import PhotoShell from './PhotoShell';

// A-08 얼굴 등록 촬영. 동의 화면을 거치지 않으면 여기 두지 않는다.
const STEP_ORDER = [
  { id: 'front', label: '정면' },
  { id: 'left', label: '왼쪽' },
  { id: 'right', label: '오른쪽' },
];

function poseGuide(step) {
  if (step === 'left') return '고개를 왼쪽으로 살짝 돌려주세요.';
  if (step === 'right') return '고개를 오른쪽으로 살짝 돌려주세요.';
  return '정면을 봐주세요.';
}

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
    // 왜(11/17 선 멘트): 등록을 마치거나 그만둔 뒤 갈 곳은 afterFaceStep 한 곳에서 고른다.
    afterFaceStep();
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
  // 왜(11/17 선 멘트): 「읽기가 끝나면 원래 보던 화면으로 이동해요」는 읽지 않는다. 내 정보에서 온 재등록의 이동은 그대로다.
  useSpokenLines(registered, [
    lineCopy(doneKey).title,
    lineCopy(doneKey).sub,
    '그만 쓰시려면 내 정보에서 얼굴 지우기를 누르세요.',
  ]);

  const tone = phase === 'stepDone' ? 'ok' : (WARN_CODES.has(statusCode) ? 'warn' : 'normal');
  const arrow = step === 'left' || step === 'right' ? step : null;
  const popupCopy = popup === 'slow'
    ? { title: '잘 안 되네요', sub: '다시 해 볼까요?' }
    : popup === 'camera'
      ? { title: '카메라가 준비되지 않았어요', sub: '얼굴 등록은 다음에 해 주세요' }
      : { title: '등록이 안 됐어요', sub: '다시 해 볼까요?' };
  const welcomeGuide = registered || phase === 'preparing' || phase === 'stepDone' ? copy.title : poseGuide(step);
  const hint = WARN_CODES.has(statusCode) && copy.title
    ? copy.title
    : (step === 'left' || step === 'right')
      ? '화살표 쪽으로 살짝만 돌려주세요.'
      : (copy.sub || '3초만 그대로 계세요.');

  // 저장이 안 됐거나 단계가 너무 길면, 아까 숫자를 다시 보내지 않고 정면(1/3)부터 다시 찍는다.
  const restart = () => {
    cancel();
    embeddingRef.current = null;
    savingRef.current = false;
    setPopup('');
    setCopy(lineCopy('STEP_front'));
    start();
  };

  // 10/16 바깥 틀은 PhotoShell. is-side-menu 는 거기서 붙인다. 1085:4076
  return (
    <PhotoShell
      screen="A-08"
      title="얼굴 등록"
      guide={registered ? copy.title : welcomeGuide}
      blurBehind
      brandBlur
      hideNote
      alert={Boolean(popup)}
      fontSizeMode={fontSizeMode}
      onToggleFontSize={onToggleFontSize}
    >
      {registered ? (
        <section className="photo-reg-done" aria-label="얼굴 등록 완료">
          <svg className="photo-offer-check" viewBox="0 0 176 176" aria-hidden="true">
            <circle cx="88" cy="88" r="76" fill="none" stroke="#1B3529" strokeWidth="8" />
            <path d="M52 92l24 24 48-54" fill="none" stroke="#1B3529" strokeWidth="10" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <AccessibleText className="photo-reg-done-line">{copy.sub}</AccessibleText>
          {/* 왜(11/18 S-34d 시안): 「읽기가 끝나면 원래 보던 화면으로 이동해요」 줄은 뺀다.
              이제 등록 뒤에는 들어가려던 화면·선 멘트·A-09 로 가서 「원래 보던 화면」과 맞지 않고, 소리로도 읽지 않는다. */}
          <AccessibleText className="photo-reg-done-line">{'그만 쓰시려면\n내 정보 → 얼굴 지우기를 누르세요.'}</AccessibleText>
          <HelpPress className="photo-teal" label="확인" onActivate={leaveNext} />
        </section>
      ) : (
        <section className="photo-register-card" aria-label="얼굴 등록">
          <RegisterSteps step={step || 'front'} />
          <FacePreview
            progress={progress}
            tone={tone}
            arrow={arrow}
            preparing={phase === 'preparing'}
            showCount={statusCode === 'HOLDING' && phase === 'capturing'}
          />
          <AccessibleText className="photo-reg-hint">{hint}</AccessibleText>
          <HelpPress className="photo-teal" label="다음에 할게요" onActivate={decline} />
        </section>
      )}
      {popup ? (
        <>
          <div className="photo-face-dim" />
          <div className="photo-face-popup" role="dialog" aria-modal="true" aria-labelledby="face-popup-title">
            <AccessibleText id="face-popup-title" className="photo-face-popup-title">{popupCopy.title}</AccessibleText>
            <AccessibleText className="photo-face-popup-guide">{popupCopy.sub}</AccessibleText>
            <div className={`photo-face-popup-actions${popup === 'camera' ? ' is-single' : ''}`}>
              {popup === 'camera' ? (
                <HelpPress className="photo-teal" label="확인" onActivate={leaveNext} />
              ) : null}
              {popup === 'slow' ? (
                <>
                  <HelpPress className="photo-popup-plain" label="다음에 할게요" onActivate={decline} />
                  <HelpPress className="photo-teal" label="처음부터 다시" onActivate={restart} />
                </>
              ) : null}
              {popup === 'save' ? (
                <>
                  <HelpPress className="photo-popup-plain" label="다음에 할게요" onActivate={decline} />
                  <HelpPress className="photo-teal" label="다시 보내기" onActivate={restart} />
                </>
              ) : null}
            </div>
          </div>
        </>
      ) : null}
    </PhotoShell>
  );
}

function RegisterSteps({ step }) {
  const index = Math.max(0, STEP_ORDER.findIndex((item) => item.id === step));
  return (
    <ol className="photo-reg-steps" aria-label="등록 단계">
      {STEP_ORDER.map((item, itemIndex) => (
        <li key={item.id} className={itemIndex === index ? 'is-current' : itemIndex < index ? 'is-done' : ''}>
          {itemIndex > 0 ? <img className="photo-reg-arrow" src={stepArrow} alt="" /> : null}
          <span className="photo-reg-mark" aria-hidden="true">
            {itemIndex < index ? <img src={stepCheck} alt="" /> : itemIndex + 1}
          </span>
          <AccessibleText as="span">{item.label}</AccessibleText>
        </li>
      ))}
    </ol>
  );
}
