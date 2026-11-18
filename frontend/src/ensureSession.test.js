// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

// 왜: 세션 표 유무·세션 만들기 요청을 가짜로 바꿔 「동시에 불러도 요청 1번」만 본다
let token = null;
const startSession = vi.hoisted(() => vi.fn());
vi.mock('./api/client', () => ({ getSessionToken: () => token }));
vi.mock('./api/kiosk', () => ({ startSession: (...args) => startSession(...args) }));

import { ensureSession } from './ensureSession';
import { SESSION_ID_KEY } from './kioskSession';

describe('ensureSession · 11/18 동시 호출', () => {
  beforeEach(() => {
    token = null;
    startSession.mockReset();
    window.sessionStorage.clear();
  });

  it('같은 순간 두 번 불러도 POST /api/sessions 는 1번', async () => {
    let done;
    startSession.mockImplementation(() => new Promise((resolve) => { done = resolve; }));
    const a = ensureSession();
    const b = ensureSession();
    expect(startSession).toHaveBeenCalledTimes(1);
    token = 'T1';
    done({ session_id: 'S1', session_token: 'T1' });
    await Promise.all([a, b]);
    // 두 호출 모두 같은 세션 번호를 쓴다
    expect(window.sessionStorage.getItem(SESSION_ID_KEY)).toBe('S1');
  });

  it('세션 표가 있으면 요청하지 않는다', async () => {
    token = 'T0';
    await ensureSession();
    expect(startSession).not.toHaveBeenCalled();
  });

  it('실패해도 다음 호출은 새로 시도한다', async () => {
    startSession.mockRejectedValueOnce(new Error('network'));
    await expect(ensureSession()).rejects.toThrow('network');
    startSession.mockResolvedValueOnce({ session_id: 'S2', session_token: 'T2' });
    await ensureSession();
    expect(startSession).toHaveBeenCalledTimes(2);
  });
});
