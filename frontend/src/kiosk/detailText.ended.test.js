// 11/25 끝난 소식 띠(noticeEndedBand) — Figma 07 S-05e1(신청 끝남)·S-05e2(이미 끝난 소식) 규칙 시험
import { describe, expect, it } from 'vitest';
import { noticeEndedBand } from './detailText';

const TODAY = '2026-11-25'; // 오늘을 고정해 날짜에 따라 결과가 바뀌지 않게 한다

describe('끝난 소식 띠', () => {
  it('행사일이 지났으면 「이미 끝난 소식이에요」(회색)다 — 신청 마감보다 앞선다', () => {
    expect(noticeEndedBand({ deadline: '2026-10-06', eventDate: '2026-10-05' }, TODAY)).toEqual({
      kind: 'ended',
      text: '이미 끝난 소식이에요 · 10월 5일에 열렸어요',
      speech: '이미 끝난 소식이에요.',
    });
  });

  it('신청 마감만 지나고 행사가 남았으면 「신청이 끝났어요」(살구색)다', () => {
    expect(noticeEndedBand({ deadline: '2026-11-20', eventDate: '2026-11-30' }, TODAY)).toEqual({
      kind: 'closed',
      text: '신청이 끝났어요 · 마감 11월 20일 (금)',
      speech: '신청이 끝난 소식이에요.',
    });
  });

  it('행사일이 없거나 not_stated 여도 마감이 지났으면 「신청이 끝났어요」다', () => {
    expect(noticeEndedBand({ deadline: '2026-11-24T18:00:00+09:00', eventDate: 'not_stated' }, TODAY)?.kind).toBe('closed');
    expect(noticeEndedBand({ deadline: '2026-11-24' }, TODAY)?.kind).toBe('closed');
  });

  it('마감 당일·행사 당일은 아직 끝난 것이 아니다 (띠 없음 → 기존 빨간 마감 줄)', () => {
    expect(noticeEndedBand({ deadline: TODAY, eventDate: TODAY }, TODAY)).toBe(null);
  });

  it('날짜가 하나도 없으면 띠가 없다', () => {
    expect(noticeEndedBand({}, TODAY)).toBe(null);
    expect(noticeEndedBand({ deadline: 'not_stated', eventDate: '' }, TODAY)).toBe(null);
  });
});
