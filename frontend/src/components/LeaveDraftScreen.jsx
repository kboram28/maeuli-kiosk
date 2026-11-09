import { recruitScreenStep } from '../recruitSteps';
import AccessibleText from '../AccessibleText';
import { useSpokenLines } from '../kiosk/speech/announce';
import { discardUnsaved, readLeaveFrom, readLeaveTo } from '../draftGuard';
import { goToScreen } from '../screenFlow';
import CommonUiLayer from './CommonUiLayer';
import HelpPress from './HelpPress';
import HelpRecruitScreen from './HelpRecruitScreen';
import MarketHomeScreen from './MarketHomeScreen';

function LeaveOverlay({ onStay, onLeave }) {
  // 이 화면은 팝업 자체가 본문이다. 열릴 때 제목과 안내만 읽는다.
  useSpokenLines(true, ['작성 중인 내용이 있습니다', '지금 나가면 입력한 내용이 사라집니다']);
  return (
    <CommonUiLayer>
      <div className="home-modal common-ui-popup" data-geometry-lock role="dialog" aria-modal="true" aria-labelledby="leave-title">
        <AccessibleText id="leave-title" className="home-modal-title">작성 중인 내용이 있습니다</AccessibleText>
        <AccessibleText className="home-modal-guide">지금 나가면 입력한 내용이 사라집니다</AccessibleText>
        <div className="common-modal-actions">
          <HelpPress className="notice-ghost common-outline" label="계속 작성" onActivate={onStay} />
          <HelpPress className="notice-primary is-stop" label="나가기" onActivate={onLeave} />
        </div>
      </div>
    </CommonUiLayer>
  );
}

export default function LeaveDraftScreen({ fontSizeMode, onToggleFontSize }) {
  const from = readLeaveFrom();
  const overlay = (
    <LeaveOverlay
      onStay={() => goToScreen(from)}
      onLeave={() => {
        discardUnsaved(from);
        goToScreen(readLeaveTo()); // [홈]이면 A-05, 품앗이 [뒤로]면 E-01 (ISSUE-018 · 11/09)
      }}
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
