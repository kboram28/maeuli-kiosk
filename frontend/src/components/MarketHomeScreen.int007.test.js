// @vitest-environment jsdom
// INT-007 — 옛 주문이 있으면 저장 확인이 접수 완료(D-05)로 넘어가지 않는지 본다.
import { createElement } from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MARKET_CART_KEY, MEMBER_NAME_KEY } from '../kioskSession';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const goToScreen = vi.hoisted(() => vi.fn());
const submitMarketRequest = vi.hoisted(() => vi.fn());
const getMyMarketRequests = vi.hoisted(() => vi.fn());

vi.mock('../api/kiosk', () => ({
  addMarketCartItem: vi.fn(),
  deleteMarketCartItem: vi.fn(),
  clearMarketCart: vi.fn(),
  getMarketCart: vi.fn(async () => ({
    cart_id: 'cart-1',
    items: [{ product_id: 'p1', quantity: 1, cart_item_id: 'ci-1', product_name: '계란' }],
  })),
  getMarketProducts: vi.fn(async () => ({
    products: [{ product_id: 'p1', product_name: '계란', expected_unit_price: 1000, unit_name: '판' }],
  })),
  getMarketVisits: vi.fn(async () => ({
    visits: [{
      visit_id: 'v1',
      visit_date: '2026-11-20',
      order_deadline_at: '2026-12-01T09:00:00Z',
      status: { code: 'OPEN' },
      arrival_time_text: '오전',
    }],
  })),
  getMyMarketRequests,
  patchMarketCartItem: vi.fn(),
  submitMarketRequest,
  newRequestKey: () => 'rk',
}));

vi.mock('../ensureSession', () => ({ ensureSession: vi.fn(async () => {}) }));
vi.mock('../kiosk/speech/announce', () => ({
  useSpokenError: () => {},
  useSpokenLines: () => {},
  announce: () => {},
}));
vi.mock('../screenFlow', async () => {
  const actual = await vi.importActual('../screenFlow');
  return { ...actual, goToScreen };
});

import MarketHomeScreen from './MarketHomeScreen';

const oldOrder = {
  visits: [{
    visit_id: 'v1',
    items: [{ item_id: 'mreqi_old', product_id: 'p1', product_name: '계란', status: { code: 'REQUESTED', label: '요청 접수' } }],
  }],
};

function networkError() {
  const error = new Error('network');
  error.code = 'NETWORK';
  error.status = 0;
  return error;
}

function button(label) {
  return [...document.querySelectorAll('button')].find((node) => node.textContent.includes(label));
}

async function press(label) {
  const node = button(label);
  expect(node, label).toBeTruthy();
  await act(async () => {
    node.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    node.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', bubbles: true }));
    await new Promise((resolve) => { setTimeout(resolve, 350); });
  });
}

describe('INT-007 주문 저장 확인', () => {
  let host;
  let root;

  beforeEach(() => {
    goToScreen.mockClear();
    submitMarketRequest.mockReset();
    getMyMarketRequests.mockReset();
    getMyMarketRequests.mockResolvedValue(oldOrder);
    window.sessionStorage.clear();
    window.sessionStorage.setItem(MEMBER_NAME_KEY, '김영수');
    window.sessionStorage.setItem(MARKET_CART_KEY, JSON.stringify({
      visitId: 'v1', cartId: 'cart-1', qtys: { p1: 1 }, itemIds: { p1: 'ci-1' },
    }));
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => { root.unmount(); });
    host.remove();
  });

  async function openConfirm() {
    await act(async () => {
      root.render(createElement(MarketHomeScreen, { mode: 'confirm' }));
      await new Promise((resolve) => { setTimeout(resolve, 30); });
    });
  }

  it('다시 보내기도 실패하면 접수 완료로 가지 않고 저장 확인을 유지한다', async () => {
    submitMarketRequest.mockRejectedValue(networkError());
    await openConfirm();
    await press('네, 주문할래요');
    expect(document.body.textContent).toContain('저장됐는지 확인이 필요해요');
    expect(goToScreen).not.toHaveBeenCalledWith('D-05');

    await press('다시 확인하기');
    expect(goToScreen).not.toHaveBeenCalledWith('D-05');
    expect(document.body.textContent).toContain('저장됐는지 확인이 필요해요');
    expect(submitMarketRequest).toHaveBeenCalledTimes(2);
  });

  it('다시 보내기가 성공하면 접수 완료로 간다', async () => {
    submitMarketRequest
      .mockRejectedValueOnce(networkError())
      .mockResolvedValueOnce({ market_request_id: 'new' });
    await openConfirm();
    await press('네, 주문할래요');
    expect(document.body.textContent).toContain('저장됐는지 확인이 필요해요');

    await press('다시 확인하기');
    expect(goToScreen).toHaveBeenCalledWith('D-05');
    expect(submitMarketRequest).toHaveBeenCalledTimes(2);
  });
});
