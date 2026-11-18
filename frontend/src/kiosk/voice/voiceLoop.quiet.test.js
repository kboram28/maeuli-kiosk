// @vitest-environment jsdom
// 왜(11/18 목서버 3번): A-04 는 화면 시간으로 넘기므로, 무응답 재안내가 그보다 먼저 나오면 안 된다.
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const recordOnce = vi.hoisted(() => vi.fn());
const announce = vi.hoisted(() => vi.fn(() => Promise.resolve(true)));
const stopSpeaking = vi.hoisted(() => vi.fn());
const isSpeaking = vi.hoisted(() => vi.fn(() => false));

vi.mock('./micRecorder', () => ({
  recordOnce: (...args) => recordOnce(...args),
  finishNow: () => {},
}));

vi.mock('../speech/announce', () => ({
  announce: (...args) => announce(...args),
}));

vi.mock('../speech/speak', () => ({
  stopSpeaking: (...args) => stopSpeaking(...args),
  isSpeaking: () => isSpeaking(),
}));

import { setSessionToken } from '../../api/client';
import { VOICE_ARM } from '../events';
import { useVoiceLoop } from './useVoiceLoop';
import { armLoop, listen, loopPhase, requestListen, stop } from './voiceLoop';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

function silence() {
  return Promise.resolve({ heardSpeech: false, reason: 'silence' });
}

beforeEach(() => {
  stop();
  recordOnce.mockReset();
  announce.mockReset();
  announce.mockImplementation(() => Promise.resolve(true));
  stopSpeaking.mockReset();
  isSpeaking.mockReset();
  isSpeaking.mockReturnValue(false);
  setSessionToken('token');
  window.history.replaceState({}, '', '/?screen=A-04');
});

afterEach(() => {
  stop();
  setSessionToken(null);
});

describe('A-04 무응답', () => {
  it('V1 A-04 에서 듣기는 20초를 기다린다', async () => {
    // 왜(11/18 목서버 3번): 화면의 10초·15초보다 길게 기다려 재안내가 먼저 나오지 않게 한다.
    recordOnce.mockImplementation(() => new Promise(() => {}));
    armLoop();
    listen();
    await Promise.resolve();
    expect(recordOnce).toHaveBeenCalledWith(expect.objectContaining({ noSpeechMs: 20000 }));
  });

  it('V2 A-04 에서 말이 없으면 재안내 없이 다시 듣는다', async () => {
    // 왜(11/18 목서버 3번): 「말씀이 없으시면」을 읽으면 듣기가 다시 켜져 화면 시간이 처음부터 센다.
    let n = 0;
    recordOnce.mockImplementation(() => {
      n += 1;
      if (n === 1) return silence();
      return Promise.resolve({ heardSpeech: false, reason: 'aborted' });
    });
    armLoop();
    await listen();
    expect(n).toBe(2);
    expect(announce).not.toHaveBeenCalled();
  });

  it('V3 다른 화면은 재안내하고 두 번째는 쉰다', async () => {
    window.history.replaceState({}, '', '/?screen=A-05');
    recordOnce.mockImplementation(silence);
    armLoop();
    await listen();
    expect(announce).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenCalledWith(
      ['말씀이 없으시면', '화면을 눌러도 돼요.'],
      expect.anything(),
    );
    expect(recordOnce).toHaveBeenCalledTimes(2);
    requestListen();
    expect(recordOnce).toHaveBeenCalledTimes(2);
  });

  it('V5 말하는 중이면 다시 듣지 않고 말을 끊지 않는다', async () => {
    // 왜(11/18 목서버 재시험): 무응답 처리가 listen 을 부르면 stopSpeaking 이 막 시작한 선 멘트를 끊는다.
    isSpeaking.mockReturnValue(true);
    recordOnce.mockImplementation(() => {
      stopSpeaking.mockClear();
      return silence();
    });
    armLoop();
    await listen();
    expect(recordOnce).toHaveBeenCalledTimes(1);
    expect(stopSpeaking).not.toHaveBeenCalled();
    expect(loopPhase()).toBe('hold');
  });

  it('V6 말이 없으면 다시 듣는다', async () => {
    // 왜(11/18 목서버 재시험): 읽는 소리가 없을 때만 조용히 다시 듣는다.
    isSpeaking.mockReturnValue(false);
    let n = 0;
    recordOnce.mockImplementation(() => {
      n += 1;
      if (n === 1) return silence();
      return Promise.resolve({ heardSpeech: false, reason: 'aborted' });
    });
    armLoop();
    await listen();
    expect(n).toBe(2);
  });

  it('V4 듣기 고리 신호는 듣기를 켤 수 있게 한다', async () => {
    // 왜(11/18 목서버 1번): 로그인 확인 화면이 보낸 신호로 intent 가 run 이 되어야 requestListen 이 녹음을 시작한다.
    window.history.replaceState({}, '', '/?screen=A-05');
    recordOnce.mockImplementation(() => new Promise(() => {}));
    requestListen();
    expect(recordOnce).not.toHaveBeenCalled();
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => {
      root.render(createElement(() => {
        useVoiceLoop();
        return null;
      }));
    });
    act(() => { window.dispatchEvent(new Event(VOICE_ARM)); });
    await act(async () => { requestListen(); });
    expect(recordOnce).toHaveBeenCalled();
    await act(async () => { root.unmount(); });
    host.remove();
  });
});
