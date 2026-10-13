import { useEffect, useRef, useState } from 'react';
import AccessibleText from '../AccessibleText';
import { consumeAfterLogin } from '../guestAccess';
import { FACE_ON } from '../kiosk/face/faceConfig';
import { shouldOfferFace as offerFace } from '../kiosk/face/faceOffer';
import { useSpokenLines } from '../kiosk/speech/announce';
import { FACE_DECLINED_KEY, FACE_REGISTERED_KEY, IDENTITY_METHOD_KEY, MEMBER_NAME_KEY } from '../kioskSession';
import { goToScreen } from '../screenFlow';
import HelpPress from './HelpPress';
import KioskBar from './KioskBar';
import TopBarActions from './TopBarActions';

const AUTO_NEXT_MS = 2500;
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

function IconCheck() {
  return (
    <svg className="confirm-check" viewBox="0 0 120 120" aria-hidden="true">
      <circle cx="60" cy="60" r="46" fill="none" stroke="currentColor" strokeWidth="5.2" />
      <path d="M38 62l16 16 28-34" fill="none" stroke="currentColor" strokeWidth="5.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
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

  const title = name ? `${name}님, 확인되었습니다` : '확인되었습니다';
  // 화면 문장은 그대로 두고, 보이는 그 문장만 읽는다. 서버 sentences 는 쓰지 않는다.
  useSpokenLines(true, offer
    ? [title, '선택하신 화면으로 이동합니다', '잠시만 기다려주세요', '다음부터 얼굴로 확인할까요?']
    : [title, '선택하신 화면으로 이동합니다', '잠시만 기다려주세요', '화면을 누르면 이어서 이동']);

  return (
    <div className="idle-shell">
      <header className="idle-topbar">
        <AccessibleText className="idle-brand">마을이</AccessibleText>
        <TopBarActions authAction="logout" onExit={() => goToScreen('F-03')} />
      </header>

      <section
        className="idle-stage confirm-stage"
        data-geometry-lock
        aria-label="본인 확인 완료"
        onClick={offer ? undefined : goNext}
      >
        <div className="confirm-hero">
          <div className="confirm-card" data-geometry-lock>
            <IconCheck />
            <AccessibleText className="confirm-title">{title}</AccessibleText>
            <AccessibleText className="confirm-guide">선택하신 화면으로 이동합니다</AccessibleText>
            {offer ? (
              <>
                <AccessibleText className="confirm-guide">다음부터 얼굴로 확인할까요?</AccessibleText>
                <div className="face-actions">
                  <HelpPress className="notice-secondary" label="다음에 할게요" onActivate={declineFace} />
                  <HelpPress className="notice-primary" label="얼굴 등록하기" onActivate={() => goToScreen('A-07')} />
                </div>
              </>
            ) : (
              <p className="confirm-wait">
                <AccessibleText as="span">잠시만 기다려주세요</AccessibleText>
              </p>
            )}
          </div>
          {offer ? null : (
            <p className="idle-chip">
              <AccessibleText as="span">화면을 누르면 이어서 이동</AccessibleText>
            </p>
          )}
        </div>
      </section>

      <KioskBar screen="A-04" fontSizeMode={fontSizeMode} onToggleFontSize={onToggleFontSize} />
    </div>
  );
}
