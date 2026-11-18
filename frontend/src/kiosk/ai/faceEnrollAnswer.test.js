// @vitest-environment jsdom
// 왜(11/17 A-04F): 얼굴 등록 제안의 「네·다음에·다시」와, 그 밖에서 다른 일을 시킬 때를 본다.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const postAiChat = vi.hoisted(() => vi.fn());
const announce = vi.hoisted(() => vi.fn(() => Promise.resolve(true)));

vi.mock('../../api/kiosk', () => ({
  postAiChat: (...args) => postAiChat(...args),
}));

vi.mock('../speech/announce', () => ({
  announce: (...args) => announce(...args),
}));

import { FACE_DECLINED_KEY } from '../../kioskSession';
import { getVolumeLevel, setVolumeLevel } from '../speech/volume';
import { KNOWN_AI_ACTIONS } from './aiScreenMap';
import { aiResponseNeedsLook, handleAiResponse } from './handleAiResponse';
import { runAiTurn } from './runAiTurn';

function screenNow() {
  return new URLSearchParams(window.location.search).get('screen');
}

beforeEach(() => {
  announce.mockClear();
  postAiChat.mockReset();
  sessionStorage.clear();
  window.history.replaceState({}, '', '/?screen=A-04');
});

describe('얼굴 등록 제안 대답', () => {
  it('F3 네 는 얼굴 등록 동의로 간다', async () => {
    const moved = await handleAiResponse({ action: 'FACE_ENROLL_YES', screen: 'A-07' }, { fromAi: true });
    expect(moved).toBe('A-07');
    expect(screenNow()).toBe('A-07');
  });

  it('F9 제안 중에 공지를 열면 등록 안 함으로 보고 인사 없이 공지로 간다', async () => {
    const moved = await handleAiResponse(
      { action: 'OPEN_NOTICE_LIST', screen: 'C-01' },
      { fromAi: true, sentScreen: 'A-04F' },
    );
    expect(sessionStorage.getItem(FACE_DECLINED_KEY)).toBe('1');
    expect(sessionStorage.getItem('kiosk-said-g00')).toBe('1');
    expect(sessionStorage.getItem('kiosk-said-g05')).toBe('1');
    expect(moved).toBe('C-01');
    expect(screenNow()).toBe('C-01');
  });

  it('F9b 소리를 키워도 등록 안 함으로 보지 않고 제안에 머문다', async () => {
    // 왜(11/18): 화면을 안 옮기는 답은 등록 표시를 바꾸지 않는다.
    setVolumeLevel(3);
    const moved = await handleAiResponse(
      { action: 'VOLUME_UP', screen: null },
      { fromAi: true, sentScreen: 'A-04F' },
    );
    expect(getVolumeLevel()).toBe(4);
    expect(sessionStorage.getItem(FACE_DECLINED_KEY)).toBeNull();
    expect(sessionStorage.getItem('kiosk-said-g00')).toBeNull();
    expect(moved).toBeNull();
    expect(screenNow()).toBe('A-04');
  });

  it('F9c 다시 듣기만 하는 답은 화면도 등록 표시도 그대로다', async () => {
    // 왜(11/18): screen 이 없으면 등록 안 함으로 보지 않는다.
    const moved = await handleAiResponse(
      { action: 'ERROR_RECOVERED', screen: null },
      { fromAi: true, sentScreen: 'A-04F' },
    );
    expect(moved).toBeNull();
    expect(screenNow()).toBe('A-04');
    expect(sessionStorage.getItem(FACE_DECLINED_KEY)).toBeNull();
  });

  it('F10 네 라는 답에 문장이 있어도 읽지 않는다', async () => {
    postAiChat.mockResolvedValue({
      action: 'FACE_ENROLL_YES',
      response: '아무 말',
      response_sentences: ['아무 말'],
    });
    await runAiTurn('네', { source: 'voice' });
    expect(announce).not.toHaveBeenCalled();
  });

  it('F10b 빈 다음에 답은 읽지 않고 경고도 없다', async () => {
    // 왜(11/18): 문장이 비어 있어도 선 멘트와 겹쳐 읽지 않는다.
    postAiChat.mockResolvedValue({
      action: 'FACE_ENROLL_NO',
      response: '',
      response_sentences: [],
      speech_sentences: null,
      audio: null,
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await runAiTurn('다음에', { source: 'voice' });
    expect(announce).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('F11 세 대답은 모르는 신호가 아니다', () => {
    for (const action of ['FACE_ENROLL_YES', 'FACE_ENROLL_NO', 'FACE_ENROLL_UNCLEAR']) {
      expect(KNOWN_AI_ACTIONS).toContain(action);
      expect(aiResponseNeedsLook({ action })).toBe(false);
    }
  });
});
