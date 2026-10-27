import { MARKET_EXTRA_ON } from './kiosk/market/marketConfig';
import { HELP_DRAFT_KEY, LEAVE_FROM_KEY, MARKET_CART_KEY } from './kioskSession';
import { readMarketCart, saveMarketCart } from './marketCart';

const HELP_SCREENS = ['E-02', 'E-03', 'E-04'];
// 10/27 스위치 — 꺼지면 6fc8a00 과 같음. D-03 은 목록에 남고, 이동은 resolveScreen 이 D-01 로 보냄.
const MARKET_SCREENS = ['D-01', 'D-02', 'D-03', 'D-04'];

export function hasUnsavedWork(screen) {
  if (HELP_SCREENS.includes(screen)) return true;
  if (!MARKET_SCREENS.includes(screen)) return false;
  try {
    const cart = JSON.parse(window.sessionStorage.getItem(MARKET_CART_KEY) || '{}');
    // 10/27 스위치 — 꺼지면 6fc8a00 과 같음. 메모만 있는 장바구니는 작성 중으로 보지 않는다.
    if (MARKET_EXTRA_ON && (cart.memo || '').trim()) return true;
    return Object.values(cart.qtys || {}).some((qty) => Number(qty) > 0);
  } catch {
    return false;
  }
}

export function rememberLeaveFrom(screen) {
  window.sessionStorage.setItem(LEAVE_FROM_KEY, screen);
}

export function readLeaveFrom() {
  return window.sessionStorage.getItem(LEAVE_FROM_KEY) || 'E-02';
}

export function discardUnsaved(screen) {
  if (screen.startsWith('E')) {
    window.sessionStorage.removeItem(HELP_DRAFT_KEY);
    return;
  }
  if (screen.startsWith('D')) {
    const cart = readMarketCart();
    saveMarketCart({ ...cart, qtys: {}, memo: '' });
  }
}
