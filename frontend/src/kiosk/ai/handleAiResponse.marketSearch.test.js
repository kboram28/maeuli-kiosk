// @vitest-environment jsdom
// AI searched_product_ids → D-01 에 찾은 상품만 (11/25). 공지 검색(C-08)으로 가지 않는다.
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../speech/speak', () => ({ stopSpeaking: () => {}, speak: () => {} }));
vi.mock('../session/endSession', () => ({ endSession: async () => {} }));

import { handleAiResponse } from './handleAiResponse';
import { MARKET_SEARCH_REFRESH, readMarketSearch, saveMarketSearch } from '../market/marketSearch';
import { readNoticeSearch } from '../notice/noticeSearch';
import { readMarketCart, saveMarketCart } from '../../marketCart';
import { getScreenFromUrl, goToScreen } from '../../screenFlow';

// 요청서 예시 — 「라면 있어?」
const FOUND = {
  response: "'라면'에 맞는 상품이에요.\n1. 신라면 5입 / 4,500원\n2. 진라면 5입 / 4,200원\n어떤 상품을 주문하시겠어요?",
  action: 'OPEN_MARKET_PRODUCT_LIST',
  screen: 'D-01',
  searched_ids: null,
  searched_help_ids: null,
  searched_product_ids: ['p_012', 'p_015'],
};

describe('장터 상품 검색 결과', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    goToScreen('A-05');
  });

  it('상품 ID를 순서대로 저장하고 D-01 로 간다(공지 검색은 건드리지 않는다)', async () => {
    await handleAiResponse(FOUND, { fromAi: true });
    expect(getScreenFromUrl()).toBe('D-01');
    expect(readMarketSearch().ids).toEqual(['p_012', 'p_015']);
    expect(readNoticeSearch()).toBeNull();
  });

  it('이미 D-01 이면 화면을 다시 열지 않고 다시 읽기 신호만 보낸다', async () => {
    goToScreen('D-01');
    const heard = vi.fn();
    window.addEventListener(MARKET_SEARCH_REFRESH, heard);
    await handleAiResponse(FOUND, { fromAi: true });
    window.removeEventListener(MARKET_SEARCH_REFRESH, heard);
    expect(heard).toHaveBeenCalledTimes(1);
    expect(getScreenFromUrl()).toBe('D-01');
  });

  it('검색 결과를 받으면 앞에서 고른 분류를 비운다', async () => {
    saveMarketCart({ ...readMarketCart(), pickCategory: 'veg' });
    await handleAiResponse(FOUND, { fromAi: true });
    expect(readMarketCart().pickCategory || '').toBe('');
  });

  it('빈 배열은 0건으로 저장한다', async () => {
    await handleAiResponse({ ...FOUND, searched_product_ids: [] }, { fromAi: true });
    expect(getScreenFromUrl()).toBe('D-01');
    expect(readMarketSearch().ids).toEqual([]);
  });

  it('다음 말(market_confirm·되묻기)은 null 이어도 목록을 지우지 않는다', async () => {
    goToScreen('D-01');
    saveMarketSearch(['p_012', 'p_015']);
    await handleAiResponse({ action: 'market_order_missing_info', screen: null, searched_product_ids: null }, { fromAi: true });
    expect(readMarketSearch().ids).toEqual(['p_012', 'p_015']);
  });

  it('OPEN_MARKET_PRODUCT_LIST 인데 null 이면(조건 없는 「장터 물건 보여줘」) 지우고 분류 고르기로', async () => {
    goToScreen('D-01');
    saveMarketSearch(['p_012']);
    await handleAiResponse({ ...FOUND, searched_product_ids: null }, { fromAi: true });
    expect(readMarketSearch()).toBeNull();
    expect(getScreenFromUrl()).toBe('D-01');
  });

  it('「언제 받아?」(MARKET_DELIVERY_DATE, screen null)는 화면도 목록도 그대로', async () => {
    goToScreen('D-01');
    saveMarketSearch(['p_012']);
    await handleAiResponse({ action: 'MARKET_DELIVERY_DATE', screen: null, searched_product_ids: null }, { fromAi: true });
    expect(getScreenFromUrl()).toBe('D-01');
    expect(readMarketSearch().ids).toEqual(['p_012']);
  });
});
