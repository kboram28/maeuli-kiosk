import AccessibleText from '../AccessibleText';
import { useSpokenLines } from '../kiosk/speech/announce';
import usePressFeedback from '../usePressFeedback';

function ConfirmButton({ label, className, disabled, onActivate }) {
  const { pressed, handlers } = usePressFeedback(onActivate, { enabled: !disabled });
  return (
    <button type="button" className={`${className}${pressed ? ' is-pressed' : ''}`} disabled={disabled} {...handlers}>
      <AccessibleText as="span">{label}</AccessibleText>
    </button>
  );
}

// 잘못 누른 X 를 바로 지우지 않고 한 번 묻는다. 장바구니·신청내역이 같이 쓴다.
export default function MarketRemoveConfirm({ name, quantity, hint, busy, onCancel, onConfirm }) {
  // 제목과 이름만 읽는다. 버튼 글자는 읽지 않는다.
  useSpokenLines(true, ['이 물건을 뺄까요?', name]);
  return (
    <div className="market-cart-ask">
      <div className="market-cart-ask-card" role="dialog" aria-modal="true" aria-label="이 물건을 뺄까요?">
        <AccessibleText className="market-cart-ask-title">이 물건을 뺄까요?</AccessibleText>
        <AccessibleText className="market-cart-ask-name">{`${name} · ${quantity}개`}</AccessibleText>
        <AccessibleText className="market-cart-ask-hint">{hint}</AccessibleText>
        <div className="market-cart-ask-actions">
          <ConfirmButton className="market-cart-ask-no" label="아니요" disabled={busy} onActivate={onCancel} />
          <ConfirmButton className="market-cart-ask-yes" label="네, 뺄게요" disabled={busy} onActivate={onConfirm} />
        </div>
      </div>
    </div>
  );
}
