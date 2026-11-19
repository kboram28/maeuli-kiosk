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

  it('1쪽(page 0)도 body 에 page 를 싣는다', async () => {
    const { options } = await postAiChat({
      message: '첫 번째 공지 보여줘', screen: 'C-06', visibleIds: ['n-3'], page: 0, pageCount: 5,
    });
    expect(options.body).toEqual({
      message: '첫 번째 공지 보여줘', tts: false, screen: 'C-06',
      visible_ids: ['n-3'], page: 0, page_count: 5,
    });
  });

  it('지금 쪽 항목이 있으면 visible_ids·page·page_count 를 싣는다', async () => {
    const { options } = await postAiChat({
      message: '첫 번째 공지 보여줘', screen: 'C-06', visibleIds: ['n-3', 'n-1'], page: 2, pageCount: 5,
    });
    expect(options.body).toEqual({
      message: '첫 번째 공지 보여줘', tts: false, screen: 'C-06',
      visible_ids: ['n-3', 'n-1'], page: 2, page_count: 5,
    });
  });

  it('목록은 이번 쪽 ID 가 없으면 page 도 보내지 않는다', async () => {
    // 왜(11/11): 빈 목록은 currentScreenContext 가 page 를 null 로 준다. 그래서 예전과 같이 쪽 칸이 없다.
    const empty = await postAiChat({ message: '첫 번째', screen: 'C-06', visibleIds: [], page: null, pageCount: null });
    expect(empty.options.body).toEqual({ message: '첫 번째', tts: false, screen: 'C-06' });
    expect(empty.options.body).not.toHaveProperty('visible_ids');
    expect(empty.options.body).not.toHaveProperty('page');
    expect(empty.options.body).not.toHaveProperty('page_count');

    const missing = await postAiChat({ message: '첫 번째', screen: 'C-07', focusRecordId: null, focusVersionNo: null });
    expect(missing.options.body).toEqual({ message: '첫 번째', tts: false, screen: 'C-07' });
    expect(missing.options.body).not.toHaveProperty('visible_ids');
    expect(missing.options.body).not.toHaveProperty('page');
    expect(missing.options.body).not.toHaveProperty('page_count');
  });

  it('음성 인식 id 가 있으면 stt_transcript_id 를 싣는다', async () => {
    // 왜(11/18): 이 문장을 낸 /api/stt 의 id 를 대화 기록에 잇는다.
    const { options } = await postAiChat({ message: '공지 보여줘', screen: 'A-05', sttTranscriptId: 'mock-stt-1' });
    expect(options.body.stt_transcript_id).toBe('mock-stt-1');
  });

  it('음성 인식 id 가 없으면 칸 자체를 빼 둔다', async () => {
    const { options } = await postAiChat({ message: '안녕', screen: 'A-05' });
    expect(options.body).not.toHaveProperty('stt_transcript_id');
  });

  it('장바구니를 버렸으면 market_cart_cleared 를 싣는다', async () => {
    // 왜(11/19): F-02 [나가기] 뒤 첫 요청만. 화면이 없어도 보낸다.
    const { options } = await postAiChat({ message: '안녕', marketCartCleared: true });
    expect(options.body.market_cart_cleared).toBe(true);
    expect(options.body).not.toHaveProperty('screen');
  });

  it('장바구니를 안 버렸으면 market_cart_cleared 칸이 없다', async () => {
    const { options } = await postAiChat({ message: '안녕', screen: 'A-05' });
    expect(options.body).not.toHaveProperty('market_cart_cleared');
  });

  it('화면이 없어도 음성 인식 id 는 싣는다', async () => {
    // 왜(11/18): 인식 id 는 화면과 상관없는 값이라 screen 이 없어도 보낸다.
    const { options } = await postAiChat({ message: '공지 보여줘', sttTranscriptId: 'mock-stt-1' });
    expect(options.body).toEqual({ message: '공지 보여줘', tts: false, stt_transcript_id: 'mock-stt-1' });
    expect(options.body).not.toHaveProperty('screen');
  });

  it('항목 ID 없이 쪽만 있으면 page·page_count 만 싣는다', async () => {
    const { options } = await postAiChat({ message: '다음 장으로', screen: 'W-02', page: 0, pageCount: 2 });
    expect(options.body).toEqual({ message: '다음 장으로', tts: false, screen: 'W-02', page: 0, page_count: 2 });
    expect(options.body).not.toHaveProperty('visible_ids');
  });
});
