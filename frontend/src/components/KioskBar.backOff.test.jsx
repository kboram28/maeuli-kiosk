// @vitest-environment jsdom
// 왜(11/18 FE-F27 캡처 17·18): 홈에서는 [뒤로]가 꺼지고, 다른 화면의 [뒤로]는 그대로다.
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { goToScreen } from '../screenFlow';
import { runVoiceNav } from '../kiosk/menu/voiceNav';
import KioskBar from './KioskBar';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let root;
let host;

function screenNow() {
  return new URLSearchParams(window.location.search).get('screen');
}

async function renderBar(screen) {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root.render(createElement(KioskBar, { screen }));
  });
}

function backButton() {
  return host.querySelector('button[aria-label="뒤로"]');
}

async function pressBack() {
  const button = backButton();
  button.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  button.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', bubbles: true }));
  await act(async () => { vi.advanceTimersByTime(300); });
}

beforeEach(() => {
  HTMLMediaElement.prototype.play = () => Promise.resolve();
  vi.useFakeTimers();
  goToScreen('A-05', { reset: true });
});

afterEach(() => {
  if (root) act(() => { root.unmount(); });
  host?.remove();
  root = null;
  host = null;
  vi.useRealTimers();
});

describe('홈 [뒤로] 끄기', () => {
  it('지나온 기록이 있어도 홈의 [뒤로]는 꺼져 있고 말로도 안 움직인다', async () => {
    goToScreen('A-10');
    goToScreen('E-01');
    goToScreen('A-05');
    await renderBar('A-05');
    expect(backButton().disabled).toBe(true);
    expect(runVoiceNav('back')).toBe(false);
    expect(screenNow()).toBe('A-05');
  });

  it('품앗이 첫 화면의 [뒤로]는 홈으로 간다', async () => {
    goToScreen('E-01');
    await renderBar('E-01');
    await pressBack();
    expect(screenNow()).toBe('A-05');
  });

  it('품앗이 모집 시간의 [뒤로]는 날짜로 간다', async () => {
    goToScreen('E-03');
    await renderBar('E-03');
    await pressBack();
    expect(screenNow()).toBe('E-02d');
  });
});
