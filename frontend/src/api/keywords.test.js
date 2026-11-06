import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./client', () => ({
  api: vi.fn(),
}));

import { api } from './client';
import { chipsOfResponse, normalizeKeywords, postKeywords } from './keywords';

describe('키워드 정규화', () => {
  beforeEach(() => {
    api.mockReset();
  });

  it('chips 가 있으면 들은 말과 짐작한 말을 그대로 맞춘다', () => {
    const res = {
      keywords: [{ word: '배추', display: '배추', type: 'entity' }],
      chips: [
        { text: '배추 1포기', source: 'guessed', type: 'entity' },
        { text: '취소', source: 'heard', type: 'action' },
      ],
      confirm_text: '배추 맞아요?',
    };
    expect(normalizeKeywords(res, '배추 한 포기').chips).toEqual([
      { text: '배추 1포기', source: 'guessed', type: 'entity' },
    ]);
    expect(normalizeKeywords(res, '배추 한 포기').confirmText).toBe('배추 맞아요?');
  });

  it('keywords 만 있으면 들은 말 칩으로 바꾼다', () => {
    const chips = chipsOfResponse({
      keywords: [
        { word: '한 판', display: '1판', type: 'quantity' },
        { word: '취소', type: 'action' },
      ],
    });
    expect(chips).toEqual([{ text: '1판', source: 'heard', type: 'quantity' }]);
  });

  it('요청 본문에 지금 화면 코드를 같이 보낸다', async () => {
    api.mockResolvedValueOnce({});
    await postKeywords('배추', { screen: 'B-01' });
    expect(api).toHaveBeenCalledWith('/api/ai/keywords', expect.objectContaining({
      method: 'POST',
      body: { text: '배추', screen: 'B-01' },
      noAuth: true,
    }));
  });
});
