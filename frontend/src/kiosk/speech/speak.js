// 문장을 소리로 읽는다. 서버 호출은 api/speech.js 만 거친다.
// 키오스크 창만 부른다. 듣기(voice)는 가져오지 않고, 말하는 중 신호만 보낸다.
import { AUDIO_ON } from '../../api/fallbackText';
import { postTts } from '../../api/speech';
import { SPEAKING, emit } from '../events';

const AUDIO_FAILED = '소리가 나오지 않아요. 글씨로 보실 수 있어요.';

// 아주 짧은 무음. 첫 터치 때 재생해 크롬 자동재생 차단을 푼다.
const SILENT_WAV = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=';

let currentAudio = null;
let playToken = 0;
let pendingReject = null;
let unlocked = false;
let lastStopped = false;

/** 첫 터치에서 한 번만 무음을 틀어 다음 재생이 막히지 않게 한다. */
export function unlockAudio() {
  if (unlocked) return;
  unlocked = true;
  const primer = new Audio(SILENT_WAV);
  primer.play().catch(() => {});
}

if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', unlockAudio, { capture: true, once: true });
}

/** 읽고 있는 소리를 바로 끊는다. 글자는 지우지 않는다. */
export function stopSpeaking() {
  playToken += 1;
  if (currentAudio) {
    currentAudio.onended = null;
    currentAudio.onerror = null;
    currentAudio.pause();
    currentAudio.src = '';
    currentAudio = null;
  }
  if (pendingReject) {
    const reject = pendingReject;
    pendingReject = null;
    reject(Object.assign(new Error('stopped'), { code: 'STOPPED' }));
  }
}

function playUrl(url, token) {
  return new Promise((resolve, reject) => {
    if (playToken !== token) {
      reject(Object.assign(new Error('stopped'), { code: 'STOPPED' }));
      return;
    }
    const audio = new Audio(url);
    currentAudio = audio;
    pendingReject = reject;
    const finish = (error) => {
      if (pendingReject === reject) pendingReject = null;
      if (currentAudio === audio) currentAudio = null;
      if (playToken !== token) {
        reject(Object.assign(new Error('stopped'), { code: 'STOPPED' }));
        return;
      }
      if (error) reject(error);
      else resolve();
    };
    audio.onended = () => finish(null);
    audio.onerror = () => finish(Object.assign(new Error('play'), { code: 'AUDIO_PLAY_FAILED' }));
    audio.play().catch((error) => finish(error));
  });
}

function showAudioToast() {
  window.dispatchEvent(new CustomEvent('kiosk-toast', { detail: { text: AUDIO_FAILED } }));
}

/**
 * 문장 배열을 차례로 읽는다.
 * notify 가 켜져 있으면 실패 토스트만 띄우고, 이미 보인 글자는 남긴다.
 * 멈춤이면 false, 끝까지 읽으면 true.
 */
export async function speak(sentences, { notify = true } = {}) {
  // 스위치는 여기만 본다. 꺼져 있으면 소리를 내지 않고, 자막은 announce 가 이미 띄웠다.
  if (!AUDIO_ON) {
    lastStopped = false;
    return true;
  }
  const list = (sentences || []).map((line) => String(line || '').trim()).filter(Boolean);
  if (!list.length) {
    lastStopped = false;
    return true;
  }
  const token = playToken;
  lastStopped = false;
  let started = false;
  // 재생 중인 문장 다음 1개만 미리 합성해 둔다. 동시에 서버 요청은 이 하나뿐이다.
  let nextTask = null;
  // 만드는 즉시 실패를 받아 둔다. 차례가 오기 전에 거절돼도 콘솔에 unhandled rejection 이 나지 않는다.
  const beginTts = (text) => {
    const task = postTts(text, { speed: 1.0 });
    task.catch(() => {});
    return task;
  };
  try {
    for (let i = 0; i < list.length; i += 1) {
      // 멈춘 뒤에는 미리 받은 결과도 재생하지 않고, 남은 문장도 새로 부르지 않는다.
      if (playToken !== token) return false;
      const task = nextTask || beginTts(list[i]);
      nextTask = null;
      let res;
      try {
        res = await task;
      } catch (error) {
        // 실패로 끝난 뒤 늦게 온 결과는 재생하지 않는다.
        if (playToken !== token) return false;
        throw error;
      }
      if (playToken !== token) return false;
      const url = res?.url || res?.audio_url;
      if (!url) throw Object.assign(new Error('no audio'), { code: 'SPEECH_SYNTHESIS_FAILED' });
      // 이번 문장을 틀기 직전에 바로 다음 문장만 합성을 시작한다.
      if (i + 1 < list.length) nextTask = beginTts(list[i + 1]);
      if (!started) {
        // 실제 재생 직전에만 켠다. 마이크가 이 소리를 자기 말로 받지 않게 한다.
        emit(SPEAKING, { on: true });
        started = true;
      }
      await playUrl(url, token);
    }
    return playToken === token;
  } catch (error) {
    if (error?.code === 'STOPPED' || playToken !== token) {
      lastStopped = true;
      return false;
    }
    if (notify) showAudioToast();
    return false;
  } finally {
    if (started) emit(SPEAKING, { on: false });
  }
}

/** 방금 speak 가 멈춤 버튼으로 끊긴 것인지. 실패 토스트와 구분한다. */
export function speakWasStopped() {
  return lastStopped;
}
