import { readMarketCart, saveMarketCart } from '../../marketCart';
import { getScreenFromUrl } from '../../screenFlow';
import { marketCatalogBack } from '../../kioskBack';

// 상품 고르기에서 [뒤로]면 분류만 지운다. 분류 고르기면 거짓이라 호출한 쪽이 D-00으로 간다.
export function consumeMarketCatalogBack() {
  if (getScreenFromUrl() !== 'D-01') return false;
  const cart = readMarketCart();
  if (marketCatalogBack(cart.pickCategory) !== null) return false;
  saveMarketCart({ ...cart, pickCategory: '' });
  window.dispatchEvent(new CustomEvent('kiosk-market-pick-back'));
  return true;
}
