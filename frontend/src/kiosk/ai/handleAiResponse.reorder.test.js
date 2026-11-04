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

import { MARKET_CART_KEY } from '../../kioskSession';
import { readMarketCart, saveMarketCart } from '../../marketCart';
import { handleAiResponse } from './handleAiResponse';

describe('AI 지난번 재주문', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    window.sessionStorage.setItem('kiosk-member-name', '김영수');
    window.location.search = '?screen=A-05';
    saveMarketCart({
      ...readMarketCart(),
      reorderNote: { visitDate: '2026-10-01', missing: 2 },
    });
  });

  it('market_reorder 가 있으면 질문 줄을 저장한다', async () => {
    await handleAiResponse({
      action: 'OPEN_MARKET_CART',
      screen: 'D-02',
      market_reorder: { visit_date: '2026-10-31', added: ['계란'], missing: ['두부'] },
    }, { fromAi: true });
    expect(readMarketCart().reorderNote).toEqual({ visitDate: '2026-10-31', missing: 1 });
    expect(window.sessionStorage.getItem(MARKET_CART_KEY)).toContain('2026-10-31');
  });

  it('market_reorder 가 없으면 장바구니 질문을 건드리지 않는다', async () => {
    await handleAiResponse({ action: 'OPEN_MARKET_CART', screen: 'D-02' }, { fromAi: true });
    expect(readMarketCart().reorderNote).toEqual({ visitDate: '2026-10-01', missing: 2 });
  });
});
