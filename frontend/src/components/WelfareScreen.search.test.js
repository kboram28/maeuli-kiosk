// @vitest-environment jsdom
// 복지 검색 결과(W-03) — 상세 갔다 오면 보던 쪽 (11/16 FE-F09) · 번호를 켜면 쪽을 넘겨도 이어진다
import { createElement } from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { saveWelfareSearch } from '../kiosk/welfare/welfareSearch';
import { clearVisibleList, currentScreenContext } from '../kiosk/ai/screenContext';
import { getScreenFromUrl } from '../screenFlow';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const PROGRAMS = ['p-1', 'p-2', 'p-3', 'p-4'].map((id, at) => ({
  program_id: id, title: `사업${at + 1}`, application_end_date: '2026-12-20',
}));

const api = vi.hoisted(() => vi.fn(async (path) => {
  if (String(path).startsWith('/api/welfare-programs')) return { items: PROGRAMS, next_cursor: null };
  return {};
}));

vi.mock('../api/client', () => ({ api, setSessionToken: vi.fn() }));
vi.mock('../ensureSession', () => ({ ensureSession: async () => {} }));
vi.mock('../kiosk/speech/announce', () => ({ useSpokenLines: () => {}, announce: () => {} }));
// 왜: 번호 동그라미는 아직 꺼져 있다. 켰을 때 2쪽이 4번부터인지 미리 확인한다
vi.mock('../kiosk/search/searchPage', async (importOriginal) => ({ ...(await importOriginal()), SEARCH_ROW_NUMBERS: true }));

import WelfareScreen from './WelfareScreen';

function button(label) {
  return [...document.querySelectorAll('button')].find((node) => node.textContent.includes(label));
}

async function press(label) {
  const node = button(label);
  expect(node, label).toBeTruthy();
  await act(async () => {
    node.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    node.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', bubbles: true }));
    node.click(); // 왜: W-03 줄은 HelpPress 가 아니라 onClick 버튼이다
    await new Promise((resolve) => { setTimeout(resolve, 350); });
  });
}

describe('복지 검색 결과 화면', () => {
  let host;
  let root;

  beforeEach(() => {
    api.mockClear();
    window.sessionStorage.clear();
    clearVisibleList('W-03');
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(10000);
    globalThis.ResizeObserver = class {
      constructor(callback) { this.callback = callback; }
      observe() {
        if (this.timer) return;
        this.timer = setTimeout(() => this.callback(), 0);
      }
      disconnect() { clearTimeout(this.timer); }
    };
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      height: 100, width: 800, top: 0, left: 0, bottom: 100, right: 800, x: 0, y: 0, toJSON() { return {}; },
    });
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => { root.unmount(); });
    host.remove();
    vi.restoreAllMocks();
  });

  async function show() {
    await act(async () => {
      root.render(createElement(WelfareScreen, { mode: 'search' }));
      await new Promise((resolve) => { setTimeout(resolve, 30); });
    });
  }

  const numbers = () => [...document.querySelectorAll('.photo-notice-rows .photo-notice-no')].map((node) => node.textContent);

  it('번호를 켜면 1쪽은 1·2·3, 2쪽은 4번부터 이어진다', async () => {
    saveWelfareSearch({ ids: ['p-1', 'p-2', 'p-3', 'p-4'], keywords: ['돌봄'] });
    await show();
    expect(numbers()).toEqual(['1', '2', '3']);
    await press('다음');
    expect(numbers()).toEqual(['4']);
  });

  it('2쪽에서 상세를 열고 돌아오면 다시 2쪽이다', async () => {
    saveWelfareSearch({ ids: ['p-1', 'p-2', 'p-3', 'p-4'], keywords: ['돌봄'] });
    await show();
    await press('다음');
    await press('사업4');
    expect(getScreenFromUrl()).toBe('W-02');
    act(() => { root.unmount(); });
    root = createRoot(host);
    await show(); // [뒤로] 로 W-03 이 다시 열린 것과 같다
    expect(document.body.textContent).toContain('2 / 2쪽');
    expect(numbers()).toEqual(['4']);
    expect(currentScreenContext('W-03').visibleIds).toEqual(['p-4']);
    expect(currentScreenContext('W-03').page).toBe(1);
  });
});
