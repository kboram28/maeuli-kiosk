import { useCallback, useEffect, useRef, useState } from 'react';
import { recruitScreenStep } from '../recruitSteps';
import AccessibleText from '../AccessibleText';
import { useSpokenLines } from '../kiosk/speech/announce';
import { discardUnsaved, logMarketCartClearFailed, readLeaveFrom, readLeaveTo } from '../draftGuard';
import { goToScreen } from '../screenFlow';
import { setLeaveAnswerHandler } from '../kiosk/menu/voiceNav'; // 말 「네·나갈래」「아니·계속 쓸래」
import CommonUiLayer from './CommonUiLayer';
import HelpPress from './HelpPress';
import HelpRecruitScreen from './HelpRecruitScreen';
import MarketHomeScreen from './MarketHomeScreen';

// F-02 제목·안내. 화면 글자와 읽어 주는 소리가 같은 값을 쓴다(한쪽만 바뀌지 않게)
export const LEAVE_TITLE = '작성하던 내용을 그만둘까요?';
export const LEAVE_GUIDE = '나가면 입력한 내용이 지워져요.';
// 왜(11/19 PM 나가기 비우기): 화면 글자와 읽는 소리가 같은 값을 쓴다
// 왜(11/20 PM v3.42 FE-F13): 3초 시간 초과면 서버가 실제로 비웠을 수도 있다 — 「못했어요」(실패 단정)·성공 문구 대신
//   「비웠는지 확인하지 못했어요」로 쓴다. 재시도도 실패하면 PM 지정 문구 그대로 잔존 가능성을 알리고 [그래도 나가기]로 조건부로 나간다
export const LEAVE_FAIL1_GUIDE = '장바구니를 비웠는지 확인하지 못했어요.\n다시 눌러 주세요.';
export const LEAVE_FAIL2_GUIDE = '장바구니를 비웠는지 확인하지 못했어요.\n나가더라도 담은 물건이 남아 있을 수 있어요.';

function leaveGuide(failCount) {
  if (failCount >= 2) return LEAVE_FAIL2_GUIDE;
  if (failCount === 1) return LEAVE_FAIL1_GUIDE;
  return LEAVE_GUIDE;
}

function leaveLabel(failCount) {
  if (failCount >= 2) return '그래도 나가기';
  if (failCount === 1) return '다시 나가기';
  return '나가기';
}

function LeaveOverlay({ onStay, onLeave, leaving, failCount }) {
  const guide = leaveGuide(failCount);
  // 말로 대답해도 버튼과 같은 함수를 부르게 등록한다. 창이 닫히면 해제(FE-F12 11/10)
  // 왜: onLeave 가 async 여도 함수 자체만 등록하므로 「네 나갈래」가 같은 함수를 부른다.
  useEffect(() => setLeaveAnswerHandler({ stay: onStay, leave: onLeave }), [onStay, onLeave]);
  // 이 화면은 팝업 자체가 본문이다. 열릴 때 제목과 안내를 읽는다. 안내가 바뀌면 그 줄을 다시 읽는다.
  // 문구는 PM 11/10(UX-009 v30 21행) — [처음으로 가기]·[뒤로]·[내 정보]·장바구니 모두 이 창을 같이 쓴다
  useSpokenLines(true, [LEAVE_TITLE, guide]);
  return (
    <CommonUiLayer>
      {/* data-voice-allowed: 이 창이 떠 있어도 듣기를 멈추지 않는다 — 「네·나갈래」「아니·계속 쓸래」로 대답하게(FE-F12 11/10) */}
      <div className="home-modal common-ui-popup" data-geometry-lock data-voice-allowed role="dialog" aria-modal="true" aria-labelledby="leave-title">
        <AccessibleText id="leave-title" className="home-modal-title">{LEAVE_TITLE}</AccessibleText>
        <AccessibleText className={`home-modal-guide${failCount > 0 ? ' is-error' : ''}`}>{guide}</AccessibleText>
        <div className="common-modal-actions">
          {/* 왜: 나가는 동안 다시 누르거나 계속 작성으로 새지 않게 잠근다. 문구는 그대로. */}
          <HelpPress className="notice-ghost common-outline" label="계속 작성" disabled={leaving} onActivate={onStay} />
          <HelpPress className="notice-primary is-stop" label={leaveLabel(failCount)} disabled={leaving} onActivate={onLeave} />
        </div>
      </div>
    </CommonUiLayer>
  );
}

export default function LeaveDraftScreen({ fontSizeMode, onToggleFontSize }) {
  const from = readLeaveFrom();
  // 왜: setState 보다 먼저 잠가야 연타·음성 대답이 서버 비우기를 두 번 부르지 않는다.
  const leavingRef = useRef(false);
  const lastResultRef = useRef(null);
  const [leaving, setLeaving] = useState(false);
  const [failCount, setFailCount] = useState(0);
  const onLeave = useCallback(async () => {
    if (leavingRef.current) return;
    leavingRef.current = true;
    setLeaving(true);
    // 왜(11/19 PM 나가기 비우기): 서버가 계속 실패해도 고객이 창에 갇히지 않게. 장바구니는 남은 채로 미해결
    if (failCount >= 2) {
      logMarketCartClearFailed(lastResultRef.current, { attempt: failCount, kept: true });
      goToScreen(readLeaveTo());
      return;
    }
    const result = await discardUnsaved(from);
    if (result.ok) {
      goToScreen(readLeaveTo()); // [홈]이면 A-05, 품앗이 [뒤로]면 E-01 (ISSUE-018 · 11/09), [내 정보]면 A-09 (FE-F12 · 11/10)
      return;
    }
    lastResultRef.current = result;
    logMarketCartClearFailed(result, { attempt: failCount + 1, kept: false });
    setFailCount((count) => count + 1);
    leavingRef.current = false;
    setLeaving(false);
  }, [from, failCount]);
  const overlay = (
    <LeaveOverlay
      onStay={() => goToScreen(from)}
      onLeave={onLeave}
      leaving={leaving}
      failCount={failCount}
    />
  );

  if (from.startsWith('D')) {
    // 10/27 스위치 — 꺼지면 6fc8a00 과 같음. D-03 으로 돌아가면 resolveScreen 이 D-01 로 보냄.
    const mode = from === 'D-02' ? 'cart' : from === 'D-03' ? 'memo' : from === 'D-04' ? 'confirm' : 'catalog';
    return (
      <MarketHomeScreen
        mode={mode}
        extraOverlay={overlay}
        fontSizeMode={fontSizeMode}
        onToggleFontSize={onToggleFontSize}
      />
    );
  }

  // 나가기를 물은 화면의 단계로 다시 그린다 (6단계 · recruitSteps.js)
  const step = from === 'E-04' ? 'confirm' : (recruitScreenStep(from) ?? 1);
  return (
    <HelpRecruitScreen
      step={step}
      extraOverlay={overlay}
      fontSizeMode={fontSizeMode}
      onToggleFontSize={onToggleFontSize}
    />
  );
}
