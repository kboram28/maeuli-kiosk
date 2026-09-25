import { useEffect, useRef, useState } from 'react';
import AccessibleText from '../AccessibleText';
import { getMarketVisits, getMyMarketRequests, submitMarketRequest } from '../api/kiosk';
import { ensureSession } from '../ensureSession';
import { goIfMember, isMember } from '../guestAccess';
import { dateWithWeekday, toKoreanDate } from '../helpFormat';
import {
  cartLines,
  cartTotals,
  formatWon,
  isPricedProduct,
  productTitle,
  readMarketCart,
  saveMarketCart,
  withVisit,
} from '../marketCart';
import { goToScreen } from '../screenFlow';
import HelpPress from './HelpPress';
import NoticeShell from './NoticeShell';

const SCREENS = {
  catalog: 'D-01',
  cart: 'D-02',
  memo: 'D-03',
  confirm: 'D-04',
  done: 'D-05',
  history: 'D-06',
};

function IconCheck() {
  return (
    <svg className="market-check" viewBox="0 0 72 72" aria-hidden="true">
      <circle cx="36" cy="36" r="28" fill="none" stroke="currentColor" strokeWidth="5" />
      <path d="M22 37l10 10 18-22" fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function IconChevron({ direction }) {
  const d = direction === 'left' ? 'M16 6 8 14l8 8' : 'M8 6l8 8-8 8';
  return (
    <svg viewBox="0 0 24 28" aria-hidden="true">
      <path d={d} fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
function ProductGlyph({ imageKey }) {
  if (imageKey === 'rice') {
    return (
      <svg className="market-glyph" viewBox="0 0 88 72" aria-hidden="true">
        <path d="M28 22h32l6 38H22L28 22Z" fill="none" stroke="currentColor" strokeWidth="4" strokeLinejoin="round" />
        <path d="M34 22c2-8 6-12 10-12s8 4 10 12" fill="none" stroke="currentColor" strokeWidth="4" />
        <path d="M36 40c4 3 8 3 12 0M34 48c6 4 12 4 18 0" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
      </svg>
    );
  }
  if (imageKey === 'ramen') {
    return (
      <svg className="market-glyph" viewBox="0 0 88 72" aria-hidden="true">
        <path d="M22 30h44l-4 28H26L22 30Z" fill="none" stroke="currentColor" strokeWidth="4" strokeLinejoin="round" />
        <path d="M30 30c2-10 8-16 14-16s12 6 14 16" fill="none" stroke="currentColor" strokeWidth="4" />
        <path d="M32 42c6 4 16 4 22 0M32 50c6 4 16 4 22 0" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
      </svg>
    );
  }
  if (imageKey === 'oil') {
    return (
      <svg className="market-glyph" viewBox="0 0 88 72" aria-hidden="true">
        <path d="M36 16h16v8H36z" fill="none" stroke="currentColor" strokeWidth="4" />
        <path d="M32 24h24l4 36H28L32 24Z" fill="none" stroke="currentColor" strokeWidth="4" strokeLinejoin="round" />
        <path d="M40 36c4 6 4 12 0 16" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
      </svg>
    );
  }
  if (imageKey === 'detergent') {
    return (
      <svg className="market-glyph" viewBox="0 0 88 72" aria-hidden="true">
        <path d="M34 14h12v8H34z" fill="none" stroke="currentColor" strokeWidth="4" />
        <rect x="26" y="22" width="36" height="36" rx="8" fill="none" stroke="currentColor" strokeWidth="4" />
        <circle cx="44" cy="40" r="8" fill="none" stroke="currentColor" strokeWidth="3" />
      </svg>
    );
  }
  if (imageKey === 'egg') {
    return (
      <svg className="market-glyph" viewBox="0 0 88 72" aria-hidden="true">
        <path d="M18 34h52l-6 22H24L18 34Z" fill="none" stroke="currentColor" strokeWidth="4" strokeLinejoin="round" />
        <ellipse cx="32" cy="30" rx="7" ry="9" fill="none" stroke="currentColor" strokeWidth="3" />
        <ellipse cx="44" cy="26" rx="7" ry="9" fill="none" stroke="currentColor" strokeWidth="3" />
        <ellipse cx="56" cy="30" rx="7" ry="9" fill="none" stroke="currentColor" strokeWidth="3" />
      </svg>
    );
  }
  if (imageKey === 'tissue') {
    return (
      <svg className="market-glyph" viewBox="0 0 88 72" aria-hidden="true">
        <rect x="22" y="20" width="44" height="34" rx="8" fill="none" stroke="currentColor" strokeWidth="4" />
        <path d="M36 20c2 10 14 10 16 0" fill="none" stroke="currentColor" strokeWidth="4" />
        <path d="M44 30v16" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg className="market-glyph" viewBox="0 0 88 72" aria-hidden="true">
      <path d="M24 28h40l-4 28H28L24 28Z" fill="none" stroke="currentColor" strokeWidth="4" strokeLinejoin="round" />
      <path d="M32 28c0-8 6-14 12-14s12 6 12 14" fill="none" stroke="currentColor" strokeWidth="4" />
    </svg>
  );
}

function QtyStepper({ value, onChange }) {
  return (
    <div className="market-stepper" data-geometry-lock>
      <HelpPress className="market-step" label="-" onActivate={() => onChange(Math.max(0, value - 1))} />
      <AccessibleText as="span" className="market-qty">{String(value)}</AccessibleText>
      <HelpPress className="market-step" label="+" onActivate={() => onChange(Math.min(20, value + 1))} />
    </div>
  );
}

export default function MarketHomeScreen({ mode, extraOverlay = null, fontSizeMode, onToggleFontSize }) {
  const [products, setProducts] = useState([]);
  const [visit, setVisit] = useState(null);
  const [cart, setCart] = useState(readMarketCart);
  const [requests, setRequests] = useState([]);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  // setState 는 비동기라 연타가 busy 보다 먼저 들어온다. 본인 확인과 같이 동기 잠금으로 막는다.
  const isSubmittingRef = useRef(false);
  const [error, setError] = useState('');
  const [memoDraft, setMemoDraft] = useState(() => readMarketCart().memo || '');
  const [page, setPage] = useState(0);

  const screen = SCREENS[mode] || 'D-01';
  const label = mode === 'history' ? '내 공동구매 신청내역' : '상품 카탈로그';
  const member = isMember();

  useEffect(() => {
    if (!member && mode !== 'catalog') goIfMember(screen);
  }, [member, mode, screen]);

  const updateCart = (patch) => {
    const next = { ...cart, ...patch };
    setCart(next);
    saveMarketCart(next);
    return next;
  };

  useEffect(() => {
    let alive = true;
    ensureSession()
      .then(() => getMarketVisits({ limit: 5 }))
      .then((data) => {
        if (!alive) return;
        const open = (data?.visits ?? []).find((item) => item.status?.code === 'OPEN') ?? data?.visits?.[0] ?? null;
        const all = data?.products ?? [];
        setVisit(open);
        setProducts(all);
        const base = open?.visit_id ? withVisit(readMarketCart(), open.visit_id) : readMarketCart();
        const unpriced = all.filter((product) => !isPricedProduct(product)).map((product) => productTitle(product));
        if (!base.memoTouched && !String(base.memo || '').trim() && unpriced.length) {
          const next = { ...base, memo: unpriced.join('\n'), memoTouched: true };
          saveMarketCart(next);
          setCart(next);
        } else if (open?.visit_id) {
          setCart(base);
        }
        setFailed(false);
      })
      .catch(() => {
        if (!alive) return;
        setFailed(true);
      });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (mode !== 'history') return undefined;
    let alive = true;
    ensureSession()
      .then(() => getMyMarketRequests())
      .then((data) => {
        if (!alive) return;
        setRequests(data?.requests ?? []);
        setFailed(false);
      })
      .catch((err) => {
        if (!alive) return;
        setFailed(true);
        setError(err?.sentences?.[0] || '신청 내역을 불러오지 못했어요.');
      });
    return () => { alive = false; };
  }, [mode]);

  useEffect(() => {
    if (mode !== 'memo') return;
    setMemoDraft(readMarketCart().memo || '');
  }, [mode]);

  const setQty = (productId, quantity) => {
    updateCart({ qtys: { ...cart.qtys, [productId]: quantity } });
  };

  const lines = cartLines(products, cart);
  const totals = cartTotals(lines);
  const memo = (cart.memo || '').trim();

  const goConfirm = () => {
    if (!lines.length) {
      goToScreen('D-02');
      return;
    }
    goToScreen('D-04');
  };

  const submit = async () => {
    if (isSubmittingRef.current || !visit || !lines.length) return;
    isSubmittingRef.current = true;
    setBusy(true);
    setError('');
    try {
      await ensureSession();
      await submitMarketRequest({
        visitId: visit.visit_id,
        items: lines.map((line) => ({ productId: line.product.product_id, quantity: line.quantity })),
        requestKey: cart.requestKey,
      });
      const receipt = {
        count: totals.count,
        amount: totals.amount,
        visitDate: visit.visit_date,
      };
      updateCart({ qtys: {}, memo: '', requestKey: '', receipt });
      goToScreen('D-05');
    } catch (err) {
      isSubmittingRef.current = false;
      setBusy(false);
      setError(err?.sentences?.[0] || '신청이 저장되지 않았어요. 본인 확인 뒤 다시 해 주세요.');
    }
  };

  const saveMemo = () => {
    updateCart({ memo: memoDraft.trim(), memoTouched: true });
    goToScreen('D-01');
  };

  const overlay = mode !== 'catalog';
  const catalogProducts = products.filter(isPricedProduct);
  const pageCount = Math.max(1, Math.ceil(catalogProducts.length / 6));
  const safePage = Math.min(page, pageCount - 1);
  const visibleProducts = catalogProducts.slice(safePage * 6, safePage * 6 + 6);
  const receipt = cart.receipt;

  return (
    <NoticeShell
      screen={screen}
      brand="공동구매"
      fontSizeMode={fontSizeMode}
      onToggleFontSize={onToggleFontSize}
      label={label}
      extraOverlay={extraOverlay}
    >
      <div className={`market-page${overlay ? ' is-overlay' : ''}`}>
          <div className="market-head">
            <AccessibleText className="market-title">상품 카탈로그</AccessibleText>
            <div className="market-head-actions">
              {member ? null : <span className="notice-lock">본인 확인</span>}
              <HelpPress className="notice-ghost market-head-link" label="내 신청내역" onActivate={() => goIfMember('D-06')} />
            </div>
          </div>
          {failed && mode === 'catalog' ? (
            <AccessibleText className="notice-empty">상품을 불러오지 못했어요. 잠시 뒤 다시 눌러 주세요.</AccessibleText>
          ) : null}
          <div className="market-board">
            <button
              type="button"
              className="market-nav"
              aria-label="이전 상품"
              disabled={safePage === 0}
              onClick={() => setPage((current) => Math.max(0, current - 1))}
            >
              <IconChevron direction="left" />
            </button>
            <div className="market-grid">
              {visibleProducts.map((product) => {
                const qty = Number(cart.qtys?.[product.product_id] || 0);
                return (
                  <article className="market-card" data-geometry-lock key={product.product_id}>
                    <div className="market-photo">
                      <ProductGlyph imageKey={product.image_key} />
                    </div>
                    <AccessibleText className="market-name">{productTitle(product)}</AccessibleText>
                    <AccessibleText className="market-price">
                      {member ? formatWon(product.expected_unit_price) : `예상 약 ${formatWon(product.expected_unit_price)}`}
                    </AccessibleText>
                    {member ? <QtyStepper value={qty} onChange={(next) => setQty(product.product_id, next)} /> : null}
                  </article>
                );
              })}
            </div>
            <button
              type="button"
              className="market-nav"
              aria-label="다음 상품"
              disabled={safePage >= pageCount - 1}
              onClick={() => setPage((current) => current + 1)}
            >
              <IconChevron direction="right" />
            </button>
          </div>
          {member ? (
          <div className="market-summary">
            <HelpPress
              className="market-summary-link"
              label={`별도 물품 메모 ${memo ? 1 : 0}건`}
              onActivate={() => goToScreen('D-03')}
            />
            <span className="market-summary-rule" aria-hidden="true" />
            <HelpPress
              className="market-summary-link"
              label={`장바구니 ${totals.count}개`}
              onActivate={() => goToScreen('D-02')}
            />
            <span className="market-summary-rule" aria-hidden="true" />
            <HelpPress className="notice-primary" label="신청 확인" onActivate={goConfirm} />
          </div>
          ) : (
            <p className="market-guest-note">
              <AccessibleText as="span">주문하려면 [내 신청내역]을 눌러 본인 확인을 해 주세요</AccessibleText>
            </p>
          )}

          {mode === 'cart' ? (
            <div className="market-overlay">
              <div className="market-modal" data-geometry-lock>
                <AccessibleText className="help-modal-title">장바구니</AccessibleText>
                {lines.length === 0 ? (
                  <AccessibleText className="help-modal-note">담은 상품이 없어요</AccessibleText>
                ) : (
                  <ul className="market-lines">
                    {lines.map((line) => (
                      <li className="market-line" key={line.product.product_id}>
                        <div className="market-line-copy">
                          <AccessibleText className="market-name">{productTitle(line.product)}</AccessibleText>
                          <AccessibleText className="market-price">단가 {formatWon(line.unit)}</AccessibleText>
                        </div>
                        <QtyStepper value={line.quantity} onChange={(next) => setQty(line.product.product_id, next)} />
                        <AccessibleText className="market-line-amount">{formatWon(line.amount)}</AccessibleText>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="market-total">
                  <AccessibleText as="span">총 예상금액</AccessibleText>
                  <AccessibleText as="span">{formatWon(totals.amount)}</AccessibleText>
                </div>
                {memo ? <AccessibleText className="help-hint">별도 물품 메모 · {memo}</AccessibleText> : null}
                <div className="help-modal-actions">
                  <HelpPress className="notice-ghost" label="계속 담기" onActivate={() => goToScreen('D-01')} />
                  <HelpPress className="notice-primary" label="신청 확인" onActivate={goConfirm} />
                </div>
              </div>
            </div>
          ) : null}

          {mode === 'memo' ? (
            <div className="market-overlay">
              <div className="market-modal" data-geometry-lock>
                <AccessibleText className="help-modal-title">카탈로그에 없는 물품</AccessibleText>
                <AccessibleText className="help-modal-note">찾는 물품을 메모로 남겨주세요</AccessibleText>
                <label className="market-memo-label">
                  <span className="idle-sr-only">물품 메모</span>
                  <textarea
                    className="market-memo"
                    rows={4}
                    value={memoDraft}
                    placeholder="사이즈 고무장갑 2개 부탁드립니다."
                    onChange={(event) => setMemoDraft(event.target.value)}
                  />
                </label>
                <AccessibleText className="help-hint">이 메모는 주문목록과 따로 저장됩니다. 가격과 총 예상금액에는 포함되지 않습니다</AccessibleText>
                <div className="help-modal-actions">
                  <HelpPress className="notice-ghost" label="취소" onActivate={() => goToScreen('D-01')} />
                  <HelpPress className="notice-primary" label="메모 저장" onActivate={saveMemo} />
                </div>
              </div>
            </div>
          ) : null}

          {mode === 'confirm' ? (
            <div className="market-overlay">
              <div className="market-modal" data-geometry-lock>
                <AccessibleText className="help-modal-title">공동구매 신청 확인</AccessibleText>
                <AccessibleText className="help-modal-note">상품과 수량을 마지막으로 확인해주세요</AccessibleText>
                <div className="market-table">
                  <div className="market-table-head">
                    <AccessibleText as="span">상품</AccessibleText>
                    <AccessibleText as="span">수량</AccessibleText>
                    <AccessibleText as="span">금액</AccessibleText>
                  </div>
                  {lines.map((line) => (
                    <div className="market-table-row" key={line.product.product_id}>
                      <AccessibleText as="span">{productTitle(line.product)}</AccessibleText>
                      <AccessibleText as="span">{String(line.quantity)}</AccessibleText>
                      <AccessibleText as="span">{formatWon(line.amount)}</AccessibleText>
                    </div>
                  ))}
                  <div className="market-total">
                    <AccessibleText as="span">총 예상금액</AccessibleText>
                    <AccessibleText as="span">{formatWon(totals.amount)}</AccessibleText>
                  </div>
                </div>
                {memo ? (
                  <div className="market-memo-note">
                    <AccessibleText>별도 물품 메모 1건</AccessibleText>
                    <AccessibleText>{memo}</AccessibleText>
                    <AccessibleText className="help-card-meta">※ 가격 합계에 제외</AccessibleText>
                  </div>
                ) : null}
                {totals.excluded ? (
                  <AccessibleText className="help-card-meta">가격 미정 {totals.excluded}건은 합계에서 뺐어요</AccessibleText>
                ) : null}
                <AccessibleText className="help-hint">결제는 물품을 받을 때 마트에서 합니다</AccessibleText>
                {error ? <AccessibleText className="help-error">{error}</AccessibleText> : null}
                <div className="help-modal-actions">
                  <HelpPress className="notice-ghost" label="다시 고치기" onActivate={() => goToScreen('D-02')} />
                  <HelpPress className="notice-primary" label="신청하기" disabled={busy || !lines.length} onActivate={submit} />
                </div>
              </div>
            </div>
          ) : null}

          {mode === 'done' ? (
            <div className="market-overlay">
              <div className="market-modal market-modal--center" data-geometry-lock>
                <IconCheck />
                <AccessibleText className="help-modal-title">공동구매 신청이 저장됐습니다</AccessibleText>
                <AccessibleText className="help-modal-note">
                  {`상품 ${receipt?.count ?? 0}개 · 총 예상금액 ${formatWon(receipt?.amount)}`}
                </AccessibleText>
                {receipt?.visitDate ? (
                  <span className="notice-badge">{toKoreanDate(receipt.visitDate)} 마감</span>
                ) : null}
                <div className="help-modal-actions">
                  <HelpPress className="notice-ghost" label="내역 확인" onActivate={() => goToScreen('D-06')} />
                  <HelpPress className="notice-primary" label="이용 종료" onActivate={() => goToScreen('F-03')} />
                </div>
              </div>
            </div>
          ) : null}

          {mode === 'history' ? (
            <div className="market-overlay">
              <div className="market-modal market-modal--history" data-geometry-lock>
                <div className="market-history-head">
                  <AccessibleText className="help-modal-title">내 공동구매 신청내역</AccessibleText>
                  <button type="button" className="market-edit" disabled>수정</button>
                </div>
                <div className="market-history">
                  {requests.map((item) => (
                    <article className="market-history-card" data-geometry-lock key={item.market_request_id}>
                      <AccessibleText className="market-history-title">{dateWithWeekday(item.visit_date)} 공동구매</AccessibleText>
                      <AccessibleText className="market-history-meta">상품 {(item.items ?? []).length}개</AccessibleText>
                      <AccessibleText className="market-history-total">총 예상금액 {formatWon(item.expected_total?.amount)}</AccessibleText>
                      {item.status?.label ? <span className="notice-badge">{item.status.label}</span> : null}
                    </article>
                  ))}
                  {!failed && requests.length === 0 ? (
                    <AccessibleText className="notice-empty">아직 신청한 공동구매가 없어요</AccessibleText>
                  ) : null}
                  {failed ? <AccessibleText className="notice-empty">{error || '신청 내역을 불러오지 못했어요.'}</AccessibleText> : null}
                </div>
                <AccessibleText className="help-hint">별도 물품 메모는 상품목록과 분리하여 표시합니다</AccessibleText>
                <div className="help-modal-actions">
                  <HelpPress className="notice-ghost" label="닫기" onActivate={() => goToScreen('D-01')} />
                </div>
              </div>
            </div>
          ) : null}
        </div>
    </NoticeShell>
  );
}
