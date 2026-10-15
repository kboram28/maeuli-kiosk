import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { faceChangeBlock } from '../../mocks/handlers';
import { IDENTITY_METHOD_KEY } from '../../kioskSession';
import { planPinRequired } from './pinRequired';

const memory = new Map();

function storage() {
  return {
    getItem: (key) => (memory.has(key) ? memory.get(key) : null),
    setItem: (key, value) => memory.set(key, String(value)),
    removeItem: (key) => memory.delete(key),
    clear: () => memory.clear(),
  };
}

describe('PIN_REQUIRED', () => {
  beforeEach(() => {
    memory.clear();
    const box = storage();
    vi.stubGlobal('sessionStorage', box);
    vi.stubGlobal('window', { sessionStorage: box });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('등록 저장에서 403이면 내 정보로 가고 저장 실패 팝업은 없다', () => {
    const plan = planPinRequired({ code: 'PIN_REQUIRED' });
    expect(plan).toEqual({ screen: 'A-09', replace: true, popup: false, closePopup: true });
    expect(memory.get(IDENTITY_METHOD_KEY)).toBe('FACE');
  });

  it('지우기에서 403이 아니면 팝업 없는 이동을 하지 않는다', () => {
    expect(planPinRequired({ code: 'NETWORK' })).toBeNull();
    expect(memory.has(IDENTITY_METHOD_KEY)).toBe(false);
  });

  it('목 세션은 확인 전에 401, 얼굴 세션의 등록·삭제에 403이다', () => {
    expect(faceChangeBlock({ identity_status: 'unverified', member_id: null })).toEqual({
      status: 401,
      code: 'IDENTITY_REQUIRED',
    });
    const face = { identity_status: 'verified', member_id: 'M-001', identity_method: 'FACE' };
    expect(faceChangeBlock(face)).toEqual({ status: 403, code: 'PIN_REQUIRED' });
    expect(faceChangeBlock({ identity_status: 'verified', member_id: 'M-001', identity_method: 'PIN' })).toBeNull();
  });
});
