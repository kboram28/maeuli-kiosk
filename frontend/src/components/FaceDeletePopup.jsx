import AccessibleText from '../AccessibleText';
import { useSpokenLines } from '../kiosk/speech/announce';
import CommonUiLayer from './CommonUiLayer';
import HelpPress from './HelpPress';

// P-17 얼굴 등록 지우기. 문구를 안 넘기면 이 기본값이다. P-20 은 제목·본문·버튼만 바꿔 쓴다.
// 11/02 모양 두 가지:
//  - icon 이 없으면 P-17 = 공통 팝업(Figma 954:5277 · 공통 2508:22018). 흐림 1632까지, 새싹·[메뉴]·[뒤로]는 선명.
//  - icon 을 넘기면 P-20 = 얼굴 아이콘 카드(Figma 2211:18216 · 카드 2206:53384). 같은 흐림 위에 흰 카드.
export default function FaceDeletePopup({
  open,
  busy,
  error,
  onCancel,
  onConfirm,
  title = '얼굴 등록을 지울까요?',
  body = '지우면 다음부터 번호로 확인해요.\n필요하면 언제든 다시 등록할 수 있어요.',
  cancelLabel = '그만두기',
  confirmLabel = '지우기',
  icon = null,
}) {
  const shownBody = error
    ? '지우지 못했어요. 다시 해 볼까요?'
    : busy
      ? '지우고 있어요'
      : body;
  useSpokenLines(open, [title, shownBody]);

  if (!open) return null;

  if (icon) {
    // P-20: 아이콘 → 제목 44 → 본문 40 → 청록 버튼 두 개(432×110). 내 정보 얼굴 카드와 같은 글자·버튼 규격.
    return (
      <CommonUiLayer>
        <div className="home-modal face-notice-card" data-allow-idle data-geometry-lock role="dialog" aria-modal="true" aria-labelledby="face-delete-title">
          <span className="my-face-mark">{icon}</span>
          <AccessibleText id="face-delete-title" className="my-face-lead">{title}</AccessibleText>
          <AccessibleText className="my-face-sub">{shownBody}</AccessibleText>
          <div className="my-face-actions">
            <HelpPress className="photo-teal" label={cancelLabel} disabled={busy} onActivate={onCancel} />
            <HelpPress className="photo-teal" label={confirmLabel} disabled={busy} onActivate={onConfirm} />
          </div>
        </div>
      </CommonUiLayer>
    );
  }

  return (
    <CommonUiLayer>
      {/* P-17: 본문이 두 줄이라 is-split(본문 y194). [지우기]는 되돌릴 수 없어서 갈색 is-stop. */}
      <div className="home-modal common-ui-popup is-split" data-allow-idle data-geometry-lock role="dialog" aria-modal="true" aria-labelledby="face-delete-title">
        <AccessibleText id="face-delete-title" className="home-modal-title">{title}</AccessibleText>
        <AccessibleText className="home-modal-guide">{shownBody}</AccessibleText>
        <div className="common-modal-actions">
          <HelpPress className="notice-ghost common-outline" label={cancelLabel} disabled={busy} onActivate={onCancel} />
          <HelpPress className="notice-primary is-stop" label={confirmLabel} disabled={busy} onActivate={onConfirm} />
        </div>
      </div>
    </CommonUiLayer>
  );
}
