import { readMarketCart, saveMarketCart } from '../../marketCart';
import { getScreenFromUrl } from '../../screenFlow';
import { marketCatalogBack } from '../../kioskBack';
import { clearMarketSearch, readMarketSearch } from './marketSearch'; // 11/25 장터 검색 결과

// 상품 고르기에서 [뒤로]면 분류만 지운다. 분류 고르기면 거짓이라 호출한 쪽이 D-00으로 간다.
export function consumeMarketCatalogBack() {
  if (getScreenFromUrl() !== 'D-01') return false;
  // 왜(11/25 AI 합의): 검색 결과(「찾은 물건」)에서 [뒤로]는 분류 고르기로 간다. 분류가 없어 그냥 두면 D-00 으로 나가 버린다
  if (readMarketSearch()) {
    clearMarketSearch();
    window.dispatchEvent(new CustomEvent('kiosk-market-pick-back'));
    return true;
  }
  const cart = readMarketCart();
  if (marketCatalogBack(cart.pickCategory) !== null) return false;
  saveMarketCart({ ...cart, pickCategory: '' });
  window.dispatchEvent(new CustomEvent('kiosk-market-pick-back'));
  return true;
}
