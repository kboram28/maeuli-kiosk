import { newRequestKey } from './api/kiosk';
import { MARKET_CART_KEY } from './kioskSession';

export const EMPTY_CART = {
  visitId: '',
  requestKey: '',
  qtys: {},
  memo: '',
  memoTouched: false,
};

export function readMarketCart() {
  try {
    return { ...EMPTY_CART, ...JSON.parse(window.sessionStorage.getItem(MARKET_CART_KEY) || '{}') };
  } catch {
    return { ...EMPTY_CART };
  }
}

export function saveMarketCart(cart) {
  window.sessionStorage.setItem(MARKET_CART_KEY, JSON.stringify(cart));
}

export function withVisit(cart, visitId) {
  if (cart.visitId === visitId && cart.requestKey) return cart;
  const next = {
    ...EMPTY_CART,
    visitId,
    requestKey: cart.visitId === visitId && cart.requestKey ? cart.requestKey : newRequestKey(),
    qtys: cart.visitId === visitId ? cart.qtys : {},
    memo: cart.visitId === visitId ? cart.memo : '',
    memoTouched: cart.visitId === visitId ? Boolean(cart.memoTouched) : false,
  };
  saveMarketCart(next);
  return next;
}

export function specLabel(product) {
  if (!product) return '';
  const bits = [];
  if (product.spec_capacity) bits.push(`${product.spec_capacity}${product.spec_package || ''}`);
  else if (product.spec_count > 1 && product.spec_package) bits.push(`${product.spec_count}${product.spec_package}`);
  else if (product.spec_package) bits.push(product.spec_package);
  if (product.spec_note) bits.push(product.spec_note);
  return bits.filter(Boolean).join(' ');
}

export function productTitle(product) {
  const spec = specLabel(product);
  return spec ? `${product.product_name} ${spec}` : product.product_name;
}

export function formatWon(amount) {
  if (amount == null || Number.isNaN(amount)) return '가격 미정';
  return `${Number(amount).toLocaleString('ko-KR')}원`;
}

export function isPricedProduct(product) {
  return Boolean(product) && product.expected_unit_price != null && !product.is_virtual;
}

export function cartLines(products, cart) {
  return products
    .filter(isPricedProduct)
    .map((product) => {
      const quantity = Number(cart.qtys?.[product.product_id] || 0);
      if (quantity <= 0) return null;
      const unit = product.expected_unit_price;
      return {
        product,
        quantity,
        unit,
        amount: unit == null ? null : unit * quantity,
      };
    })
    .filter(Boolean);
}

export function cartTotals(lines) {
  let amount = 0;
  let excluded = 0;
  for (const line of lines) {
    if (line.amount == null) excluded += 1;
    else amount += line.amount;
  }
  return { amount, excluded, count: lines.length };
}
