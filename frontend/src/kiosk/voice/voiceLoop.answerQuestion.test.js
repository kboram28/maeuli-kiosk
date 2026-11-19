// @vitest-environment jsdom
// AI 확인 질문(E-08) 뒤 「응·아니」 한 번은 키워드창·[맞아요] 없이 바로 AI 에 간다 — 11/19 PM B안
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const recordOnce = vi.hoisted(() => vi.fn());
const postStt = vi.hoisted(() => vi.fn());
const postAiChat = vi.hoisted(() => vi.fn(async () => ({ response: '알겠습니다.', response_sentences: ['알겠습니다.'] })));
const mockKeywords = vi.hoisted(() => vi.fn(async (text) => ({ text, intent: null, keywords: [] })));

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
import { getKeywordBar } from '../ai/keywordStore';
import { armQuestion, currentQuestion } from '../ai/answerQuestion';
import { HELP_ID_KEY } from '../../kioskSession';
import { armLoop, listen, noteTouch, stop } from './voiceLoop';

// 첫 녹음 한 번만 말소리가 있고, 그 뒤는 듣기를 끝낸다
function speakOnce() {
  let n = 0;
  recordOnce.mockImplementation(() => {
    n += 1;
    if (n === 1) return Promise.resolve({ heardSpeech: true, reason: 'silence', blob: new Blob(['a']) });
    return Promise.resolve({ heardSpeech: false, reason: 'aborted' });
  });
}

function said(text, extra = {}) {
  postStt.mockResolvedValue({ text, confidence: 0.92, lowConfidence: false, sttTranscriptId: 'stt-1', ...extra });
}

beforeEach(() => {
  stop();
  recordOnce.mockReset();
  postStt.mockReset();
  postAiChat.mockClear();
  mockKeywords.mockClear();
  setSessionToken('token');
  window.sessionStorage.clear();
  window.history.replaceState({}, '', '/?screen=E-08');
  window.sessionStorage.setItem(HELP_ID_KEY, 'HR001');
  armQuestion({ kind: 'pumasi_apply', id: 'HR001', text: "'풀 뽑기' 품앗이에 지원하시겠어요?" });
});

afterEach(() => {
  stop();
  setSessionToken(null);
});

describe('지원 확인 질문 뒤 짧은 대답', () => {
  it('확실한 「응」은 키워드 없이 바로 AI 로 가고 「「응」으로 답했어요」를 보인다', async () => {
    speakOnce();
    said('응');
    armLoop();
    await listen();
    expect(mockKeywords).not.toHaveBeenCalled();
    expect(postAiChat).toHaveBeenCalledTimes(1);
    expect(postAiChat).toHaveBeenCalledWith(expect.objectContaining({ message: '응', sttTranscriptId: 'stt-1' }));
    expect(currentQuestion()).toBeNull(); // 소진
  });

  it('「아니」도 바로 간다', async () => {
    speakOnce();
    said('아니요');
    armLoop();
    await listen();
    expect(mockKeywords).not.toHaveBeenCalled();
    expect(postAiChat).toHaveBeenCalledWith(expect.objectContaining({ message: '아니요' }));
  });

  it('바로 보낸 직후 보이는 글', async () => {
    speakOnce();
    said('응');
    // AI 답이 오기 전에 표시를 본다
    let seen = '';
    postAiChat.mockImplementationOnce(async () => {
      seen = getKeywordBar().turn?.answeredLine || '';
      return { response: '알겠습니다.' };
    });
    armLoop();
    await listen();
    expect(seen).toBe('「응」으로 답했어요');
  });

  it('다른 말이 붙으면 기존 키워드 확인으로 간다(바로 보내지 않음)', async () => {
    speakOnce();
    said('응 그리고 우유도');
    armLoop();
    listen();
    await vi.waitFor(() => expect(getKeywordBar().pending).toBe(true));
    expect(mockKeywords).toHaveBeenCalled();
    expect(postAiChat).not.toHaveBeenCalled();
  });

  it('신뢰도를 모르면(숫자 없음) 기존 키워드 확인으로 간다', async () => {
    speakOnce();
    said('응', { confidence: null });
    armLoop();
    listen();
    await vi.waitFor(() => expect(getKeywordBar().pending).toBe(true));
    expect(postAiChat).not.toHaveBeenCalled();
  });

  it('질문 뒤 화면을 누르면 풀려 「응」도 기존 확인으로 간다', async () => {
    noteTouch();
    speakOnce();
    said('응');
    armLoop();
    listen();
    await vi.waitFor(() => expect(getKeywordBar().pending).toBe(true));
    expect(postAiChat).not.toHaveBeenCalled();
  });

  it('E-08 이 아니면 바로 보내지 않는다', async () => {
    window.history.replaceState({}, '', '/?screen=E-07');
    speakOnce();
    said('응');
    armLoop();
    listen();
    await vi.waitFor(() => expect(getKeywordBar().pending).toBe(true));
    expect(postAiChat).not.toHaveBeenCalled();
  });
});
