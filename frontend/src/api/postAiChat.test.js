// postAiChat 요청 본문 시험 — screen·focus_record_id·focus_version_no 를 BE 이름(snake_case)으로 싣는지 본다.
import { describe, expect, it, vi } from 'vitest';

// 실제 fetch 대신 보낸 값만 돌려준다
vi.mock('./client', () => ({
  api: vi.fn((path, options) => Promise.resolve({ path, options })),
  setSessionToken: vi.fn(),
}));

import { postAiChat } from './kiosk';

describe('postAiChat 본문', () => {
  it('화면 코드와 대상 ID 를 BE 이름으로 싣는다', async () => {
    const { path, options } = await postAiChat({
      message: '첫 번째 거 읽어 줘', threadId: 't1', sessionId: 's1', sessionToken: 'tok',
      screen: 'C-02', focusRecordId: 'n-17', focusVersionNo: 3,
    });
    expect(path).toBe('/api/ai/chat');
    expect(options.body).toEqual({
      message: '첫 번째 거 읽어 줘', tts: false, thread_id: 't1', session_id: 's1', session_token: 'tok',
      screen: 'C-02', focus_record_id: 'n-17', focus_version_no: 3,
    });
  });

  it('목록 화면은 screen 만, 대상 ID 는 빼고 보낸다', async () => {
    const { options } = await postAiChat({ message: '두 번째 거', screen: 'C-07', focusRecordId: null, focusVersionNo: null });
    expect(options.body).toEqual({ message: '두 번째 거', tts: false, screen: 'C-07' });
  });

  it('화면을 모르면(옛 호출) 예전과 같은 본문', async () => {
    const { options } = await postAiChat({ message: '안녕' });
    expect(options.body).toEqual({ message: '안녕', tts: false });
  });
});
