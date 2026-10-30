import { describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  const storage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
  globalThis.window = { sessionStorage: storage, localStorage: storage };
});

import {
  canSendCancelYes,
  matchesCancelTarget,
  resolveMarketCancelTarget,
} from './marketCancelTarget';

function visit({ visitId, visitDate, requestId, items }) {
  return {
    visit_id: visitId,
    visit_date: visitDate,
    market_request_id: requestId,
    items: items.map((row) => ({
      item_id: row.id,
      product_name: row.name,
      quantity: row.qty ?? 1,
      expected_unit_price: row.price ?? 1500,
      market_request_id: requestId,
    })),
  };
}

const nov2 = visit({
  visitId: 'vs-1102',
  visitDate: '2026-11-02',
  requestId: 'mr-1102',
  items: [{ id: 'it-ramen-2', name: '신라면', qty: 2 }],
});

const nov5 = visit({
  visitId: 'vs-1105',
  visitDate: '2026-11-05',
  requestId: 'mr-1105',
  items: [{ id: 'it-ramen-5', name: '신라면', qty: 1 }],
});

describe('resolveMarketCancelTarget', () => {
  it('11월 2일·5일에 신라면이 있을 때 11월 2일의 visit_id/item_ids만 선택한다', () => {
    const detail = {
      itemIds: ['it-ramen-2'],
      visitId: 'vs-1102',
      visitDate: '2026-11-02',
      productName: '신라면',
      expectedAmount: 3000,
    };
    const result = resolveMarketCancelTarget(detail, [nov2, nov5]);
    expect(result).toMatchObject({
      ok: true,
      marketRequestId: 'mr-1102',
      visitId: 'vs-1102',
      visitDate: '2026-11-02',
      itemIds: ['it-ramen-2'],
      productName: '신라면',
    });
    expect(result.displayItem).toContain('신라면');
  });

  it('같은 날짜·같은 상품의 여러 품목 줄은 응답 item_ids 전체가 일치할 때만 성공한다', () => {
    const multi = visit({
      visitId: 'vs-same',
      visitDate: '2026-11-02',
      requestId: 'mr-same',
      items: [
        { id: 'a', name: '신라면', qty: 1 },
        { id: 'b', name: '신라면', qty: 2 },
      ],
    });
    expect(resolveMarketCancelTarget({
      itemIds: ['a', 'b'],
      visitId: 'vs-same',
      visitDate: '2026-11-02',
      productName: '신라면',
    }, [multi]).ok).toBe(true);

    expect(resolveMarketCancelTarget({
      itemIds: ['a'],
      visitId: 'vs-same',
      visitDate: '2026-11-02',
      productName: '신라면',
    }, [multi]).ok).toBe(true);

    expect(resolveMarketCancelTarget({
      itemIds: ['a', 'missing'],
      visitId: 'vs-same',
      visitDate: '2026-11-02',
      productName: '신라면',
    }, [multi]).reason).toBe('NOT_FOUND');
  });

  it('item_ids 없음 → MISSING_ID', () => {
    expect(resolveMarketCancelTarget({
      itemIds: [],
      visitId: 'vs-1102',
      visitDate: '2026-11-02',
      productName: '신라면',
    }, [nov2]).reason).toBe('MISSING_ID');
  });

  it('존재하지 않는 ID → NOT_FOUND', () => {
    expect(resolveMarketCancelTarget({
      itemIds: ['nope'],
      visitId: 'vs-1102',
      visitDate: '2026-11-02',
      productName: '신라면',
    }, [nov2]).reason).toBe('NOT_FOUND');
  });

  it('다른 방문의 ID가 섞임 → MISMATCH', () => {
    expect(resolveMarketCancelTarget({
      itemIds: ['it-ramen-2', 'it-ramen-5'],
      visitId: 'vs-1102',
      visitDate: '2026-11-02',
      productName: '신라면',
    }, [nov2, nov5]).reason).toBe('MISMATCH');
  });

  it('날짜·상품명과 ID 대상이 다름 → MISMATCH', () => {
    expect(resolveMarketCancelTarget({
      itemIds: ['it-ramen-2'],
      visitId: 'vs-1102',
      visitDate: '2026-11-05',
      productName: '신라면',
    }, [nov2, nov5]).reason).toBe('MISMATCH');

    expect(resolveMarketCancelTarget({
      itemIds: ['it-ramen-2'],
      visitId: 'vs-1102',
      visitDate: '2026-11-02',
      productName: '식용유',
    }, [nov2]).reason).toBe('MISMATCH');
  });

  it('일치한 방문의 market_request_id를 반환한다', () => {
    expect(resolveMarketCancelTarget({
      itemIds: ['it-ramen-5'],
      visitId: 'vs-1105',
      visitDate: '2026-11-05',
      productName: '신라면',
    }, [nov2, nov5]).marketRequestId).toBe('mr-1105');
  });
});

describe('확인 직전 재검증', () => {
  const detail = {
    marketRequestId: 'mr-1102',
    visitId: 'vs-1102',
    visitDate: '2026-11-02',
    itemIds: ['it-ramen-2'],
    productName: '신라면',
  };

  it('확인창에 표시한 대상과 확인 응답 직전 대상이 다르면 AI_REPLY를 보내지 않는다', () => {
    expect(matchesCancelTarget(detail, [nov2, nov5])).toBe(true);
    expect(matchesCancelTarget(detail, [nov5])).toBe(false);
    expect(canSendCancelYes({
      locked: false,
      busy: false,
      loading: false,
      aiCancel: detail,
      requestGroups: [nov5],
    })).toEqual({ ok: false, reason: 'MISMATCH' });
  });

  it('확인 버튼 연타 시 한 번만 전송한다', () => {
    expect(canSendCancelYes({
      locked: true,
      busy: false,
      loading: false,
      aiCancel: detail,
      requestGroups: [nov2],
    }).reason).toBe('LOCKED');
    expect(canSendCancelYes({
      locked: false,
      busy: true,
      loading: false,
      aiCancel: detail,
      requestGroups: [nov2],
    }).reason).toBe('LOCKED');
  });

  it('목록 재조회 중에는 확인 응답을 보내지 않는다', () => {
    expect(canSendCancelYes({
      locked: false,
      busy: false,
      loading: true,
      aiCancel: detail,
      requestGroups: [nov2],
    }).reason).toBe('LOCKED');
  });
});
