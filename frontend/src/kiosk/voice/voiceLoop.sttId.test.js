// @vitest-environment jsdom
// 왜(11/18): 음성으로 나온 문장만 /api/ai/chat 에 그 인식 id 를 싣는지 본다.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const recordOnce = vi.hoisted(() => vi.fn());
const postStt = vi.hoisted(() => vi.fn());
const postAiChat = vi.hoisted(() => vi.fn(async () => ({ response: '알겠어요', response_sentences: ['알겠어요'] })));
const mockKeywords = vi.hoisted(() => vi.fn(async (text) => ({
  text,
  intent: null,
  keywords: [],
  chips: [],
  confirm_text: '이 내용이 맞나요?',
})));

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

vi.mock('../ai/mockKeywords', () => ({
  mockKeywords: (...args) => mockKeywords(...args),
}));

vi.mock('../speech/announce', () => ({
  announce: () => Promise.resolve(true),
}));

vi.mock('../speech/speak', () => ({
  stopSpeaking: () => {},
  isSpeaking: () => false,
}));

import { setSessionToken } from '../../api/client';
import { confirmYes, getKeywordBar } from '../ai/keywordStore';
import { armLoop, listen, stop } from './voiceLoop';
import { runAiTurn } from '../ai/runAiTurn';

function speech() {
  return Promise.resolve({ heardSpeech: true, reason: 'end', blob: new Blob(['a']) });
}

function heardThenStop(times) {
  let n = 0;
  recordOnce.mockImplementation(() => {
    n += 1;
    if (n <= times) return speech();
    return Promise.resolve({ heardSpeech: false, reason: 'aborted' });
  });
}

beforeEach(() => {
  stop();
  recordOnce.mockReset();
  postStt.mockReset();
  postAiChat.mockClear();
  mockKeywords.mockReset();
  mockKeywords.mockImplementation(async (text) => ({
    text,
    intent: null,
    keywords: [],
    chips: [],
    confirm_text: '이 내용이 맞나요?',
  }));
  setSessionToken('token');
  window.history.replaceState({}, '', '/?screen=A-05');
});

afterEach(() => {
  stop();
  setSessionToken(null);
});

describe('음성 인식 id', () => {
  it('맞아요는 처음 인식 id 를 싣고 확인 대답 id 는 싣지 않는다', async () => {
    // 왜(11/18): 「맞아요」를 들은 인식은 message 가 아니다.
    heardThenStop(2);
    postStt
      .mockResolvedValueOnce({ text: '공지 보여줘', confidence: 0.9, lowConfidence: false, sttTranscriptId: 'mock-stt-1' })
      .mockResolvedValueOnce({ text: '맞아요', confidence: 0.9, lowConfidence: false, sttTranscriptId: 'mock-stt-yes' });
    armLoop();
    await listen();
    expect(postAiChat).toHaveBeenCalledWith(expect.objectContaining({
      message: '공지 보여줘',
      sttTranscriptId: 'mock-stt-1',
    }));
    expect(postAiChat.mock.calls[0][0].sttTranscriptId).not.toBe('mock-stt-yes');
  });

  it('다시 말해 고치면 새 인식 id 를 싣는다', async () => {
    // 왜(11/18): 날짜를 고친 문장은 그 새 인식에서 나왔다.
    heardThenStop(3);
    mockKeywords.mockImplementation(async (text) => ({
      text,
      intent: null,
      keywords: [],
      chips: [],
      confirm_text: '8일은 수요일이에요. 맞나요?',
      date_check: { text: '8일', date: '2026-11-08', said_weekday: '월요일', weekday: '수요일' },
    }));
    postStt
      .mockResolvedValueOnce({ text: '8일에 청소 도와줘', confidence: 0.9, lowConfidence: false, sttTranscriptId: 'mock-stt-old' })
      .mockResolvedValueOnce({ text: '아니요 11일', confidence: 0.9, lowConfidence: false, sttTranscriptId: 'mock-stt-new' })
      .mockResolvedValueOnce({ text: '맞아요', confidence: 0.9, lowConfidence: false, sttTranscriptId: 'mock-stt-yes' });
    armLoop();
    await listen();
    expect(postAiChat).toHaveBeenCalledWith(expect.objectContaining({
      message: '11일에 청소 도와줘',
      sttTranscriptId: 'mock-stt-new',
    }));
  });

  it('신뢰도가 낮아도 그 문장의 인식 id 를 싣는다', async () => {
    // 왜(11/18): 낮은 신뢰도도 맞아요로 보내는 문장은 처음 인식 id 를 쓴다.
    heardThenStop(1);
    postStt.mockResolvedValue({
      text: '공지 보여줘', confidence: 0.2, lowConfidence: true, sttTranscriptId: 'mock-stt-1',
    });
    armLoop();
    const running = listen();
    await vi.waitFor(() => expect(getKeywordBar().pending).toBe(true));
    confirmYes();
    await running;
    expect(postAiChat).toHaveBeenCalledWith(expect.objectContaining({
      message: '공지 보여줘',
      sttTranscriptId: 'mock-stt-1',
    }));
  });

  it('조종 창은 인식 id 를 싣지 않는다', async () => {
    await runAiTurn('글자로 입력', { source: 'operator' });
    expect(postAiChat).toHaveBeenCalledWith(expect.objectContaining({ sttTranscriptId: null }));
  });
});
