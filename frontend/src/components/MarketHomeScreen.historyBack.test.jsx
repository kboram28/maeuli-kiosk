// @vitest-environment jsdom
// 왜(11/18 FE-F27 캡처 25·26): 신청내역 [닫기]·[뒤로]는 연 공동구매 화면으로 가고, [닫기]는 한 번만 옮긴다.
import { createElement, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MEMBER_NAME_KEY, MARKET_CART_KEY } from '../kioskSession';
import { getScreenFromUrl, goToScreen } from '../screenFlow';
import useFlowNavigation from '../useFlowNavigation';
import MarketHubScreen from './MarketHubScreen';
import MarketHomeScreen from './MarketHomeScreen';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('../api/kiosk', () => ({
  addMarketCartItem: vi.fn(),
  deleteMarketCartItem: vi.fn(),
  clearMarketCart: vi.fn(async () => ({})),
  getMarketCart: vi.fn(async () => ({ cart_id: 'cart-1', items: [] })),
  getMarketProducts: vi.fn(async () => ({
    products: [{ product_id: 'p1', product_name: '대파', expected_unit_price: 1000, unit_name: '단', category: '채소' }],
  })),
  getMarketVisits: vi.fn(async () => ({
    visits: [{
      visit_id: 'v1',
      visit_date: '2026-12-01',
      order_deadline_at: '2026-12-31T00:00:00Z',
      status: { code: 'OPEN' },
    }],
  })),
  getMyMarketRequests: vi.fn(async () => ({ visits: [] })),
  patchMarketCartItem: vi.fn(),
  submitMarketRequest: vi.fn(),
  newRequestKey: () => 'rk',
}));

vi.mock('../ensureSession', () => ({ ensureSession: vi.fn(async () => {}) }));
vi.mock('../kiosk/speech/announce', () => ({
  useSpokenError: () => {},
  useSpokenLines: () => {},
  announce: () => {},
}));

let root;
let host;

function screenNow() {
  return new URLSearchParams(window.location.search).get('screen');
}

function HistoryHarness() {
  const [screen, setScreen] = useState(() => getScreenFromUrl());
  useEffect(() => {
    const sync = () => setScreen(getScreenFromUrl());
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);
  useFlowNavigation(screen);
  return createElement(MarketHomeScreen, { mode: 'history' });
}

async function render(node) {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root.render(node);
  });
}

function clearView() {
  if (root) act(() => { root.unmount(); });
  host?.remove();
  root = null;
  host = null;
}

function buttonNamed(label, scope = host) {
  return [...scope.querySelectorAll('button')].find((btn) => (btn.textContent || '').includes(label));
}

async function press(button) {
  let pops = 0;
  const count = () => { pops += 1; };
  window.addEventListener('popstate', count);
  button.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  button.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', bubbles: true }));
  await act(async () => {
    await new Promise((resolve) => { setTimeout(resolve, 350); });
  });
  window.removeEventListener('popstate', count);
  return pops;
}

beforeEach(() => {
  HTMLMediaElement.prototype.play = () => Promise.resolve();
  window.sessionStorage.setItem(MEMBER_NAME_KEY, '김마을');
  window.localStorage.removeItem(MARKET_CART_KEY);
  goToScreen('D-00', { reset: true });
});

afterEach(() => {
  clearView();
  window.sessionStorage.clear();
  window.localStorage.removeItem(MARKET_CART_KEY);
});

describe('신청내역 [닫기]·[뒤로]', () => {
  it('D-00에서 열면 닫기와 뒤로가 D-00이고 닫기는 한 번만 옮긴다', async () => {
    await render(createElement(MarketHubScreen));
    await press(buttonNamed('신청내역'));
    expect(screenNow()).toBe('D-06');
    clearView();

    await render(createElement(HistoryHarness));
    const closePops = await press(buttonNamed('닫기', host.querySelector('.market-record-card')));
    expect(closePops).toBe(1);
    expect(screenNow()).toBe('D-00');
    clearView();

    goToScreen('D-00', { reset: true });
    goToScreen('D-06');
    await render(createElement(MarketHomeScreen, { mode: 'history' }));
    await press(host.querySelector('button[aria-label="뒤로"]'));
    expect(screenNow()).toBe('D-00');
  });

  it('D-01 내 신청내역에서 닫으면 분류 고르기로 돌아간다', async () => {
    goToScreen('D-01', { reset: true });
    await render(createElement(MarketHomeScreen, { mode: 'catalog' }));
    await act(async () => {
      await vi.waitFor(() => {
        expect(host.textContent).toContain('분류를 먼저 고르면');
      });
    });
    await press(buttonNamed('내 신청내역'));
    expect(screenNow()).toBe('D-06');
    clearView();

    await render(createElement(HistoryHarness));
    const closePops = await press(buttonNamed('닫기', host.querySelector('.market-record-card')));
    expect(closePops).toBe(1);
    expect(screenNow()).toBe('D-01');
    clearView();

    await render(createElement(MarketHomeScreen, { mode: 'catalog' }));
    await act(async () => {
      await vi.waitFor(() => {
        expect(host.textContent).toContain('분류를 먼저 고르면');
      });
    });
  });

  it('D-05 내 주문 보기에서 닫으면 D-00으로 간다', async () => {
    goToScreen('D-05', { reset: true });
    await render(createElement(MarketHomeScreen, { mode: 'done' }));
    await press(buttonNamed('내 주문 보기'));
    expect(screenNow()).toBe('D-06');
    clearView();

    await render(createElement(HistoryHarness));
    const closePops = await press(buttonNamed('닫기', host.querySelector('.market-record-card')));
    expect(closePops).toBe(1);
    expect(screenNow()).toBe('D-00');
  });
});
