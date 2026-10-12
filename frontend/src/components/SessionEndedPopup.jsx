import { useEffect, useRef, useState } from 'react';
import AccessibleText from '../AccessibleText';
import { feText } from '../api/fallbackText';
import { isQuietEnding } from '../kiosk/session/endSession';
import { resetKiosk } from '../kiosk/session/resetKiosk';
import { useSpokenLines } from '../kiosk/speech/announce';
import HelpPress from './HelpPress';

// P-01 세션 끝남 (ST-7). 서버가 세션을 끝냈을 때(401 SESSION_INVALID)만 뜬다.
// 알림은 api/client.js 가 'kiosk-session-invalid' 로 보낸다.
// 무응답 종료(no_touch) 중에는 띄우지 않는다. 그때는 소리 없이 대기 화면으로 간다.
const AUTO_CLOSE_MS = 20 * 1000;

export default function SessionEndedPopup() {
  const [open, setOpen] = useState(false);
  // 요청 여러 개가 동시에 401 을 받아도 한 번만 연다. 상태는 늦게 바뀌어서 ref 로 막는다.
  const openRef = useRef(false);
  const { screen, speech } = feText('G-08');
  useSpokenLines(open, speech ?? screen);

  useEffect(() => {
    const onInvalid = () => {
      if (isQuietEnding()) return;
      if (openRef.current) return;
      openRef.current = true;
      // 화면·초안·토큰을 먼저 비운다. 팝업은 대기 화면 위에 뜬다.
      resetKiosk();
      setOpen(true);
    };
    window.addEventListener('kiosk-session-invalid', onInvalid);
    return () => window.removeEventListener('kiosk-session-invalid', onInvalid);
  }, []);

  const close = () => {
    openRef.current = false;
    setOpen(false);
  };

  // Figma 에 없는 FE 제안이다. 아무도 안 누르면 20초 뒤 닫는다.
  // 다음 사람이 처음 보는 대기 화면에 남의 팝업을 남기지 않으려는 것.
  useEffect(() => {
    if (!open) return undefined;
    const timer = window.setTimeout(close, AUTO_CLOSE_MS);
    return () => window.clearTimeout(timer);
  }, [open]);

  if (!open) return null;

  return (
    <div className="help-dialog-layer" role="presentation">
      <div className="home-modal" role="dialog" aria-modal="true" aria-labelledby="session-ended-title">
        <AccessibleText id="session-ended-title" className="home-modal-title">사용 시간이 끝났어요</AccessibleText>
        <AccessibleText className="home-modal-guide">안전을 위해 처음 화면으로 돌아갈게요.</AccessibleText>
        <AccessibleText className="home-modal-guide">작성 중인 내용은 사라집니다.</AccessibleText>
        <div className="common-modal-actions">
          {/* 이미 대기 화면이다. 팝업만 닫는다. */}
          <HelpPress className="notice-primary" label="처음으로" onActivate={close} />
        </div>
      </div>
    </div>
  );
}
