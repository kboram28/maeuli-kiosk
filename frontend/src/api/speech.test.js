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

  // 왜: BE 11/11 수정 — CLOVA 조각 신뢰도가 모두 null 이면 confidence 는 null, low_confidence 는 true 로 온다.
  // 숫자가 없어도 확인창으로 가야 하므로 lowConfidence 는 true 를 그대로 지킨다
  it('신뢰도 숫자가 없어도 low_confidence 가 true 면 확인이 필요하다고 돌려준다', async () => {
    api.mockResolvedValueOnce({
      text: '품앗이 신청할래',
      confidence: null,
      low_confidence: true,
      stt_transcript_id: 'mock-stt-3',
    });
    await expect(postStt(new Blob(['a']))).resolves.toEqual({
      text: '품앗이 신청할래',
      confidence: null,
      lowConfidence: true,
      sttTranscriptId: 'mock-stt-3',
    });
  });
});
