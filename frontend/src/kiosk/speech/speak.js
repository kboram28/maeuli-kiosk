// 문장을 소리로 읽는다. 주소는 /api/tts 그대로다.
// 키오스크 창만 부른다. 조종 창은 이 파일을 쓰지 않는다.
import { api } from '../../api/client';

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
  const list = (sentences || []).map((line) => String(line || '').trim()).filter(Boolean);
  const token = playToken;
  lastStopped = false;
  try {
    for (const text of list) {
      if (playToken !== token) return false;
      const res = await api('/api/tts', { method: 'POST', body: { text, speed: 1.0 } });
      if (playToken !== token) return false;
      const url = res?.url || res?.audio_url;
      if (!url) throw Object.assign(new Error('no audio'), { code: 'SPEECH_SYNTHESIS_FAILED' });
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
  }
}

/** 방금 speak 가 멈춤 버튼으로 끊긴 것인지. 실패 토스트와 구분한다. */
export function speakWasStopped() {
  return lastStopped;
}
