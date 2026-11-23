// @vitest-environment jsdom
// 동그라미 한 줄 안내 — A-09 내 정보·E-10 내 품앗이에서 동그라미를 누르면 말풍선 대신 안내 한 줄 (11/15 PM 확정 C안)
import { createElement } from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BUTTON_ONLY_HINT, BUTTON_ONLY_HINT_MS, VOICE_HINT_EVENT, VOICE_HINTS } from '../kiosk/ai/keywordConfig';
import { getKeywordBar, resetKeywordBar } from '../kiosk/ai/keywordStore';
import AiKeywordBar from './AiKeywordBar';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let root; let host;

async function mountAt(screen) {
  // 왜: 화면 코드는 주소 ?screen= 에서 읽는다
  window.history.replaceState(null, '', `/?screen=${screen}`);
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root.render(createElement(AiKeywordBar)); });
}
const fab = () => host.querySelector('.kw-fab');
const hint = () => host.querySelector('.kw-hint');
async function tap() {
  await act(async () => { fab().dispatchEvent(new MouseEvent('click', { bubbles: true })); });
}

beforeEach(() => {
  vi.useFakeTimers();
  // 왜: jsdom 에는 matchMedia 가 없다. 움직임 줄이기 검사(useReducedMotion)용으로 「끔」만 돌려준다
  window.matchMedia = window.matchMedia || (() => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});

describe('버튼만 쓰는 화면의 동그라미', () => {
  it.each(['A-09', 'E-10'])('%s: 누르면 안내 한 줄이 보이고 말풍선은 접힌 채다', async (screen) => {
    await mountAt(screen);
    expect(hint()).toBeNull();
    expect(fab().getAttribute('aria-disabled')).toBeNull(); // 왜: 눌러서 안내를 보는 버튼이라 꺼진 표시가 아니다
    await tap();
    expect(hint()?.textContent).toBe(BUTTON_ONLY_HINT);
    expect(host.querySelector('.kw-panel')).toBeNull();
    expect(getKeywordBar().open).toBe(false);
  });

  it('잠시 뒤 저절로 사라지고, 한 번 더 누르면 바로 숨는다', async () => {
    await mountAt('A-09');
    await tap();
    await act(async () => { vi.advanceTimersByTime(BUTTON_ONLY_HINT_MS); });
    expect(hint()).toBeNull();
    await tap();
    expect(hint()).not.toBeNull();
    await tap();
    expect(hint()).toBeNull();
  });

  it('다른 잠금 화면(회원가입 A-11)은 지금처럼 눌러도 아무것도 안 보인다', async () => {
    await mountAt('A-11');
    expect(fab().getAttribute('aria-disabled')).toBe('true');
    await tap();
    expect(hint()).toBeNull();
    expect(host.querySelector('.kw-panel')).toBeNull();
  });

  it('보통 화면(공지 C-01)은 지금처럼 말풍선이 펼쳐진다', async () => {
    await mountAt('C-01');
    await tap();
    expect(hint()).toBeNull();
    expect(getKeywordBar().open).toBe(true);
  });
});

// 11/23 UX-011 — 마이크 불가·쉼일 때 같은 한 줄 자리에 안내 (voiceLoop 가 VOICE_HINT_EVENT 로 알림)
describe('마이크 불가 · 쉼 한 줄 안내 (UX-011)', () => {
  // 왜: 키워드 말풍선 상태는 모듈 공용이라 앞 시험(C-01 펼침)이 남아 있으면 한 줄이 안 그려진다 → 접고 시작
  beforeEach(() => { resetKeywordBar(); });
  async function voiceHint(kind) {
    await act(async () => { window.dispatchEvent(new CustomEvent(VOICE_HINT_EVENT, { detail: { kind } })); });
  }
  it('보통 화면(홈 A-05): 마이크 불가 알림이면 한 줄이 보이고 4초 뒤 사라진다', async () => {
    await mountAt('A-05');
    await voiceHint('mic');
    expect(hint()?.textContent).toBe(VOICE_HINTS.mic);
    expect(getKeywordBar().open).toBe(false);          // 말풍선은 펼치지 않는다
    await act(async () => { vi.advanceTimersByTime(BUTTON_ONLY_HINT_MS); });
    expect(hint()).toBeNull();
  });
  it('쉼 알림이면 쉼 글자', async () => {
    await mountAt('D-01');
    await voiceHint('rest');
    expect(hint()?.textContent).toBe(VOICE_HINTS.rest);
  });
  // 11/23 15:49 PM 확정 A안 — 두 문장을 두 줄로(문장 사이 줄바꿈) · 두 줄 칸(kw-hint--two)
  it('마이크 불가·쉼 안내는 PM 확정 두 줄 글자와 두 줄 칸으로 그린다', async () => {
    expect(VOICE_HINTS.mic).toBe('마이크를 쓸 수 없어요.\n버튼을 눌러 주세요.');
    expect(VOICE_HINTS.rest).toBe('듣기를 잠시 멈췄어요.\n버튼을 눌러 주세요.');
    await mountAt('A-05');
    await voiceHint('mic');
    expect(hint()?.classList.contains('kw-hint--two')).toBe(true);
    await act(async () => { vi.advanceTimersByTime(BUTTON_ONLY_HINT_MS); });
    await voiceHint('rest');
    expect(hint()?.classList.contains('kw-hint--two')).toBe(true);
  });
  it('버튼만 쓰는 화면의 원래 한 줄(BUTTON_ONLY_HINT)은 두 줄 칸이 아니다', async () => {
    await mountAt('A-09');
    await tap();
    expect(hint()?.textContent).toBe(BUTTON_ONLY_HINT);
    expect(hint()?.classList.contains('kw-hint--two')).toBe(false);
  });
  it('모르는 알림은 무시한다', async () => {
    await mountAt('A-05');
    await voiceHint('nope');
    expect(hint()).toBeNull();
  });
  it('버튼만 쓰는 화면에서 쉼 알림 뒤 동그라미를 누르면 원래 「버튼을 눌러…」 글자로 돌아온다', async () => {
    await mountAt('A-09');
    await voiceHint('rest');
    expect(hint()?.textContent).toBe(VOICE_HINTS.rest);
    await tap();                                       // 한 번 누르면 숨김
    await tap();                                       // 다시 누르면 버튼만 사용 안내
    expect(hint()?.textContent).toBe(BUTTON_ONLY_HINT);
  });
});
