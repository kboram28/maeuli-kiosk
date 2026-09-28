import { useEffect, useRef, useState } from 'react';
import AccessibleText from '../AccessibleText';
import {
  addMarketCartItem,
  deleteMarketCartItem,
  getMarketCart,
  getMarketProducts,
  getMarketVisits,
  getMyMarketRequests,
  patchMarketCartItem,
  submitMarketRequest,
} from '../api/kiosk';
import { ensureSession } from '../ensureSession';
import { goIfMember, isMember, needsIdentity, reopenIdentity } from '../guestAccess';
import { dateWithWeekday, toKoreanDate } from '../helpFormat';
import {
  applyServerCart,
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

function kstDate(iso) {
  if (!iso) return '';
  const when = new Date(iso);
  if (Number.isNaN(when.getTime())) return String(iso).slice(0, 10);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(when);
}

function isExtraHistoryItem(row) {
  return Boolean(row) && row.expected_unit_price == null && !row.product_id;
}

function historyItemName(row) {
  const name = row.product_name || row.requested_name || '이름 미상';
  return isExtraHistoryItem(row) ? `${name} (별도 물품)` : name;
}

function historyRows(groups, item) {
  const rows = [...(item.items ?? [])];
  const saved = readMarketCart();
  const name = String(saved.memoName || saved.memo || '').trim();
  if (!name || rows.some(isExtraHistoryItem)) return rows;
  const sameVisit = saved.visitId && item.visit_id ? saved.visitId === item.visit_id : groups.length === 1;
  if (!sameVisit) return rows;
  const match = String(saved.memo || '').match(/(\d+)\s*개/);
  rows.push({
    item_id: 'local-extra',
    requested_name: saved.memoName || name,
    quantity: match ? Math.min(20, Math.max(1, Number(match[1]))) : 1,
    expected_unit_price: null,
    status: { label: '요청 접수' },
  });
  return rows;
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
  const qtyChainRef = useRef({});
  const [error, setError] = useState('');
  const [memoNameDraft, setMemoNameDraft] = useState(() => readMarketCart().memoName || '');
  const [memoDraft, setMemoDraft] = useState(() => readMarketCart().memo || '');
  const [page, setPage] = useState(0);

  const screen = SCREENS[mode] || 'D-01';
  const label = mode === 'history' ? '내 공동구매 신청내역' : '상품 카탈로그';
  const member = isMember();

  useEffect(() => {
    if (!member && mode !== 'catalog') goIfMember(screen);
  }, [member, mode, screen]);

  const updateCart = (patch) => {
    const next = { ...readMarketCart(), ...patch };
    setCart(next);
    saveMarketCart(next);
    return next;
  };

  useEffect(() => {
    let alive = true;
    ensureSession()
      .then(() => getMarketVisits({ limit: 5 }))
      .then(async (data) => {
        if (!alive) return;
        const open = (data?.visits ?? []).find((item) => item.status?.code === 'OPEN') ?? data?.visits?.[0] ?? null;
        // 상품은 방문 일정에 없다. 항상 상품 목록 API에서 받는다.
        const catalog = await getMarketProducts({ limit: 50 });
        if (!alive) return;
        const all = catalog?.products ?? [];
        setVisit(open);
        setProducts(all);
        let base = open?.visit_id ? withVisit(readMarketCart(), open.visit_id) : readMarketCart();
        if (isMember() && open?.visit_id) {
          try {
            const remote = await getMarketCart(open.visit_id);
            if (!alive) return;
            base = applyServerCart(base, remote);
            saveMarketCart(base);
          } catch (err) {
            if (!alive) return;
            if (needsIdentity(err)) {
              reopenIdentity('D-01');
              return;
            }
          }
        }
        const unpriced = all.filter((product) => !isPricedProduct(product)).map((product) => productTitle(product));
        if (!base.memoTouched && !String(base.memoName || '').trim() && unpriced.length) {
          const next = { ...base, memoName: unpriced[0], memoTouched: true };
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
        // 실서버는 requests가 아니라 방문일별 visits 로 준다.
        const groups = data?.visits ?? data?.requests ?? [];
        setRequests(groups);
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
    const saved = readMarketCart();
    setMemoNameDraft(saved.memoName || '');
    setMemoDraft(saved.memo || '');
  }, [mode]);

  const syncQty = async (productId) => {
    const saved = readMarketCart();
    const visitId = saved.visitId || visit?.visit_id;
    const quantity = Number(saved.qtys?.[productId] || 0);
    const itemId = saved.itemIds?.[productId];
    if (!visitId) return;
    if (quantity <= 0) {
      if (itemId) await deleteMarketCartItem(itemId);
      const itemIds = { ...(readMarketCart().itemIds || {}) };
      delete itemIds[productId];
      updateCart({ itemIds });
      return;
    }
    if (itemId) {
      await patchMarketCartItem(itemId, quantity);
      return;
    }
    const added = await addMarketCartItem({ visitId, productId, quantity });
    const nextId = added?.cart_item_id || added?.item?.cart_item_id;
    updateCart({
      ...(added?.cart_id ? { cartId: added.cart_id } : {}),
      ...(nextId ? { itemIds: { ...(readMarketCart().itemIds || {}), [productId]: nextId } } : {}),
    });
  };

  const setQty = (productId, quantity) => {
    const nextQty = Math.max(0, quantity);
    updateCart({ qtys: { ...readMarketCart().qtys, [productId]: nextQty } });
    if (!isMember()) return;
    const prev = qtyChainRef.current[productId] || Promise.resolve();
    qtyChainRef.current[productId] = prev
      .then(() => syncQty(productId))
      .catch((err) => {
        if (needsIdentity(err)) {
          reopenIdentity('D-01');
          return;
        }
        setError(err?.sentences?.[0] || '장바구니에 담지 못했어요.');
      });
  };

  const lines = cartLines(products, cart);
  const totals = cartTotals(lines);
  const memoName = (cart.memoName || '').trim();
  const memo = (cart.memo || '').trim();
  const extraLabel = memoName || memo;
  const deadlineIso = kstDate(visit?.order_deadline_at);
  const visitDay = visit?.visit_date ? dateWithWeekday(visit.visit_date) : '';
  const catalogSub = visitDay
    ? `다음 장날 ${visitDay}${deadlineIso ? ` · ${toKoreanDate(deadlineIso)}까지 신청` : ''}`
    : '';
  const cartSub = visit?.visit_date
    ? `${toKoreanDate(visit.visit_date)} 장날${deadlineIso ? ` · ${toKoreanDate(deadlineIso)}까지 신청해요` : ''}`
    : '';
  const confirmSub = visitDay
    ? `${visitDay} 장날${deadlineIso ? ` · ${dateWithWeekday(deadlineIso)}까지` : ''}`
    : '';
  const asOf = toKoreanDate(String(products.find((product) => product.expected_price_as_of)?.expected_price_as_of || '').slice(0, 10));
  const priceNote = `가격은 조금 달라질 수 있어요${asOf ? ` · ${asOf} 기준` : ''}`;
  const today = kstDate(new Date().toISOString());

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
      await Promise.all(Object.values(qtyChainRef.current));
      let cartId = readMarketCart().cartId;
      if (!cartId) {
        const remote = await getMarketCart(visit.visit_id);
        const synced = applyServerCart(readMarketCart(), remote);
        updateCart(synced);
        cartId = synced.cartId;
      }
      if (!cartId) throw new Error('장바구니가 없어요.');
      await syncExtraItem();
      cartId = readMarketCart().cartId || cartId;
      await submitMarketRequest({ cartId });
      const saved = readMarketCart();
      const receipt = {
        count: totals.count,
        extra: Boolean(String(saved.memoName || saved.memo || '').trim()),
        amount: totals.amount,
        visitDate: visit.visit_date,
      };
      updateCart({ qtys: {}, itemIds: {}, cartId: '', memoName: '', memoItemId: '', memo: '', requestKey: '', receipt });
      goToScreen('D-05');
    } catch (err) {
      isSubmittingRef.current = false;
      setBusy(false);
      setError(err?.sentences?.[0] || '신청이 저장되지 않았어요. 본인 확인 뒤 다시 해 주세요.');
    }
  };

  const syncExtraItem = async () => {
    const saved = readMarketCart();
    const visitId = saved.visitId || visit?.visit_id;
    const name = String(saved.memoName || '').trim();
    const note = String(saved.memo || '').trim();
    if (!visitId || (!name && !note)) return;
    if (saved.memoItemId) await deleteMarketCartItem(saved.memoItemId);
    const match = note.match(/(\d+)\s*개/);
    const quantity = match ? Math.min(20, Math.max(1, Number(match[1]))) : 1;
    const added = await addMarketCartItem({
      visitId,
      quantity,
      requestedName: name || note,
      freeText: note && note !== name ? note : undefined,
    });
    updateCart({
      memoItemId: added?.cart_item_id || added?.item?.cart_item_id || '',
      ...(added?.cart_id ? { cartId: added.cart_id } : {}),
    });
  };

  const saveMemo = async () => {
    updateCart({ memoName: memoNameDraft.trim(), memo: memoDraft.trim(), memoTouched: true });
    if (isMember()) {
      try {
        await syncExtraItem();
      } catch (err) {
        if (needsIdentity(err)) {
          reopenIdentity('D-03');
          return;
        }
        setError(err?.sentences?.[0] || '별도 물품을 담지 못했어요.');
        return;
      }
    }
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
          {catalogSub ? <AccessibleText className="market-sub">{catalogSub}</AccessibleText> : null}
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
                    <AccessibleText className="market-price">{`예상 약 ${formatWon(product.expected_unit_price)}`}</AccessibleText>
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
              label={`별도 물품 메모 ${extraLabel ? 1 : 0}건`}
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
                {cartSub ? <AccessibleText className="help-modal-note">{cartSub}</AccessibleText> : null}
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
                <AccessibleText className="market-asof">{priceNote}</AccessibleText>
                {extraLabel ? (
                  <div className="market-chip-row">
                    <span className="market-chip">별도 물품 1건 · {extraLabel}</span>
                    <AccessibleText className="market-chip-note">가격은 나중에 정해주세요</AccessibleText>
                  </div>
                ) : null}
                {error && mode === 'cart' ? <AccessibleText className="help-error">{error}</AccessibleText> : null}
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
                <AccessibleText className="help-modal-title">목록에 없는 물건</AccessibleText>
                <AccessibleText className="help-modal-note">물건 이름과 메모를 적어 주세요</AccessibleText>
                <label className="market-field">
                  <AccessibleText as="span" className="market-field-label">물건 이름</AccessibleText>
                  <input
                    className="market-input"
                    value={memoNameDraft}
                    placeholder="고무장갑"
                    onChange={(event) => setMemoNameDraft(event.target.value)}
                  />
                </label>
                <label className="market-field">
                  <AccessibleText as="span" className="market-field-label">메모 (선택)</AccessibleText>
                  <textarea
                    className="market-memo"
                    rows={3}
                    value={memoDraft}
                    placeholder="작은 사이즈로 2개 부탁드려요"
                    onChange={(event) => setMemoDraft(event.target.value)}
                  />
                </label>
                <div className="help-hint">
                  <AccessibleText>가격은 나중에 정해주세요</AccessibleText>
                  <AccessibleText>총 예상금액에는 들어가지 않아요</AccessibleText>
                </div>
                <div className="help-modal-actions">
                  <HelpPress className="notice-ghost" label="취소" onActivate={() => goToScreen('D-01')} />
                  <HelpPress className="notice-primary" label="저장하기" onActivate={saveMemo} />
                </div>
              </div>
            </div>
          ) : null}

          {mode === 'confirm' ? (
            <div className="market-overlay">
              <div className="market-modal market-modal--confirm">
                <AccessibleText className="help-modal-title">이대로 주문할까요?</AccessibleText>
                {confirmSub ? <AccessibleText className="help-modal-note">{confirmSub}</AccessibleText> : null}
                <div className="market-table">
                  <div className="market-table-head">
                    <AccessibleText as="span">상품</AccessibleText>
                    <AccessibleText as="span">수량</AccessibleText>
                    <AccessibleText as="span">금액</AccessibleText>
                  </div>
                  <div className="market-table-scroll">
                    {lines.map((line) => (
                      <div className="market-table-row" key={line.product.product_id}>
                        <AccessibleText as="span">{productTitle(line.product)}</AccessibleText>
                        <AccessibleText as="span">{String(line.quantity)}</AccessibleText>
                        <AccessibleText as="span">{formatWon(line.amount)}</AccessibleText>
                      </div>
                    ))}
                  </div>
                  <div className="market-total">
                    <AccessibleText as="span">총 예상금액</AccessibleText>
                    <AccessibleText as="span">{formatWon(totals.amount)}</AccessibleText>
                  </div>
                </div>
                {extraLabel ? (
                  <div className="market-memo-note market-history-card">
                    <AccessibleText className="market-name">별도 물품 1건</AccessibleText>
                    <AccessibleText className="market-price">{[extraLabel, memo && memo !== extraLabel ? memo : ''].filter(Boolean).join(' · ')}</AccessibleText>
                    <AccessibleText className="help-card-meta">※ 가격은 나중에 정해져요 · 합계에서 빠져요</AccessibleText>
                  </div>
                ) : null}
                <AccessibleText className="help-hint">가격은 조금 달라질 수 있어요 · 결제는 받을 때 마트에서 해요</AccessibleText>
                {error ? <AccessibleText className="help-error">{error}</AccessibleText> : null}
                <div className="help-modal-actions">
                  <HelpPress className="notice-ghost" label="아니요" onActivate={() => goToScreen('D-02')} />
                  <HelpPress className="notice-primary" label="네, 주문할래요" disabled={busy || !lines.length} onActivate={submit} />
                </div>
              </div>
            </div>
          ) : null}

          {mode === 'done' ? (
            <div className="market-overlay">
              <div className="market-modal market-modal--center" data-geometry-lock>
                <IconCheck />
                <AccessibleText className="help-modal-title">주문이 접수되었어요</AccessibleText>
                <AccessibleText className="help-modal-note">
                  {`상품 ${receipt?.count ?? 0}개${receipt?.extra ? ' · 별도 물품 1건' : ''} · 총 예상금액 ${formatWon(receipt?.amount)}`}
                </AccessibleText>
                {receipt?.visitDate ? (
                  <span className="notice-badge notice-badge--done">{dateWithWeekday(receipt.visitDate)} 장날에 받아요</span>
                ) : null}
                <AccessibleText className="market-asof">가격은 조금 달라질 수 있어요.</AccessibleText>
                <div className="help-modal-actions">
                  <HelpPress className="notice-ghost" label="내 주문 보기" onActivate={() => goToScreen('D-06')} />
                  <HelpPress className="notice-primary" label="더 주문하기" onActivate={() => goToScreen('D-01')} />
                </div>
              </div>
            </div>
          ) : null}

          {mode === 'history' ? (
            <div className="market-overlay">
              <div className="market-modal market-modal--history" data-geometry-lock>
                <AccessibleText className="help-modal-title">내 공동구매 신청내역</AccessibleText>
                {deadlineIso ? (
                  <AccessibleText className="help-modal-note">{`${dateWithWeekday(deadlineIso)} 신청 마감 · 받는 날 마트에서 결제`}</AccessibleText>
                ) : null}
                <div className="market-history">
                  {requests.map((item) => {
                    const past = item.visit_date && item.visit_date < today;
                    return (
                      <article className="market-history-card" data-geometry-lock key={item.market_request_id || item.visit_id}>
                        {past ? <AccessibleText className="market-history-kicker">지난 장날</AccessibleText> : null}
                        <AccessibleText className="market-history-title">{dateWithWeekday(item.visit_date)} 장날</AccessibleText>
                        {historyRows(requests, item).map((row) => (
                          <div className="market-history-item" key={row.item_id || `${row.product_name}-${row.requested_name}-${row.quantity}`}>
                            <AccessibleText as="span">{historyItemName(row)}</AccessibleText>
                            <AccessibleText as="span">{row.quantity}개</AccessibleText>
                            <span className={`market-status${isExtraHistoryItem(row) ? ' market-status--extra' : ''}`}>{row.status?.label || '요청 접수'}</span>
                          </div>
                        ))}
                        <AccessibleText className="market-history-total">총 예상금액 {formatWon(item.expected_total?.amount)}</AccessibleText>
                      </article>
                    );
                  })}
                  {!failed && requests.length === 0 ? (
                    <AccessibleText className="notice-empty">아직 신청한 공동구매가 없어요</AccessibleText>
                  ) : null}
                  {failed ? <AccessibleText className="notice-empty">{error || '신청 내역을 불러오지 못했어요.'}</AccessibleText> : null}
                </div>
                <AccessibleText className="market-asof">별도 물품은 가격 합계에서 빠져요</AccessibleText>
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
