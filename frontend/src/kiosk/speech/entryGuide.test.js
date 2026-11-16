// @vitest-environment jsdom
// 들어올 때 안내(useEntryGuide) — A-09 내 정보·E-10 내 품앗이 「버튼만 사용」 안내를 한 번만 읽는다 (11/15 PM 확정 C안)
import { createElement } from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// 소리 대신 읽으려던 줄과 줄 신호만 흉내 낸다. 부를 때마다 calls 에 쌓는다
const fake = vi.hoisted(() => ({ calls: [], mode: 'play' }));
vi.mock('./speak', () => ({
  speak: (lines, { onLine, onToken }) => {
    onToken?.(fake.calls.length + 1);
    const call = { lines, onLine, resolve: null };
    fake.calls.push(call);
    // 소리 꺼짐: 줄 신호 없이 바로 끝
    if (fake.mode === 'quiet') return Promise.resolve(true);
    return new Promise((resolve) => { call.resolve = resolve; });
  },
  stopSpeaking: vi.fn(),
  getPlayToken: () => 1,
  isSpeaking: () => false,
}));
vi.mock('../ai/captions', () => ({ addCaption: vi.fn() }));
vi.mock('../events', () => ({ LISTEN_REQUEST: 'x', emit: vi.fn(), setAiStatus: vi.fn() }));

const { useEntryGuide, useSpokenLines } = await import('./announce');

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const GUIDE = '이 화면에서는 버튼을 눌러 이용해 주세요.';
let root; let host;

// 내 정보처럼 칸(panel) 멘트에 안내를 붙이는 화면. popup 이 열리면 칸 멘트가 멈춘다
function Panels({ panel, popup = false, tick = 0 }) {
  const entry = useEntryGuide(GUIDE);
  useSpokenLines(panel === 'hub' && !popup, ['안녕하세요!', '내 정보예요.'], { entry });
  useSpokenLines(panel === 'history' && !popup, ['내 신청 내역'], { entry });
  useSpokenLines(popup, ['상세 내역'], {});
  return createElement('i', null, tick);
}
// 내 품앗이처럼 화면 멘트 없이 안내만 읽는 화면
function OnlyGuide({ popup = false, tick = 0 }) {
  const entry = useEntryGuide(GUIDE);
  useSpokenLines(!popup, [], { entry });
  useSpokenLines(popup, ['신청을 취소할까요?']);
  return createElement('i', null, tick);
}

async function render(type, props) {
  await act(async () => { root.render(createElement(type, props)); });
}
const last = () => fake.calls[fake.calls.length - 1];
// 그 멘트를 끝까지 읽은 것처럼: 줄마다 신호를 주고 true 로 끝낸다
async function finish(call) {
  await act(async () => {
    call.lines.forEach((_, index) => call.onLine?.(index));
    call.resolve?.(true);
  });
}

beforeEach(() => {
  fake.calls = [];
  fake.mode = 'play';
  host = document.createElement('div');
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); });

describe('들어올 때 안내 한 번 (A-09 · E-10)', () => {
  it('들어와 처음 읽는 칸 멘트 끝에 안내가 붙는다 (따로 읽어 겹치지 않는다)', async () => {
    await render(Panels, { panel: 'hub' });
    expect(fake.calls).toHaveLength(1);
    expect(last().lines).toEqual(['안녕하세요!', '내 정보예요.', GUIDE]);
  });

  it('안내를 읽은 뒤 팝업을 열고 닫아도 안내는 다시 붙지 않는다', async () => {
    await render(Panels, { panel: 'hub' });
    await finish(last());
    await render(Panels, { panel: 'hub', popup: true });
    expect(last().lines).toEqual(['상세 내역']);
    await render(Panels, { panel: 'hub', popup: false });
    // 왜: 칸 멘트는 지금처럼 다시 읽지만, 안내 줄은 빠진다
    expect(last().lines).toEqual(['안녕하세요!', '내 정보예요.']);
  });

  it('칸을 옮겨도 안내는 다시 붙지 않는다', async () => {
    await render(Panels, { panel: 'hub' });
    await finish(last());
    await render(Panels, { panel: 'history' });
    expect(last().lines).toEqual(['내 신청 내역']);
  });

  it('안내 줄을 틀기 시작했으면 끝나기 전에 끊겨도 읽은 것으로 본다', async () => {
    await render(Panels, { panel: 'hub' });
    await act(async () => { last().onLine(2); }); // 안내 줄(2번) 시작
    await render(Panels, { panel: 'history' });
    expect(last().lines).toEqual(['내 신청 내역']);
  });

  it('안내 줄 전에 끊기면(칸 이동·AI 답) 다음 멘트 끝에 붙여 한 번은 읽는다', async () => {
    await render(Panels, { panel: 'hub' });
    await act(async () => { last().onLine(0); }); // 인사 첫 줄만 읽고
    await render(Panels, { panel: 'history' }); // 바로 다른 칸으로
    expect(last().lines).toEqual(['내 신청 내역', GUIDE]);
  });

  it('소리를 꺼 두면(음소거) 줄 신호 없이 끝나도 읽은 것으로 본다', async () => {
    fake.mode = 'quiet';
    await render(Panels, { panel: 'hub' });
    await act(async () => {});
    await render(Panels, { panel: 'history' });
    expect(last().lines).toEqual(['내 신청 내역']);
  });

  it('화면에 다시 들어오면(새로 그려지면) 안내를 새로 한 번 읽는다', async () => {
    await render(Panels, { panel: 'hub' });
    await finish(last());
    await act(async () => { root.unmount(); });
    root = createRoot(host);
    await render(Panels, { panel: 'hub' });
    expect(last().lines).toEqual(['안녕하세요!', '내 정보예요.', GUIDE]);
  });

  it('화면 멘트가 없는 E-10 은 안내만 읽고, 다시 그려져도 또 읽지 않는다', async () => {
    await render(OnlyGuide, {});
    expect(last().lines).toEqual([GUIDE]);
    await finish(last());
    await render(OnlyGuide, { tick: 1 });
    expect(fake.calls).toHaveLength(1);
  });

  it('E-10 에서 팝업을 열고 닫아도 안내는 다시 읽지 않는다', async () => {
    await render(OnlyGuide, {});
    await finish(last());
    await render(OnlyGuide, { popup: true });
    await render(OnlyGuide, { popup: false });
    expect(fake.calls.map((call) => call.lines)).toEqual([[GUIDE], ['신청을 취소할까요?']]);
  });

  it('E-10 에 팝업이 떠 있는 채로 들어오면 팝업이 먼저, 닫은 뒤 안내를 읽는다', async () => {
    await render(OnlyGuide, { popup: true });
    expect(fake.calls.map((call) => call.lines)).toEqual([['신청을 취소할까요?']]);
    await render(OnlyGuide, { popup: false });
    expect(last().lines).toEqual([GUIDE]);
  });

  it('entry 를 넘기지 않으면 지금과 같다 (다른 화면은 영향 없음)', async () => {
    function Plain() {
      useSpokenLines(true, ['공지 목록']);
      return null;
    }
    await render(Plain, {});
    expect(last().lines).toEqual(['공지 목록']);
  });
});
