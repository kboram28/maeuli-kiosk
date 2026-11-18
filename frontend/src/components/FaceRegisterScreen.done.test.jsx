// @vitest-environment jsdom
// 11/18 S-34d 시안: 얼굴 등록 끝 화면 문구 시험.
// 「읽기가 끝나면 원래 보던 화면으로 이동해요」 줄이 화면에 없고, 남은 두 줄과 [확인]은 그대로인지 본다.
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// 카메라 대신: start() 를 부르면 바로 얼굴 숫자를 넘겨 저장까지 가게 한다.
let capturedOnEmbedding = null;
vi.mock('../kiosk/face/useFaceCapture', () => ({
  useFaceCapture: ({ onEmbedding }) => {
    capturedOnEmbedding = onEmbedding;
    return {
      phase: 'capturing',
      statusCode: '',
      progress: 0,
      step: 'front',
      start: () => {},
      cancel: () => {},
    };
  },
}));
// 저장은 성공으로 돌려준다.
vi.mock('../api/kiosk', () => ({ registerFace: vi.fn(async () => ({ registered: true })) }));
// 동의 화면을 거친 것으로 본다.
vi.mock('../kiosk/face/consentDraft', () => ({ readConsentDraft: () => ({ ok: true }), clearConsentDraft: () => {} }));
// 소리·화면 이동은 이 시험과 관계없어 막는다.
vi.mock('../kiosk/speech/announce', async (importOriginal) => ({ ...(await importOriginal()), announce: () => {}, useSpokenLines: () => {} }));
vi.mock('../guestAccess', async (importOriginal) => ({ ...(await importOriginal()), afterFaceStep: vi.fn(), reopenIdentity: vi.fn() }));
vi.mock('../screenFlow', async (importOriginal) => ({ ...(await importOriginal()), goToScreen: vi.fn() }));

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import FaceRegisterScreen from './FaceRegisterScreen';
import { IDENTITY_METHOD_KEY } from '../kioskSession';

describe('A-08 얼굴 등록 끝 화면 (S-34d)', () => {
  beforeEach(() => {
    capturedOnEmbedding = null;
    window.sessionStorage.setItem(IDENTITY_METHOD_KEY, 'PIN'); // 번호로 들어온 세션만 등록할 수 있다
  });
  let root = null;
  let host = null;
  afterEach(() => {
    act(() => root?.unmount());
    host?.remove();
    window.sessionStorage.clear();
  });

  it('D1 「원래 보던 화면으로 이동해요」 줄이 없고, 안내 두 줄과 [확인]은 있다', async () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    act(() => {
      root.render(createElement(FaceRegisterScreen, { fontSizeMode: 'normal', onToggleFontSize: () => {} }));
    });
    // 얼굴 숫자가 들어왔다고 보고 저장을 끝낸다.
    await act(async () => { await capturedOnEmbedding([0.1, 0.2]); });

    const done = host.querySelector('[aria-label="얼굴 등록 완료"]');
    expect(done).toBeTruthy();
    expect(done.textContent).not.toContain('원래 보던 화면');
    expect(done.textContent).toContain('다음부터 카메라만 보시면 돼요');
    expect(done.textContent).toContain('얼굴 지우기');
    // 문구 줄은 이제 두 줄뿐이다.
    expect(done.querySelectorAll('.photo-reg-done-line')).toHaveLength(2);
    expect(done.textContent).toContain('확인');
  });
});
