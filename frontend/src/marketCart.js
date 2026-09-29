import { newRequestKey } from './api/kiosk';
import { MARKET_CART_KEY } from './kioskSession';

export const EMPTY_CART = {
  visitId: '',
  cartId: '',
  requestKey: '',
  qtys: {},
  itemIds: {},
  memoName: '',
  memoItemId: '',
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
    cartId: cart.visitId === visitId ? (cart.cartId || '') : '',
    requestKey: cart.visitId === visitId && cart.requestKey ? cart.requestKey : newRequestKey(),
    qtys: cart.visitId === visitId ? cart.qtys : {},
    itemIds: cart.visitId === visitId ? (cart.itemIds || {}) : {},
    memoName: cart.visitId === visitId ? (cart.memoName || '') : '',
    memoItemId: cart.visitId === visitId ? (cart.memoItemId || '') : '',
    memo: cart.visitId === visitId ? cart.memo : '',
    memoTouched: cart.visitId === visitId ? Boolean(cart.memoTouched) : false,
  };
  saveMarketCart(next);
  return next;
}

/** 서버 장바구니의 상품 줄만 화면 수량으로 옮긴다. 메모 물건은 건드리지 않는다. */
export function applyServerCart(cart, data) {
  const qtys = {};
  const itemIds = {};
  let memoItemId = '';
  (data?.items || []).forEach((item) => {
    if (!item?.product_id) {
      if (item?.cart_item_id) memoItemId = item.cart_item_id;
      return;
    }
    qtys[item.product_id] = Number(item.quantity) || 0;
    if (item.cart_item_id) itemIds[item.product_id] = item.cart_item_id;
  });
  return {
    ...cart,
    cartId: data?.cart?.cart_id || data?.cart_id || cart.cartId || '',
    memoItemId: memoItemId || cart.memoItemId || '',
    qtys,
    itemIds,
  };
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

// 카탈로그 카드에만 쓰는 표시 이름. 장바구니·신청 확인은 productTitle 을 그대로 쓴다.
const CATALOG_TITLES = {
  계란: '계란 15구',
  두부: '두부 1모',
  우유: '우유 1L',
  봉지라면: '신라면',
  돼지고기: '돼지고기 600g',
  쌀: '쌀 10kg',
  생고등어: '고등어',
  포장김치: '김치 2kg',
  믹스커피: '믹스커피',
  조미김: '조미김',
  양파: '양파 1kg',
  감자: '감자 1kg',
  식용유: '식용유 1.8L',
  진간장: '진간장 1.7L',
  참치캔: '참치캔 150g',
  '두루마리 휴지': '두루마리 휴지',
  '액체 세탁세제': '세탁세제 3L',
  주방세제: '주방세제 1.2L',
  치약: '치약 120g',
  생수: '생수 2L',
};

export function catalogTitle(product) {
  const name = String(product?.product_name || '').trim();
  return CATALOG_TITLES[name] || productTitle(product);
}

export function formatWon(amount) {
  if (amount == null || Number.isNaN(amount)) return '가격 미정';
  return `${Number(amount).toLocaleString('ko-KR')}원`;
}

/** 단가가 있으면 카탈로그 카드. 단가가 없는 물건만 별도 물품 메모로 보낸다. */
export function isPricedProduct(product) {
  return Boolean(product) && product.expected_unit_price != null;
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
