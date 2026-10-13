import AccessibleText from '../AccessibleText';
import { consumeAfterLogin } from '../guestAccess';
import { setConsentDraft } from '../kiosk/face/consentDraft';
import { useSpokenLines } from '../kiosk/speech/announce';
import { FACE_DECLINED_KEY } from '../kioskSession';
import { goToScreen } from '../screenFlow';
import HelpPress from './HelpPress';
import KioskBar from './KioskBar';
import TopBarActions from './TopBarActions';

// A-07 생체정보 별도 동의.
// 개인정보보호법 제23조 별도 동의 — 거부 버튼을 약하게 만들면 안 된다.
const LINES = [
  '얼굴로 본인 확인을 하시겠어요?',
  '얼굴 모양을 숫자로 바꾼 값만 보관해요. 사진은 저장하지 않아요.',
  '다음부터 카메라만 보면 본인 확인이 되게 하려고요.',
  '얼굴 등록을 지우실 때까지 보관해요.',
  '동의하지 않아도 번호로 똑같이 이용할 수 있어요.',
  '지우고 싶으시면 마을 담당자에게 말씀해 주세요.',
];

const ROWS = [
  ['무엇을', '얼굴 모양을 숫자로 바꾼 값만 보관해요. 사진은 저장하지 않아요.'],
  ['왜', '다음부터 카메라만 보면 본인 확인이 되게 하려고요.'],
  // 보관 기간은 백엔드 확인이 필요하다(Q5).
  ['언제까지', '얼굴 등록을 지우실 때까지 보관해요.'],
  ['안 해도 돼요', '동의하지 않아도 번호로 똑같이 이용할 수 있어요.'],
];

export default function FaceConsentScreen({ fontSizeMode, onToggleFontSize }) {
  useSpokenLines(true, LINES);

  const decline = () => {
    window.sessionStorage.setItem(FACE_DECLINED_KEY, '1');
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
            {/* 삭제 API 가 생기면 이 문장을 버튼으로 바꾼다(Q4). */}
            <AccessibleText className="confirm-guide">지우고 싶으시면 마을 담당자에게 말씀해 주세요.</AccessibleText>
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
