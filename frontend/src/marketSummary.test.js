import { describe, expect, it } from 'vitest';
import { formatDeadlineCountdown, formatMarketSummary } from './marketSummary';

const visit = { visit_date: '2026-10-01' };

describe('formatMarketSummary', () => {
  it('방문 2일 전 18시 전이면 마감까지 남은 날과 방문일을 보여 준다', () => {
    const now = new Date('2026-09-26T10:00:00+09:00'); // 방문 10/01 → 마감 9/29 18:00, 그래서 3일 전
    expect(formatMarketSummary(visit, now)).toEqual(['마감 3일 전', '10월 1일 방문']);
  });

  it('마감 당일 18시 전이면 오늘 마감이다', () => {
    const now = new Date('2026-09-29T17:59:00+09:00');
    expect(formatMarketSummary(visit, now)).toEqual(['오늘 마감', '10월 1일 방문']);
  });

  it('마감 시각이 지나면 방문일만 남긴다', () => {
    const now = new Date('2026-09-29T18:00:00+09:00');
    expect(formatMarketSummary(visit, now)).toEqual(['10월 1일 방문']);
  });

  it('서버 order_deadline_at 이 있으면 방문 2일 전 계산보다 그 시각을 쓴다', () => {
    const withServer = { visit_date: '2026-10-01', order_deadline_at: '2026-09-30T18:00:00+09:00' };
    const now = new Date('2026-09-26T10:00:00+09:00');
    expect(formatMarketSummary(withServer, now)).toEqual(['마감 4일 전', '10월 1일 방문']);
  });

  it('order_deadline_at 이 UTC(Z)여도 마감 날짜는 한국 날짜로 센다', () => {
    // 2026-09-29T15:00:00Z = 한국 9/30 00:00. 앞 10글자(9/29)로 자르면 당일로 하루 당겨진다.
    const withZ = { visit_date: '2026-10-01', order_deadline_at: '2026-09-29T15:00:00Z' };
    const now = new Date('2026-09-29T10:00:00+09:00');
    expect(formatMarketSummary(withZ, now)).toEqual(['마감 1일 전', '10월 1일 방문']);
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
