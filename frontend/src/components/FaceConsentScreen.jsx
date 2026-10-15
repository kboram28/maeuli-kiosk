import { useEffect } from 'react';
import AccessibleText from '../AccessibleText';
import { consumeAfterLogin } from '../guestAccess';
import { setConsentDraft } from '../kiosk/face/consentDraft';
import { useSpokenLines } from '../kiosk/speech/announce';
import { AFTER_LOGIN_KEY, FACE_DECLINED_KEY, IDENTITY_METHOD_KEY } from '../kioskSession';
import { goToScreen } from '../screenFlow';
import HelpPress from './HelpPress';
import KioskBar from './KioskBar';
import TopBarActions from './TopBarActions';

// A-07 생체정보 별도 동의.
// 개인정보보호법 제23조 별도 동의 — 거부 버튼을 약하게 만들면 안 된다.
const LINES = [
  '얼굴로 본인 확인을 하시겠어요?',
  '다음부터 얼굴로 본인 확인을 하려고요.',
  '얼굴 특징값(얼굴 모양을 바꾼 숫자)만 보관해요. 사진은 저장하지 않아요.',
  '얼굴 등록을 지우시거나 탈퇴하실 때까지 보관해요.',
  '동의 안 하셔도 번호로 다 쓰실 수 있어요. 불이익은 없어요.',
  '등록한 얼굴은 내 정보에서 언제든 바꾸거나 지울 수 있어요.',
];

const ROWS = [
  ['어디에 쓰나요', '다음부터 얼굴로 본인 확인을 하려고요.'],
  ['무엇을 보관하나요', '얼굴 특징값(얼굴 모양을 바꾼 숫자)만 보관해요. 사진은 저장하지 않아요.'],
  ['언제까지', '얼굴 등록을 지우시거나 탈퇴하실 때까지 보관해요.'],
  ['안 해도 돼요', '동의 안 하셔도 번호로 다 쓰실 수 있어요. 불이익은 없어요.'],
];

export default function FaceConsentScreen({ fontSizeMode, onToggleFontSize }) {
  useSpokenLines(true, LINES);

  useEffect(() => {
    // 주소로 바로 열어도 얼굴 로그인 세션에서는 동의를 받지 않는다.
    if (window.sessionStorage.getItem(IDENTITY_METHOD_KEY) !== 'PIN') {
      goToScreen('A-09', { replace: true });
    }
  }, []);

  const decline = () => {
    const backToInfo = window.sessionStorage.getItem(AFTER_LOGIN_KEY) === 'A-09';
    // 내 정보에서 다시 등록하다 거절하면 이미 등록된 얼굴은 그대로 남는다.
    if (!backToInfo) window.sessionStorage.setItem(FACE_DECLINED_KEY, '1');
    goToScreen(consumeAfterLogin('A-05'));
  };

  const agree = () => {
    // 동의는 메모리에만 둔다. 등록 화면이 읽고, 끝나면 지운다.
    setConsentDraft(true);
    goToScreen('A-08');
  };

  return (
    <div className="idle-shell">
      <header className="idle-topbar">
        <AccessibleText className="idle-brand">마을이</AccessibleText>
        <TopBarActions authAction="logout" onExit={() => goToScreen('F-03')} />
      </header>
      <section className="idle-stage" aria-label="얼굴 등록 동의">
        <div className="confirm-hero face-hero">
          <div className="confirm-card" data-geometry-lock>
            <AccessibleText className="confirm-title">얼굴로 본인 확인을 하시겠어요?</AccessibleText>
            <div className="face-consent">
              {ROWS.map(([label, text]) => (
                <div className="face-consent-line" key={label}>
                  <AccessibleText className="face-consent-label">{label}</AccessibleText>
                  <AccessibleText className="face-consent-text">{text}</AccessibleText>
                </div>
              ))}
            </div>
            {/* 주민 본인이 내 정보(A-09)에서 고치고 지운다 — 10/13 15:18 결정 */}
            <AccessibleText className="confirm-guide">등록한 얼굴은 [내 정보]에서 언제든 바꾸거나 지울 수 있어요.</AccessibleText>
            <div className="face-actions">
              <HelpPress className="notice-secondary" label="동의하지 않아요" onActivate={decline} />
              <HelpPress className="notice-primary" label="동의해요" onActivate={agree} />
            </div>
          </div>
        </div>
      </section>
      <KioskBar screen="A-07" fontSizeMode={fontSizeMode} onToggleFontSize={onToggleFontSize} />
    </div>
  );
}
