import { useEffect, useRef, useState } from 'react';
import AccessibleText from '../AccessibleText';
import { consumeAfterLogin } from '../guestAccess';
import { MEMBER_NAME_KEY } from '../kioskSession';
import { useSpokenLines } from '../kiosk/speech/announce';
import { goToScreen } from '../screenFlow';
import KioskBar from './KioskBar';
import TopBarActions from './TopBarActions';

const AUTO_NEXT_MS = 2500;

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
  const left = useRef(false);

  const goNext = () => {
    if (left.current) return;
    left.current = true;
    goToScreen(consumeAfterLogin('A-05'));
  };

  useEffect(() => {
    const timer = window.setTimeout(goNext, AUTO_NEXT_MS);
    return () => window.clearTimeout(timer);
  }, []);

  const title = name ? `${name}님, 확인되었습니다` : '확인되었습니다';
  // 화면 문장은 그대로 두고, 보이는 그 문장만 읽는다. 서버 sentences 는 쓰지 않는다.
  useSpokenLines(true, [title, '선택하신 화면으로 이동합니다', '잠시만 기다려주세요', '화면을 누르면 이어서 이동']);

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
        onClick={goNext}
      >
        <div className="confirm-hero">
          <div className="confirm-card" data-geometry-lock>
            <IconCheck />
            <AccessibleText className="confirm-title">{title}</AccessibleText>
            <AccessibleText className="confirm-guide">선택하신 화면으로 이동합니다</AccessibleText>
            <p className="confirm-wait">
              <AccessibleText as="span">잠시만 기다려주세요</AccessibleText>
            </p>
          </div>
          <p className="idle-chip">
            <AccessibleText as="span">화면을 누르면 이어서 이동</AccessibleText>
          </p>
        </div>
      </section>

      <KioskBar screen="A-04" fontSizeMode={fontSizeMode} onToggleFontSize={onToggleFontSize} />
    </div>
  );
}
