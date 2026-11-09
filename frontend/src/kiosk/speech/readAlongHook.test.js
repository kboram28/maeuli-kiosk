// @vitest-environment jsdom
// useReadAlong — speak 가 줄마다 onLine 을 부르면 화면이 지금 줄·어디까지 읽었는지 받는다 (11/09)
import { createElement } from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// 소리 대신 줄 신호만 흉내 낸다. step() 을 부를 때마다 한 줄씩 「틀기 시작」
const fake = vi.hoisted(() => ({ lines: [], onLine: null, resolve: null, mode: 'play' }));
vi.mock('./speak', () => ({
  speak: (lines, { onLine, onToken }) => {
    onToken?.(1);
    fake.lines = lines;
    fake.onLine = onLine;
    // 소리 꺼짐: 줄 신호 없이 바로 끝
    if (fake.mode === 'quiet') return Promise.resolve(true);
    return new Promise((resolve) => { fake.resolve = resolve; });
  },
  stopSpeaking: vi.fn(),
  getPlayToken: () => 1,
  isSpeaking: () => false,
}));
vi.mock('../ai/captions', () => ({ addCaption: vi.fn() }));
vi.mock('../events', () => ({ LISTEN_REQUEST: 'x', emit: vi.fn(), setAiStatus: vi.fn() }));

const { useReadAlong } = await import('./announce');

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let root; let host; let seen;
function Probe() {
  seen = useReadAlong(true, ['제목', '시작', '하나', '둘']);
  return null;
}
async function mount() {
  host = document.createElement('div');
  root = createRoot(host);
  await act(async () => { root.render(createElement(Probe)); });
}

beforeEach(() => { fake.mode = 'play'; fake.onLine = null; fake.resolve = null; });
afterEach(() => { act(() => root.unmount()); });

describe('useReadAlong', () => {
  it('줄을 틀 때마다 line·reached 가 따라오고, 끝나면 line 만 -1', async () => {
    await mount();
    expect(seen).toEqual({ line: -1, reached: -1 });
    await act(async () => { fake.onLine(0); });
    expect(seen).toEqual({ line: 0, reached: 0 });
    await act(async () => { fake.onLine(2); });
    expect(seen).toEqual({ line: 2, reached: 2 });
    await act(async () => { fake.onLine(3); fake.resolve(true); });
    expect(seen).toEqual({ line: -1, reached: 3 });
  });

  it('소리 꺼짐이면 줄 신호가 없어 끝까지 -1', async () => {
    fake.mode = 'quiet';
    await mount();
    await act(async () => {});
    expect(seen).toEqual({ line: -1, reached: -1 });
  });
});
