import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  const store = new Map();
  const target = new EventTarget();
  const win = {
    location: { href: 'http://kiosk.test/?screen=A-05', search: '?screen=A-05', pathname: '/', hash: '' },
    sessionStorage: {
      getItem: (key) => (store.has(key) ? store.get(key) : null),
      setItem: (key, value) => store.set(key, String(value)),
      removeItem: (key) => store.delete(key),
      clear: () => store.clear(),
    },
    history: {
      pushState: (_s, _t, url) => {
        const next = new URL(url, 'http://kiosk.test');
        Object.assign(win.location, { href: next.href, search: next.search });
      },
      replaceState: (_s, _t, url) => {
        const next = new URL(url, 'http://kiosk.test');
        Object.assign(win.location, { href: next.href, search: next.search });
      },
    },
    dispatchEvent: (event) => target.dispatchEvent(event),
    addEventListener: (...args) => target.addEventListener(...args),
    removeEventListener: (...args) => target.removeEventListener(...args),
  };
  globalThis.window = win;
  if (typeof globalThis.PopStateEvent === 'undefined') globalThis.PopStateEvent = class extends Event {};
});

vi.mock('../speech/speak', () => ({ stopSpeaking: () => {}, speak: () => {} }));
vi.mock('../session/endSession', () => ({ endSession: async () => {} }));

import { MARKET_CART_SYNC } from '../events';
import { handleAiResponse } from './handleAiResponse';

// 11/25 Back 시험: 「계란이랑 생수」 → 계란만 담겨도 D-01 띠가 안 바뀌어 같은 말을 또 했다.
// D-01 에서 온 AI 답이면 장바구니 다시 읽기 신호(MARKET_CART_SYNC)를 보내는지 본다.
describe('D-01 말로 담은 뒤 장바구니 띠 다시 읽기', () => {
  let count = 0;
  const onSync = () => { count += 1; };

  beforeEach(() => {
    window.sessionStorage.clear();
    window.sessionStorage.setItem('kiosk-member-name', '김영수');
    window.location.search = '?screen=D-01';
    count = 0;
    window.removeEventListener(MARKET_CART_SYNC, onSync);
    window.addEventListener(MARKET_CART_SYNC, onSync);
  });

  it('회원 · D-01 · 되묻는 답(screen 없음)이면 신호를 보낸다', async () => {
    await handleAiResponse({
      action: 'market_order_missing_info',
      screen: null,
      response: '생수는 장터에 들어와있지 않아요.\n다른 상품을 말씀해 주세요.',
    }, { fromAi: true });
    expect(count).toBe(1);
  });

  it('비회원이면 보내지 않는다 (서버 장바구니가 없다)', async () => {
    window.sessionStorage.removeItem('kiosk-member-name');
    await handleAiResponse({ action: 'market_order_missing_info', screen: null }, { fromAi: true });
    expect(count).toBe(0);
  });

  it('D-01 이 아니면 보내지 않는다', async () => {
    window.location.search = '?screen=D-06';
    await handleAiResponse({ action: 'market_order_missing_info', screen: null }, { fromAi: true });
    expect(count).toBe(0);
  });

  it('AI 답이 아니면(fromAi 없음) 보내지 않는다', async () => {
    await handleAiResponse({ action: 'market_order_missing_info', screen: null });
    expect(count).toBe(0);
  });
});
