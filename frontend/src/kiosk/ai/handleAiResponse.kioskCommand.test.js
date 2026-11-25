// AI 가 보내는 키오스크 조작 명령(VOLUME_UP·VOLUME_DOWN·GO_BACK·GO_HOME)을 프론트가 받는지 본다.
import { beforeEach, describe, expect, it, vi } from 'vitest';

// node 환경이라 키오스크 창(window)을 작게 흉내 낸다 — reorder 시험과 같은 방식
vi.hoisted(() => {
  const store = new Map();
  const target = new EventTarget();
  const win = {
    location: { href: 'http://kiosk.test/?screen=E-02', search: '?screen=E-02', pathname: '/', hash: '' },
    sessionStorage: {
      getItem: (key) => (store.has(key) ? store.get(key) : null),
      setItem: (key, value) => store.set(key, String(value)),
      removeItem: (key) => store.delete(key),
      clear: () => store.clear(),
    },
    history: { pushState: () => {}, replaceState: () => {} },
    dispatchEvent: (event) => target.dispatchEvent(event),
    addEventListener: (...args) => target.addEventListener(...args),
    removeEventListener: (...args) => target.removeEventListener(...args),
  };
  globalThis.window = win;
  if (typeof globalThis.PopStateEvent === 'undefined') globalThis.PopStateEvent = class extends Event {};
});

vi.mock('../speech/speak', () => ({ stopSpeaking: () => {}, speak: () => {} }));
vi.mock('../session/endSession', () => ({ endSession: async () => {} }));

import { NEWS_SAVED, PAGE_TURN } from '../events';
import { getVolumeLevel, setVolumeLevel } from '../speech/volume';
import { setVoiceNavHandler } from '../menu/voiceNav';
import { getScreenFromUrl } from '../../screenFlow';
import { KNOWN_AI_ACTIONS } from './aiScreenMap';
import { aiResponseNeedsLook, handleAiResponse } from './handleAiResponse';

describe('AI 키오스크 조작 명령', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    setVolumeLevel(3); // 기본 3단계에서 시작
  });

  it('VOLUME_UP·VOLUME_DOWN 이 오면 소리를 한 칸씩 바꾸고 화면은 그대로 둔다', async () => {
    expect(await handleAiResponse({ action: 'VOLUME_UP', response: '소리를 키웠어요.' }, { fromAi: true })).toBe(null);
    expect(getVolumeLevel()).toBe(4);
    await handleAiResponse({ action: 'VOLUME_DOWN' }, { fromAi: true });
    await handleAiResponse({ action: 'VOLUME_DOWN' }, { fromAi: true });
    expect(getVolumeLevel()).toBe(2);
  });

  it('소리는 1~5단계를 넘지 않는다', async () => {
    setVolumeLevel(5);
    await handleAiResponse({ action: 'VOLUME_UP' }, { fromAi: true });
    expect(getVolumeLevel()).toBe(5);
  });

  it('GO_BACK·GO_HOME 이 오면 [뒤로]·[처음으로] 버튼과 같은 함수를 부른다', async () => {
    const fn = vi.fn(() => true);
    const off = setVoiceNavHandler(fn);
    await handleAiResponse({ action: 'GO_BACK' }, { fromAi: true });
    await handleAiResponse({ action: 'GO_HOME' }, { fromAi: true });
    expect(fn.mock.calls).toEqual([['back'], ['home']]);
    off();
  });

  it('네 이름 모두 조종 창이 「모르는 action」으로 칠하지 않는다', () => {
    for (const action of ['VOLUME_UP', 'VOLUME_DOWN', 'GO_BACK', 'GO_HOME']) {
      expect(KNOWN_AI_ACTIONS).toContain(action);
      expect(aiResponseNeedsLook({ action })).toBe(false);
    }
  });

  it('NEXT_PAGE 는 다음 쪽 신호를 한 번 보내고 화면은 그대로다', async () => {
    const seen = [];
    const handler = (event) => seen.push(event.detail);
    window.addEventListener(PAGE_TURN, handler);
    const before = getScreenFromUrl();
    expect(await handleAiResponse({ action: 'NEXT_PAGE', screen: null, response: '다음 장으로 갈게요.' }, { fromAi: true })).toBe(null);
    expect(seen).toEqual([{ dir: 1 }]);
    expect(getScreenFromUrl()).toBe(before);
    window.removeEventListener(PAGE_TURN, handler);
  });

  it('PREV_PAGE 는 이전 쪽 신호를 보낸다', async () => {
    const seen = [];
    const handler = (event) => seen.push(event.detail);
    window.addEventListener(PAGE_TURN, handler);
    expect(await handleAiResponse({ action: 'PREV_PAGE' }, { fromAi: true })).toBe(null);
    expect(seen).toEqual([{ dir: -1 }]);
    window.removeEventListener(PAGE_TURN, handler);
  });

  it('PAGE_EDGE 는 신호를 보내지 않고 화면도 옮기지 않는다', async () => {
    const seen = [];
    const handler = () => seen.push('turn');
    window.addEventListener(PAGE_TURN, handler);
    const before = getScreenFromUrl();
    expect(await handleAiResponse({ action: 'PAGE_EDGE', screen: null }, { fromAi: true })).toBe(null);
    expect(await handleAiResponse({ action: 'PAGE_EDGE', screen: 'C-06' }, { fromAi: true })).toBe(null);
    expect(seen).toEqual([]);
    expect(getScreenFromUrl()).toBe(before);
    window.removeEventListener(PAGE_TURN, handler);
  });

  // 왜(11/25 AI): 공지에서 잘못 들어온 말이면 NOTICE_UNCLEAR · screen null 로 온다 — 전에는 ASK_NOTICE_SELECTION 이라 C-01 로 이동했다
  it('NOTICE_UNCLEAR 는 화면을 옮기지 않고 모르는 action 도 아니다', async () => {
    const before = getScreenFromUrl();
    expect(await handleAiResponse(
      { action: 'NOTICE_UNCLEAR', screen: null, response: '제가 잘못 알아들었나 봐요. 어떤 소식이 필요하신지 다시 말씀해 주세요.' },
      { fromAi: true },
    )).toBe(null);
    expect(getScreenFromUrl()).toBe(before); // 보던 화면(C-02·C-08 등) 그대로
    expect(KNOWN_AI_ACTIONS).toContain('NOTICE_UNCLEAR');
    expect(aiResponseNeedsLook({ action: 'NOTICE_UNCLEAR', screen: null })).toBe(false); // 조종 창 주황색 아님
  });

  // 왜(11/25 AI ac55c71): C-02 에서 이전·다음 공지가 끝에 닿으면 NOTICE_NAV_EDGE · screen null — 전에는 ASK_NOTICE_SELECTION 이라 C-01 로 빠졌다
  it('NOTICE_NAV_EDGE 는 공지 상세 화면을 그대로 두고 모르는 action 도 아니다', async () => {
    const before = getScreenFromUrl();
    expect(await handleAiResponse(
      { action: 'NOTICE_NAV_EDGE', screen: null, response: '이 소식이 가장 최근에 올라온 마을 소식이에요.' },
      { fromAi: true },
    )).toBe(null);
    expect(getScreenFromUrl()).toBe(before); // C-02 그대로
    expect(KNOWN_AI_ACTIONS).toContain('NOTICE_NAV_EDGE');
    expect(aiResponseNeedsLook({ action: 'NOTICE_NAV_EDGE', screen: null })).toBe(false); // 조종 창 주황색 아님
  });

  // 왜(11/25 AI 654d671): 말로 소식 저장·저장 빼기 — 서버 저장은 AI 가 했다. 화면은 그대로, 버튼 글자만 맞추는 신호를 보낸다.
  it('SAVE_NEWS·UNSAVE_NEWS 는 화면을 옮기지 않고 저장 상태 신호(true·false)를 보낸다', async () => {
    const seen = [];
    const handler = (event) => seen.push(event.detail);
    window.addEventListener(NEWS_SAVED, handler);
    const before = getScreenFromUrl();
    expect(await handleAiResponse({ action: 'SAVE_NEWS', screen: null, response: '저장했어요.' }, { fromAi: true })).toBe(null);
    // screen 이 W-02 로 같이 와도 상세를 다시 읽거나 옮기지 않는다
    expect(await handleAiResponse({ action: 'UNSAVE_NEWS', screen: 'W-02', response: '저장한 소식에서 뺐어요.' }, { fromAi: true })).toBe(null);
    expect(seen).toEqual([{ saved: true }, { saved: false }]);
    expect(getScreenFromUrl()).toBe(before);
    window.removeEventListener(NEWS_SAVED, handler);
  });

  it('SAVE_NEWS_NO_TARGET 은 신호도 이동도 없이 안내만 읽는다', async () => {
    const seen = [];
    const handler = (event) => seen.push(event.detail);
    window.addEventListener(NEWS_SAVED, handler);
    const before = getScreenFromUrl();
    expect(await handleAiResponse({ action: 'SAVE_NEWS_NO_TARGET', screen: null }, { fromAi: true })).toBe(null);
    expect(seen).toEqual([]);
    expect(getScreenFromUrl()).toBe(before);
    window.removeEventListener(NEWS_SAVED, handler);
  });

  it('소식 저장 세 이름은 모르는 action 이 아니다', () => {
    for (const action of ['SAVE_NEWS', 'SAVE_NEWS_NO_TARGET', 'UNSAVE_NEWS']) {
      expect(KNOWN_AI_ACTIONS).toContain(action);
      expect(aiResponseNeedsLook({ action, screen: null })).toBe(false);
    }
  });

  it('쪽 넘기기 세 이름은 모르는 action 이 아니다', () => {
    for (const action of ['NEXT_PAGE', 'PREV_PAGE', 'PAGE_EDGE']) {
      expect(KNOWN_AI_ACTIONS).toContain(action);
      expect(aiResponseNeedsLook({ action })).toBe(false);
    }
  });
});
