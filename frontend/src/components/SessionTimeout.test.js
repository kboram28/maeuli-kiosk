// @vitest-environment jsdom
import { createElement, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const endSession = vi.fn(() => Promise.resolve());

vi.mock('../kiosk/session/endSession', () => ({
  endSession: (...args) => endSession(...args),
}));

// 왜: 경고가 열리면 안내 음성이 kiosk-busy 를 보낸다. 음성 끔 시험은 이 신호를 만들지 않는다.
let speakBusy = false;

vi.mock('../kiosk/speech/announce', () => ({
  useSpokenLines(active) {
    useEffect(() => {
      if (!active || !speakBusy) return undefined;
      window.dispatchEvent(new CustomEvent('kiosk-busy', { detail: { busy: true } }));
      const id = window.setTimeout(() => {
        window.dispatchEvent(new CustomEvent('kiosk-busy', { detail: { busy: false } }));
      }, 4000);
      return () => window.clearTimeout(id);
    }, [active]);
  },
}));

vi.mock('./CommonUiLayer', () => ({
  default: ({ children }) => createElement('div', null, children),
}));

vi.mock('./HelpPress', () => ({
  default: ({ label, onActivate }) => createElement('button', { type: 'button', onClick: onActivate }, label),
}));

vi.mock('../AccessibleText', () => ({
  default: ({ children, id }) => createElement('p', { id }, children),
}));

import SessionTimeout from './SessionTimeout';

let root;
let host;

function warningOpen() {
  return Boolean(document.getElementById('session-timeout-title'));
}

async function advance(ms) {
  await act(async () => {
    vi.advanceTimersByTime(ms);
  });
}

beforeEach(() => {
  speakBusy = false;
  endSession.mockClear();
  vi.useFakeTimers();
  window.history.pushState({}, '', '/?screen=A-10');
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => {
    root.render(createElement(SessionTimeout));
  });
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  host.remove();
  vi.useRealTimers();
});

describe('무응답 경고', () => {
  it('음성 끔이면 90초 뒤 경고가 뜨고 110초에 세션이 끝난다', async () => {
    await advance(90_000);
    expect(warningOpen()).toBe(true);
    expect(endSession).not.toHaveBeenCalled();
    await advance(20_000);
    expect(endSession).toHaveBeenCalledTimes(1);
    expect(endSession).toHaveBeenCalledWith({ reason: 'no_touch' });
  });

  it('경고 안내 음성이 busy 를 켜도 104초에는 경고가 남고 111초에 세션이 끝난다', async () => {
    speakBusy = true;
    await advance(104_000);
    expect(warningOpen()).toBe(true);
    expect(endSession).not.toHaveBeenCalled();
    await advance(7_000);
    expect(endSession).toHaveBeenCalledTimes(1);
    expect(endSession).toHaveBeenCalledWith({ reason: 'no_touch' });
  });

  it('경고 중 말소리 시작은 경고를 닫고 세션을 끝내지 않는다', async () => {
    await advance(90_000);
    expect(warningOpen()).toBe(true);
    act(() => {
      window.dispatchEvent(new CustomEvent('kiosk-activity'));
    });
    expect(warningOpen()).toBe(false);
    await advance(30_000);
    expect(endSession).not.toHaveBeenCalled();
  });

  it('경고 전에 busy 이면 답을 읽는 동안 경고도 종료도 없다', async () => {
    act(() => {
      window.dispatchEvent(new CustomEvent('kiosk-busy', { detail: { busy: true } }));
    });
    await advance(200_000);
    expect(warningOpen()).toBe(false);
    expect(endSession).not.toHaveBeenCalled();
  });
});
