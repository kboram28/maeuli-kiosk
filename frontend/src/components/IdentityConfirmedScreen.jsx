import { useEffect, useRef, useState } from 'react';
import AccessibleText from '../AccessibleText';
import { consumeAfterLogin } from '../guestAccess';
import { FACE_ON } from '../kiosk/face/faceConfig';
import { shouldOfferFace as offerFace } from '../kiosk/face/faceOffer';
import { useSpokenLines } from '../kiosk/speech/announce';
import { FACE_DECLINED_KEY, FACE_REGISTERED_KEY, IDENTITY_METHOD_KEY, MEMBER_NAME_KEY } from '../kioskSession';
import { goToScreen } from '../screenFlow';
import doneCheck from '../assets/photo/done-check.svg';
import HelpPress from './HelpPress';
import PhotoShell from './PhotoShell';
import usePressFeedback from '../usePressFeedback';

const AUTO_NEXT_MS = 5000;
// 제안만 보고 가만히 있으면 등록하지 않는다. 기본값은 등록 안 함.
const OFFER_IDLE_MS = 15000;

function shouldOfferFace() {
  return offerFace({
    faceOn: FACE_ON,
    method: window.sessionStorage.getItem(IDENTITY_METHOD_KEY),
    declined: Boolean(window.sessionStorage.getItem(FACE_DECLINED_KEY)),
    faceRegistered: window.sessionStorage.getItem(FACE_REGISTERED_KEY),
  });
}

export default function IdentityConfirmedScreen({ fontSizeMode, onToggleFontSize }) {
  const [name] = useState(() => window.sessionStorage.getItem(MEMBER_NAME_KEY) || '');
  const [offer] = useState(shouldOfferFace);
  const left = useRef(false);

  const goNext = () => {
    if (left.current) return;
    left.current = true;
    goToScreen(consumeAfterLogin('A-05'));
  };

  const declineFace = () => {
    window.sessionStorage.setItem(FACE_DECLINED_KEY, '1');
    goNext();
  };

  useEffect(() => {
    const timer = window.setTimeout(offer ? declineFace : goNext, offer ? OFFER_IDLE_MS : AUTO_NEXT_MS);
    return () => window.clearTimeout(timer);
    // 들어올 때 한 번. 제안이 있으면 15초 뒤 등록하지 않고 넘어간다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const title = name ? `${name}님,\n확인이 끝났어요.` : '확인이 끝났어요.';
  const guide = '선택하신 화면으로 5초 뒤에 이동합니다\n잠시만 기다려주세요.';
  const hello = name ? `${name}님, 반가워요.` : '반가워요.';
  // 화면 문장은 그대로 두고, 보이는 그 문장만 읽는다. 서버 sentences 는 쓰지 않는다.
  useSpokenLines(true, offer
    ? ['본인확인이 끝났어요', hello, '다음부터 얼굴로 확인할까요?', '카메라만 보면 바로 확인할 수 있어요.']
    : [
      name ? `${name}님, 확인이 끝났어요.` : '확인이 끝났어요.',
      '선택하신 화면으로 5초 뒤에 이동합니다',
      '잠시만 기다려주세요.',
    ]);

  return (
    <PhotoShell
      scene="intro"
      screen="A-04"
      title={offer ? '본인확인이 끝났어요' : undefined}
      guide={offer ? hello : undefined}
      blurBehind
      brandBlur
      hideWelcome={!offer}
      hideNote
      fontSizeMode={fontSizeMode}
      onToggleFontSize={onToggleFontSize}
    >
      {offer ? (
        <section className="photo-offer-card" data-geometry-lock aria-label="얼굴 등록 제안">
          <div className="photo-offer-copy">
            <svg className="photo-offer-check" viewBox="0 0 176 176" aria-hidden="true">
              <circle cx="88" cy="88" r="76" fill="none" stroke="#1B3529" strokeWidth="8" />
              <path d="M52 92l24 24 48-54" fill="none" stroke="#1B3529" strokeWidth="10" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <AccessibleText className="photo-offer-title">{'다음부터 얼굴로\n확인할까요?'}</AccessibleText>
            <AccessibleText className="photo-offer-guide">{'카메라만 보면\n바로 확인할 수 있어요.'}</AccessibleText>
          </div>
          <div className="photo-offer-actions">
            <HelpPress className="photo-teal" label="얼굴 등록하기" onActivate={() => goToScreen('A-07')} />
            <HelpPress className="photo-teal" label="다음에 할게요" onActivate={declineFace} />
          </div>
        </section>
      ) : (
        <section className="photo-done-card" data-geometry-lock aria-label="본인 확인 완료">
          <img src={doneCheck} alt="" width="160" height="160" />
          <p className="photo-done-title">{title}</p>
          <p className="photo-done-guide">{guide}</p>
          <GoNow onActivate={goNext} />
        </section>
      )}
    </PhotoShell>
  );
}

function GoNow({ onActivate }) {
  const { pressed, handlers } = usePressFeedback(onActivate);
  return (
    <button type="button" className={`photo-teal${pressed ? ' is-pressed' : ''}`} {...handlers}>
      바로 이동하기
    </button>
  );
}
