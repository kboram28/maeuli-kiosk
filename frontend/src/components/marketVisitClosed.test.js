// @vitest-environment jsdom
// 11/09 A안 — 신청 받는 방문이 없을 때 D-01 마감 안내 창을 띄우는 기준을 확인한다.
import { describe, expect, it } from 'vitest';
import { deadlineDayHour, isVisitClosed } from './MarketHomeScreen';

// 11/09 시험과 같은 값 — 11/10 방문, 마감 11/7(토) 저녁 6시(KST)
const NOV7_18_KST = '2026-11-07T09:00:00Z';
const visit = { visit_id: 'VISIT-002', visit_date: '2026-11-10', order_deadline_at: NOV7_18_KST, status: { code: 'OPEN' } };

describe('isVisitClosed — 마감 안내 창 기준', () => {
  it('마감 시각이 지나면 닫힌 방문이다 (11/09 오전)', () => {
    expect(isVisitClosed(visit, Date.parse('2026-11-09T02:00:00Z'))).toBe(true);
  });
  it('마감 1분 전이면 아직 열린 방문이다', () => {
    expect(isVisitClosed(visit, Date.parse('2026-11-07T08:59:00Z'))).toBe(false);
  });
  it('서버가 OPEN 이 아니라고 하면 마감 전이어도 닫힌 방문이다', () => {
    expect(isVisitClosed({ ...visit, status: { code: 'CLOSED' } }, Date.parse('2026-11-01T00:00:00Z'))).toBe(true);
  });
  it('방문이 없거나 마감 값이 없으면 닫지 않는다 (상품 없음·불러오기 실패 창이 따로 맡는다)', () => {
    expect(isVisitClosed(null)).toBe(false);
    expect(isVisitClosed({ visit_date: '2026-11-10' })).toBe(false);
  });
});

describe('deadlineDayHour — 안내 창 본문 마감 시각', () => {
  it('한국 시각으로 「7일 (토) 저녁 6시」', () => {
    expect(deadlineDayHour(NOV7_18_KST)).toBe('7일 (토) 저녁 6시');
  });
  it('값이 없거나 이상하면 빈 글자', () => {
    expect(deadlineDayHour('')).toBe('');
    expect(deadlineDayHour('nope')).toBe('');
  });
});
