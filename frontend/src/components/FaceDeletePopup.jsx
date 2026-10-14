import AccessibleText from '../AccessibleText';
import { useSpokenLines } from '../kiosk/speech/announce';
import HelpPress from './HelpPress';

// P-17 얼굴 등록 지우기. 연 뒤 제목과 본문을 한 번 읽는다.
export default function FaceDeletePopup({ open, busy, error, onCancel, onConfirm }) {
  const title = '얼굴 등록을 지울까요?';
  const body = error
    ? '지우지 못했어요. 다시 해 볼까요?'
    : busy
      ? '지우고 있어요'
      : '지우면 다음부터 번호로 확인해요.';
  useSpokenLines(open, [title, body]);

  if (!open) return null;

  return (
    <div className="home-modal-layer" role="presentation">
      <div className="home-modal" data-allow-idle role="dialog" aria-modal="true" aria-labelledby="face-delete-title">
        <AccessibleText id="face-delete-title" className="home-modal-title">{title}</AccessibleText>
        <AccessibleText className="home-modal-guide">{body}</AccessibleText>
        <div className="face-actions">
          <HelpPress className="notice-secondary" label="그만두기" disabled={busy} onActivate={onCancel} />
          <HelpPress className="notice-primary" label="지우기" disabled={busy} onActivate={onConfirm} />
        </div>
      </div>
    </div>
  );
}
