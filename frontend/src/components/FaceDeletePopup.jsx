import AccessibleText from '../AccessibleText';
import { useSpokenLines } from '../kiosk/speech/announce';
import HelpPress from './HelpPress';

// P-17 얼굴 등록 지우기. 문구를 안 넘기면 이 기본값이다. P-20 은 제목·본문·버튼만 바꿔 쓴다.
export default function FaceDeletePopup({
  open,
  busy,
  error,
  onCancel,
  onConfirm,
  title = '얼굴 등록을 지울까요?',
  body = '지우면 다음부터 번호로 확인해요.',
  cancelLabel = '그만두기',
  confirmLabel = '지우기',
}) {
  const shownBody = error
    ? '지우지 못했어요. 다시 해 볼까요?'
    : busy
      ? '지우고 있어요'
      : body;
  useSpokenLines(open, [title, shownBody]);

  if (!open) return null;

  return (
    <div className="home-modal-layer" role="presentation">
      <div className="home-modal" data-allow-idle role="dialog" aria-modal="true" aria-labelledby="face-delete-title">
        <AccessibleText id="face-delete-title" className="home-modal-title">{title}</AccessibleText>
        <AccessibleText className="home-modal-guide">{shownBody}</AccessibleText>
        <div className="face-actions">
          <HelpPress className="notice-secondary" label={cancelLabel} disabled={busy} onActivate={onCancel} />
          <HelpPress className="notice-primary" label={confirmLabel} disabled={busy} onActivate={onConfirm} />
        </div>
      </div>
    </div>
  );
}
