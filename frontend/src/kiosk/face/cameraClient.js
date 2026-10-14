// AI 담당 확인 완료(10/13) — ready·step 추가
// 카메라 프로그램 = face/camera_server.py (모델 담당). 카메라 PC가 없으면 VITE_CAMERA_MOCK=true 로 시험한다.
// 카메라는 카메라 프로그램이 연다. 여기서는 숫자를 받아 바로 넘기고, 이 파일 안에 저장하지 않는다.
import {
  CAMERA_MOCK,
  CAMERA_WS_URL,
  CONNECT_TIMEOUT_MS,
  FACE_EMBEDDING_DIM,
  HOLD_MS,
  READY_TIMEOUT_MS,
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
 * start(mode, step?) · cancel() · close() · isReady()
 * embedding 은 콜백으로만 넘긴다.
 */
export function createCameraClient({ onStatus, onStepDone, onResult, onError, onReady }) {
  let closed = false;
  let opened = false;
  let ready = false;
  let readyNotified = false;
  let listening = false;
  let reported = false;
  let mustFront = false;
  let ws = null;
  let connectTimer = null;
  let readyTimer = null;
  let run = 0;
  let pending = null;
  let currentMode = null;
  const timers = new Set();

  function report(code) {
    if (closed || reported) return;
    reported = true;
    onError(code || 'CAMERA_ERROR');
  }

  function clearTimers() {
    timers.forEach((id) => clearTimeout(id));
    timers.clear();
    if (connectTimer) {
      clearTimeout(connectTimer);
      connectTimer = null;
    }
    if (readyTimer) {
      clearTimeout(readyTimer);
      readyTimer = null;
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

  // 끊긴 소켓은 다시 쓰지 않는다. 다음 start 가 새 연결을 연다.
  function dropSocket() {
    const old = ws;
    ws = null;
    opened = false;
    ready = false;
    readyNotified = false;
    if (!old) return;
    old.onopen = null;
    old.onmessage = null;
    old.onerror = null;
    old.onclose = null;
    try {
      old.close();
    } catch {
      // 이미 닫힌 소켓이다.
    }
  }

  function markReady() {
    if (closed || readyNotified) return;
    ready = true;
    readyNotified = true;
    if (readyTimer) {
      clearTimeout(readyTimer);
      readyTimer = null;
    }
    onReady?.();
    sendPending();
  }

  function sendPending() {
    if (!ws || !opened || !ready || !pending || closed) return;
    const body = pending;
    pending = null;
    ws.send(JSON.stringify(body));
  }

  function handleError(message) {
    if (message?.code === 'BAD_REQUEST') {
      // 화면이 카메라가 모르는 메시지를 보낸 것이다. 숫자 값은 찍지 않는다.
      if (import.meta.env.DEV) console.warn('[camera] BAD_REQUEST — 보낸 메시지 모양 확인');
      report('CAMERA_ERROR');
      return;
    }
    report(message?.code || 'CAMERA_ERROR');
  }

  function onSocketMessage(event) {
    let message;
    try {
      message = JSON.parse(event.data);
    } catch {
      report('CAMERA_ERROR');
      return;
    }
    if (message?.type === 'ready') {
      markReady();
      return;
    }
    if (message?.type === 'error') {
      handleError(message);
      return;
    }
    // 취소한 뒤 늦게 도착한 숫자는 쓰지 않는다.
    if (!listening) return;
    if (message?.type === 'status') onStatus(message.code, message.progress, message.step);
    else if (message?.type === 'step_done') onStepDone(message.step);
    else if (message?.type === 'result') {
      // mode 가 없으면 구버전이다. 있으면 지금 찍는 모드와 같아야 한다.
      if (message.mode && message.mode !== currentMode) return;
      if (isValidEmbedding(message.embedding)) onResult(message.embedding);
      else report('CAMERA_ERROR');
    }
  }

  function connect() {
    if (closed) return;
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
    dropSocket();
    reported = false;
    ws = new WebSocket(CAMERA_WS_URL);
    // 연결이 안 되면 카메라 프로그램이 꺼진 것 — 바로 번호로(AI 10/13)
    connectTimer = setTimeout(() => {
      if (!opened && !closed) {
        dropSocket();
        report('CAMERA_OFF');
      }
    }, CONNECT_TIMEOUT_MS);
    ws.onopen = () => {
      if (closed) return;
      opened = true;
      if (connectTimer) {
        clearTimeout(connectTimer);
        connectTimer = null;
      }
      readyTimer = setTimeout(() => {
        if (!ready && !closed) {
          dropSocket();
          report('CAMERA_ERROR');
        }
      }, READY_TIMEOUT_MS);
    };
    ws.onmessage = onSocketMessage;
    ws.onerror = () => {
      if (!opened) {
        dropSocket();
        report('CAMERA_OFF');
        return;
      }
      report('CAMERA_ERROR');
    };
    ws.onclose = () => {
      const wasOpen = opened;
      opened = false;
      ready = false;
      readyNotified = false;
      ws = null;
      mustFront = true;
      if (!wasOpen) report('CAMERA_OFF');
      else report('CAMERA_ERROR');
    };
  }

  function playMock(token, mode, step) {
    const pose = step || 'front';
    later(800, () => {
      onStatus('NO_FACE', 0, pose);
      later(800, () => {
        onStatus('TOO_FAR', 0, pose);
        const started = Date.now();
        const tick = () => {
          if (closed || token !== run) return;
          const progress = Math.min(1, (Date.now() - started) / HOLD_MS);
          onStatus('HOLDING', progress, pose);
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

  function runMock(token, mode, step) {
    if (window.localStorage.getItem('MOCK_CAMERA_OFF') === '1') {
      report('CAMERA_OFF');
      return;
    }
    if (window.localStorage.getItem('MOCK_CAMERA_ERROR') === '1') {
      report('CAMERA_ERROR');
      return;
    }
    if (ready) {
      playMock(token, mode, step);
      return;
    }
    later(600, () => {
      ready = true;
      if (!readyNotified) {
        readyNotified = true;
        onReady?.();
      }
      playMock(token, mode, step);
    }, token);
  }

  return {
    isReady() {
      return ready && !closed;
    },
    start(mode, step) {
      if (closed) return;
      run += 1;
      const token = run;
      reported = false;
      listening = true;
      clearTimers();
      let nextStep = step;
      // 등록 중 취소·끊김 뒤에는 카메라가 앞 단계를 버린다. 정면부터 다시 보낸다.
      if (mode === 'register' && mustFront) nextStep = 'front';
      mustFront = false;
      currentMode = mode;
      pending = {
        type: 'start',
        mode,
        // 카메라는 3초 고정으로 센다 — hold_ms 는 읽지 않음(보내도 오류 아님)
        hold_ms: HOLD_MS,
        ...(nextStep ? { step: nextStep } : {}),
      };
      if (CAMERA_MOCK) {
        runMock(token, mode, nextStep);
        return;
      }
      if (ready && opened && ws) {
        sendPending();
        return;
      }
      connect();
    },
    cancel() {
      run += 1;
      listening = false;
      mustFront = true;
      clearTimers();
      pending = null;
      if (ws && opened) ws.send(JSON.stringify({ type: 'cancel' }));
    },
    close() {
      closed = true;
      listening = false;
      mustFront = true;
      run += 1;
      pending = null;
      clearTimers();
      dropSocket();
    },
  };
}
