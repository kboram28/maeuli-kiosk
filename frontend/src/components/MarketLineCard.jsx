import AccessibleText from '../AccessibleText';
import { countUnitOf, formatWon, qtyText } from '../marketCart';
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

// 왜: 11/12 — 어르신이 X 표시보다 「빼기」 글자를 더 쉽게 알아본다. 누르면 지금과 같은 빼기 확인을 연다.
function BigRemove({ label, disabled, onActivate }) {
  const { pressed, handlers } = usePressFeedback(onActivate, { enabled: !disabled });
  return (
    <button type="button" className={`market-cart-drop${pressed ? ' is-pressed' : ''}`} aria-label={label} disabled={disabled} {...handlers}>
      빼기
    </button>
  );
}

// 왜: 수량 1개면 개당과 줄 합계가 같아서 금액을 한 번만 적는다.
function bigPriceLine({ name, unitPrice, quantity, soldOut, amount }) {
  if (soldOut) return '품절';
  if (unitPrice == null || amount == null) return '가격 미정';
  if (Number(quantity) <= 1) return formatWon(amount);
  return `${formatWon(unitPrice)} × ${qtyText(name, quantity)} = ${formatWon(amount)}`; // 왜(11/24): 계란은 「판」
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
// size="big": 장바구니(D-02, 11/12)와 내 정보 공동구매 상세(A-09, 11/18)가 쓰는 큰글씨 줄.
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
  size,
  onChange,
  onRemove,
}) {
  const title = `${name}${unit ? ` ${unit}` : ''}`;
  const nameText = cancelled ? `${name} (취소)${unit ? ` ${unit}` : ''}` : title;
  const big = size === 'big';
  const shown = !soldOut && canEditLine({ editable, locked, cancelled, extra });
  const amount = lineAmount(unitPrice, quantity);
  const down = () => {
    const next = stepDown(quantity);
    // 1개에서 줄이면 바로 0이 되지 않고 빼기 확인을 연다.
    if (next.remove) onRemove();
    else onChange(next.next);
  };
  return (
    <article className={`market-cart-line${big ? ' is-big' : ''}${cancelled ? ' is-cancelled' : ''}${soldOut ? ' is-soldout' : ''}`} data-geometry-lock>
      <div className="market-cart-copy">
        {big ? (
          // 왜(11/18): 큰글씨 줄은 가격 줄에 「× 2개 = …」까지 들어가 칩 자리가 없다 → 상태 칩은 이름 옆에 둔다
          <div className="market-cart-name-row">
            <AccessibleText className="market-cart-name">{nameText}</AccessibleText>
            {statusLabel ? <span className="market-cart-status">{statusLabel}</span> : null}
          </div>
        ) : (
          <AccessibleText className="market-cart-name">{nameText}</AccessibleText>
        )}
        <div className="market-cart-meta">
          <AccessibleText as="span" className="market-cart-unit">
            {big ? bigPriceLine({ name, unitPrice, quantity, soldOut, amount }) : (unitPrice == null ? '가격 미정' : `${countUnitOf(name)}당 ${formatWon(unitPrice)}`)}
          </AccessibleText>
          {!big && statusLabel ? <span className="market-cart-status">{statusLabel}</span> : null}
        </div>
      </div>
      {shown ? (
        <div className="market-cart-qty">
          <StepButton label="-" ariaLabel="수량 줄이기" disabled={busy} onActivate={down} />
          <AccessibleText as="span" className="market-cart-count">{String(quantity)}</AccessibleText>
          <StepButton label="+" ariaLabel="수량 늘리기" disabled={busy || quantity >= max} onActivate={() => onChange(stepUp(quantity, max))} />
        </div>
      ) : (
        <AccessibleText className="market-cart-fixed">{qtyText(name, quantity)}</AccessibleText>
      )}
      {/* 왜: big 은 가격 줄에 합계가 들어가서 오른쪽 금액 칸을 그리지 않는다 */}
      {big ? null : <AccessibleText className="market-cart-amount">{soldOut ? '품절' : (amount == null ? '—' : formatWon(amount))}</AccessibleText>}
      {shown ? (big
        ? <BigRemove label={`${title} 빼기`} disabled={busy} onActivate={onRemove} />
        : <RemoveMark label={`${title} 빼기`} disabled={busy} onActivate={onRemove} />) : null}
    </article>
  );
}
