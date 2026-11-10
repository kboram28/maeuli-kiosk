import { useEffect, useRef, useState } from 'react';
import AccessibleText from '../AccessibleText';
import { SAVE_BUSY } from '../kiosk/events';
import { getScreenFromUrl } from '../screenFlow';
import { endSession } from '../kiosk/session/endSession';
import { useSpokenLines } from '../kiosk/speech/announce';
import CommonUiLayer from './CommonUiLayer';
import HelpPress from './HelpPress';

// P-01 사용시간 끝남 (ST-7). 활성 세션에서 90초 무응답이면 안내하고,
// 20초를 더 기다려도 터치가 없으면 end_reason=no_touch 로 세션을 끝낸 뒤 대기 화면으로 간다.
// 왜(무응답 규칙 11/10): 팝업이 열려 있어도 무응답 시간은 항상 센다.
// 멈추는 때는 시스템 차례(kiosk-busy: AI 처리·말하는 중·듣는 중)와 저장 요청 중(kiosk-save-busy)뿐이다.
// 저장 멈춤이 30초를 넘기면 강제로 풀고 다시 센다. 요청이 안 끝나도 세션이 영원히 안 끝나면 안 된다.
const WARN_MS = 90 * 1000;
const END_SEC = 20;
const SAVE_HOLD_LIMIT_MS = 30000;

export default function SessionTimeout() {
  const [left, setLeft] = useState(null);
  const warnTimer = useRef(null);
  const tickTimer = useRef(null);
  const saveLimit = useRef(null);
  const ending = useRef(false);
  const warning = useRef(false);
  // 왜(무응답 규칙 11/10): 말하는 중 멈춤과 저장 중 멈춤을 따로 둔다. 한쪽이 풀려도 다른 쪽이 켜져 있으면 계속 멈춘다.
  const voiceHold = useRef(false);
  const saveHold = useRef(false);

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
    // 왜(무응답 규칙 11/10): 팝업이 떠 있어도 센다. 시스템 차례나 저장 중일 때만 타이머를 걸지 않는다.
    if (voiceHold.current || saveHold.current) return;
    if (getScreenFromUrl() === 'A-01') return;
    warnTimer.current = window.setTimeout(openWarn, WARN_MS);
  };

  const pauseOrArm = () => {
    // 왜(PM-018 11/02): 경고가 떠 있는 동안 오는 busy·save 는 경고를 끄지 않는다.
    // 이것이 카운트다운을 끄면 경고가 사라지고 90초부터 다시 세어 세션이 끝나지 않는다.
    // 경고 중에는 터치·키·말소리 시작(kiosk-activity)·[계속 이용]만 연장으로 본다.
    if (warning.current) return;
    if (voiceHold.current || saveHold.current) {
      clearTimers();
      setLeft(null);
      return;
    }
    arm();
  };

  useEffect(() => {
    const onActivity = () => {
      if (ending.current) return;
      arm();
    };
    const onBusy = (event) => {
      voiceHold.current = Boolean(event.detail?.busy);
      pauseOrArm();
    };
    const releaseSave = () => {
      if (saveLimit.current) window.clearTimeout(saveLimit.current);
      saveLimit.current = null;
      if (!saveHold.current) return;
      saveHold.current = false;
      // 왜(무응답 규칙 11/10): 저장이 30초를 넘기면 멈춤을 풀고 90초부터 다시 센다.
      pauseOrArm();
    };
    const onSave = (event) => {
      const on = Boolean(event.detail?.on);
      saveHold.current = on;
      if (saveLimit.current) window.clearTimeout(saveLimit.current);
      saveLimit.current = null;
      if (on) saveLimit.current = window.setTimeout(releaseSave, SAVE_HOLD_LIMIT_MS);
      pauseOrArm();
    };
    window.addEventListener('pointerdown', onActivity, true);
    window.addEventListener('keydown', onActivity, true);
    window.addEventListener('popstate', onActivity);
    window.addEventListener('kiosk-activity', onActivity);
    window.addEventListener('kiosk-busy', onBusy);
    window.addEventListener(SAVE_BUSY, onSave);
    arm();
    return () => {
      window.removeEventListener('pointerdown', onActivity, true);
      window.removeEventListener('keydown', onActivity, true);
      window.removeEventListener('popstate', onActivity);
      window.removeEventListener('kiosk-activity', onActivity);
      window.removeEventListener('kiosk-busy', onBusy);
      window.removeEventListener(SAVE_BUSY, onSave);
      if (saveLimit.current) window.clearTimeout(saveLimit.current);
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
