import { describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  const storage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
  globalThis.window = { sessionStorage: storage, localStorage: storage };
});

import { cartLines } from '../../marketCart';
import { applyHistoryQuantity, planHistoryQuantity } from './historyQty';
import {
  historyListPhrase,
  lastOrderLines,
  lastOrderNames,
  lastPastVisit,
  mergeHistoryRows,
  splitVisitParts,
  splitVisitRows,
  visitSummary,
} from './marketHistory';

function row(fields) {
  return {
    item_id: fields.item_id,
    item_version: fields.item_version ?? 1,
    product_id: fields.product_id ?? 'p',
    product_name: fields.product_name,
    quantity: fields.quantity,
    expected_unit_price: fields.price === undefined ? 1000 : fields.price,
    status: fields.status || { code: 'OPEN', label: '요청 접수' },
  };
}

describe('신청내역 같은 물건 한 줄', () => {
  it('상태 코드가 없으면 같은 이름 두 줄은 수량을 더하고 처음 상태를 남긴다', () => {
    const [line] = mergeHistoryRows([
      row({ item_id: 'a', product_name: '신라면', quantity: 6, status: { label: '요청 접수' } }),
      row({ item_id: 'b', item_version: 4, product_name: '신라면', quantity: 7, status: { label: '마트 전달' } }),
    ]);
    expect(line.quantity).toBe(13);
    expect(line.sources).toEqual([
      { item_id: 'a', item_version: 1, quantity: 6 },
      { item_id: 'b', item_version: 4, quantity: 7 },
    ]);
    // 왜: 코드가 둘 다 없으면 한 줄이고, 나중 줄 상태로 덮지 않는다(ISSUE-015).
    expect(line.status.label).toBe('요청 접수');
    expect(historyListPhrase([line])).toBe('신라면 13');
  });

  it('서버 이름이 달라도 화면 이름이 같으면 한 줄이다', () => {
    const pairs = [
      ['봉지라면', '신라면', '신라면'],
      ['생고등어', '고등어', '고등어'],
      ['쌀', '쌀 10kg', '쌀'],
      ['액체 세탁세제', '세탁세제 3L', '세탁세제'],
    ];
    for (const [left, right, name] of pairs) {
      const [line] = mergeHistoryRows([
        row({ item_id: 'a', product_name: left, quantity: 6 }),
        row({ item_id: 'b', product_name: right, quantity: 7 }),
      ]);
      expect(line.quantity, name).toBe(13);
      expect(line.sources, name).toHaveLength(2);
      expect(historyListPhrase([line]), name).toContain(name);
    }
  });

  it('단위가 다르면 따로 둔다', () => {
    const lines = mergeHistoryRows([
      row({ item_id: 'a', product_name: '우유 1L 팩', quantity: 1 }),
      row({ item_id: 'b', product_name: '우유 2L', quantity: 2 }),
    ]);
    expect(lines).toHaveLength(2);
  });

  it('취소된 같은 물건은 한 줄이고 합계에 넣지 않는다', () => {
    const visit = {
      items: [
        row({ item_id: 'a', product_name: '신라면', quantity: 2, price: 1500 }),
        row({ item_id: 'b', product_name: '봉지라면', quantity: 1, status: { code: 'CANCELLED', label: '취소' }, price: 1500 }),
        row({ item_id: 'c', product_name: '신라면', quantity: 4, status: { code: 'CANCELLED', label: '취소' }, price: 1500 }),
      ],
    };
    const { active, cancelled } = splitVisitRows(visit);
    expect(active).toHaveLength(1);
    expect(cancelled).toHaveLength(1);
    expect(cancelled[0].quantity).toBe(5);
    expect(cancelled[0].cancelled).toBe(true);
    expect(visitSummary(visit)).toEqual({ kinds: 1, count: 2, total: 3000, soldOutKinds: 0 });
  });

  it('같은 물건이 준비 완료와 품절이면 두 줄로 나뉜다', () => {
    const visit = {
      items: [
        row({ item_id: 'a', product_name: '신라면', quantity: 2, status: { code: 'READY', label: '준비 완료' } }),
        row({ item_id: 'b', product_name: '신라면', quantity: 4, status: { code: 'OUT_OF_STOCK', label: '품절 — 요청 취소' } }),
      ],
    };
    const { active, soldOut } = splitVisitRows(visit);
    expect(active).toHaveLength(1);
    expect(soldOut).toHaveLength(1);
    expect(active[0].quantity).toBe(2);
    expect(soldOut[0].quantity).toBe(4);
    expect(soldOut[0].soldOut).toBe(true);
    // 왜: 줄 키에 상태가 들어가서, 품절 키는 준비 완료 키에 접두사만 붙인 값이 아니다.
    expect(active[0].productKey).toBe(soldOut[0].productKey);
    expect(soldOut[0].key).toBe(`soldout:${soldOut[0].productKey}#OUT_OF_STOCK`);
    expect(soldOut[0].key).not.toBe(`soldout:${active[0].key}`);
  });

  it('개수와 금액에서 품절과 취소를 뺀다', () => {
    const visit = {
      items: [
        row({ item_id: 'a', product_name: '계란', quantity: 2, price: 1500 }),
        row({ item_id: 'b', product_name: '두부', quantity: 3, price: 2000, status: { code: 'OUT_OF_STOCK', label: '품절' } }),
        row({ item_id: 'c', product_name: '우유', quantity: 1, price: 3000, status: { code: 'CANCELLED', label: '취소' } }),
      ],
    };
    expect(visitSummary(visit)).toEqual({ kinds: 1, count: 2, total: 3000, soldOutKinds: 1 });
    const { active, soldOut, cancelled } = splitVisitRows(visit);
    expect(active.map((line) => line.product_name)).toEqual(['계란']);
    expect(soldOut).toHaveLength(1);
    expect(cancelled).toHaveLength(1);
  });

  it('품절·취소 줄의 키는 살아 있는 줄과 겹치지 않는다', () => {
    const { active, soldOut, cancelled } = splitVisitRows({
      items: [
        row({ item_id: 'a', product_name: '신라면', quantity: 1, status: { code: 'READY', label: '준비 완료' } }),
        row({ item_id: 'b', product_name: '신라면', quantity: 2, status: { code: 'OUT_OF_STOCK', label: '품절' } }),
        row({ item_id: 'c', product_name: '신라면', quantity: 3, status: { code: 'CANCELLED', label: '취소' } }),
      ],
    });
    const keys = [active[0].key, soldOut[0].key, cancelled[0].key];
    expect(new Set(keys).size).toBe(3);
    expect(soldOut[0].key.startsWith('soldout:')).toBe(true);
    expect(cancelled[0].key.startsWith('cancel:')).toBe(true);
  });

  it('가격이 없는 줄은 같은 물건의 가격을 채운다', () => {
    const visit = {
      items: [
        row({ item_id: 'a', product_name: '감자', quantity: 1, price: null }),
        row({ item_id: 'b', product_name: '감자', quantity: 2, price: 1000 }),
      ],
    };
    const [line] = mergeHistoryRows(visit.items);
    expect(line.expected_unit_price).toBe(1000);
    expect(line.quantity).toBe(3);
    expect(visitSummary(visit).total).toBe(3000);
  });

  it('별도 물품은 같은 이름이어도 따로 둔다', () => {
    const lines = mergeHistoryRows([
      row({ item_id: 'a', product_name: '신라면', quantity: 2 }),
      { item_id: 'local-extra', requested_name: '신라면', quantity: 1, expected_unit_price: null, status: { label: '요청 접수' } },
    ]);
    expect(lines).toHaveLength(2);
    expect(lines.find((line) => line.item_id === 'local-extra').sources).toEqual([]);
  });

  it('합친 줄을 줄이면 뒤 서버 줄부터 수량을 줄인다', () => {
    const [line] = mergeHistoryRows([
      row({ item_id: 'a', product_name: '봉지라면', quantity: 6 }),
      row({ item_id: 'b', item_version: 2, product_name: '신라면', quantity: 7 }),
    ]);
    expect(planHistoryQuantity(line.sources, 10)).toEqual([
      { item_id: 'b', expectedVersion: 2, action: 'change_quantity', quantity: 4 },
    ]);
  });

  it('지난번 안내는 합친 화면 이름으로 카탈로그 상품을 찾는다', () => {
    const names = lastOrderNames({
      items: [
        row({ item_id: 'a', product_id: '', product_name: '봉지라면', quantity: 6 }),
        row({ item_id: 'b', product_id: '', product_name: '신라면', quantity: 7 }),
      ],
    }, [
      { product_id: 'ramen', product_name: '봉지라면', expected_unit_price: 4500 },
    ]);
    expect(names).toEqual(['신라면']);
  });
});

describe('상태가 다르면 줄을 나눈다 (ISSUE-015)', () => {
  const requested = (fields) => row({ ...fields, status: { code: 'REQUESTED', label: '요청 접수' } });
  const ready = (fields) => row({ ...fields, status: { code: 'READY', label: '준비 완료' } });

  it('두부 요청 접수 1과 준비 완료 2는 붙어 있고 요청 접수가 먼저다', () => {
    const lines = mergeHistoryRows([
      ready({ item_id: 'ready', product_name: '두부', quantity: 2, price: 2000 }),
      row({ item_id: 'egg', product_name: '계란', quantity: 1, price: 1000, status: { code: 'SENT', label: '마트 전달' } }),
      requested({ item_id: 'ask', product_name: '두부', quantity: 1, price: 2000 }),
    ]);
    expect(lines.map((line) => [line.product_name, line.quantity, line.status.label])).toEqual([
      ['두부', 1, '요청 접수'],
      ['두부', 2, '준비 완료'],
      ['계란', 1, '마트 전달'],
    ]);
    expect(lines[0].productKey).toBe(lines[1].productKey);
    expect(lines[0].key).not.toBe(lines[1].key);
    // 왜: [+] 는 그 줄의 서버 줄만 보낸다. 준비 완료를 올려도 요청 접수 줄은 안 건드린다.
    expect(planHistoryQuantity(lines[1].sources, 3)).toEqual([
      { item_id: 'ready', expectedVersion: 1, action: 'change_quantity', quantity: 3 },
    ]);
  });

  it('세탁세제 3L 도 상태가 다르면 각각 1개다', () => {
    const lines = mergeHistoryRows([
      requested({ item_id: 'a', product_name: '세탁세제 3L', quantity: 1 }),
      ready({ item_id: 'b', product_name: '세탁세제 3L', quantity: 1 }),
    ]);
    expect(lines.map((line) => [line.quantity, line.status.label])).toEqual([
      [1, '요청 접수'],
      [1, '준비 완료'],
    ]);
  });

  it('같은 준비 완료끼리는 한 줄로 합치고 서버 줄을 남긴다', () => {
    const [line] = mergeHistoryRows([
      ready({ item_id: 'a', product_name: '믹스커피', quantity: 2 }),
      ready({ item_id: 'b', product_name: '믹스커피', quantity: 2 }),
    ]);
    expect(line.quantity).toBe(4);
    expect(line.status.label).toBe('준비 완료');
    expect(line.sources).toHaveLength(2);
  });

  it('요청 접수와 품절은 살아 있는 줄과 품절 줄로 나뉜다', () => {
    const visit = {
      items: [
        requested({ item_id: 'a', product_name: '신라면', quantity: 2 }),
        row({ item_id: 'b', product_name: '신라면', quantity: 2, status: { code: 'OUT_OF_STOCK', label: '품절' } }),
      ],
    };
    const { active, soldOut } = splitVisitRows(visit);
    expect(active).toHaveLength(1);
    expect(active[0].quantity).toBe(2);
    expect(active[0].status.label).toBe('요청 접수');
    expect(soldOut).toHaveLength(1);
    expect(soldOut[0].quantity).toBe(2);
  });

  it('상태별로 나뉘어도 가짓수는 물건 기준이고 개수·금액은 줄을 더한 값이다', () => {
    const visit = {
      items: [
        requested({ item_id: 't1', product_name: '두부', quantity: 1, price: 2000 }),
        ready({ item_id: 't2', product_name: '두부', quantity: 2, price: 2000 }),
        requested({ item_id: 'd1', product_name: '세탁세제 3L', quantity: 1, price: 3000 }),
        ready({ item_id: 'd2', product_name: '세탁세제 3L', quantity: 1, price: 3000 }),
        ready({ item_id: 'c1', product_name: '믹스커피', quantity: 2, price: 500 }),
        ready({ item_id: 'c2', product_name: '믹스커피', quantity: 2, price: 500 }),
      ],
    };
    // 두부 2000×3 + 세탁세제 3000×2 + 믹스커피 500×4
    expect(visitSummary(visit)).toEqual({ kinds: 3, count: 9, total: 14000, soldOutKinds: 0 });
    expect(splitVisitRows(visit).active).toHaveLength(5);
  });

  it('화면 이름이 같고 상태가 같으면 서버 이름이 달라도 한 줄이다', () => {
    const [line] = mergeHistoryRows([
      ready({ item_id: 'a', product_name: '봉지라면', quantity: 2 }),
      ready({ item_id: 'b', product_name: '신라면', quantity: 1 }),
    ]);
    expect(line.quantity).toBe(3);
    expect(line.status.label).toBe('준비 완료');
    expect(historyListPhrase([line])).toContain('신라면');
  });

  it('지난번 담기는 상태가 달라도 같은 상품으로 다시 합친다', () => {
    const got = lastOrderLines([{
      visit_id: 'v',
      visit_date: '2026-10-31',
      items: [
        requested({ item_id: 'a', product_id: '', product_name: '봉지라면', quantity: 6 }),
        ready({ item_id: 'b', product_id: '', product_name: '신라면', quantity: 7 }),
      ],
    }], [
      { product_id: 'ramen', product_name: '봉지라면', expected_unit_price: 4500 },
    ], '2026-11-04');
    expect(got.lines).toEqual([{ product_id: 'ramen', quantity: 13, name: '신라면' }]);
    expect(lastOrderNames({
      items: [
        requested({ item_id: 'a', product_id: '', product_name: '봉지라면', quantity: 6 }),
        ready({ item_id: 'b', product_id: '', product_name: '신라면', quantity: 7 }),
      ],
    }, [
      { product_id: 'ramen', product_name: '봉지라면', expected_unit_price: 4500 },
    ])).toEqual(['신라면']);
  });
});

describe('지난번 = 이미 지난 방문 중 가장 최근 1건 (11/04)', () => {
  // 오늘이 11/04 라고 두고, 지난 방문·다음 방문을 섞어 넣는다.
  const today = '2026-11-04';
  const visit = (visit_date, items) => ({ visit_id: visit_date, visit_date, items });
  const egg = row({ item_id: 'e', product_name: '계란', quantity: 1 });
  const milk = row({ item_id: 'm', product_name: '우유', quantity: 1 });

  it('다음 방문 주문은 지난번이 아니다', () => {
    const got = lastPastVisit([visit('2026-11-07', [milk]), visit('2026-10-31', [egg])], today);
    expect(got.visit_date).toBe('2026-10-31');
  });

  it('지난 방문이 여러 건이면 가장 최근 1건', () => {
    const got = lastPastVisit([visit('2026-10-24', [milk]), visit('2026-10-31', [egg]), visit('2026-10-17', [milk])], today);
    expect(got.visit_date).toBe('2026-10-31');
  });

  it('오늘 방문은 아직 지난 방문이 아니다', () => {
    expect(lastPastVisit([visit('2026-11-04', [egg])], today)).toBeNull();
  });

  it('모두 취소한 방문은 건너뛴다', () => {
    const cancelled = row({ item_id: 'c', product_name: '계란', quantity: 1, status: { code: 'CANCELLED', label: '취소' } });
    const got = lastPastVisit([visit('2026-10-31', [cancelled]), visit('2026-10-24', [milk])], today);
    expect(got.visit_date).toBe('2026-10-24');
  });

  it('지난 방문이 없으면 null (노란 칸을 그리지 않음)', () => {
    expect(lastPastVisit([visit('2026-11-07', [milk])], today)).toBeNull();
    expect(lastPastVisit([], today)).toBeNull();
  });
});

describe('지난번 담기 줄', () => {
  const today = '2026-11-04';
  const visit = (visit_date, items) => ({ visit_id: visit_date, visit_date, items });
  const priced = (product_id, product_name) => ({ product_id, product_name, expected_unit_price: 1000 });
  const catalog = [priced('egg', '계란'), priced('milk', '우유'), priced('ramen', '봉지라면')];

  it('지난 방문 1건을 담을 줄로 돌려준다', () => {
    const got = lastOrderLines([
      visit('2026-10-31', [
        row({ item_id: 'e', product_id: 'old-egg', product_name: '계란', quantity: 2 }),
        row({ item_id: 'm', product_id: 'old-milk', product_name: '우유', quantity: 1 }),
      ]),
    ], catalog, today);
    expect(got.visitDate).toBe('2026-10-31');
    expect(got.lines).toEqual([
      { product_id: 'egg', quantity: 2, name: '계란 15구' },
      { product_id: 'milk', quantity: 1, name: '우유 1L 팩' },
    ]);
    expect(got.missing).toEqual([]);
  });

  it('다음 방문은 무시한다', () => {
    const got = lastOrderLines([
      visit('2026-11-07', [row({ item_id: 'm', product_name: '우유', quantity: 4 })]),
      visit('2026-10-31', [row({ item_id: 'e', product_name: '계란', quantity: 1 })]),
    ], catalog, today);
    expect(got.lines.map((line) => line.product_id)).toEqual(['egg']);
  });

  it('취소 줄은 빼고 품절 줄은 담는다', () => {
    const got = lastOrderLines([
      visit('2026-10-31', [
        row({ item_id: 'e', product_name: '계란', quantity: 1, status: { code: 'CANCELLED', label: '취소' } }),
        row({ item_id: 'm', product_name: '우유', quantity: 2, status: { code: 'OUT_OF_STOCK', label: '품절' } }),
      ]),
    ], catalog, today);
    expect(got.lines).toEqual([{ product_id: 'milk', quantity: 2, name: '우유 1L 팩' }]);
  });

  it('별도 물품은 담지 않는다', () => {
    const got = lastOrderLines([
      visit('2026-10-31', [
        row({ item_id: 'e', product_name: '계란', quantity: 1 }),
        { item_id: 'local-extra', requested_name: '김', quantity: 1, expected_unit_price: null, status: { label: '요청 접수' } },
      ]),
    ], catalog, today);
    expect(got.lines.map((line) => line.product_id)).toEqual(['egg']);
    expect(got.missing).toEqual([]);
  });

  it('카탈로그에 없는 물건은 missing 이다', () => {
    const got = lastOrderLines([
      visit('2026-10-31', [
        row({ item_id: 'e', product_name: '계란', quantity: 1 }),
        row({ item_id: 't', product_id: '', product_name: '두부', quantity: 1 }),
      ]),
    ], catalog, today);
    expect(got.lines.map((line) => line.product_id)).toEqual(['egg']);
    expect(got.lines.map((line) => line.name)).not.toContain('두부');
    expect(got.missing).toEqual(['두부']);
  });

  it('화면 이름이 같은 두 줄은 한 줄로 수량을 더한다', () => {
    const got = lastOrderLines([
      visit('2026-10-31', [
        row({ item_id: 'a', product_id: '', product_name: '봉지라면', quantity: 6 }),
        row({ item_id: 'b', product_id: '', product_name: '신라면', quantity: 7 }),
      ]),
    ], catalog, today);
    expect(got.lines).toEqual([{ product_id: 'ramen', quantity: 13, name: '신라면' }]);
  });

  it('수량은 20을 넘기지 않는다', () => {
    const got = lastOrderLines([
      visit('2026-10-31', [
        row({ item_id: 'a', product_name: '계란', quantity: 12 }),
        row({ item_id: 'b', product_name: '계란', quantity: 15 }),
      ]),
    ], catalog, today);
    expect(got.lines).toEqual([{ product_id: 'egg', quantity: 20, name: '계란 15구' }]);
  });
});

describe('이름표 없는 상품도 이름으로 찾기 (11/04)', () => {
  it('실서버처럼 product_id 가 없어도 이름표 목록에 없는 상품(대파)을 찾는다', () => {
    const today = '2026-11-04';
    const groups = [{
      visit_id: 'V-PAST',
      visit_date: '2026-10-28',
      items: [{ item_id: 'a', product_name: '대파', quantity: 2, item_version: 1, expected_unit_price: 2000, status: { code: 'REQUESTED', label: '요청 접수' } }],
    }];
    const catalog = [{ product_id: 'PD-SCALLION', product_name: '대파', spec_capacity: '', spec_package: '1단', spec_count: 1, expected_unit_price: 2000 }];
    const plan = lastOrderLines(groups, catalog, today);
    expect(plan.lines).toEqual([{ product_id: 'PD-SCALLION', quantity: 2, name: '대파 1단' }]);
    expect(plan.missing).toEqual([]);
  });
});

describe('방문 카드 쪽 나누기', () => {
  function lines(count) {
    return Array.from({ length: count }, (_, index) => row({
      item_id: `i${index}`,
      product_name: `물건${index}`,
      quantity: 1,
    }));
  }

  it('13줄은 7줄과 6줄 두 장이다', () => {
    const parts = splitVisitParts(lines(13), 7);
    expect(parts.map((part) => part.rows.length)).toEqual([7, 6]);
    expect(parts.map((part) => [part.part, part.parts])).toEqual([[1, 2], [2, 2]]);
  });

  it('7줄 이하는 한 장이다', () => {
    expect(splitVisitParts(lines(7), 7)).toHaveLength(1);
    expect(splitVisitParts(lines(3), 7)[0]).toMatchObject({ part: 1, parts: 1 });
    expect(splitVisitParts(lines(3), 7)[0].rows).toHaveLength(3);
  });

  it('줄이 없으면 빈 카드 한 장이다', () => {
    expect(splitVisitParts([], 7)).toEqual([{ rows: [], part: 1, parts: 1 }]);
  });
});

describe('신청내역 수량', () => {
  it('한 품목만 줄이고 다른 품목은 그대로 둔다', () => {
    const groups = [{
      visit_id: 'v1',
      items: [
        { item_id: 'a', quantity: 3, item_version: 1, product_name: '라면' },
        { item_id: 'b', quantity: 2, item_version: 1, product_name: '계란' },
      ],
    }];
    const next = applyHistoryQuantity(groups, {
      sources: [{ item_id: 'a', quantity: 3, item_version: 1 }],
    }, 2);
    expect(next[0].items.map((item) => [item.item_id, item.quantity])).toEqual([['a', 2], ['b', 2]]);
  });
});

describe('장바구니 같은 상품', () => {
  it('같은 product_id 는 한 줄만 나온다', () => {
    const products = [
      { product_id: 'ramen', product_name: '봉지라면', expected_unit_price: 4500 },
      { product_id: 'ramen', product_name: '신라면', expected_unit_price: 4500 },
      { product_id: 'egg', product_name: '계란', expected_unit_price: 7250 },
    ];
    const lines = cartLines(products, { qtys: { ramen: 2, egg: 1 } });
    expect(lines.map((line) => line.product.product_id)).toEqual(['ramen', 'egg']);
  });
});

// ── 신청내역 접기·펼치기 (11/06) ─────────────────────────────────────────────
import { mergeVisitsByDay } from './marketHistory';
import { pickThisNextVisits } from './marketHistory';

describe('같은 날 방문 합치기', () => {
  const row = (id, name) => ({ item_id: id, product_name: name, quantity: 1, status: { code: 'REQUESTED' } });
  it('같은 방문 날짜의 신청 두 건을 한 방문으로 합치고 합계를 더한다', () => {
    const merged = mergeVisitsByDay([
      { market_request_id: 'A', visit_id: 'X', visit_date: '2026-11-08', items: [row('a1', '쌀')], expected_total: { amount: 100 } },
      { market_request_id: 'B', visit_id: 'VS-1', visit_date: '2026-11-08', items: [row('b1', '물')], expected_total: { amount: 50 } },
      { market_request_id: 'C', visit_id: 'P', visit_date: '2026-10-30', items: [row('c1', '계란')] },
    ], [{ visit_id: 'VS-1' }]);
    expect(merged).toHaveLength(2);
    expect(merged[0].items.map((item) => item.item_id)).toEqual(['a1', 'b1']);
    expect(merged[0].expected_total).toEqual({ amount: 150 });
    expect(merged[0].request_ids).toEqual(['A', 'B']);
    // 왜: 마감 안내를 찾을 수 있게 일정에 있는 visit_id 를 머리로 쓴다
    expect(merged[0].visit_id).toBe('VS-1');
  });

  it('한쪽 합계가 없으면 합계를 비워 줄마다 더한 값을 쓰게 한다', () => {
    const merged = mergeVisitsByDay([
      { visit_date: '2026-11-08', items: [], expected_total: { amount: 100 } },
      { visit_date: '2026-11-08', items: [] },
    ], []);
    expect(merged[0].expected_total).toBeUndefined();
  });
});

describe('이번 방문 · 다음 방문 고르기', () => {
  const visits = [
    { visit_id: 'V1', visit_date: '2026-11-10', order_deadline_at: '2026-11-08T18:00:00+09:00' },
    { visit_id: 'V2', visit_date: '2026-11-17', order_deadline_at: '2026-11-15T18:00:00+09:00' },
    { visit_id: 'V3', visit_date: '2026-11-24' },
  ];
  it('오늘 이후 방문 중 앞의 둘을 날짜순으로 고른다', () => {
    const slots = pickThisNextVisits([], visits, '2026-11-06');
    expect(slots.map((slot) => slot.day)).toEqual(['2026-11-10', '2026-11-17']);
    expect(slots[0].group).toBeNull();
  });
  it('내 주문을 같은 날 방문에 붙이고, 지난 방문은 뺀다', () => {
    const groups = [{ visit_id: 'V0', visit_date: '2026-11-03', items: [] }, { visit_id: 'V2', visit_date: '2026-11-17', items: [{ item_id: 'a' }] }];
    const slots = pickThisNextVisits(groups, visits, '2026-11-06');
    expect(slots[1].group.visit_id).toBe('V2');
    expect(slots.every((slot) => slot.day >= '2026-11-06')).toBe(true);
  });
  it('일정이 없어도 주문이 있는 방문은 칸이 된다', () => {
    const slots = pickThisNextVisits([{ visit_id: 'V9', visit_date: '2026-11-12', items: [] }], [], '2026-11-06');
    expect(slots).toHaveLength(1);
    expect(slots[0].visit).toBeNull();
  });
});
