import { useEffect, useState } from 'react';
import AccessibleText from '../AccessibleText';
import { getMarketVisits, getMyMarketRequests, submitMarketRequest } from '../api/kiosk';
import { ensureSession } from '../ensureSession';
import { dateWithWeekday, toKoreanDate } from '../helpFormat';
import {
  cartLines,
  cartTotals,
  formatWon,
  productTitle,
  readMarketCart,
  saveMarketCart,
  specLabel,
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

function ProductGlyph({ imageKey }) {
  if (imageKey === 'tofu') {
    return (
      <svg className="market-glyph" viewBox="0 0 88 72" aria-hidden="true">
        <rect x="18" y="16" width="52" height="40" rx="8" fill="none" stroke="currentColor" strokeWidth="4" />
        <path d="M18 32h52" fill="none" stroke="currentColor" strokeWidth="4" />
      </svg>
    );
  }
  if (imageKey === 'sprout') {
    return (
      <svg className="market-glyph" viewBox="0 0 88 72" aria-hidden="true">
        <path d="M44 58V28" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
        <path d="M44 34c-10-12-22-8-24 2 10 0 20 6 24 16" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
        <path d="M44 30c10-12 22-8 24 2-10 0-20 6-24 16" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
      </svg>
    );
  }
  if (imageKey === 'egg') {
    return (
      <svg className="market-glyph" viewBox="0 0 88 72" aria-hidden="true">
        <ellipse cx="44" cy="38" rx="16" ry="22" fill="none" stroke="currentColor" strokeWidth="4" />
      </svg>
    );
  }
  if (imageKey === 'tissue') {
    return (
      <svg className="market-glyph" viewBox="0 0 88 72" aria-hidden="true">
        <rect x="16" y="22" width="18" height="32" rx="9" fill="none" stroke="currentColor" strokeWidth="4" />
        <rect x="35" y="18" width="18" height="36" rx="9" fill="none" stroke="currentColor" strokeWidth="4" />
        <rect x="54" y="22" width="18" height="32" rx="9" fill="none" stroke="currentColor" strokeWidth="4" />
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
  const [error, setError] = useState('');
  const [memoDraft, setMemoDraft] = useState(() => readMarketCart().memo || '');

  const screen = SCREENS[mode] || 'D-01';
  const label = mode === 'history' ? '내 공동구매 신청내역' : '상품 카탈로그';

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
        setVisit(open);
        setProducts(data?.products ?? []);
        if (open?.visit_id) setCart(withVisit(readMarketCart(), open.visit_id));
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
    if (busy || !visit || !lines.length) return;
    setBusy(true);
    setError('');
    try {
      await ensureSession();
      await submitMarketRequest({
        visitId: visit.visit_id,
        items: lines.map((line) => ({ productId: line.product.product_id, quantity: line.quantity })),
        requestKey: cart.requestKey,
      });
      updateCart({ qtys: {}, memo: '', requestKey: '' });
      goToScreen('D-05');
    } catch (err) {
      setError(err?.sentences?.[0] || '신청이 저장되지 않았어요. 본인 확인 뒤 다시 해 주세요.');
    } finally {
      setBusy(false);
    }
  };

  const saveMemo = () => {
    updateCart({ memo: memoDraft.trim() });
    goToScreen('D-01');
  };

  const overlay = mode === 'cart' || mode === 'memo' || mode === 'confirm' || mode === 'done';

  return (
    <NoticeShell
      screen={screen}
      brand="공동구매"
      fontSizeMode={fontSizeMode}
      onToggleFontSize={onToggleFontSize}
      label={label}
      extraOverlay={extraOverlay}
    >
      {mode === 'history' ? (
        <>
          <div className="market-head">
            <AccessibleText className="help-section-title">내 공동구매 신청내역</AccessibleText>
            {visit?.status?.code === 'OPEN' ? <span className="notice-badge">주문 중</span> : null}
          </div>
          <div className="market-history">
            {requests.map((item) => (
              <article className="market-history-card" data-geometry-lock key={item.market_request_id}>
                <AccessibleText className="help-card-title">{dateWithWeekday(item.visit_date)} 공동구매</AccessibleText>
                <AccessibleText className="market-history-total">총 예상금액 {formatWon(item.expected_total?.amount)}</AccessibleText>
                <AccessibleText className="help-card-meta">
                  {(item.items ?? []).map((row) => `${row.product_name} ${row.quantity}`).join(' · ') || '담긴 상품 없음'}
                </AccessibleText>
                {item.expected_total?.excluded_item_count ? (
                  <AccessibleText className="help-card-meta">가격 미정 {item.expected_total.excluded_item_count}건은 합계에서 뺐어요</AccessibleText>
                ) : null}
                <HelpPress className="notice-ghost" label="수정" onActivate={() => goToScreen('D-01')} />
              </article>
            ))}
            {!failed && requests.length === 0 ? (
              <AccessibleText className="notice-empty">아직 신청한 공동구매가 없어요</AccessibleText>
            ) : null}
            {failed ? <AccessibleText className="notice-empty">{error || '신청 내역을 불러오지 못했어요.'}</AccessibleText> : null}
          </div>
          <div className="market-footer">
            <HelpPress className="notice-ghost" label="카탈로그" onActivate={() => goToScreen('D-01')} />
            <HelpPress className="notice-primary" label="주문 종료" onActivate={() => goToScreen('A-05')} />
          </div>
        </>
      ) : (
        <div className={`market-page${overlay ? ' is-overlay' : ''}`}>
          <div className="market-head">
            <AccessibleText className="help-section-title">상품 카탈로그</AccessibleText>
            <HelpPress className="notice-ghost market-head-link" label="내 신청내역" onActivate={() => goToScreen('D-06')} />
          </div>
          {visit ? (
            <AccessibleText className="market-visit">
              {visit.mart_name} · {toKoreanDate(visit.visit_date)} · {visit.arrival_time_text} · {visit.status?.label}
            </AccessibleText>
          ) : null}
          {failed ? (
            <AccessibleText className="notice-empty">상품을 불러오지 못했어요. 잠시 뒤 다시 눌러 주세요.</AccessibleText>
          ) : null}
          <div className="market-grid">
            {products.map((product) => {
              const qty = Number(cart.qtys?.[product.product_id] || 0);
              const priced = product.expected_unit_price != null;
              return (
                <article className="market-card" data-geometry-lock key={product.product_id}>
                  <ProductGlyph imageKey={product.image_key} />
                  <AccessibleText className="market-name">{product.product_name}</AccessibleText>
                  <AccessibleText className="market-spec">{specLabel(product)}</AccessibleText>
                  <AccessibleText className={`market-price${priced ? '' : ' is-pending'}`}>
                    {formatWon(product.expected_unit_price)}
                  </AccessibleText>
                  {product.expected_price_as_of ? (
                    <AccessibleText className="market-asof">{toKoreanDate(product.expected_price_as_of)} 기준</AccessibleText>
                  ) : null}
                  <QtyStepper value={qty} onChange={(next) => setQty(product.product_id, next)} />
                </article>
              );
            })}
            <button type="button" className="market-card market-card--extra" data-geometry-lock onClick={() => goToScreen('D-03')}>
              <AccessibleText as="span" className="market-name">카탈로그에 없는 물품</AccessibleText>
              <AccessibleText as="span" className="market-spec">{memo || '메모로 남겨 주세요'}</AccessibleText>
            </button>
          </div>
          <div className="market-footer">
            <HelpPress className="notice-ghost" label={`장바구니 ${totals.count}개`} onActivate={() => goToScreen('D-02')} />
            <HelpPress className="notice-primary" label="신청 확인" onActivate={goConfirm} />
          </div>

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
                          <AccessibleText className="market-price">{formatWon(line.amount)}</AccessibleText>
                        </div>
                        <QtyStepper value={line.quantity} onChange={(next) => setQty(line.product.product_id, next)} />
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
                  <HelpPress className="notice-ghost" label="수량 담기" onActivate={() => goToScreen('D-01')} />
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
                  <HelpPress className="notice-ghost" label="다시 고르기" onActivate={() => goToScreen('D-01')} />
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
                <div className="help-modal-actions">
                  <HelpPress className="notice-ghost" label="내역 확인" onActivate={() => goToScreen('D-06')} />
                  <HelpPress className="notice-primary" label="이어서 주문" onActivate={() => goToScreen('D-01')} />
                </div>
              </div>
            </div>
          ) : null}
        </div>
      )}
    </NoticeShell>
  );
}
