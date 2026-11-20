// @vitest-environment jsdom
// 왜(11/19 PM 나가기 비우기): 서버 장바구니를 비우지 못하면 같은 창에 남고, 세 번째는 남긴 채로 나간다.
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const clearMarketCart = vi.hoisted(() => vi.fn(async () => ({})));
const goToScreen = vi.hoisted(() => vi.fn());
const loggerError = vi.hoisted(() => vi.fn());

vi.mock('../api/kiosk', () => ({
  clearMarketCart: (...args) => clearMarketCart(...args),
}));

vi.mock('../screenFlow', () => ({
  goToScreen: (...args) => goToScreen(...args),
  getScreenFromUrl: () => new URLSearchParams(window.location.search).get('screen'),
}));

vi.mock('../logging/logger', () => ({
  logger: { error: (...args) => loggerError(...args), info: () => {}, warn: () => {} },
}));

vi.mock('./MarketHomeScreen', () => ({
  default: ({ extraOverlay }) => extraOverlay,
}));

vi.mock('./HelpRecruitScreen', () => ({
  default: ({ extraOverlay }) => extraOverlay,
}));

vi.mock('../kiosk/speech/announce', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, announce: vi.fn(async () => true) };
});

import { MEMBER_NAME_KEY, MARKET_CART_KEY, LEAVE_FROM_KEY, LEAVE_TO_KEY } from '../kioskSession';
import { tryLeaveAnswer } from '../kiosk/menu/voiceNav';
import LeaveDraftScreen from './LeaveDraftScreen';

let root;
let host;

function putCart(cart) {
  window.sessionStorage.setItem(MARKET_CART_KEY, JSON.stringify(cart));
}

function cartQtys() {
  return JSON.parse(window.sessionStorage.getItem(MARKET_CART_KEY)).qtys;
}

function buttonNamed(label) {
  return [...host.querySelectorAll('button')].find((btn) => (btn.textContent || '').includes(label));
}

async function press(label) {
  const btn = buttonNamed(label);
  expect(btn, label).toBeTruthy();
  await act(async () => {
    btn.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    btn.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', bubbles: true }));
    await vi.advanceTimersByTimeAsync(300);
  });
}

async function renderScreen() {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root.render(createElement(LeaveDraftScreen, { fontSizeMode: 'normal', onToggleFontSize: () => {} }));
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  window.sessionStorage.clear();
  window.history.replaceState({}, '', '/?screen=F-02');
  window.sessionStorage.setItem(MEMBER_NAME_KEY, '김마을');
  window.sessionStorage.setItem(LEAVE_FROM_KEY, 'D-02');
  window.sessionStorage.setItem(LEAVE_TO_KEY, 'A-05');
  putCart({ visitId: 'VS-401', qtys: { egg: 2 } });
  clearMarketCart.mockReset();
  clearMarketCart.mockResolvedValue({});
  goToScreen.mockClear();
  loggerError.mockClear();
});

afterEach(() => {
  if (root) act(() => { root.unmount(); });
  host?.remove();
  root = null;
  host = null;
  vi.useRealTimers();
});

describe('F-02 서버 장바구니 비우기 실패', () => {
  it('L1 성공하면 기억한 화면으로 한 번 나간다', async () => {
    await renderScreen();
    await press('나가기');
    expect(goToScreen).toHaveBeenCalledTimes(1);
    expect(goToScreen).toHaveBeenCalledWith('A-05');
  });

  it('L2 한 번 실패하면 같은 창에 남고 다시 나가기로 바뀐다', async () => {
    clearMarketCart.mockRejectedValueOnce(Object.assign(new Error('fail'), { status: 500, code: 'INTERNAL_ERROR' }));
    await renderScreen();
    await press('나가기');
    expect(goToScreen).not.toHaveBeenCalled();
    expect(host.textContent).toContain('다시 눌러 주세요.');
    expect(host.textContent).toContain('장바구니를 비웠는지 확인하지 못했어요.');
    expect(buttonNamed('다시 나가기')).toBeTruthy();
    expect(buttonNamed('다시 나가기').disabled).toBe(false);
    // 11/20 PM v3.42: 실패에는 성공 문구(「비웠어요」「지워져요」)를 쓰지 않는다
    expect(host.textContent).not.toMatch(/비웠어요|지워져요/);
    expect(loggerError).toHaveBeenCalledTimes(1);
    expect(loggerError).toHaveBeenCalledWith('market_cart_clear_failed', expect.objectContaining({
      kept: false, attempt: 1, status: 500,
    }));
  });

  it('L3 두 번째도 실패하면 그래도 나가기가 된다', async () => {
    clearMarketCart.mockRejectedValue(Object.assign(new Error('fail'), { status: 500, code: 'INTERNAL_ERROR' }));
    await renderScreen();
    await press('나가기');
    await press('다시 나가기');
    expect(goToScreen).not.toHaveBeenCalled();
    expect(host.textContent).toContain('나가더라도 담은 물건이 남아 있을 수 있어요.');
    expect(buttonNamed('그래도 나가기')).toBeTruthy();
    expect(loggerError).toHaveBeenLastCalledWith('market_cart_clear_failed', expect.objectContaining({
      kept: false, attempt: 2,
    }));
  });

  it('L4 그래도 나가기는 서버를 다시 부르지 않고 남긴 채로 나간다', async () => {
    clearMarketCart.mockRejectedValue(Object.assign(new Error('fail'), { status: 500, code: 'INTERNAL_ERROR' }));
    await renderScreen();
    await press('나가기');
    await press('다시 나가기');
    const calls = clearMarketCart.mock.calls.length;
    await press('그래도 나가기');
    expect(clearMarketCart).toHaveBeenCalledTimes(calls);
    expect(loggerError).toHaveBeenLastCalledWith('market_cart_clear_failed', expect.objectContaining({
      kept: true, attempt: 2,
    }));
    expect(goToScreen).toHaveBeenCalledTimes(1);
    expect(goToScreen).toHaveBeenCalledWith('A-05');
  });

  it('L5 다시 나가기가 성공하면 바로 나간다', async () => {
    clearMarketCart
      .mockRejectedValueOnce(Object.assign(new Error('fail'), { status: 500, code: 'INTERNAL_ERROR' }))
      .mockResolvedValueOnce({});
    await renderScreen();
    await press('나가기');
    await press('다시 나가기');
    expect(goToScreen).toHaveBeenCalledTimes(1);
    expect(goToScreen).toHaveBeenCalledWith('A-05');
  });

  it('L6 실패 뒤 계속 작성은 담던 화면으로 가고 장바구니는 남는다', async () => {
    clearMarketCart.mockRejectedValueOnce(Object.assign(new Error('fail'), { status: 500, code: 'INTERNAL_ERROR' }));
    await renderScreen();
    await press('나가기');
    await press('계속 작성');
    expect(goToScreen).toHaveBeenCalledTimes(1);
    expect(goToScreen).toHaveBeenCalledWith('D-02');
    expect(cartQtys()).toEqual({ egg: 2 });
  });

  it('L7 실패 상태에서 나갈래 말은 오른쪽 버튼과 같다', async () => {
    clearMarketCart.mockRejectedValue(Object.assign(new Error('fail'), { status: 500, code: 'INTERNAL_ERROR' }));
    await renderScreen();
    await press('나가기');
    expect(buttonNamed('다시 나가기')).toBeTruthy();
    await act(async () => {
      tryLeaveAnswer('나갈래');
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(clearMarketCart).toHaveBeenCalledTimes(2);
    expect(host.textContent).toContain('나가더라도 담은 물건이 남아 있을 수 있어요.');
    expect(buttonNamed('그래도 나가기')).toBeTruthy();
  });

  it('L8 비우는 중 두 번 눌러도 서버는 한 번만 부른다', async () => {
    let release;
    clearMarketCart.mockImplementation(() => new Promise((resolve) => { release = resolve; }));
    await renderScreen();
    await press('나가기');
    await press('나가기');
    expect(clearMarketCart).toHaveBeenCalledTimes(1);
    await act(async () => { release({}); });
  });
});
