import { describe, expect, it, vi } from 'vitest';

vi.mock('./client', () => ({
  api: vi.fn(),
}));

import { api } from './client';
import { postStt } from './speech';

describe('postStt', () => {
  it('글자·신뢰도·낮은 신뢰도·기록 번호를 돌려준다', async () => {
    api.mockResolvedValueOnce({
      text: '  서비스 신청 마감이 언제야  ',
      confidence: 0.32,
      low_confidence: true,
      stt_transcript_id: 'mock-stt-1',
    });
    await expect(postStt(new Blob(['a']))).resolves.toEqual({
      text: '서비스 신청 마감이 언제야',
      confidence: 0.32,
      lowConfidence: true,
      sttTranscriptId: 'mock-stt-1',
    });
  });

  it('low_confidence 가 없으면 false 이고 기록 번호가 없으면 null 이다', async () => {
    api.mockResolvedValueOnce({ text: '이번 주 공지 알려줘' });
    await expect(postStt(new Blob(['a']))).resolves.toEqual({
      text: '이번 주 공지 알려줘',
      confidence: null,
      lowConfidence: false,
      sttTranscriptId: null,
    });
  });
});
