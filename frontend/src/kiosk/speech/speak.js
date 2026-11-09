// 문장을 소리로 읽는다. 서버 호출은 api/speech.js 만 거친다.
// 키오스크 창만 부른다. 듣기(voice)는 가져오지 않고, 말하는 중 신호만 보낸다.
import { AUDIO_ON } from '../../api/fallbackText';
import { postTts } from '../../api/speech';
import { SPEAKING, emit } from '../events';
import { applyElementVolume, resumeVolumeContext, setVolumeTarget } from './volume';

const AUDIO_FAILED = '소리가 나오지 않아요. 글씨로 보실 수 있어요.';

// 아주 짧은 무음. 첫 터치 때 재생해 크롬 자동재생 차단을 푼다.
const SILENT_WAV = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=';

// 숫자가 클수록 먼저 읽는다. 작은 순위는 큰 순위가 읽는 중이면 소리 없이 자막만 둔다.
export const SPEAK_PRIORITY = { screen: 0, normal: 1, ai: 2 };

let currentAudio = null;
let playToken = 0;
let pendingReject = null;
let unlocked = false;
let lastStopped = false;
// -1 이면 지금 읽는 소리가 없다.
let currentPriority = -1;
let currentAbort = null;

/** 첫 터치에서 한 번만 무음을 틀어 다음 재생이 막히지 않게 한다. */
export function unlockAudio() {
  if (unlocked) return;
  unlocked = true;
  // 4·5단계는 이 컨텍스트의 게인으로 키운다. 첫 터치에 한 번만 깨운다.
  resumeVolumeContext();
  const primer = new Audio(SILENT_WAV);
  primer.play().catch(() => {});
}

if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', unlockAudio, { capture: true, once: true });
}

function logSpeak(message, extra) {
  if (!import.meta.env.DEV) return;
  if (extra === undefined) console.debug(message);
  else console.debug(message, extra);
}

// 재생과 진행 중인 합성을 같이 끊는다. 토큰은 여기서 한 번만 올린다.
function cutCurrent() {
  const cutToken = playToken;
  const wasActive = currentPriority >= 0 || Boolean(currentAudio) || Boolean(pendingReject) || Boolean(currentAbort);
  // 왜: 소리만 멈추면 앞서 보낸 합성 결과가 늦게 와서 다시 겹친다. 10/15
  if (currentAbort) {
    currentAbort.abort();
    currentAbort = null;
  }
  if (currentAudio) {
    currentAudio.onended = null;
    currentAudio.onerror = null;
    currentAudio.pause();
    currentAudio.src = '';
    currentAudio = null;
    setVolumeTarget(null);
  }
  if (pendingReject) {
    const reject = pendingReject;
    pendingReject = null;
    reject(Object.assign(new Error('stopped'), { code: 'STOPPED' }));
  }
  playToken += 1;
  if (!wasActive) return;
  // 왜: 끊긴 소리가 그때의 마지막 토큰일 때만 멈춤으로 남긴다. 다음 멘트는 시작하며 이 표시를 지운다. 10/15
  lastStopped = true;
  logSpeak(`[speak] cut #${cutToken}`);
}

/**
 * 읽고 있는 소리를 바로 끊는다. 글자는 지우지 않는다.
 * 인자가 없으면 무조건 끊는다. 토큰을 넘기면 그 소리가 아직 마지막일 때만 끊는다.
 */
export function stopSpeaking(ownerToken = undefined) {
  // 왜: 화면이 닫힐 때 자기 소리만 끄려고. null 은 인자로 받지 않는다. 10/15
  if (ownerToken !== undefined && ownerToken !== playToken) return;
  cutCurrent();
  currentPriority = -1;
}

/** 확인·로그용. 지금 마지막 소리의 토큰. */
export function getPlayToken() {
  return playToken;
}

/** 지금 읽는 소리가 있는지. 끊긴 뒤 상태 표시를 끌지 말지 가릴 때 쓴다. */
export function isSpeaking() {
  return currentPriority >= 0;
}

function playUrl(url, token) {
  return new Promise((resolve, reject) => {
    if (playToken !== token) {
      reject(Object.assign(new Error('stopped'), { code: 'STOPPED' }));
      return;
    }
    const audio = new Audio(url);
    // 같은 주소의 /api/audio 라 게인으로 키워도 CORS 에 막히지 않는다.
    audio.crossOrigin = 'anonymous';
    currentAudio = audio;
    setVolumeTarget(audio);
    applyElementVolume(audio);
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
 * 멈춤·양보·취소면 false, 끝까지 읽으면 true.
 * onToken 은 첫 await 전에 동기적으로 호출된다.
 * onLine(i) 은 i번째 문장 소리를 틀기 바로 직전에 부른다. 화면이 「지금 읽는 줄」을 강조할 때 쓴다. 11/09
 */
export async function speak(sentences, { notify = true, priority = 'normal', onToken, onLine } = {}) {
  // 스위치는 여기만 본다. 꺼져 있으면 소리를 내지 않고, 자막은 announce 가 이미 띄웠다.
  if (!AUDIO_ON) {
    lastStopped = false;
    onToken?.(null);
    return true;
  }
  const list = (sentences || []).map((line) => String(line || '').trim()).filter(Boolean);
  if (!list.length) {
    lastStopped = false;
    onToken?.(null);
    return true;
  }
  const rank = SPEAK_PRIORITY[priority] ?? SPEAK_PRIORITY.normal;
  // 왜: AI가 화면을 먼저 옮기고 답을 읽는다(runAiTurn.js). 새 화면 멘트가 AI 답을 끊으면 안 된다. 10/15
  if (currentPriority >= 0 && rank < currentPriority) {
    logSpeak(`[speak] skip(${priority})`);
    onToken?.(null);
    return false;
  }
  cutCurrent();
  const token = playToken;
  currentPriority = rank;
  currentAbort = new AbortController();
  // 왜: 루프 도중 currentAbort 가 바뀌어도 이 멘트의 합성만 취소되게 신호를 고정한다. 10/15
  const abortSignal = currentAbort.signal;
  onToken?.(token);
  lastStopped = false;
  logSpeak(`[speak] start #${token} ${priority}`, list[0].slice(0, 10));
  let started = false;
  // 재생 중인 문장 다음 1개만 미리 합성해 둔다. 동시에 서버 요청은 이 하나뿐이다.
  let nextTask = null;
  // 만드는 즉시 실패를 받아 둔다. 차례가 오기 전에 거절돼도 콘솔에 unhandled rejection 이 나지 않는다.
  const beginTts = (text) => {
    const task = postTts(text, { speed: 1.0, signal: abortSignal });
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
      // 왜: 화면 강조가 소리와 같은 순간에 옮겨가게, 합성이 끝나고 틀기 직전에 알린다. 콜백 오류가 읽기를 끊지 않게 막는다. 11/09
      try { onLine?.(i); } catch { /* 화면 쪽 오류는 무시 */ }
      await playUrl(url, token);
    }
    return playToken === token;
  } catch (error) {
    // 왜: 끊기거나 합성 취소는 고장 토스트가 아니다. 이미 다음 토큰이면 멈춤 기록을 덮지 않는다. 10/15
    if (error?.code === 'STOPPED' || error?.code === 'ABORTED' || playToken !== token) {
      if (playToken === token) lastStopped = true;
      return false;
    }
    if (notify) showAudioToast();
    return false;
  } finally {
    // 왜: 다음 멘트가 이미 순위를 가져갔으면 그 순위를 지우지 않는다. 10/15
    if (playToken === token) {
      currentPriority = -1;
      currentAbort = null;
    }
    if (started) emit(SPEAKING, { on: false });
  }
}

/** 방금 speak 가 멈춤 버튼으로 끊긴 것인지. 실패 토스트와 구분한다. */
export function speakWasStopped() {
  return lastStopped;
}
