// ★ 프로토콜은 제안안이다. 백엔드·모델 담당자 확인 전에 이 모양으로만 붙인다.
// 카메라는 카메라 프로그램이 연다. 여기서는 숫자를 받아 바로 넘기고, 이 파일 안에 저장하지 않는다.
import {
  CAMERA_MOCK,
  CAMERA_WS_URL,
  CONNECT_TIMEOUT_MS,
  FACE_EMBEDDING_DIM,
  HOLD_MS,
  isValidEmbedding,
} from './faceConfig';

// 시험용 가짜 값. 등록한 뒤 같은 값으로 다시 오면 로그인이 되게 항상 같다.
// 시험 회원 한 명에게만 등록할 것. 다른 회원도 이 값으로 등록하면 서로 구분이 안 된다.
function fakeEmbedding() {
  const values = [];
  for (let index = 0; index < FACE_EMBEDDING_DIM; index += 1) {
    values.push(Math.sin(index + 1));
  }
  return values;
}

/**
 * 카메라 프로그램과 붙는 클라이언트.
 * start(mode, step?) · cancel() · close()
 * embedding 은 콜백으로만 넘긴다.
 */
export function createCameraClient({ onStatus, onStepDone, onResult, onError }) {
  let closed = false;
  let opened = false;
  let listening = false;
  let ws = null;
  let connectTimer = null;
  let run = 0;
  let pending = null;
  const timers = new Set();

  function fail(code) {
    if (closed) return;
    onError(code || 'CAMERA_ERROR');
  }

  function clearTimers() {
    timers.forEach((id) => clearTimeout(id));
    timers.clear();
    if (connectTimer) {
      clearTimeout(connectTimer);
      connectTimer = null;
    }
  }

  function later(ms, fn, token) {
    const id = setTimeout(() => {
      timers.delete(id);
      if (closed || token !== run) return;
      fn();
    }, ms);
    timers.add(id);
  }

  function sendPending() {
    if (!ws || !opened || !pending || closed) return;
    ws.send(JSON.stringify(pending));
  }

  function connect() {
    if (ws || closed) return;
    ws = new WebSocket(CAMERA_WS_URL);
    connectTimer = setTimeout(() => {
      if (!opened && !closed) fail('CAMERA_ERROR');
    }, CONNECT_TIMEOUT_MS);
    ws.onopen = () => {
      if (closed) return;
      opened = true;
      if (connectTimer) clearTimeout(connectTimer);
      sendPending();
    };
    ws.onmessage = (event) => {
      // 취소한 뒤 늦게 도착한 숫자는 쓰지 않는다.
      if (closed || !listening) return;
      let message;
      try {
        message = JSON.parse(event.data);
      } catch {
        fail('CAMERA_ERROR');
        return;
      }
      if (message?.type === 'status') onStatus(message.code, message.progress);
      else if (message?.type === 'step_done') onStepDone(message.step);
      else if (message?.type === 'result') {
        // 받은 즉시 넘긴다. 이 변수는 함수가 끝나면 남지 않는다.
        if (isValidEmbedding(message.embedding)) onResult(message.embedding);
        else fail('CAMERA_ERROR');
      } else if (message?.type === 'error') fail(message.code || 'CAMERA_ERROR');
    };
    ws.onerror = () => fail('CAMERA_ERROR');
    ws.onclose = () => fail('CAMERA_ERROR');
  }

  function runMock(token, mode, step) {
    if (window.localStorage.getItem('MOCK_CAMERA_ERROR') === '1') {
      fail('CAMERA_ERROR');
      return;
    }
    later(800, () => {
      onStatus('NO_FACE', 0);
      later(800, () => {
        onStatus('TOO_FAR', 0);
        const started = Date.now();
        const tick = () => {
          if (closed || token !== run) return;
          const progress = Math.min(1, (Date.now() - started) / HOLD_MS);
          onStatus('HOLDING', progress);
          if (progress < 1) {
            later(100, tick, token);
            return;
          }
          if (mode === 'verify') {
            onResult(fakeEmbedding());
            return;
          }
          onStepDone(step);
          // 오른쪽까지 끝나면 등록에 쓸 숫자를 한 번 넘긴다.
          if (step === 'right') onResult(fakeEmbedding());
        };
        tick();
      }, token);
    }, token);
  }

  return {
    start(mode, step) {
      if (closed) return;
      run += 1;
      const token = run;
      listening = true;
      clearTimers();
      pending = {
        type: 'start',
        mode,
        hold_ms: HOLD_MS,
        ...(step ? { step } : {}),
      };
      if (CAMERA_MOCK) {
        runMock(token, mode, step);
        return;
      }
      connect();
      sendPending();
    },
    cancel() {
      run += 1;
      listening = false;
      clearTimers();
      pending = null;
      if (ws && opened) ws.send(JSON.stringify({ type: 'cancel' }));
    },
    close() {
      closed = true;
      listening = false;
      run += 1;
      pending = null;
      clearTimers();
      if (ws) {
        ws.onclose = null;
        ws.onerror = null;
        ws.onmessage = null;
        ws.close();
        ws = null;
      }
    },
  };
}
