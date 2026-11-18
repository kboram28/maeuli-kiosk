// @vitest-environment jsdom
// 왜(11/17 선 멘트): 예전 A-04 는 5초 뒤 「바로 이동하기」였다.
// 이제는 선 멘트를 읽고 10초 동안 말·누름이 없으면 홈으로 가고, 버튼은 「메뉴 보기」다.
import { createElement, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { afterFaceStep } from '../guestAccess';
import { handleAiResponse } from '../kiosk/ai/handleAiResponse';
import { clearAiScreenCode, currentScreenContext } from '../kiosk/ai/screenContext';
import { clearIdleGreeting, hasIdleGreeted } from '../kiosk/face/idleGreeting';
import { ACTIVITY, AI_STATUS, VOICE_ARM } from '../kiosk/events';
import { FACE_NEED_LEAVE_KEY } from '../kiosk/face/faceConfig';
import {
  AFTER_LOGIN_KEY,
  FACE_DECLINED_KEY,
  FACE_REGISTERED_KEY,
  GREET_PENDING_KEY,
  GREETED_G04_KEY,
  IDENTITY_METHOD_KEY,
  MEMBER_NAME_KEY,
} from '../kioskSession';
import { useIdleFaceLogin } from '../kiosk/face/useIdleFaceLogin';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const announce = vi.hoisted(() => vi.fn(() => Promise.resolve(true)));
const faceStatus = vi.hoisted(() => ({ set() {} }));

vi.mock('../kiosk/face/faceConfig', async (importOriginal) => {
  const actual = await importOriginal();
  // 왜(11/17 선 멘트): 시험은 얼굴 스위치를 켠 것으로 본다. 번호 로그인만 등록 제안이 나온다.
  return { ...actual, FACE_ON: true };
});

vi.mock('../kiosk/speech/announce', () => ({
  announce: (...args) => announce(...args),
}));

vi.mock('../kiosk/face/useFaceCapture', async () => {
  const React = await import('react');
  return {
    useFaceCapture: () => {
      const [statusCode, setStatusCode] = React.useState('');
      faceStatus.set = setStatusCode;
      return { statusCode, start() {}, cancel() {} };
    },
  };
});

vi.mock('./PhotoShell', async () => {
  const React = await import('react');
  return { default: ({ children }) => React.createElement('div', null, children) };
});

import IdentityConfirmedScreen from './IdentityConfirmedScreen';

let root;
let host;

function screenNow() {
  return new URLSearchParams(window.location.search).get('screen');
}

function shown(text) {
  return host.textContent.includes(text);
}

async function renderScreen() {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root.render(createElement(IdentityConfirmedScreen));
  });
  // 왜(11/17 선 멘트): 읽기가 끝났다는 약속이 풀려야 10초 시계가 시작된다.
  await act(async () => {
    await Promise.resolve();
  });
}

async function press(label) {
  const button = [...host.querySelectorAll('button')].find((el) => el.textContent.includes(label));
  expect(button, label).toBeTruthy();
  const at = { bubbles: true, button: 0, clientX: 0, clientY: 0 };
  await act(async () => {
    button.dispatchEvent(new PointerEvent('pointerdown', at));
    button.dispatchEvent(new PointerEvent('pointerup', at));
    vi.advanceTimersByTime(300);
  });
}

function greetCall() {
  return announce.mock.calls.find((call) => call[1]?.listenAfter === true && String(call[0]).includes('안녕하세요'));
}

beforeEach(() => {
  announce.mockReset();
  announce.mockImplementation(() => Promise.resolve(true));
  sessionStorage.clear();
  clearIdleGreeting();
  clearAiScreenCode('A-04');
  // 왜(11/17 선 멘트): 빈 곳 누름이 첫 터치 무음 재생까지 간다. jsdom 에는 play 가 없다.
  HTMLMediaElement.prototype.play = () => Promise.resolve();
  vi.useFakeTimers();
  window.history.replaceState({}, '', '/?screen=A-04');
});

afterEach(() => {
  if (root) {
    act(() => { root.unmount(); });
  }
  host?.remove();
  root = null;
  host = null;
  vi.useRealTimers();
});

function member(name = '김영수') {
  sessionStorage.setItem(MEMBER_NAME_KEY, name);
}

describe('A-04 선 멘트', () => {
  it('G1 얼굴 로그인은 인사 문구를 읽고 끝나면 듣는다', async () => {
    member();
    sessionStorage.setItem(IDENTITY_METHOD_KEY, 'FACE');
    sessionStorage.setItem(AFTER_LOGIN_KEY, 'A-05');
    await renderScreen();
    expect(shown('김영수 님, 안녕하세요.')).toBe(true);
    expect(shown('무엇을 도와드릴까요?')).toBe(true);
    const call = greetCall();
    expect(call?.[1]).toMatchObject({
      listenAfter: true,
      speech: ['김영수 님, 안녕하세요.', '무엇을 도와드릴까요?'],
    });
  });

  it('G2 읽기가 끝난 뒤 10초에 홈으로 가고 9.9초에는 가지 않는다', async () => {
    member();
    sessionStorage.setItem(IDENTITY_METHOD_KEY, 'FACE');
    sessionStorage.setItem(AFTER_LOGIN_KEY, 'A-05');
    await renderScreen();
    await act(async () => { vi.advanceTimersByTime(9900); });
    expect(screenNow()).toBe('A-04');
    await act(async () => { vi.advanceTimersByTime(100); });
    expect(screenNow()).toBe('A-05');
  });

  it('G3 말소리가 시작되면 10초가 지나도 홈으로 가지 않는다', async () => {
    // 왜(11/18): 말소리 뒤에는 초만 멈춘다. 다시 듣기가 안 오면 10초가 지나도 홈으로 가지 않는다.
    member();
    sessionStorage.setItem(IDENTITY_METHOD_KEY, 'FACE');
    sessionStorage.setItem(AFTER_LOGIN_KEY, 'A-05');
    await renderScreen();
    act(() => { window.dispatchEvent(new Event(ACTIVITY)); });
    await act(async () => { vi.advanceTimersByTime(10000); });
    expect(screenNow()).toBe('A-04');
  });

  it('G3 빈 곳을 누르면 10초가 지나도 홈으로 가지 않는다', async () => {
    // 왜(11/18): 빈 곳 누름 뒤에는 초만 멈춘다. 다시 듣기가 안 오면 10초가 지나도 홈으로 가지 않는다.
    member();
    sessionStorage.setItem(IDENTITY_METHOD_KEY, 'FACE');
    sessionStorage.setItem(AFTER_LOGIN_KEY, 'A-05');
    await renderScreen();
    act(() => {
      window.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));
    });
    await act(async () => { vi.advanceTimersByTime(10000); });
    expect(screenNow()).toBe('A-04');
  });

  it('G11 다시 듣기가 켜지면 10초를 처음부터 센다', async () => {
    // 왜(11/18): 말소리·처리·읽기 동안은 세지 않고, 듣기가 다시 켜진 뒤 10초에 홈으로 간다.
    member();
    sessionStorage.setItem(IDENTITY_METHOD_KEY, 'FACE');
    sessionStorage.setItem(AFTER_LOGIN_KEY, 'A-05');
    await renderScreen();
    act(() => { window.dispatchEvent(new CustomEvent(AI_STATUS, { detail: { id: 'listen' } })); });
    await act(async () => { vi.advanceTimersByTime(3000); });
    act(() => { window.dispatchEvent(new Event(ACTIVITY)); });
    act(() => { window.dispatchEvent(new CustomEvent(AI_STATUS, { detail: { id: 'process' } })); });
    act(() => { window.dispatchEvent(new CustomEvent(AI_STATUS, { detail: { id: 'speak' } })); });
    act(() => { window.dispatchEvent(new CustomEvent(AI_STATUS, { detail: { id: 'listen' } })); });
    await act(async () => { vi.advanceTimersByTime(9900); });
    expect(screenNow()).toBe('A-04');
    await act(async () => { vi.advanceTimersByTime(100); });
    expect(screenNow()).toBe('A-05');
  });

  it('G12 인사 읽기가 실패해도 10초 뒤 홈으로 간다', async () => {
    // 왜(11/18): 읽기가 끊겨도 A-04 에 머물지 않게 10초를 센다.
    announce.mockImplementationOnce(() => Promise.resolve(false));
    member();
    sessionStorage.setItem(IDENTITY_METHOD_KEY, 'FACE');
    sessionStorage.setItem(AFTER_LOGIN_KEY, 'A-05');
    await renderScreen();
    await act(async () => { vi.advanceTimersByTime(10000); });
    expect(screenNow()).toBe('A-05');
  });

  it('G4 메뉴 보기를 누르면 홈으로 간다', async () => {
    member();
    sessionStorage.setItem(IDENTITY_METHOD_KEY, 'FACE');
    sessionStorage.setItem(AFTER_LOGIN_KEY, 'A-05');
    await renderScreen();
    await press('메뉴 보기');
    expect(screenNow()).toBe('A-05');
  });

  it('G5 번호 로그인 미등록은 제안이고 다음에 하면 인사로 바뀐다', async () => {
    member();
    sessionStorage.setItem(IDENTITY_METHOD_KEY, 'PIN');
    sessionStorage.setItem(FACE_REGISTERED_KEY, 'false');
    sessionStorage.setItem(AFTER_LOGIN_KEY, 'A-05');
    await renderScreen();
    expect(shown('다음부터 얼굴로')).toBe(true);
    expect(screenNow()).toBe('A-04');
    await press('다음에 할게요');
    expect(screenNow()).toBe('A-04');
    expect(shown('김영수 님, 안녕하세요.')).toBe(true);
  });

  it('G6 제안을 15초 두면 인사로 바뀐다', async () => {
    // 왜(11/18 목서버 2번): 제안 읽기가 끝나면 듣기가 없어도 15초를 센다.
    member();
    sessionStorage.setItem(IDENTITY_METHOD_KEY, 'PIN');
    sessionStorage.setItem(FACE_REGISTERED_KEY, 'false');
    sessionStorage.setItem(AFTER_LOGIN_KEY, 'A-05');
    await renderScreen();
    await act(async () => { vi.advanceTimersByTime(14900); });
    expect(shown('다음부터 얼굴로')).toBe(true);
    await act(async () => { vi.advanceTimersByTime(100); });
    expect(screenNow()).toBe('A-04');
    expect(shown('김영수 님, 안녕하세요.')).toBe(true);
  });

  it('G7 들어가려던 화면이 있으면 인사 없이 그 화면으로 간다', async () => {
    member();
    sessionStorage.setItem(IDENTITY_METHOD_KEY, 'FACE');
    sessionStorage.setItem(AFTER_LOGIN_KEY, 'D-01');
    await renderScreen();
    expect(screenNow()).toBe('D-01');
    expect(shown('김영수 님, 안녕하세요.')).toBe(false);
  });

  it('G8 제안 뒤 다음에 하면 들어가려던 화면으로 간다', async () => {
    member();
    sessionStorage.setItem(IDENTITY_METHOD_KEY, 'PIN');
    sessionStorage.setItem(FACE_REGISTERED_KEY, 'false');
    sessionStorage.setItem(AFTER_LOGIN_KEY, 'D-01');
    await renderScreen();
    expect(shown('다음부터 얼굴로')).toBe(true);
    await press('다음에 할게요');
    expect(screenNow()).toBe('D-01');
  });

  it('G9 인사에 들어오면 홈이 다시 읽지 않게 표시한다', async () => {
    member();
    sessionStorage.setItem(IDENTITY_METHOD_KEY, 'FACE');
    sessionStorage.setItem(AFTER_LOGIN_KEY, 'A-05');
    await renderScreen();
    expect(sessionStorage.getItem('kiosk-said-g00')).toBe('1');
    expect(sessionStorage.getItem('kiosk-said-g05')).toBe('1');
  });

  it('G10 선 멘트 대기 표시가 있으면 제안을 건너뛴다', async () => {
    member();
    sessionStorage.setItem(IDENTITY_METHOD_KEY, 'PIN');
    sessionStorage.setItem(FACE_REGISTERED_KEY, 'false');
    sessionStorage.setItem(GREET_PENDING_KEY, '1');
    await renderScreen();
    expect(shown('다음에 할게요')).toBe(false);
    expect(shown('김영수 님, 안녕하세요.')).toBe(true);
    await act(async () => { vi.advanceTimersByTime(1); });
    expect(sessionStorage.getItem(GREET_PENDING_KEY)).toBeNull();
  });
});

describe('afterFaceStep', () => {
  it('A3 들어가려던 화면이 A-09 이면 그 화면으로 간다', () => {
    sessionStorage.setItem(AFTER_LOGIN_KEY, 'A-09');
    afterFaceStep();
    expect(screenNow()).toBe('A-09');
    expect(sessionStorage.getItem(AFTER_LOGIN_KEY)).toBeNull();
  });

  it('갈 곳이 없고 아직 인사를 안 들었으면 A-04 로 보낸다', () => {
    afterFaceStep();
    expect(screenNow()).toBe('A-04');
    expect(sessionStorage.getItem(GREET_PENDING_KEY)).toBe('1');
  });

  it('A1 비회원 인사만 들었으면 선 멘트로 보낸다', () => {
    // 왜(11/18 목서버 4번): 예전 시험은 kiosk-said-g00 을 선 멘트로 봤다. 비회원 홈 인사와 겹쳐 홈으로 가 버려, g04 만 본다.
    sessionStorage.setItem('kiosk-said-g00', '1');
    afterFaceStep();
    expect(screenNow()).toBe('A-04');
    expect(sessionStorage.getItem(GREET_PENDING_KEY)).toBe('1');
  });

  it('A2 선 멘트를 들었으면 홈으로 간다', () => {
    // 왜(11/18 목서버 4번): 로그인 뒤 선 멘트는 kiosk-said-g04 다.
    sessionStorage.setItem(GREETED_G04_KEY, '1');
    sessionStorage.setItem(AFTER_LOGIN_KEY, 'A-05');
    afterFaceStep();
    expect(screenNow()).toBe('A-05');
    expect(sessionStorage.getItem(GREET_PENDING_KEY)).toBeNull();
  });
});

function offerPin(after = 'A-05') {
  member();
  sessionStorage.setItem(IDENTITY_METHOD_KEY, 'PIN');
  sessionStorage.setItem(FACE_REGISTERED_KEY, 'false');
  sessionStorage.setItem(AFTER_LOGIN_KEY, after);
}

function listenNow() {
  act(() => { window.dispatchEvent(new CustomEvent(AI_STATUS, { detail: { id: 'listen' } })); });
}

describe('A-04F 얼굴 등록 제안 대답', () => {
  it('G13 제안 읽기가 실패해도 듣기가 없으면 15초 뒤 인사로 간다', async () => {
    // 왜(11/18 목서버 2번): 듣기가 안 켜져도 읽기가 끝나면 15초를 센다.
    announce.mockImplementationOnce(() => Promise.resolve(false));
    offerPin();
    await renderScreen();
    await act(async () => { vi.advanceTimersByTime(15000); });
    expect(shown('김영수 님, 안녕하세요.')).toBe(true);
  });

  it('G14 제안·인사·바로 이동은 읽기보다 먼저 듣기 고리를 켠다', async () => {
    // 왜(11/18 목서버 1번): announce 의 listenAfter 보다 고리가 먼저 켜져 있어야 듣기가 무시되지 않는다.
    const order = [];
    const onArm = () => order.push('arm');
    window.addEventListener(VOICE_ARM, onArm);
    announce.mockImplementation(() => {
      order.push('announce');
      return Promise.resolve(true);
    });
    try {
      offerPin();
      await renderScreen();
      expect(order[0]).toBe('arm');
      expect(order.indexOf('announce')).toBeGreaterThan(0);
      act(() => { root.unmount(); });
      order.length = 0;
      member();
      sessionStorage.setItem(IDENTITY_METHOD_KEY, 'FACE');
      sessionStorage.setItem(AFTER_LOGIN_KEY, 'A-05');
      await renderScreen();
      expect(order[0]).toBe('arm');
      expect(order.indexOf('announce')).toBeGreaterThan(0);
      act(() => { root.unmount(); });
      order.length = 0;
      member();
      sessionStorage.setItem(IDENTITY_METHOD_KEY, 'FACE');
      sessionStorage.setItem(AFTER_LOGIN_KEY, 'D-01');
      await renderScreen();
      expect(order).toEqual(['arm']);
      expect(screenNow()).toBe('D-01');
    } finally {
      window.removeEventListener(VOICE_ARM, onArm);
    }
  });

  it('G15 인사에 들어오면 선 멘트를 들었다고 남긴다', async () => {
    // 왜(11/18 목서버 4번): 홈이 다시 읽지 않는 g00 과 별도로 선 멘트 표시를 남긴다.
    member();
    sessionStorage.setItem(IDENTITY_METHOD_KEY, 'FACE');
    sessionStorage.setItem(AFTER_LOGIN_KEY, 'A-05');
    await renderScreen();
    expect(sessionStorage.getItem(GREETED_G04_KEY)).toBe('1');
  });

  it('F1 제안 중에는 A-04F 를 보내고 인사가 되면 A-04 다', async () => {
    offerPin();
    await renderScreen();
    expect(currentScreenContext().screen).toBe('A-04F');
    await press('다음에 할게요');
    expect(currentScreenContext().screen).toBe('A-04');
  });

  it('F2 다른 주소에서는 A-04F 가 붙지 않는다', async () => {
    offerPin();
    await renderScreen();
    expect(currentScreenContext().screen).toBe('A-04F');
    window.history.replaceState({}, '', '/?screen=D-01');
    expect(currentScreenContext().screen).toBe('D-01');
  });

  it('F4 다음에 라는 말은 인사로 바꾸고 등록 안 함으로 남긴다', async () => {
    offerPin();
    await renderScreen();
    await act(async () => { await handleAiResponse({ action: 'FACE_ENROLL_NO' }); });
    expect(sessionStorage.getItem(FACE_DECLINED_KEY)).toBe('1');
    expect(screenNow()).toBe('A-04');
    expect(shown('김영수 님, 안녕하세요.')).toBe(true);
  });

  it('F5 들어가려던 화면이 있으면 다음에 라는 말은 그 화면으로 간다', async () => {
    offerPin('D-01');
    await renderScreen();
    await act(async () => { await handleAiResponse({ action: 'FACE_ENROLL_NO' }); });
    expect(screenNow()).toBe('D-01');
    expect(shown('김영수 님, 안녕하세요.')).toBe(false);
  });

  it('F6 알아듣지 못하면 그대로 있고 15초를 다시 센다', async () => {
    offerPin();
    await renderScreen();
    listenNow();
    await act(async () => { vi.advanceTimersByTime(10000); });
    await act(async () => { await handleAiResponse({ action: 'FACE_ENROLL_UNCLEAR' }); });
    expect(screenNow()).toBe('A-04');
    expect(shown('다음부터 얼굴로')).toBe(true);
    await act(async () => { vi.advanceTimersByTime(14900); });
    expect(shown('다음부터 얼굴로')).toBe(true);
    await act(async () => { vi.advanceTimersByTime(100); });
    expect(shown('김영수 님, 안녕하세요.')).toBe(true);
  });

  it('F7 듣기 시작 14.9초에는 그대로고 15초에 인사로 간다', async () => {
    offerPin();
    await renderScreen();
    listenNow();
    await act(async () => { vi.advanceTimersByTime(14900); });
    expect(shown('다음부터 얼굴로')).toBe(true);
    await act(async () => { vi.advanceTimersByTime(100); });
    expect(shown('김영수 님, 안녕하세요.')).toBe(true);
  });

  it('F8 말소리가 나면 15초를 멈추고 다시 들은 뒤 15초에 인사로 간다', async () => {
    offerPin();
    await renderScreen();
    listenNow();
    await act(async () => { vi.advanceTimersByTime(10000); });
    act(() => { window.dispatchEvent(new Event(ACTIVITY)); });
    await act(async () => { vi.advanceTimersByTime(15000); });
    expect(shown('다음부터 얼굴로')).toBe(true);
    listenNow();
    await act(async () => { vi.advanceTimersByTime(15000); });
    expect(shown('김영수 님, 안녕하세요.')).toBe(true);
  });
});

function Probe() {
  const lockRef = useRef(false);
  useIdleFaceLogin({ enabled: true, lockRef });
  return null;
}

describe('대기 화면 첫 인사', () => {
  it('I1 자리를 떠나기 전에는 인사를 읽지 않는다', async () => {
    // 왜(11/18 목서버 5번): 재로그인이 막힌 동안은 G-00 도 읽지 않고, 읽었다고 표시하지도 않는다.
    sessionStorage.setItem(FACE_NEED_LEAVE_KEY, '1');
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => { root.render(createElement(Probe)); });
    await act(async () => { faceStatus.set('HOLDING'); });
    expect(announce).not.toHaveBeenCalled();
    expect(hasIdleGreeted()).toBe(false);
  });

  it('I2 HOLDING 이 두 번이어도 G-00 은 한 번이고, 자리 비움 뒤엔 다시 읽는다', async () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => { root.render(createElement(Probe)); });
    await act(async () => { faceStatus.set('HOLDING'); });
    await act(async () => { faceStatus.set('SEARCHING'); });
    await act(async () => { faceStatus.set('HOLDING'); });
    const greetings = () => announce.mock.calls.filter((call) => call[1]?.listenAfter === false);
    expect(greetings()).toHaveLength(1);
    expect(greetings()[0][0]).toEqual(['안녕하세요?', '무엇을 도와드릴까요?']);
    expect(greetings()[0][1]).toMatchObject({ listenAfter: false });
    await act(async () => { faceStatus.set('NO_FACE'); });
    await act(async () => { vi.advanceTimersByTime(2000); });
    await act(async () => { faceStatus.set('HOLDING'); });
    expect(greetings()).toHaveLength(2);
  });
});
