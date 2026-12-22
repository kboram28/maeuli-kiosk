// @vitest-environment jsdom
// [백엔드 추가] 261222 — 보안 점검 3: 단말 키는 빌드가 아니라 이 브라우저에 저장된 값에서 온다.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../kiosk/events', () => ({ markSaving: () => {} }));
vi.mock('../logging', () => ({
  beginApiLog: () => ({ requestId: 'r-test', fail() {}, end() {} }),
  linkServerSession: () => {},
}));

const STORE = 'maeul.kioskDeviceKey';

async function loadClient() {
  vi.resetModules();
  return import('./client');
}

function sentKioskKey(fetchMock) {
  return fetchMock.mock.calls.at(-1)[1].headers['X-Kiosk-Key'];
}

beforeEach(() => {
  window.localStorage.clear();
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => ({}) })));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('단말 키', () => {
  it('저장된 키가 있으면 그 키를 모든 요청에 붙인다', async () => {
    window.localStorage.setItem(STORE, 'stored-device-key');
    const { api, getKioskKey } = await loadClient();
    expect(getKioskKey()).toBe('stored-device-key');
    await api('/api/idle');
    expect(sentKioskKey(fetch)).toBe('stored-device-key');
  });

  it('운영 빌드(DEV 아님)에 저장된 키가 없으면 키가 없다 → 설치 화면을 띄운다', async () => {
    vi.stubEnv('DEV', false);
    vi.stubEnv('VITE_KIOSK_KEY', '');
    const { hasKioskKey, getKioskKey } = await loadClient();
    expect(hasKioskKey()).toBe(false);
    expect(getKioskKey()).toBe('');
  });

  it('개발 모드에서는 저장된 키가 없으면 로컬 시드 키(dev-kiosk-key)를 쓴다', async () => {
    vi.stubEnv('DEV', true);
    vi.stubEnv('VITE_KIOSK_KEY', '');
    const { getKioskKey } = await loadClient();
    expect(getKioskKey()).toBe('dev-kiosk-key');
  });

  it('saveKioskKey 는 앞뒤 공백을 빼고 저장하고, 바로 다음 요청부터 쓴다', async () => {
    vi.stubEnv('DEV', false);
    vi.stubEnv('VITE_KIOSK_KEY', '');
    const { api, saveKioskKey, hasKioskKey } = await loadClient();
    saveKioskKey('  new-device-key \n');
    expect(window.localStorage.getItem(STORE)).toBe('new-device-key');
    expect(hasKioskKey()).toBe(true);
    await api('/api/idle');
    expect(sentKioskKey(fetch)).toBe('new-device-key');
  });

  it('checkKioskKey 는 /api/devices/me 로 확인하고, 틀린 키면 오류 코드를 돌려준다', async () => {
    const { checkKioskKey } = await loadClient();
    fetch.mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ village_name: '가상마을' }) });
    await expect(checkKioskKey(' k1 ')).resolves.toEqual({ village_name: '가상마을' });
    expect(fetch.mock.calls.at(-1)[0]).toBe('/api/devices/me');
    expect(sentKioskKey(fetch)).toBe('k1');

    fetch.mockResolvedValueOnce({ ok: false, status: 401, json: async () => ({ error_code: 'DEVICE_UNAUTHORIZED' }) });
    await expect(checkKioskKey('bad')).rejects.toMatchObject({ code: 'DEVICE_UNAUTHORIZED', status: 401 });
  });
});
