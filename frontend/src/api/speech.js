// 소리 API 만 둔다. 화면은 이 파일을 직접 부르지 않고 speak · announce 를 거친다.
import { api } from './client';

/**
 * 문장 하나를 음성 파일로 바꾼다.
 * url 은 '/api/audio/…' 그대로 재생한다.
 * @param {string} text
 * @param {{ speed?: number, signal?: AbortSignal }} [options]
 * @returns {Promise<{ sentence?: string, url?: string, duration_ms?: number, audio_format?: string }>}
 */
export function postTts(text, { speed = 1.0, signal } = {}) {
  // 왜: 새 멘트가 앞 합성을 끊을 수 있게. 취소되면 api()가 code 'ABORTED' 를 던진다. 10/15
  return api('/api/tts', { method: 'POST', body: { text, speed }, signal });
}

const STT_WAIT_MS = 35000;

/**
 * 녹음 파일을 글자로 바꾼다. BE POST /api/stt, multipart 칸 이름은 audio.
 * 서버가 30초를 기다리므로 35초가 넘으면 이쪽에서 끊고 code 'STT_TIMEOUT' 을 던진다.
 * webm 은 그대로 보낸다. 서버가 소리 형식을 바꿔 CLOVA 로 넘긴다.
 * @param {Blob} blob
 * @param {{ signal?: AbortSignal }} [options]
 * @returns {Promise<{ text: string, confidence: number|null, lowConfidence: boolean, sttTranscriptId: string|null }>}
 */
export async function postStt(blob, { signal } = {}) {
  const body = new FormData();
  const file = new File([blob], 'mic.webm', { type: blob.type || 'audio/webm' });
  body.append('audio', file, 'mic.webm');
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), STT_WAIT_MS);
  const onAbort = () => timeout.abort();
  signal?.addEventListener('abort', onAbort);
  try {
    const res = await api('/api/stt', { method: 'POST', body, signal: timeout.signal });
    // 왜: BE 가 신뢰도 낮은 글자도 200 으로 주고 low_confidence 로 알린다(11/04 회신). 신뢰도 숫자가 없어도(null) low_confidence 가 true 면 확인창으로 간다(11/11 회신)
    return {
      text: String(res?.text || '').trim(),
      confidence: typeof res?.confidence === 'number' ? res.confidence : null,
      lowConfidence: res?.low_confidence === true,
      sttTranscriptId: res?.stt_transcript_id ?? null,
    };
  } catch (error) {
    if (error?.code === 'ABORTED' && !signal?.aborted) {
      throw Object.assign(new Error('stt timeout'), { code: 'STT_TIMEOUT' });
    }
    throw error;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}
