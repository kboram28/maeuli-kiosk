import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCameraClient } from './cameraClient';

class FakeWebSocket {
  static CONNECTING = 0;

  static OPEN = 1;

  static CLOSING = 2;

  static CLOSED = 3;

  static instances = [];

  static queue = [];

  constructor(url) {
    this.url = url;
    this.readyState = FakeWebSocket.CONNECTING;
    FakeWebSocket.instances.push(this);
    const plan = FakeWebSocket.queue.shift() || { type: 'error', delay: 0 };
    setTimeout(() => {
      if (this.readyState !== FakeWebSocket.CONNECTING) return;
      if (plan.type === 'open') {
        this.readyState = FakeWebSocket.OPEN;
        this.onopen?.();
        return;
      }
      this.readyState = FakeWebSocket.CLOSED;
      this.onerror?.();
      this.onclose?.();
    }, plan.delay ?? 0);
  }

  send() {}

  close() {
    this.readyState = FakeWebSocket.CLOSED;
    this.onclose?.();
  }
}

function client(onError, onReady) {
  return createCameraClient({
    onStatus() {},
    onStepDone() {},
    onResult() {},
    onError,
    onReady,
  });
}

describe('카메라 연결 재시도', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    FakeWebSocket.instances = [];
    FakeWebSocket.queue = [];
    vi.stubGlobal('WebSocket', FakeWebSocket);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('두 번 거절된 뒤 세 번째에 ready 가 오면 onReady 한 번이다', async () => {
    FakeWebSocket.queue = [
      { type: 'error', delay: 0 },
      { type: 'error', delay: 0 },
      { type: 'open', delay: 0 },
    ];
    const onError = vi.fn();
    const onReady = vi.fn();
    client(onError, onReady).start('verify');

    await vi.advanceTimersByTimeAsync(4000);

    const open = FakeWebSocket.instances.find((socket) => socket.readyState === FakeWebSocket.OPEN);
    open.onmessage({ data: JSON.stringify({ type: 'ready' }) });

    expect(onReady).toHaveBeenCalledTimes(1);
    expect(onError).not.toHaveBeenCalled();
  });

  it('15초 동안 계속 거절되면 CAMERA_OFF 는 한 번이다', async () => {
    const onError = vi.fn();
    client(onError, vi.fn()).start('verify');

    // 15초가 끝난 뒤의 거절까지 포함해야 잠금 응답이 한 번 나온다.
    await vi.advanceTimersByTimeAsync(16000);

    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledWith('CAMERA_OFF');
  });

  it('연결됐는데 ready 가 없으면 시작부터 15초에 CAMERA_ERROR 다', async () => {
    FakeWebSocket.queue = [{ type: 'open', delay: 2000 }];
    const onError = vi.fn();
    client(onError, vi.fn()).start('verify');

    await vi.advanceTimersByTimeAsync(14999);
    expect(onError).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledWith('CAMERA_ERROR');
  });

  it('재시도 대기 중 close 하면 더 이상 연결하지 않는다', async () => {
    const onError = vi.fn();
    const camera = client(onError, vi.fn());
    camera.start('verify');
    await vi.advanceTimersByTimeAsync(0);
    const opened = FakeWebSocket.instances.length;

    camera.close();
    await vi.advanceTimersByTimeAsync(20000);

    expect(FakeWebSocket.instances.length).toBe(opened);
    expect(onError).not.toHaveBeenCalled();
  });

  it('연결된 뒤 끊기면 CAMERA_ERROR 이고 다시 붙지 않는다', async () => {
    FakeWebSocket.queue = [{ type: 'open', delay: 0 }];
    const onError = vi.fn();
    const onReady = vi.fn();
    client(onError, onReady).start('verify');
    await vi.advanceTimersByTimeAsync(0);
    const socket = FakeWebSocket.instances[0];
    socket.onmessage({ data: JSON.stringify({ type: 'ready' }) });
    expect(onReady).toHaveBeenCalledTimes(1);

    socket.onclose?.();
    await vi.advanceTimersByTimeAsync(5000);

    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledWith('CAMERA_ERROR');
    expect(FakeWebSocket.instances).toHaveLength(1);
  });
});
