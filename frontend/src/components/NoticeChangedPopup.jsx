import AccessibleText from '../AccessibleText';
import { useSpokenLines } from '../kiosk/speech/announce';
import HelpPress from './HelpPress';

// S-05d (ST-4). 고른 공지보다 새 버전이 있을 때(서버 changed=true) 뜬다. 오류가 아니다.
export default function NoticeChangedPopup({ open, busy, onList, onReload }) {
  useSpokenLines(open && !busy, [
    '내용이 바뀌었어요',
    '보시는 사이 공지 내용이 새로 바뀌었어요.',
    '새 내용을 다시 보여 드릴게요.',
  ]);

  if (!open) return null;

  return (
    <div className="help-dialog-layer" role="presentation">
      <div className="home-modal" data-allow-idle role="dialog" aria-modal="true" aria-labelledby="notice-changed-title">
        <AccessibleText id="notice-changed-title" className="home-modal-title">내용이 바뀌었어요</AccessibleText>
        <AccessibleText className="home-modal-guide">보시는 사이 공지 내용이 새로 바뀌었어요.</AccessibleText>
        <AccessibleText className="home-modal-guide">새 내용을 다시 보여 드릴게요.</AccessibleText>
        <div className="common-modal-actions">
          <HelpPress className="notice-ghost common-outline" label="목록으로" disabled={busy} onActivate={onList} />
          <HelpPress className="notice-primary" label="새 내용 보기" disabled={busy} onActivate={onReload} />
        </div>
      </div>
    </div>
  );
}
