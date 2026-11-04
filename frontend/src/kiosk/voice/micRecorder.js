// 마이크를 한 번만 연다. 끝나면 트랙과 소리 장치를 반드시 끈다.
import {
  MAX_MS,
  NO_SPEECH_MS,
  SILENCE_END_MS,
  SPEECH_LEVEL,
  SPEECH_START_MS,
} from './voiceConfig';

const TICK_MS = 50;
const PREFERRED_MIME = 'audio/webm;codecs=opus';

let finishActive = null;

function fail(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

/** 권한·장치 오류를 듣기 고리가 아는 코드로 바꾼다. */
function micError(error) {
  const name = error?.name || '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
    return fail('MIC_DENIED', 'mic denied');
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'NotReadableError' || name === 'OverconstrainedError') {
    return fail('MIC_MISSING', 'mic missing');
  }
  return error;
}

/** 시간 영역 표본의 RMS. 0 은 무음, 1 에 가까우면 크다. */
function levelOf(analyser, samples) {
  analyser.getByteTimeDomainData(samples);
  let sum = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const centered = (samples[i] - 128) / 128;
    sum += centered * centered;
  }
  return Math.sqrt(sum / samples.length);
}

/** 지금까지 들은 것으로 바로 끝낸다. AI 상태 버튼이 부른다. */
export function finishNow() {
  finishActive?.('manual');
}

/**
 * 말 한 덩어리를 녹음한다.
 * heardSpeech 가 false 면 말이 한 번도 없었다. 서버로 보내지 않는다.
 * reason: silence | no_speech | max | manual | aborted
 */
export function recordOnce({ signal, onSpeechStart, noSpeechMs } = {}) {
  // 왜: 02 대답은 5초만 기다린다(27번 2). 없으면 지금처럼 8초다
  const waitSpeechMs = Number.isFinite(noSpeechMs) ? noSpeechMs : NO_SPEECH_MS;
  if (typeof window === 'undefined' || !window.isSecureContext) {
    return Promise.reject(fail('INSECURE', 'mic needs https or localhost'));
  }
  return new Promise((resolve, reject) => {
    let settled = false;
    let stream = null;
    let recorder = null;
    let audioCtx = null;
    let timer = null;
    let speechStarted = false;
    let loudMs = 0;
    let quietMs = 0;
    let elapsed = 0;
    const chunks = [];

    const cleanup = () => {
      if (timer) window.clearInterval(timer);
      timer = null;
      finishActive = null;
      try {
        if (recorder && recorder.state !== 'inactive') recorder.stop();
      } catch {
        // 이미 멈춘 녹음기는 다시 끄지 않아도 된다.
      }
      stream?.getTracks().forEach((track) => track.stop());
      audioCtx?.close().catch(() => {});
    };

    // 녹음기를 먼저 멈추고, 마지막 조각이 들어온 뒤에 파일을 만든다.
    const settle = (reason) => {
      if (settled) return;
      settled = true;
      if (timer) window.clearInterval(timer);
      timer = null;
      finishActive = null;
      const done = () => {
        const blob = new Blob(chunks, { type: recorder?.mimeType || 'audio/webm' });
        stream?.getTracks().forEach((track) => track.stop());
        audioCtx?.close().catch(() => {});
        resolve({
          blob,
          heardSpeech: speechStarted && reason !== 'aborted' && reason !== 'no_speech',
          reason,
        });
      };
      if (recorder && recorder.state !== 'inactive') {
        recorder.onstop = done;
        try {
          recorder.stop();
        } catch {
          done();
        }
        return;
      }
      done();
    };

    const failOut = (error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(error);
    };

    finishActive = settle;
    if (signal?.aborted) {
      settle('aborted');
      return;
    }
    signal?.addEventListener('abort', () => settle('aborted'), { once: true });

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    }).then(async (mic) => {
      if (settled) {
        mic.getTracks().forEach((track) => track.stop());
        return;
      }
      stream = mic;
      audioCtx = new AudioCtx();
      if (audioCtx.state === 'suspended') await audioCtx.resume();
      if (settled) return;
      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 2048;
      source.connect(analyser);
      const samples = new Uint8Array(analyser.fftSize);
      const mime = window.MediaRecorder?.isTypeSupported?.(PREFERRED_MIME) ? PREFERRED_MIME : '';
      recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size) chunks.push(event.data);
      };
      recorder.start(TICK_MS);
      timer = window.setInterval(() => {
        if (settled) return;
        elapsed += TICK_MS;
        const loud = levelOf(analyser, samples) >= SPEECH_LEVEL;
        if (!speechStarted) {
          if (loud) loudMs += TICK_MS;
          else loudMs = 0;
          if (loudMs >= SPEECH_START_MS) {
            speechStarted = true;
            // 왜: 말소리가 시작된 순간 표시창을 올리기 위해. 녹음 판단 숫자는 바꾸지 않는다
            onSpeechStart?.();
          }
          else if (elapsed >= waitSpeechMs) {
            settle('no_speech');
            return;
          }
        } else if (loud) quietMs = 0;
        else {
          quietMs += TICK_MS;
          if (quietMs >= SILENCE_END_MS) {
            settle('silence');
            return;
          }
        }
        if (elapsed >= MAX_MS) settle(speechStarted ? 'max' : 'no_speech');
      }, TICK_MS);
    }).catch((error) => failOut(micError(error)));
  });
}
