// @vitest-environment jsdom
// 종료 요청이 서버 고장(5xx)·끊김으로 실패해도 기기는 대기 화면으로 정리한다 (11/16 FE-F17 · 8002 /end 502 멈춤)
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  announce: vi.fn(),
  postSessionEnd: vi.fn(),
  resetKiosk: vi.fn(),
  emit: vi.fn(),
  getSessionToken: vi.fn(() => 'token'),
  logError: vi.fn(),
}));

vi.mock('../speech/announce', () => ({ announce: mocks.announce }));
vi.mock('../../api/kiosk', () => ({ endSession: mocks.postSessionEnd }));
vi.mock('./resetKiosk', () => ({ resetKiosk: mocks.resetKiosk }));
vi.mock('../events', () => ({ emit: mocks.emit, SESSION_ENDED: 'SESSION_ENDED' }));
vi.mock('../../api/client', () => ({ getSessionToken: mocks.getSessionToken }));
// 왜: 로그는 실제로 보내지 않고 무엇을 남겼는지만 본다
vi.mock('../../logging', () => ({ logger: { error: mocks.logError, warn: vi.fn(), info: vi.fn() } }));

const SESSION_ID_KEY = 'kiosk-session-id';
let endSession;
let isServerFault;

/** client.js ApiError 와 같은 모양의 오류 */
function apiError(status, code) {
  const e = new Error(code ?? `HTTP_${status}`);
  e.status = status;
  e.code = code ?? 'UNKNOWN';
  return e;
}

beforeEach(async () => {
  vi.useFakeTimers();
  vi.resetModules();
  Object.values(mocks).forEach((m) => m.mockReset());
  mocks.getSessionToken.mockReturnValue('token');
  mocks.announce.mockResolvedValue(undefined);        // 작별 소리는 바로 끝남 → 최소 3초 머묾
  sessionStorage.clear();
  sessionStorage.setItem(SESSION_ID_KEY, 'sid-1');
  delete document.body.dataset.ending;
  ({ endSession, isServerFault } = await import('./endSession.js'));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('종료 요청 실패해도 기기 정리 (FE-F17 5xx)', () => {
  it('S1 버튼 종료 · /end 502 → 작별 인사 뒤 대기 화면 1번 · 오류 던지지 않음', async () => {
    mocks.postSessionEnd.mockRejectedValue(apiError(502));
    const pending = endSession({ reason: 'button' });
    await vi.advanceTimersByTimeAsync(2999);
    expect(mocks.resetKiosk).not.toHaveBeenCalled();     // 작별 자막은 최소 3초 보인다
    await vi.advanceTimersByTimeAsync(1);
    await expect(pending).resolves.toBeUndefined();
    expect(mocks.announce).toHaveBeenCalledTimes(1);
    expect(mocks.resetKiosk).toHaveBeenCalledTimes(1);
    expect(mocks.emit).toHaveBeenCalledWith('SESSION_ENDED');
    expect(document.body.dataset.ending).toBeUndefined(); // 터치 잠금 풀림
  });

  it('S2 502 는 session_end_failed 로그 1번 — 상태·이유·세션 ID 포함', async () => {
    mocks.postSessionEnd.mockRejectedValue(apiError(502));
    const pending = endSession({ reason: 'button' });
    await vi.advanceTimersByTimeAsync(3000);
    await pending;
    expect(mocks.logError).toHaveBeenCalledTimes(1);
    expect(mocks.logError).toHaveBeenCalledWith('session_end_failed', expect.objectContaining({
      status: 502, reason: 'button', server_session_id: 'sid-1', local_cleanup: true,
    }));
  });

  it('S3 503·504 도 같게 정리', async () => {
    for (const status of [503, 504]) {
      vi.resetModules();
      mocks.resetKiosk.mockReset();
      mocks.postSessionEnd.mockReset();
      mocks.postSessionEnd.mockRejectedValue(apiError(status));
      ({ endSession } = await import('./endSession.js'));
      const pending = endSession({ reason: 'speech' });
      await vi.advanceTimersByTimeAsync(3000);
      await pending;
      expect(mocks.resetKiosk).toHaveBeenCalledTimes(1);
    }
  });

  it('S4 무응답(no_touch) 종료 중 502 → 대기 화면으로 감', async () => {
    mocks.postSessionEnd.mockRejectedValue(apiError(502));
    const pending = endSession({ reason: 'no_touch' });
    await vi.advanceTimersByTimeAsync(3000);
    await pending;
    expect(mocks.resetKiosk).toHaveBeenCalledTimes(1);
  });

  it('S5 이탈(leave) 중 502 → 작별 소리 없이 바로 정리', async () => {
    mocks.postSessionEnd.mockRejectedValue(apiError(502));
    await endSession({ reason: 'leave', confirmed: true });
    expect(mocks.announce).not.toHaveBeenCalled();
    expect(mocks.resetKiosk).toHaveBeenCalledTimes(1);
  });

  it('S6 끊김(NETWORK)은 기존대로 문장 없이 바로 정리 + 로그 1번', async () => {
    mocks.postSessionEnd.mockRejectedValue(apiError(0, 'NETWORK'));
    await endSession({ reason: 'button' });
    expect(mocks.announce).not.toHaveBeenCalled();
    expect(mocks.resetKiosk).toHaveBeenCalledTimes(1);
    expect(mocks.logError).toHaveBeenCalledWith('session_end_failed', expect.objectContaining({ status: 0, code: 'NETWORK' }));
  });

  it('S7 4xx(예: 422) 는 지금처럼 밖으로 던짐 — 서버 고장으로 보지 않음', async () => {
    mocks.postSessionEnd.mockRejectedValue(apiError(422, 'VALIDATION_FAILED'));
    await expect(endSession({ reason: 'button' })).rejects.toMatchObject({ status: 422 });
    expect(mocks.resetKiosk).not.toHaveBeenCalled();
    expect(mocks.logError).not.toHaveBeenCalled();
  });

  it('S8 isServerFault — 500 이상만 true', () => {
    expect(isServerFault({ status: 502 })).toBe(true);
    expect(isServerFault({ status: 500 })).toBe(true);
    expect(isServerFault({ status: 499 })).toBe(false);
    expect(isServerFault({ status: 0 })).toBe(false);
    expect(isServerFault(null)).toBe(false);
  });

  it('S9 502 뒤 다시 종료하면 또 처리됨 (ending 잠금이 풀림)', async () => {
    mocks.postSessionEnd.mockRejectedValueOnce(apiError(502)).mockResolvedValueOnce({});
    let p = endSession({ reason: 'button' });
    await vi.advanceTimersByTimeAsync(3000);
    await p;
    p = endSession({ reason: 'button' });
    await vi.advanceTimersByTimeAsync(3000);
    await p;
    expect(mocks.resetKiosk).toHaveBeenCalledTimes(2);
  });
});
