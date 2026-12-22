// AI 담당 확인 완료(10/13) — ready·step 추가
// 카메라 프로그램 = face/camera_server.py (모델 담당). 카메라 PC가 없으면 VITE_CAMERA_MOCK=true 로 시험한다.
// 카메라는 카메라 프로그램이 연다. 여기서는 숫자를 받아 바로 넘기고, 이 파일 안에 저장하지 않는다.
import {
  CAMERA_MOCK,
  CAMERA_START_LIMIT_MS,
  CAMERA_WS_URL,
  CONNECT_RETRY_MS,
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

// 마지막 verify 결과의 카메라 촬영 시간. 숫자만 담기고 얼굴 값은 없다.
// 대조 요청(api/kiosk.js verifyIdentityFace)이 한 번 꺼내 쓰고 비운다.
let lastFaceTiming = null;
export function takeFaceTiming() {
  const timing = lastFaceTiming;
  lastFaceTiming = null;
  if (!timing) return null;
  const { receivedAt, ...rest } = timing;
  return { ...rest, to_verify_ms: Math.round(performance.now() - receivedAt) };  // 임베딩 수신 → 대조 요청 시작
}

// [백엔드 추가] 261222 — 보안 점검 B: 마지막 결과(verify·register)에 카메라 프로그램이 붙인 서명 { ts, nonce, sig }.
// 서버(app/core/face_proof.py)가 이 서명을 확인해야 얼굴 대조·등록을 받는다. 한 번 꺼내 쓰고 비운다(1회용).
// 가짜 카메라(VITE_CAMERA_MOCK)는 서명이 없으므로, 그때는 서버 .env 에 FACE_PROOF_REQUIRED=false 가 필요하다.
let lastFaceProof = null;
export function takeFaceProof() {
  const proof = lastFaceProof;
  lastFaceProof = null;
  return proof;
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
  // 다시 붙이기 전에 쉬는 타이머. 화면을 떠나면 반드시 지운다. 10/14
  let retryTimer = null;
  // 첫 연결 시각. 재시도할 때 새로 재지 않아 전체 15초를 넘기지 않는다. 10/14
  let startedAt = null;
  let connectGen = 0;
  let retryCount = 0;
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
    if (retryTimer) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
  }

  // 진행 중인 연결 시도를 무효로 한다. 취소·종료 뒤에 거절이 와도 다시 붙지 않게. 10/14
  function dropConnectAttempt() {
    connectGen += 1;
    if (retryTimer) {
      clearTimeout(retryTimer);
      retryTimer = null;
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
      // 카메라가 잰 촬영 시간을 대조 요청 헤더로 넘기려고 보관
      lastFaceTiming = message.timing ? { ...message.timing, receivedAt: performance.now() } : null;
      // [백엔드 추가] 261222 — 보안 점검 B: 카메라 프로그램의 서명. 서버가 이게 있어야 얼굴 대조·등록을 받는다
      lastFaceProof = message.proof ?? null;
      if (isValidEmbedding(message.embedding)) onResult(message.embedding);
      else report('CAMERA_ERROR');
    }
  }

  // 한 번 붙기가 거절됐을 때. 15초가 남았으면 쉬었다가 다시 붙고, 넘었으면 꺼진 것으로 본다. 10/14
  function failConnect(gen) {
    if (closed || gen !== connectGen) return;
    connectGen += 1;
    if (connectTimer) {
      clearTimeout(connectTimer);
      connectTimer = null;
    }
    dropSocket();
    const elapsed = Date.now() - startedAt;
    if (elapsed < CAMERA_START_LIMIT_MS) {
      retryCount += 1;
      // 얼굴 숫자는 여기 없다. 몇 번째 재시도인지만 개발 화면에 남긴다. 10/14
      if (import.meta.env.DEV) console.debug(`[camera] 연결 재시도 ${retryCount}`);
      retryTimer = setTimeout(() => {
        retryTimer = null;
        if (closed) return;
        connect();
      }, CONNECT_RETRY_MS);
      return;
    }
    report('CAMERA_OFF');
  }

  function connect() {
    if (closed) return;
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
    dropSocket();
    reported = false;
    // 재시도는 이 시각을 유지한다. 호출할 때마다 15초가 늘어나지 않게. 10/14
    if (startedAt == null) startedAt = Date.now();
    const gen = connectGen;
    ws = new WebSocket(CAMERA_WS_URL);
    connectTimer = setTimeout(() => {
      if (!opened && !closed) failConnect(gen);
    }, CONNECT_TIMEOUT_MS);
    ws.onopen = () => {
      if (closed || gen !== connectGen) return;
      opened = true;
      if (connectTimer) {
        clearTimeout(connectTimer);
        connectTimer = null;
      }
      // ready 한도는 연결 시각이 아니라 처음 시도부터 15초다. 연결 15초 + ready 15초로 겹치지 않게. 10/14
      const left = CAMERA_START_LIMIT_MS - (Date.now() - startedAt);
      if (left <= 0) {
        dropSocket();
        report('CAMERA_ERROR');
        return;
      }
      readyTimer = setTimeout(() => {
        if (!ready && !closed && gen === connectGen) {
          dropSocket();
          report('CAMERA_ERROR');
        }
      }, left);
    };
    ws.onmessage = onSocketMessage;
    ws.onerror = () => {
      if (gen !== connectGen) return;
      if (!opened) {
        failConnect(gen);
        return;
      }
      report('CAMERA_ERROR');
    };
    ws.onclose = () => {
      // 이미 버린 시도의 끊김이 다음 소켓을 지우지 않게 한다. 10/14
      if (gen !== connectGen) return;
      const wasOpen = opened;
      opened = false;
      ready = false;
      readyNotified = false;
      ws = null;
      mustFront = true;
      if (!wasOpen) {
        failConnect(gen);
        return;
      }
      // 한 번 붙은 뒤의 끊김은 부팅 대기가 아니다. 다시 붙이지 않는다. 10/14
      report('CAMERA_ERROR');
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
      // 쉬는 중인 재시도를 지우고, 아직 안 열린 소켓의 늦은 거절이 다시 붙지 않게 한다. 10/14
      dropConnectAttempt();
      clearTimers();
      pending = null;
      if (ws && opened) ws.send(JSON.stringify({ type: 'cancel' }));
      else if (ws) dropSocket();
    },
    close() {
      closed = true;
      listening = false;
      mustFront = true;
      run += 1;
      pending = null;
      dropConnectAttempt();
      clearTimers();
      dropSocket();
    },
  };
}
