import { describe, expect, it } from 'vitest';
import { marketCancelFromChat, marketCancelFromResponse } from './marketCancel';

describe('주문 취소 확인 문구', () => {
  it('읽어 준 문장에서 방문일, 품목, 총 예상금액을 뽑는다', () => {
    expect(marketCancelFromResponse([
      '10월 15일 방문 - 계란 1판',
      '(약 8,500원)',
      '이 주문을 정말 취소할까요?',
    ].join('\n'))).toEqual({
      visit: '10월 15일 방문',
      item: '계란 1판',
      amountLabel: '총 예상금액 8,500원',
    });
  });

  it('응답에 담긴 주문 값이면 그 금액으로 바꾼다', () => {
    expect(marketCancelFromChat({
      response: '10월 15일 방문 - 계란 1판\n(약 8,500원)\n이 주문을 정말 취소할까요?',
      market_cancel: {
        visit_date: '2026-10-15',
        item: '계란 15구',
        expected_amount: 7250,
      },
    })).toEqual({
      visit: '10월 15일 방문',
      item: '계란 15구',
      amountLabel: '총 예상금액 7,250원',
    });
  });
});
