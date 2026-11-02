import { useEffect, useRef, useState } from 'react';
import AccessibleText from '../AccessibleText';
import { getScreenFromUrl } from '../screenFlow';
import { endSession } from '../kiosk/session/endSession';
import { useSpokenLines } from '../kiosk/speech/announce';
import CommonUiLayer from './CommonUiLayer';
import HelpPress from './HelpPress';

// P-01 사용시간 끝남 (ST-7). 활성 세션에서 90초 무응답이면 안내하고,
// 20초를 더 기다려도 터치가 없으면 end_reason=no_touch 로 세션을 끝낸 뒤 대기 화면으로 간다.
const WARN_MS = 90 * 1000;
const END_SEC = 20;

// 저장 실패 팝업(data-allow-idle)은 떠 있어도 무응답 시간을 센다 — 경로당 공용 기기 안전 · 10/12 결정
function otherDialogOpen() {
  return Boolean(document.querySelector('[role="dialog"]:not([data-session-timeout]):not([data-allow-idle])'));
}

export default function SessionTimeout() {
  const [left, setLeft] = useState(null);
  const warnTimer = useRef(null);
  const tickTimer = useRef(null);
  const ending = useRef(false);
  const warning = useRef(false);
  // 대화도 화면 사용으로 본다 (2026-09-30 테스트 결과). 답변을 읽는 동안은 종료 경고를 세지 않는다.
  const busyHold = useRef(false);

  const clearTimers = () => {
    if (warnTimer.current) window.clearTimeout(warnTimer.current);
    if (tickTimer.current) window.clearInterval(tickTimer.current);
    warnTimer.current = null;
    tickTimer.current = null;
  };

  const expire = () => {
    if (ending.current) return;
    ending.current = true;
    warning.current = false;
    clearTimers();
    setLeft(null);
    endSession({ reason: 'no_touch' }).finally(() => {
      ending.current = false;
    });
  };

  const openWarn = () => {
    if (warning.current || ending.current) return;
    if (getScreenFromUrl() === 'A-01') return;
    warning.current = true;
    let remain = END_SEC;
    setLeft(remain);
    tickTimer.current = window.setInterval(() => {
      remain -= 1;
      if (remain <= 0) expire();
      else setLeft(remain);
    }, 1000);
  };

  const arm = () => {
    if (ending.current) return;
    warning.current = false;
    clearTimers();
    setLeft(null);
    if (busyHold.current) return;
    if (getScreenFromUrl() === 'A-01') return;
    // 다른 팝업이 떠 있는 동안에는 무응답 시간을 세지 않는다.
    if (otherDialogOpen()) {
      warnTimer.current = window.setTimeout(arm, 1000);
      return;
    }
    warnTimer.current = window.setTimeout(openWarn, WARN_MS);
  };

  useEffect(() => {
    const onActivity = () => {
      if (ending.current) return;
      arm();
    };
    const onBusy = (event) => {
      busyHold.current = Boolean(event.detail?.busy);
      // 왜(PM-018 11/02): 경고가 떠 있는 동안 오는 busy 는 대부분 경고 자신의 안내 음성이다.
      // 이것이 카운트다운을 끄면 경고가 사라지고 90초부터 다시 세어 세션이 끝나지 않는다.
      // 경고 중에는 터치·키·말소리 시작(kiosk-activity)·[계속 이용]만 연장으로 본다.
      if (warning.current) return;
      if (busyHold.current) {
        warning.current = false;
        clearTimers();
        setLeft(null);
        return;
      }
      arm();
    };
    window.addEventListener('pointerdown', onActivity, true);
    window.addEventListener('keydown', onActivity, true);
    window.addEventListener('popstate', onActivity);
    window.addEventListener('kiosk-activity', onActivity);
    window.addEventListener('kiosk-busy', onBusy);
    arm();
    return () => {
      window.removeEventListener('pointerdown', onActivity, true);
      window.removeEventListener('keydown', onActivity, true);
      window.removeEventListener('popstate', onActivity);
      window.removeEventListener('kiosk-activity', onActivity);
      window.removeEventListener('kiosk-busy', onBusy);
      clearTimers();
    };
  }, []);

  // 초가 바뀔 때마다 다시 읽지 않는다. 경고가 열릴 때 한 번만.
  useSpokenLines(left != null, ['사용 시간이 끝났어요', '계속 쓰려면 화면을 눌러 주세요']);

  if (left == null) return null;

  return (
    <CommonUiLayer portal className="session-timeout-layer">
      <div
        className="home-modal common-ui-popup is-idle"
        data-geometry-lock
        data-session-timeout
        role="dialog"
        aria-modal="true"
        aria-labelledby="session-timeout-title"
      >
        <AccessibleText id="session-timeout-title" className="home-modal-title">사용 시간이 끝났어요</AccessibleText>
        <AccessibleText className="home-modal-guide">계속 쓰려면 화면을 눌러 주세요</AccessibleText>
        <AccessibleText className="home-modal-caption">{left}초 뒤에 처음 화면으로 돌아갑니다</AccessibleText>
        <div className="common-modal-actions is-single">
          <HelpPress className="notice-primary" label="계속 이용" onActivate={arm} />
        </div>
      </div>
    </CommonUiLayer>
  );
}
