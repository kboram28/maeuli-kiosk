// @vitest-environment jsdom
// [백엔드 추가] 261222 — 보안 점검 3: 설치 화면은 서버에서 확인된 키만 저장한다.
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const checkKioskKey = vi.fn();
const saveKioskKey = vi.fn();
let hasKey = false;
vi.mock('../../api/client', () => ({
  checkKioskKey: (...a) => checkKioskKey(...a),
  saveKioskKey: (...a) => saveKioskKey(...a),
  hasKioskKey: () => hasKey,
}));

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import KioskSetupScreen from './KioskSetupScreen';

let root = null;
let host = null;

function render() {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root.render(createElement(KioskSetupScreen)));
}

async function typeAndSubmit(value) {
  const input = host.querySelector('input[aria-label="단말 키"]');
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  act(() => {
    setValue.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => {
    host.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
}

beforeEach(() => {
  hasKey = false;
  checkKioskKey.mockReset();
  saveKioskKey.mockReset();
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
});

describe('키오스크 설치 화면', () => {
  it('처음 설치: 등록 안 된 단말이라고 안내한다', () => {
    render();
    expect(host.textContent).toContain('아직 등록되지 않았어요');
  });

  it('서버가 맞다고 한 키만 저장하고, 마을·장소를 보여 준다', async () => {
    checkKioskKey.mockResolvedValue({ village_name: '가상마을', install_location: '경로당' });
    render();
    await typeAndSubmit('good-key');
    expect(checkKioskKey).toHaveBeenCalledWith('good-key');
    expect(saveKioskKey).toHaveBeenCalledWith('good-key');
    expect(host.textContent).toContain('등록을 마쳤어요');
    expect(host.textContent).toContain('가상마을');
    expect(host.textContent).toContain('경로당');
  });

  it('틀린 키는 저장하지 않고 다시 확인하라고 한다', async () => {
    checkKioskKey.mockRejectedValue(Object.assign(new Error('x'), { code: 'DEVICE_UNAUTHORIZED' }));
    render();
    await typeAndSubmit('bad-key');
    expect(saveKioskKey).not.toHaveBeenCalled();
    expect(host.querySelector('[role="alert"]').textContent).toContain('등록되지 않았거나 폐기된 단말 키');
  });

  it('서버에 못 닿으면 연결 문제라고 알려 준다', async () => {
    checkKioskKey.mockRejectedValue(new TypeError('Failed to fetch'));
    render();
    await typeAndSubmit('any-key');
    expect(saveKioskKey).not.toHaveBeenCalled();
    expect(host.querySelector('[role="alert"]').textContent).toContain('서버에 연결하지 못했어요');
  });

  it('이미 키가 있는 단말(?setup)은 바꾸기 안내와 [그대로 두기]를 보여 준다', () => {
    hasKey = true;
    render();
    expect(host.textContent).toContain('이미 키가 저장돼 있어요');
    expect(host.textContent).toContain('그대로 두기');
  });
});
