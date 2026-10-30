import { describe, expect, it } from 'vitest';
import { marketCancelFromChat, marketCancelFromResponse, normalizeCancelItemIds } from './marketCancel';

describe('주문 취소 확인 문구', () => {
  it('읽어 준 문장에서 방문일, 품목, 총 예상금액을 뽑고 ID는 비운다', () => {
    expect(marketCancelFromResponse([
      '10월 15일 방문 - 계란 1판',
      '(약 8,500원)',
      '이 주문을 정말 취소할까요?',
    ].join('\n'))).toEqual({
      visit: '10월 15일 방문',
      item: '계란 1판',
      amountLabel: '총 예상금액 8,500원',
      itemIds: [],
      visitId: '',
      visitDate: '',
      productName: '',
      expectedAmount: null,
      source: 'sentence',
    });
  });

  it('구조화 응답의 item_ids·visit_id·visit_date·품목명·금액을 모두 보존한다', () => {
    expect(marketCancelFromChat({
      response: '10월 15일 방문 - 계란 1판\n(약 8,500원)\n이 주문을 정말 취소할까요?',
      market_cancel: {
        item_ids: ['it-1', 'it-2'],
        visit_id: 'vs-10',
        visit_date: '2026-10-15',
        product_name: '계란',
        item: '계란 15구',
        expected_amount: 7250,
      },
    })).toEqual({
      itemIds: ['it-1', 'it-2'],
      visitId: 'vs-10',
      visitDate: '2026-10-15',
      productName: '계란',
      visit: '10월 15일 방문',
      item: '계란 15구',
      amountLabel: '총 예상금액 7,250원',
      expectedAmount: 7250,
      source: 'structured',
    });
  });

  it('snake_case와 camelCase를 같은 결과로 정규화한다', () => {
    expect(marketCancelFromChat({
      marketCancel: {
        itemIds: ['a'],
        visitId: 'v1',
        visitDate: '2026-11-02',
        productName: '신라면',
        expectedAmount: 4500,
      },
    })).toEqual({
      itemIds: ['a'],
      visitId: 'v1',
      visitDate: '2026-11-02',
      productName: '신라면',
      visit: '11월 2일 방문',
      item: '신라면',
      amountLabel: '총 예상금액 4,500원',
      expectedAmount: 4500,
      source: 'structured',
    });
  });

  it('null·빈 문자열·중복 ID를 제거한다', () => {
    expect(normalizeCancelItemIds(['a', null, '', 'a', 'b', undefined])).toEqual(['a', 'b']);
    expect(marketCancelFromChat({
      market_cancel: {
        item_ids: ['x', null, 'x', ''],
        visit_id: 'v',
        visit_date: '2026-11-02',
        product_name: '신라면',
      },
    }).itemIds).toEqual(['x']);
  });

  it('문장 fallback은 표시 문구만 만들고 취소 가능한 ID를 만들지 않는다', () => {
    const parsed = marketCancelFromChat({
      response: '11월 2일 방문 - 신라면\n(약 4,500원)\n이 주문을 정말 취소할까요?',
    });
    expect(parsed.source).toBe('sentence');
    expect(parsed.itemIds).toEqual([]);
    expect(parsed.visitId).toBe('');
    expect(parsed.visitDate).toBe('');
    expect(parsed.item).toBe('신라면');
  });
});
