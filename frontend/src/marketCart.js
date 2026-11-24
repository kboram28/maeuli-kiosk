import { newRequestKey } from './api/kiosk';
import { MARKET_EXTRA_ON } from './kiosk/market/marketConfig';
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
  // 본인 확인을 다녀와도 고른 분류로 돌아오게 장바구니에 같이 둔다.
  pickCategory: '',
  // 주문이 저장된 뒤 다음 상품 화면은 서버 장바구니를 다시 덮어쓰지 않고 비운다.
  orderedFresh: false,
  // 노란 칸으로 연 장바구니에서만 재주문 질문 줄을 띄운다.
  reorderNote: null,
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
    // 같은 방문이면 고른 분류를 유지하고, 방문이 바뀌면 분류 고르기부터 연다.
    pickCategory: cart.visitId === visitId ? (cart.pickCategory || '') : '',
    // 주문 직후 장바구니를 비워도 접수 팝업(개수·금액·방문일)은 남긴다.
    receipt: cart.visitId === visitId ? (cart.receipt || null) : null,
    // 같은 방문이면 방금 주문했다는 표시를 유지한다. 방문이 바뀌면 새 주문이다.
    orderedFresh: cart.visitId === visitId ? Boolean(cart.orderedFresh) : false,
  };
  saveMarketCart(next);
  return next;
}

/** 주문이 저장된 뒤의 장바구니. 고른 물건·분류는 지우고, 완료 화면에 쓸 접수 내용만 남긴다. */
export function cartAfterOrder(cart, receipt) {
  return {
    ...EMPTY_CART,
    visitId: cart?.visitId || '',
    receipt: receipt ?? null,
    orderedFresh: true,
  };
}

/** 서버 장바구니를 화면 수량으로 옮긴다. 별도 물품 이름도 서버 줄을 따른다. */
export function applyServerCart(cart, data, extraOn = MARKET_EXTRA_ON) {
  const qtys = {};
  const itemIds = {};
  let memoItemId = '';
  let memoName = '';
  let memo = '';
  (data?.items || []).forEach((item) => {
    if (!item?.product_id) {
      // 10/27 스위치 — 꺼지면 6fc8a00 과 같음. 상품 번호 없는 줄은 메모로 옮기지 않는다.
      if (!extraOn) return;
      // 왜: 이 탭에 적어 둔 메모만 남기면, 서버에 없는 별도 물품이 장바구니에 있는 것처럼 보인다. 10/15
      if (item?.cart_item_id) memoItemId = item.cart_item_id;
      const label = String(item?.requested_name || '').trim();
      const qty = Number(item?.quantity) || 0;
      if (label) memoName = label;
      // 왜(11/24): 별도 물품 메모도 세는 말을 이름표에 맞춘다(이름표에 없는 물건은 「개」 그대로)
      memo = qty > 0 && !label.includes(qtyText(label, qty)) ? qtyText(label, qty) : '';
      return;
    }
    qtys[item.product_id] = Number(item.quantity) || 0;
    if (item.cart_item_id) itemIds[item.product_id] = item.cart_item_id;
  });
  return {
    ...cart,
    visitId: data?.cart?.visit_id || cart.visitId || '',
    cartId: data?.cart?.cart_id || data?.cart_id || cart.cartId || '',
    memoItemId: extraOn ? memoItemId : '',
    memoName: extraOn ? memoName : '',
    memo: extraOn ? memo : '',
    memoTouched: extraOn ? Boolean(memoName) : false,
    qtys,
    itemIds,
  };
}

/** 화면에 안 보이는 예전 별도 물품 줄. 켜짐이면 지우지 않으므로 빈 목록. */
export function hiddenCartItemIds(data, extraOn = MARKET_EXTRA_ON) {
  if (extraOn) return [];
  return (data?.items || [])
    .filter((item) => item && !item.product_id && item.cart_item_id)
    .map((item) => item.cart_item_id);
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

// 카탈로그 문구는 신청내역 상품+단위와 같다. 쌀 10kg, 돼지고기 600g, 양파 1kg.
const PRODUCT_LABELS = {
  // 왜(11/24 PM·FE 결정): 계란은 「판」으로 주문한다(AI도 「몇 판 주문하시겠어요?」). 주민 화면 수량도 「1판」 — countUnit 이 없으면 「개」
  계란: { title: '계란 15구', name: '계란', unit: '15구', countUnit: '판' }, // 왜(11/11): 가격(7,250)은 지움 — 주문은 서버 단가로 저장되니 화면도 서버 단가만 쓴다
  두부: { title: '두부 1모', name: '두부', unit: '1모' },
  우유: { title: '우유 1L 팩', name: '우유', unit: '1L 팩' },
  봉지라면: { title: '신라면', name: '신라면', unit: '' },
  돼지고기: { title: '돼지고기 600g', name: '돼지고기', unit: '600g' },
  쌀: { title: '쌀 10kg', name: '쌀', unit: '10kg' },
  생고등어: { title: '고등어', name: '고등어', unit: '' },
  포장김치: { title: '김치 2kg', name: '김치', unit: '2kg' },
  믹스커피: { title: '믹스커피', name: '믹스커피', unit: '' },
  조미김: { title: '조미김', name: '조미김', unit: '' },
  양파: { title: '양파 1kg', name: '양파', unit: '1kg' },
  감자: { title: '감자 1kg', name: '감자', unit: '1kg' },
  식용유: { title: '식용유 1.8L', name: '식용유', unit: '1.8L' },
  진간장: { title: '진간장 1.7L', name: '진간장', unit: '1.7L' },
  참치캔: { title: '참치캔 150g', name: '참치캔', unit: '150g' },
  '두루마리 휴지': { title: '두루마리 휴지', name: '두루마리 휴지', unit: '' },
  '액체 세탁세제': { title: '세탁세제 3L', name: '세탁세제', unit: '3L' },
  주방세제: { title: '주방세제 1.2L', name: '주방세제', unit: '1.2L' },
  치약: { title: '치약 120g', name: '치약', unit: '120g' },
  생수: { title: '생수 2L', name: '생수', unit: '2L' },
};

function sourceName(source) {
  const raw = typeof source === 'string' ? source : (source?.product_name || source?.requested_name || '');
  return String(raw).replace(/\s*\(별도 물품\)\s*$/, '').trim();
}

export function productLabel(source) {
  const name = sourceName(source);
  if (!name) return null;
  if (PRODUCT_LABELS[name]) return PRODUCT_LABELS[name];
  return Object.values(PRODUCT_LABELS).find((label) => label.title === name || label.name === name) || null;
}

/**
 * 수량을 세는 말. 이름표에 countUnit 이 있으면 그 말(계란 → 「판」), 없으면 「개」.
 * 왜(11/24): 주민 화면이 모든 물건을 「개」로 박아 써서, 「계란 몇 판」으로 묻는 AI 말과 화면(「1개」)이 어긋났다.
 * @param {string|object} source 상품 이름(「계란」·「계란 15구」) 또는 상품·주문 줄
 */
export function countUnitOf(source) {
  return productLabel(source)?.countUnit || '개';
}

/** 수량 + 세는 말 — 「1판」·「2개」 */
export function qtyText(source, quantity) {
  return `${Number(quantity) || 0}${countUnitOf(source)}`;
}

export function catalogTitle(product) {
  return productLabel(product)?.title || productTitle(product);
}

/**
 * 화면 단가 = 서버 예상 단가(expected_unit_price) 그대로.
 * 왜(11/11): 예전엔 계란만 화면에 7,250원을 고정해 서버 단가(8,500원)보다 먼저 썼다.
 *   그러면 고르기(D-01)·장바구니(D-02)는 7,250원, 실제 저장된 신청내역(D-06)은 8,500원으로 어긋난다.
 *   이름·규격 문구(「계란 15구」)는 카탈로그 이름표를 쓰되, 돈은 서버 값만 쓴다.
 */
export function catalogUnitPrice(product) {
  return product?.expected_unit_price;
}

export function historyProductName(source) {
  return productLabel(source)?.name || sourceName(source);
}

export function historyUnitLabel(source) {
  const label = productLabel(source);
  return label ? label.unit : '';
}

export function formatWon(amount) {
  if (amount == null || Number.isNaN(amount)) return '가격 미정';
  return `${Number(amount).toLocaleString('ko-KR')}원`;
}

/** 단가가 있으면 카탈로그 카드. 단가가 없는 물건만 별도 물품 메모로 보낸다. */
export function isPricedProduct(product) {
  return Boolean(product) && product.expected_unit_price != null;
}

// 카탈로그에 보여 줄 상품이 하나도 없으면 true. 가격 미정 상품만 있어도 카탈로그에는 안 나오므로 빈 것으로 본다.
export function isCatalogEmpty(products) {
  return !products.some(isPricedProduct);
}

export function cartLines(products, cart) {
  const seen = new Set();
  return products
    .filter(isPricedProduct)
    // 상품 목록에 같은 번호가 두 번 있어도 장바구니는 한 줄만 그린다.
    .filter((product) => {
      if (!product?.product_id || seen.has(product.product_id)) return false;
      seen.add(product.product_id);
      return true;
    })
    .map((product) => {
      const quantity = Number(cart.qtys?.[product.product_id] || 0);
      if (quantity <= 0) return null;
      const unit = catalogUnitPrice(product);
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
