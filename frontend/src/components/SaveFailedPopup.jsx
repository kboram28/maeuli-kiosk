import AccessibleText from '../AccessibleText';
import { useSpokenLines } from '../kiosk/speech/announce';
import HelpPress from './HelpPress';
import MarketNoticeCard from './MarketNoticeCard';

// P-04 · S-22s 저장 실패 (ST-5). 저장됐는지 모를 때 확인하고 다시 시도하게 한다.
// 확인하는 동안은 두 버튼을 잠근다. 진행률·남은 시간은 보이지 않는다.

// 왜: 화면 제목과 음성 첫 줄을 한 문장으로 맞춘다. UX-018 PM 11/02 확정.
export const SAVE_UNKNOWN_TITLE = '저장됐는지 확인이 필요해요';

// variant="market": 공동구매(D-02·D-04)에서 부를 때만 11/12 큰글씨 카드(Figma S-22s).
// 왜: 품앗이 화면도 이 팝업을 쓰므로 기본값은 옛 공통 팝업 그대로 둔다.
export default function SaveFailedPopup({ open, checking, onCheck, onLater, variant = '' }) {
  useSpokenLines(open && !checking, [SAVE_UNKNOWN_TITLE, '다시 확인해 주세요.']);

  if (!open) return null;

  if (variant === 'market') {
    return (
      <MarketNoticeCard
        title={SAVE_UNKNOWN_TITLE}
        titleId="save-failed-title"
        body={checking ? '확인하고 있어요' : '다시 확인해 주세요.'}
        actions={[
          { label: '나중에 하기', disabled: checking, onActivate: onLater },
          { label: '다시 확인하기', main: true, disabled: checking, onActivate: onCheck },
        ]}
      />
    );
  }

  return (
    <div className="help-dialog-layer" role="presentation">
      <div className="home-modal" role="dialog" aria-modal="true" aria-labelledby="save-failed-title">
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
