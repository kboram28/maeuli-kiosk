import AccessibleText from '../AccessibleText';
import { useSpokenLines } from '../kiosk/speech/announce';
import HelpPress from './HelpPress';

// P-04 · S-22s 저장 실패 (ST-5). 저장됐는지 모를 때 확인하고 다시 시도하게 한다.
// 확인하는 동안은 두 버튼을 잠근다. 진행률·남은 시간은 보이지 않는다.
// data-allow-idle: 이 팝업이 떠 있어도 무응답 시간을 센다 (SessionTimeout).

// 왜: 화면 제목과 음성 첫 줄을 한 문장으로 맞춘다. UX-018 PM 11/02 확정.
export const SAVE_UNKNOWN_TITLE = '저장됐는지 확인이 필요해요';

export default function SaveFailedPopup({ open, checking, onCheck, onLater }) {
  useSpokenLines(open && !checking, [SAVE_UNKNOWN_TITLE, '다시 확인해 주세요.']);

  if (!open) return null;

  return (
    <div className="help-dialog-layer" role="presentation">
      <div className="home-modal" data-allow-idle role="dialog" aria-modal="true" aria-labelledby="save-failed-title">
        <AccessibleText id="save-failed-title" className="home-modal-title">{SAVE_UNKNOWN_TITLE}</AccessibleText>
        <AccessibleText className="home-modal-guide">{checking ? '확인하고 있어요' : '다시 확인해 주세요.'}</AccessibleText>
        <div className="common-modal-actions">
          <HelpPress className="notice-ghost common-outline" label="나중에 하기" disabled={checking} onActivate={onLater} />
          <HelpPress className="notice-primary" label="다시 확인하기" disabled={checking} onActivate={onCheck} />
        </div>
      </div>
    </div>
  );
}
