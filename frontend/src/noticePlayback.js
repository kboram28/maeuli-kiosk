// 공지 읽어 주기. 소리 재생은 kiosk/speech/speak.js 한 곳만 쓴다.
import { recordPlayback } from './api/kiosk';
import { speak, speakWasStopped, stopSpeaking } from './kiosk/speech/speak';

const AUDIO_FAILED = '소리가 나오지 않아요. 글씨로 보실 수 있어요.';

export function audioFailedMessage() {
  return AUDIO_FAILED;
}

export { stopSpeaking };

/**
 * 문장을 소리로 읽는다. 성공이면 true.
 * 공지 화면은 실패 토스트를 스스로 띄우므로 여기서는 다시 띄우지 않는다.
 */
export async function speakSentences(sentences, { onFail } = {}) {
  const ok = await speak(sentences, { notify: false });
  if (!ok && !speakWasStopped()) onFail?.();
  return ok;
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
