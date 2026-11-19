// @vitest-environment jsdom
// 왜(11/19): F-02 [나가기] 표시는 성공한 첫 AI 요청에만 실리고, 실패하면 다음 요청에 남는다.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const postAiChat = vi.hoisted(() => vi.fn());
const announce = vi.hoisted(() => vi.fn(() => Promise.resolve(true)));

vi.mock('../../api/kiosk', () => ({
  postAiChat: (...args) => postAiChat(...args),
}));

vi.mock('../speech/announce', () => ({
  announce: (...args) => announce(...args),
}));

vi.mock('./handleAiResponse', () => ({
  handleAiResponse: vi.fn(async () => null),
  aiResponseNeedsLook: () => false,
}));

import { MARKET_CART_CLEARED_KEY } from '../../kioskSession';
import { runAiTurn } from './runAiTurn';

beforeEach(() => {
  announce.mockClear();
  postAiChat.mockReset();
  window.sessionStorage.clear();
  window.history.replaceState({}, '', '/?screen=A-05');
});

describe('공동구매 장바구니를 버렸다는 표시', () => {
  it('있으면 첫 요청에 실리고, 응답 뒤 지워져 두 번째 요청에는 없다', async () => {
    window.sessionStorage.setItem(MARKET_CART_CLEARED_KEY, '1');
    postAiChat.mockResolvedValue({ response: '알겠어요', response_sentences: ['알겠어요'] });

    await runAiTurn('계란 두 개');
    expect(postAiChat).toHaveBeenCalledTimes(1);
    expect(postAiChat.mock.calls[0][0].marketCartCleared).toBe(true);
    expect(window.sessionStorage.getItem(MARKET_CART_CLEARED_KEY)).toBeNull();

    await runAiTurn('다음 말');
    expect(postAiChat).toHaveBeenCalledTimes(2);
    expect(postAiChat.mock.calls[1][0].marketCartCleared).toBe(false);
  });

  it('요청이 실패하면 표시가 남는다', async () => {
    window.sessionStorage.setItem(MARKET_CART_CLEARED_KEY, '1');
    postAiChat.mockRejectedValue(new Error('fail'));

    await runAiTurn('계란 두 개');
    expect(postAiChat.mock.calls[0][0].marketCartCleared).toBe(true);
    expect(window.sessionStorage.getItem(MARKET_CART_CLEARED_KEY)).toBe('1');
  });
});
