import { describe, expect, it } from 'vitest';
import { formatDeadlineCountdown, formatMarketSummary } from './marketSummary';

const visit = { visit_date: '2026-10-01' };

describe('formatMarketSummary', () => {
  it('방문 3일 전 18시 전이면 마감까지 남은 날과 방문일을 보여 준다', () => {
    const now = new Date('2026-09-26T10:00:00+09:00');
    expect(formatMarketSummary(visit, now)).toEqual(['마감 2일 전', '10월 1일 방문']);
  });

  it('마감 당일 18시 전이면 오늘 마감이다', () => {
    const now = new Date('2026-09-28T17:59:00+09:00');
    expect(formatMarketSummary(visit, now)).toEqual(['오늘 마감', '10월 1일 방문']);
  });

  it('마감 시각이 지나면 방문일만 남긴다', () => {
    const now = new Date('2026-09-28T18:00:00+09:00');
    expect(formatMarketSummary(visit, now)).toEqual(['10월 1일 방문']);
  });

  it('방문일이 없으면 줄을 만들지 않는다', () => {
    expect(formatMarketSummary(null, new Date('2026-09-26T10:00:00+09:00'))).toEqual([]);
  });

  it('마감일까지 남은 날을 센다', () => {
    const now = new Date('2026-09-28T10:00:00+09:00');
    expect(formatDeadlineCountdown('2026-09-30', now)).toBe('마감 2일 전');
    expect(formatDeadlineCountdown('2026-09-28', now)).toBe('오늘 마감');
    expect(formatDeadlineCountdown('2026-09-27', now)).toBe('');
  });
});
