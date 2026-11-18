// @vitest-environment jsdom
// 왜(11/18): 확인창을 꺼도 음성 문장의 인식 id 는 /api/ai/chat 에 싣는다.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const recordOnce = vi.hoisted(() => vi.fn());
const postStt = vi.hoisted(() => vi.fn());
const postAiChat = vi.hoisted(() => vi.fn(async () => ({ response: '알겠어요', response_sentences: ['알겠어요'] })));

vi.mock('./micRecorder', () => ({
  recordOnce: (...args) => recordOnce(...args),
  finishNow: () => {},
}));

vi.mock('../../api/speech', () => ({
  postStt: (...args) => postStt(...args),
}));

vi.mock('../../api/kiosk', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, postAiChat: (...args) => postAiChat(...args) };
});

vi.mock('../ai/keywordConfig', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, KEYWORD_CONFIRM_ON: false };
});

vi.mock('../speech/announce', () => ({
  announce: () => Promise.resolve(true),
}));

vi.mock('../speech/speak', () => ({
  stopSpeaking: () => {},
  isSpeaking: () => false,
}));

import { setSessionToken } from '../../api/client';
import { armLoop, listen, stop } from './voiceLoop';

beforeEach(() => {
  stop();
  recordOnce.mockReset();
  postStt.mockReset();
  postAiChat.mockClear();
  setSessionToken('token');
  window.history.replaceState({}, '', '/?screen=A-05');
});

afterEach(() => {
  stop();
  setSessionToken(null);
});

describe('확인창을 끈 음성 인식 id', () => {
  it('확인창 없이 바로 보낼 때도 그 인식 id 를 싣는다', async () => {
    let n = 0;
    recordOnce.mockImplementation(() => {
      n += 1;
      if (n === 1) return Promise.resolve({ heardSpeech: true, reason: 'end', blob: new Blob(['a']) });
      return Promise.resolve({ heardSpeech: false, reason: 'aborted' });
    });
    postStt.mockResolvedValue({
      text: '공지 보여줘', confidence: 0.9, lowConfidence: false, sttTranscriptId: 'mock-stt-1',
    });
    armLoop();
    await listen();
    expect(postAiChat).toHaveBeenCalledWith(expect.objectContaining({
      message: '공지 보여줘',
      sttTranscriptId: 'mock-stt-1',
    }));
  });
});
