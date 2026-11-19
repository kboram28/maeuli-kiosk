// @vitest-environment jsdom
// 11/09 A안 — 신청 받는 방문이 없을 때 D-01 마감 안내 창을 띄우는 기준을 확인한다.
import { describe, expect, it } from 'vitest';
import { deadlineDayHour, hasNoOpenVisit, isVisitClosed, msUntilDeadline } from './MarketHomeScreen';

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

// 11/18 — 예) 20일 방문 · 마감 18일(수) 저녁 6시(KST) · 다음 방문 27일 · 마감 25일 저녁 6시
const NOV18_18_KST = '2026-11-18T09:00:00Z';
const v20 = { visit_id: 'V-20', visit_date: '2026-11-20', order_deadline_at: NOV18_18_KST, status: { code: 'OPEN' } };
const v27 = { visit_id: 'V-27', visit_date: '2026-11-27', order_deadline_at: '2026-11-25T09:00:00Z', status: { code: 'OPEN' } };
const at = (kst) => Date.parse(`${kst}+09:00`);

describe('hasNoOpenVisit — 신청 받는 방문이 없을 때만 마감 창', () => {
  it('방문 날짜까지 지나 서버가 빈 목록을 주면(visit 없음) 창을 띄운다', () => {
    expect(hasNoOpenVisit(null, [])).toBe(true);
  });
  it('마감 전(18일 오후 5시 59분)이면 띄우지 않는다', () => {
    expect(hasNoOpenVisit(v20, [v20, v27], at('2026-11-18T17:59:00'))).toBe(false);
  });
  it('20일 마감이 지나도(6시 1분) 27일 방문이 있으면 띄우지 않는다 — 다음 방문으로 담는다', () => {
    expect(hasNoOpenVisit(v20, [v20, v27], at('2026-11-18T18:01:00'))).toBe(false);
  });
  it('20일 마감이 지났고 다음 방문이 없으면 띄운다', () => {
    expect(hasNoOpenVisit(v20, [v20], at('2026-11-18T18:01:00'))).toBe(true);
  });
});

describe('msUntilDeadline — 마감 순간 다시 읽기 타이머', () => {
  it('5시 59분이면 마감까지 1분 남았다', () => {
    expect(msUntilDeadline(v20, at('2026-11-18T17:59:00'))).toBe(60 * 1000);
  });
  it('이미 지났거나 값이 없거나 이상하면 타이머를 걸지 않는다', () => {
    expect(msUntilDeadline(v20, at('2026-11-18T18:01:00'))).toBeNull();
    expect(msUntilDeadline(null)).toBeNull();
    expect(msUntilDeadline({ order_deadline_at: 'nope' })).toBeNull();
  });
  it('25일보다 멀면(setTimeout 한도) 걸지 않는다', () => {
    expect(msUntilDeadline({ order_deadline_at: '2027-01-30T09:00:00Z' }, at('2026-11-18T18:01:00'))).toBeNull();
  });
});
