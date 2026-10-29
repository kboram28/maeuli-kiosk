// 10/29 AI 공지 분류 화면 이동 테스트
// 말로 「지자체 공지」「이장님 공지」「복지 소식」을 찾으면 백엔드(app/api/ai.py ACTION_SCREEN_MAP)가
// screen 을 C-06·C-07·W-01 로 보낸다. 프론트 표(aiScreenMap.js)에 없으면 화면이 안 움직이던 문제를 막는다.
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// ── 브라우저 흉내 ─────────────────────────────────────────────
// 테스트는 node 에서 돌아서 window 가 없다. screenFlow.js 가 불러오는 순간 주소(location)를 읽으므로
// import 보다 먼저 만들어 둔다(vi.hoisted 는 import 보다 먼저 실행된다).
vi.hoisted(() => {
  const store = new Map(); // sessionStorage 대신
  const target = new EventTarget(); // dispatchEvent·addEventListener 대신
  const win = {
    location: { href: 'http://kiosk.test/?screen=A-05', search: '?screen=A-05', pathname: '/', hash: '' },
    sessionStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
      clear: () => store.clear(),
    },
    history: {
      // goToScreen 이 바꾼 주소를 location 에 그대로 적는다.
      pushState: (_s, _t, url) => { const u = new URL(url, 'http://kiosk.test'); Object.assign(win.location, { href: u.href, search: u.search }); },
      replaceState: (_s, _t, url) => { const u = new URL(url, 'http://kiosk.test'); Object.assign(win.location, { href: u.href, search: u.search }); },
    },
    dispatchEvent: (e) => target.dispatchEvent(e),
    addEventListener: (...a) => target.addEventListener(...a),
    removeEventListener: (...a) => target.removeEventListener(...a),
  };
  globalThis.window = win;
  // node 에는 PopStateEvent 가 없어서 같은 모양으로 만든다.
  if (typeof globalThis.PopStateEvent === 'undefined') globalThis.PopStateEvent = class extends Event {};
});

// 소리·세션 종료는 이 테스트와 상관없으니 가짜로 바꾼다(서버·스피커를 부르지 않게).
vi.mock('../speech/speak', () => ({ stopSpeaking: () => {}, speak: () => {} }));
vi.mock('../session/endSession', () => ({ endSession: async () => {} }));

let handleAiResponse;
let aiResponseNeedsLook;
let AI_SCREEN_MAP;
let resolveScreen;
let isVillageNotice;

beforeAll(async () => {
  // window 를 만든 뒤에 불러온다.
  ({ handleAiResponse, aiResponseNeedsLook } = await import('./handleAiResponse'));
  ({ AI_SCREEN_MAP } = await import('./aiScreenMap'));
  ({ resolveScreen } = await import('../../screenFlow'));
  ({ isVillageNotice } = await import('../notice/noticeOrigin'));
});

// 지금 주소창의 ?screen= 값
const currentScreen = () => new URLSearchParams(window.location.search).get('screen');

beforeEach(() => {
  window.sessionStorage.clear(); // 매번 비회원·빈 상태로 시작
  window.history.replaceState({}, '', '/?screen=A-05'); // 홈에서 출발
});

// 백엔드 app/api/ai.py ACTION_SCREEN_MAP 의 공지 줄을 그대로 옮겨 적은 것(백엔드 코드는 불러오지 않는다).
const BACKEND_NOTICE_ROUTES = [
  { action: 'OPEN_LOCAL_GOV_NOTICE_LIST', screen: 'C-06', name: '지자체 공지 목록' },
  { action: 'OPEN_VILLAGE_HEAD_NOTICE_LIST', screen: 'C-07', name: '이장 공지 목록' },
  { action: 'OPEN_WELFARE_NOTICE_LIST', screen: 'W-01', name: '복지소식 목록' },
  { action: 'OPEN_NOTICE_LIST', screen: 'C-01', name: '공지 분류' },
  { action: 'ASK_NOTICE_SELECTION', screen: 'C-01', name: '공지 분류(되묻기)' },
];

describe('AI 공지 화면 표', () => {
  it.each(BACKEND_NOTICE_ROUTES)('$screen($name) 이 표에 있고 같은 코드 화면으로 풀린다', ({ screen }) => {
    const rule = AI_SCREEN_MAP[screen];
    expect(rule).toBeTruthy(); // 없으면 「표에 없는 화면」이라 이동을 안 한다
    expect(resolveScreen(rule.to)).toBe(screen); // Figma 이름(S-04h 등)이 그 화면으로 이어지는지
    expect(rule.member).toBe(false); // 공지·복지 목록은 비회원도 본다
  });
});

describe('AI 응답 → 공지 화면 이동 (비회원)', () => {
  it.each(BACKEND_NOTICE_ROUTES)('$action 이 오면 $screen 으로 간다', async ({ action, screen }) => {
    const moved = await handleAiResponse({ screen, action }, { fromAi: true });
    expect(moved).toBe(screen);
    expect(currentScreen()).toBe(screen);
  });

  it('지자체 공지를 보다가 이장님 공지를 찾으면 C-06 → C-07 로 바뀐다', async () => {
    await handleAiResponse({ screen: 'C-06', action: 'OPEN_LOCAL_GOV_NOTICE_LIST' }, { fromAi: true });
    expect(currentScreen()).toBe('C-06');
    await handleAiResponse({ screen: 'C-07', action: 'OPEN_VILLAGE_HEAD_NOTICE_LIST' }, { fromAi: true });
    expect(currentScreen()).toBe('C-07');
  });

  it('공지 내용을 답할 때 번호가 오면 그 공지 상세(C-02)로 연다 — 기존 동작 유지', async () => {
    const moved = await handleAiResponse(
      { screen: 'C-01', action: 'SHOW_NOTICE_ANSWER', notice_id: 'n-1', notice_version_no: 2 },
      { fromAi: true },
    );
    expect(moved).toBe('C-02');
    expect(window.sessionStorage.getItem('kiosk-notice-id')).toBe('n-1');
    expect(window.sessionStorage.getItem('kiosk-notice-version')).toBe('2');
  });

  it('번호 없이 SHOW_NOTICE_ANSWER 만 오면 공지 분류(C-01)로 간다 — 기존 동작 유지', async () => {
    expect(await handleAiResponse({ screen: 'C-01', action: 'SHOW_NOTICE_ANSWER' }, { fromAi: true })).toBe('C-01');
  });
});

describe('조종 창 표시', () => {
  it.each(BACKEND_NOTICE_ROUTES)('$action 은 「모르는 값」(주황색)으로 칠하지 않는다', ({ action, screen }) => {
    expect(aiResponseNeedsLook({ screen, action })).toBe(false);
  });
});

describe('목록 안에서 지자체·이장 나누기 (origin 기준)', () => {
  it('origin 이 VILLAGE_HEAD 일 때만 이장 공지다', () => {
    expect(isVillageNotice({ origin: { code: 'VILLAGE_HEAD', label: '이장님' } })).toBe(true);
    expect(isVillageNotice({ origin: { code: 'LOCAL_GOV', label: '지자체' } })).toBe(false);
  });
  it('주제(category)가 LOCAL 이어도 origin 이 지자체면 지자체 공지다', () => {
    expect(isVillageNotice({ category: { code: 'LOCAL' }, origin: { code: 'LOCAL_GOV' } })).toBe(false);
  });
  it('origin 이 없으면 지자체 공지 쪽으로 둔다', () => {
    expect(isVillageNotice({ title: '옛 공지' })).toBe(false);
  });
});
