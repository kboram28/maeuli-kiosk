// 공지 읽어 주기. 주소는 /api/tts 그대로 두고, 이 화면에서만 부른다.
import { api } from './api/client';
import { recordPlayback } from './api/kiosk';

const AUDIO_FAILED = '소리가 나오지 않아요. 글씨로 보실 수 있어요.';

let currentAudio = null;
let playToken = 0;
let pendingReject = null;

export function audioFailedMessage() {
  return AUDIO_FAILED;
}

/** 읽고 있는 소리를 바로 끊는다. 실패 토스트는 띄우지 않는다. */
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

/**
 * 문장을 소리로 읽는다. 성공이면 true.
 * 502처럼 소리를 못 만들면 onFail 후 false. 멈춤은 false만 돌려 실패로 세지 않는다.
 */
export async function speakSentences(sentences, { onFail } = {}) {
  const token = playToken;
  try {
    for (const text of sentences) {
      if (playToken !== token) return false;
      const res = await api('/api/tts', { method: 'POST', body: { text, speed: 1.0 } });
      if (playToken !== token) return false;
      const url = res?.url || res?.audio_url;
      if (!url) throw Object.assign(new Error('no audio'), { code: 'SPEECH_SYNTHESIS_FAILED' });
      await playUrl(url, token);
    }
    return playToken === token;
  } catch (error) {
    if (error?.code === 'STOPPED' || playToken !== token) return false;
    onFail?.(error);
    return false;
  }
}

/** 재생 기록. 실패해도 읽기는 멈추지 않는다. */
async function logPlayback(noticeId, versionNo, event, sentenceIndex, errorCode) {
  try {
    const res = await recordPlayback(noticeId, {
      versionNo,
      event,
      sentenceIndex,
      errorCode,
    });
    return res;
  } catch (error) {
    console.warn('[playback] 기록 실패 — 읽기는 계속', error?.code);
    return null;
  }
}

function noticeSentences(notice) {
  const listed = Array.isArray(notice?.read_sentences) ? notice.read_sentences.filter(Boolean) : [];
  if (listed.length) return listed;
  if (notice?.easy_description) return [notice.easy_description];
  return [];
}

/**
 * 공지를 읽고 재생 기록을 남긴다.
 * 시작 start, 다 읽으면 complete, 멈춤 stop, 소리 실패 fail.
 * stop_required면 onChanged만 부르고 소리는 이미 끊긴 뒤다.
 */
export async function readNotice(notice, { noticeId, versionNo, isStopped, onChanged, onAudioFailed }) {
  const sentences = noticeSentences(notice);
  let index = 0;
  const first = await logPlayback(noticeId, versionNo, 'start', 0);
  if (first?.stop_required) {
    stopSpeaking();
    onChanged?.();
    return;
  }
  for (const sentence of sentences) {
    if (isStopped()) {
      await logPlayback(noticeId, versionNo, 'stop', index);
      return;
    }
    const ok = await speakSentences([sentence], {
      onFail: (error) => {
        logPlayback(noticeId, versionNo, 'fail', index, error?.code || 'SPEECH_SYNTHESIS_FAILED');
        onAudioFailed?.();
      },
    });
    if (isStopped()) {
      await logPlayback(noticeId, versionNo, 'stop', index);
      return;
    }
    if (!ok) return;
    index += 1;
  }
  const done = await logPlayback(noticeId, versionNo, 'complete', index);
  if (done?.stop_required) {
    stopSpeaking();
    onChanged?.();
  }
}
