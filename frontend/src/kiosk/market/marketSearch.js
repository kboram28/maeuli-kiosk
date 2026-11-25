// 장터 상품 검색 결과 — AI searched_product_ids (11/25 AI·Front 합의, AI b706d0e)
// 왜: 「라면 있어?」에 AI 는 맞는 상품만 번호로 읽어 준다. D-01 이 분류 화면을 보여 주면
//     「두 번째 거 줘」가 소리와 화면에서 다른 상품을 가리킨다 → 찾은 상품만, 읽어 준 순서대로 보여 준다.
// 규칙(품앗이 후보 helpSearch.js 와 같음):
//   - 새 searched_product_ids 가 오면 덮어쓴다. 빈 배열은 「찾았는데 0건」으로 저장한다.
//   - 다음 턴 응답에 값이 없으면(null) 지우지 않는다. 「두 번째 거 줘」가 이 목록을 가리킨다.
//   - 예외: action 이 OPEN_MARKET_PRODUCT_LIST 인데 null 이면 지운다(조건 없는 전체 목록·팔 상품 없음·목록 못 받음 — AI 11/25 회신).
//   - [전체 보기]·분류 버튼·[뒤로]를 누르거나 공동구매(D-01~D-05) 밖으로 가면 지운다. 이용 종료 때는 resetKiosk 가 함께 지운다.
import { MARKET_SEARCH_KEY } from '../../kioskSession';

// 검색 목록을 유지하는 화면 — 고르기·장바구니·메모·확인·완료. 이 밖으로 가면 지운다(screenFlow.goToScreen)
export const MARKET_SEARCH_SCREENS = ['D-01', 'D-02', 'D-03', 'D-04', 'D-05'];
// 이미 D-01 이면 화면을 다시 열지 않고 이 신호로 목록만 다시 읽게 한다
export const MARKET_SEARCH_REFRESH = 'kiosk-market-search-refresh';

function uniqueIds(ids) {
  const out = [];
  const seen = new Set();
  for (const id of Array.isArray(ids) ? ids : []) {
    if (id == null || id === '') continue;
    const text = String(id);
    if (seen.has(text)) continue; // 왜: 같은 ID가 두 번 오면 첫 자리(번호)만 남긴다
    seen.add(text);
    out.push(text);
  }
  return out;
}

/** AI 가 읽어 준 순서 그대로 상품 ID를 저장한다. 배열이 아니면(null) 지난 값을 그대로 둔다. */
export function saveMarketSearch(ids) {
  if (!Array.isArray(ids)) return false;
  try {
    window.sessionStorage.setItem(MARKET_SEARCH_KEY, JSON.stringify({ ids: uniqueIds(ids), savedAt: Date.now() }));
    return true;
  } catch {
    return false; // 저장소를 못 쓰면 분류 화면이 그대로 보인다
  }
}

/** 저장한 검색 결과 { ids, savedAt }. 없거나 깨졌으면 null(= 분류 화면). */
export function readMarketSearch() {
  try {
    const raw = window.sessionStorage.getItem(MARKET_SEARCH_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && Array.isArray(parsed.ids) ? parsed : null;
  } catch {
    return null;
  }
}

/** 검색 결과를 지운다([전체 보기]·분류 버튼·[뒤로]·공동구매 밖으로 이동). */
export function clearMarketSearch() {
  try {
    window.sessionStorage.removeItem(MARKET_SEARCH_KEY);
  } catch {
    // 지우지 못해도 다음 저장이 덮어쓴다
  }
}

/**
 * 검색 ID 순서대로 상품을 고른다. 받아 온 목록(products)에 없는 ID 는 뺀다.
 * 왜: 그 사이 빠진 상품(가격 없음 등)은 담을 수 없다. AI 도 가격 없는 상품은 읽지 않기로 해서(11/25) 보통은 번호가 같다.
 */
export function productsByIds(ids, products) {
  const byId = new Map((products || []).map((product) => [String(product.product_id), product]));
  return uniqueIds(ids).map((id) => byId.get(id)).filter(Boolean);
}
