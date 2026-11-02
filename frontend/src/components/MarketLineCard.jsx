import AccessibleText from '../AccessibleText';
import { formatWon } from '../marketCart';
import { canEditLine, lineAmount, stepDown, stepUp } from '../kiosk/market/marketLine';
import usePressFeedback from '../usePressFeedback';

function RemoveMark({ label, disabled, onActivate }) {
  const { pressed, handlers } = usePressFeedback(onActivate, { enabled: !disabled });
  return (
    <button type="button" className={`market-cart-x${pressed ? ' is-pressed' : ''}`} aria-label={label} disabled={disabled} {...handlers}>
      <span>X</span>
    </button>
  );
}

function StepButton({ label, ariaLabel, disabled, onActivate }) {
  const { pressed, handlers } = usePressFeedback(onActivate, { enabled: !disabled });
  return (
    <button
      type="button"
      className={`market-cart-step${pressed ? ' is-pressed' : ''}`}
      aria-label={ariaLabel}
      disabled={disabled}
      {...handlers}
    >
      <span>{label}</span>
    </button>
  );
}

// 장바구니와 신청내역 상세가 같이 쓰는 물건 한 줄.
export default function MarketLineCard({
  name,
  unit = '',
  unitPrice,
  quantity,
  statusLabel,
  editable = true,
  locked = false,
  cancelled = false,
  soldOut = false,
  extra = false,
  busy = false,
  max = 20,
  onChange,
  onRemove,
}) {
  const title = `${name}${unit ? ` ${unit}` : ''}`;
  const shown = !soldOut && canEditLine({ editable, locked, cancelled, extra });
  const amount = lineAmount(unitPrice, quantity);
  const down = () => {
    const next = stepDown(quantity);
    // 1개에서 줄이면 바로 0이 되지 않고 빼기 확인을 연다.
    if (next.remove) onRemove();
    else onChange(next.next);
  };
  return (
    <article className={`market-cart-line${cancelled ? ' is-cancelled' : ''}${soldOut ? ' is-soldout' : ''}`} data-geometry-lock>
      <div className="market-cart-copy">
        <AccessibleText className="market-cart-name">{cancelled ? `${name} (취소)${unit ? ` ${unit}` : ''}` : title}</AccessibleText>
        <div className="market-cart-meta">
          <AccessibleText as="span" className="market-cart-unit">
            {unitPrice == null ? '가격 미정' : `개당 ${formatWon(unitPrice)}`}
          </AccessibleText>
          {statusLabel ? <span className="market-cart-status">{statusLabel}</span> : null}
        </div>
      </div>
      {shown ? (
        <div className="market-cart-qty">
          <StepButton label="-" ariaLabel="수량 줄이기" disabled={busy} onActivate={down} />
          <AccessibleText as="span" className="market-cart-count">{String(quantity)}</AccessibleText>
          <StepButton label="+" ariaLabel="수량 늘리기" disabled={busy || quantity >= max} onActivate={() => onChange(stepUp(quantity, max))} />
        </div>
      ) : (
        <AccessibleText className="market-cart-fixed">{`${quantity}개`}</AccessibleText>
      )}
      <AccessibleText className="market-cart-amount">{soldOut ? '품절' : (amount == null ? '—' : formatWon(amount))}</AccessibleText>
      {shown ? <RemoveMark label={`${title} 빼기`} disabled={busy} onActivate={onRemove} /> : null}
    </article>
  );
}
