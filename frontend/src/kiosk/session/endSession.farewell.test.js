// @vitest-environment jsdom
// 작별 인사는 소리 끝을 기다리되, 최소 3초·최대 6초만 머문다 (11/16 FE-F17).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  announce: vi.fn(),
  postSessionEnd: vi.fn(),
  resetKiosk: vi.fn(),
  emit: vi.fn(),
  getSessionToken: vi.fn(() => 'token'),
}));

vi.mock('../speech/announce', () => ({ announce: mocks.announce }));
vi.mock('../../api/kiosk', () => ({ endSession: mocks.postSessionEnd }));
vi.mock('./resetKiosk', () => ({ resetKiosk: mocks.resetKiosk }));
vi.mock('../events', () => ({ emit: mocks.emit, SESSION_ENDED: 'SESSION_ENDED' }));
vi.mock('../../api/client', () => ({ getSessionToken: mocks.getSessionToken }));

const SESSION_ID_KEY = 'kiosk-session-id';

let endSession;

function soundAfter(ms) {
  mocks.announce.mockImplementation(() => new Promise((resolve) => {
    setTimeout(resolve, ms);
  }));
}

beforeEach(async () => {
  vi.useFakeTimers();
  vi.resetModules();
  mocks.announce.mockReset();
  mocks.postSessionEnd.mockReset();
  mocks.postSessionEnd.mockResolvedValue({});
  mocks.resetKiosk.mockReset();
  mocks.emit.mockReset();
  mocks.getSessionToken.mockReturnValue('token');
  sessionStorage.clear();
  sessionStorage.setItem(SESSION_ID_KEY, 'sid');
  delete document.body.dataset.ending;
  ({ endSession } = await import('./endSession.js'));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('작별 인사 기다림 (FE-F17)', () => {
  it('T1 소리가 1초에 끝나면 3초에 대기 화면으로 한 번 간다', async () => {
    soundAfter(1000);
    const pending = endSession({ reason: 'button' });
    await vi.advanceTimersByTimeAsync(2999);
    expect(mocks.resetKiosk).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await pending;
    expect(mocks.resetKiosk).toHaveBeenCalledTimes(1);
    const [lines, opts] = mocks.announce.mock.calls[0];
    expect(lines).toEqual(['안녕히 가세요. 또 오세요.']);
    expect(opts.listenAfter).toBe(false);
  });

  it('T2 소리가 4초에 끝나면 4초에 대기 화면으로 한 번 간다', async () => {
    soundAfter(4000);
    const pending = endSession({ reason: 'button' });
    await vi.advanceTimersByTimeAsync(3999);
    expect(mocks.resetKiosk).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await pending;
    expect(mocks.resetKiosk).toHaveBeenCalledTimes(1);
  });

  it('T3 소리가 끝나지 않으면 6초에 가고 5.9초에는 아직이다', async () => {
    mocks.announce.mockImplementation(() => new Promise(() => {}));
    const pending = endSession({ reason: 'button' });
    await vi.advanceTimersByTimeAsync(5900);
    expect(mocks.resetKiosk).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(100);
    await pending;
    expect(mocks.resetKiosk).toHaveBeenCalledTimes(1);
  });

  it('T4 소리가 30초 뒤에 끝나도 6초에 한 번만 간다', async () => {
    soundAfter(30000);
    const pending = endSession({ reason: 'button' });
    await vi.advanceTimersByTimeAsync(6000);
    await pending;
    expect(mocks.resetKiosk).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(24000);
    expect(mocks.resetKiosk).toHaveBeenCalledTimes(1);
  });

  it('T5 소리 읽기가 거절돼도 3초 안에 가고 예외는 나지 않는다', async () => {
    mocks.announce.mockImplementation(() => Promise.reject(new Error('tts')));
    const pending = endSession({ reason: 'button' });
    const settled = pending.then(() => 'ok', () => 'throw');
    await vi.advanceTimersByTimeAsync(3000);
    await expect(settled).resolves.toBe('ok');
    expect(mocks.resetKiosk).toHaveBeenCalledTimes(1);
  });

  it('T6 이탈(leave)은 작별 없이 바로 대기 화면으로 간다', async () => {
    soundAfter(1000);
    const pending = endSession({ reason: 'leave' });
    await pending;
    expect(mocks.announce).not.toHaveBeenCalled();
    expect(mocks.resetKiosk).toHaveBeenCalledTimes(1);
  });

  it('T7 마칠래요를 두 번 눌러도 종료 요청은 한 번이다', async () => {
    soundAfter(1000);
    const first = endSession({ reason: 'button' });
    const second = endSession({ reason: 'button' });
    await vi.advanceTimersByTimeAsync(3000);
    await Promise.all([first, second]);
    expect(mocks.postSessionEnd).toHaveBeenCalledTimes(1);
  });

  it('T8 끝난 뒤 화면 터치 잠금이 풀린다', async () => {
    soundAfter(1000);
    const pending = endSession({ reason: 'button' });
    expect(document.body.dataset.ending).toBe('1');
    await vi.advanceTimersByTimeAsync(3000);
    await pending;
    expect(document.body.dataset.ending).toBeUndefined();
  });
});
