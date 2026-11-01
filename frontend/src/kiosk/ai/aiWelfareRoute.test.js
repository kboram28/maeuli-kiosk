// 복지 상세(W-02)는 말로 고른 사업 ID(focus_record_id)가 있을 때만 연다.
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { WELFARE_ID_KEY } from '../../kioskSession';

vi.hoisted(() => {
  const store = new Map();
  const target = new EventTarget();
  const win = {
    location: { href: 'http://kiosk.test/?screen=A-05', search: '?screen=A-05', pathname: '/', hash: '' },
    sessionStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
      clear: () => store.clear(),
    },
    history: {
      pushState: (_s, _t, url) => { const u = new URL(url, 'http://kiosk.test'); Object.assign(win.location, { href: u.href, search: u.search }); },
      replaceState: (_s, _t, url) => { const u = new URL(url, 'http://kiosk.test'); Object.assign(win.location, { href: u.href, search: u.search }); },
    },
    dispatchEvent: (e) => target.dispatchEvent(e),
    addEventListener: (...a) => target.addEventListener(...a),
    removeEventListener: (...a) => target.removeEventListener(...a),
  };
  globalThis.window = win;
  if (typeof globalThis.PopStateEvent === 'undefined') globalThis.PopStateEvent = class extends Event {};
});

vi.mock('../speech/speak', () => ({ stopSpeaking: () => {}, speak: () => {} }));
vi.mock('../session/endSession', () => ({ endSession: async () => {} }));

let handleAiResponse;
let aiResponseNeedsLook;

beforeAll(async () => {
  ({ handleAiResponse, aiResponseNeedsLook } = await import('./handleAiResponse'));
});

const currentScreen = () => new URLSearchParams(window.location.search).get('screen');

beforeEach(() => {
  window.sessionStorage.clear();
  window.history.replaceState({}, '', '/?screen=A-05');
});

describe('복지 상세 음성 이동', () => {
  it('사업 ID가 오면 비회원도 그 상세로 연다', async () => {
    const moved = await handleAiResponse({
      action: 'SHOW_WELFARE_ANSWER',
      screen: 'W-02',
      focus_record_id: 'gov24_494000000156',
    }, { fromAi: true });
    expect(moved).toBe('W-02');
    expect(currentScreen()).toBe('W-02');
    expect(window.sessionStorage.getItem(WELFARE_ID_KEY)).toBe('gov24_494000000156');
  });

  it('사업 ID가 없으면 빈 상세 대신 복지 목록으로 간다', async () => {
    expect(await handleAiResponse({ action: 'SHOW_WELFARE_ANSWER', screen: 'W-02' }, { fromAi: true })).toBe('W-01');
    expect(currentScreen()).toBe('W-01');
  });

  it('이미 상세를 보는 중이면 화면은 두고 새 사업만 다시 읽는다', async () => {
    window.history.replaceState({}, '', '/?screen=W-02');
    window.sessionStorage.setItem(WELFARE_ID_KEY, 'old-id');
    let refreshes = 0;
    const onRefresh = () => { refreshes += 1; };
    window.addEventListener('kiosk-welfare-refresh', onRefresh);
    const moved = await handleAiResponse({
      action: 'SHOW_WELFARE_ANSWER',
      screen: 'W-02',
      focus_record_id: 'gov24_494000000156',
    }, { fromAi: true });
    window.removeEventListener('kiosk-welfare-refresh', onRefresh);
    expect(moved).toBe('W-02');
    expect(currentScreen()).toBe('W-02');
    expect(refreshes).toBe(1);
    expect(window.sessionStorage.getItem(WELFARE_ID_KEY)).toBe('gov24_494000000156');
  });

  it('SHOW_WELFARE_ANSWER 는 아는 action 이라 주황색이 아니다', () => {
    expect(aiResponseNeedsLook({ action: 'SHOW_WELFARE_ANSWER', screen: 'W-02' })).toBe(false);
  });
});
