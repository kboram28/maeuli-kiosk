import { describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  const storage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
  globalThis.window = { sessionStorage: storage, localStorage: storage };
});

import { helpCancelErrorView } from './helpCancelError';
import { matchHelpApplication, pumasiCancelNote, pumasiDetailLines } from './pumasiDetail';
import { deadlineClosed, isHistoryLineLocked, isHistoryVisitLocked } from '../market/historyQty';
import { findDetailVisit, marketDetailModel } from '../market/marketDetailView';

const NOW = new Date('2026-10-10T09:00:00+09:00');

describe('품앗이 상세', () => {
  it('없는 값은 줄을 만들지 않는다', () => {
    const lines = pumasiDetailLines(
      { task: '마늘 뽑기', work_date: '2026-10-17', time_slot: { code: 'MORNING', label: '오전' }, headcount: 2 },
      { status: { code: 'APPLIED', label: '지원 완료' } },
    );
    expect(lines.map((line) => line.label)).toEqual(['날짜', '시간', '상태']);
    expect(lines.find((line) => line.key === 'status')).toMatchObject({ value: '지원 완료', past: false });
  });

  it('있는 값은 시안 문장으로 만든다', () => {
    const lines = pumasiDetailLines({
      requester_display_name: '김영희',
      work_date: '2026-10-17',
      time_slot: { code: 'MORNING', label: '오전' },
      place: '마을회관',
      place_detail: '마당',
      headcount: 2,
      applied_count: 2,
      equipment: '장갑, 호미',
    }, { status: { code: 'COMPLETED', label: '참여 완료' } });
    expect(lines.find((line) => line.key === 'host').value).toBe('김영희님');
    expect(lines.find((line) => line.key === 'date').value).toBe('10월 17일 토요일');
    expect(lines.find((line) => line.key === 'place').value).toBe('마을회관 마당');
    expect(lines.find((line) => line.key === 'people').value).toBe('2명 모집 · 2명 함께해요');
    expect(lines.find((line) => line.key === 'status').past).toBe(true);
  });

  it('지원 완료이고 마감 전일 때만 취소를 연다', () => {
    const open = pumasiCancelNote({
      status: { code: 'APPLIED' },
      work_date: '2026-10-17',
    }, { work_date: '2026-10-17' }, NOW);
    expect(open.canCancel).toBe(true);
    expect(open.text).toBe('신청 취소는 10월 16일 (금요일) 저녁 6시까지');

    const closed = pumasiCancelNote({
      status: { code: 'APPLIED' },
      apply_deadline_at: '2026-10-09T18:00:00+09:00',
      work_date: '2026-10-17',
    }, {}, NOW);
    expect(closed).toEqual({ canCancel: false, text: '취소 마감이 지났어요' });

    const past = pumasiCancelNote({
      status: { code: 'COMPLETED' },
      work_date: '2026-10-01',
    }, {}, NOW);
    expect(past).toEqual({ canCancel: false, text: '작업일이 지나서 취소할 수 없어요' });
  });

  it('신청 번호가 같으면 그 지원을 고른다', () => {
    const found = matchHelpApplication([
      { application_id: 'a1', help_request_id: 'h1', task: '다른 일', work_date: '2026-10-17' },
      { application_id: 'a2', help_request_id: 'h2', task: '마늘 뽑기', work_date: '2026-10-17' },
    ], { id: 'a2', title: '마늘 뽑기', referenceDate: '2026-10-17' });
    expect(found.help_request_id).toBe('h2');
  });
});

describe('취소 실패 문구', () => {
  it('세션이 끝났으면 아무것도 돌려주지 않는다', () => {
    expect(helpCancelErrorView({ code: 'SESSION_INVALID' })).toBeNull();
    expect(helpCancelErrorView({ code: 'HELP_DEADLINE_PASSED' }).title).toBe('취소 마감이 지났어요');
    expect(helpCancelErrorView({ code: 'ALREADY_PROCESSED', sentences: ['이미 끝났어요'] }).guide).toBe('이미 끝났어요');
  });
});

function item(fields) {
  return {
    item_id: fields.item_id,
    item_version: 1,
    product_name: fields.name,
    quantity: fields.quantity,
    expected_unit_price: fields.price,
    status: { code: fields.code || 'REQUESTED', label: fields.label || '요청 접수' },
  };
}

describe('공동구매 상세 팝업', () => {
  const visitList = [{ visit_id: 'v1', order_deadline_at: '2026-10-28T18:00:00+09:00', visit_status: 'OPEN' }];
  const visit = {
    visit_id: 'v1',
    visit_date: '2026-10-30',
    expected_total: { amount: 8000 },
    items: [
      item({ item_id: 'a', name: '두부', quantity: 2, price: 2000 }),
      item({ item_id: 'b', name: '계란', quantity: 1, price: 4000, code: 'READY', label: '준비 완료' }),
      item({ item_id: 'c', name: '양파', quantity: 1, price: 1000, code: 'CANCELLED' }),
    ],
  };

  it('마감 전이면 요청 접수·준비 완료는 고치고 쪽 이동은 한 쪽일 때 숨긴다', () => {
    const model = marketDetailModel(visit, visitList, '2026-10-20', 0, Date.parse('2026-10-20T09:00:00+09:00'));
    expect(model.showPager).toBe(false);
    expect(model.slots).toHaveLength(4);
    expect(model.slots[2]).toBeNull();
    expect(model.rows.find((row) => row.product_name === '두부').lineLocked).toBe(false);
    expect(model.rows.find((row) => row.product_name === '계란').lineLocked).toBe(false); // 준비 완료도 마감 전이면 서버가 받음(5befa16)
    expect(model.rows.some((row) => row.product_name === '양파')).toBe(false);
    expect(model.amount).toBe(8000);
    expect(model.summary.kinds).toBe(2);
    expect(model.deadline.due).toContain('10월 28일');
    expect(model.deadline.rest).toBe(' · 그때까지 고칠 수 있어요');
  });

  it('다섯 줄이면 쪽을 나누고 빈 자리는 남긴다', () => {
    const many = {
      ...visit,
      items: ['두부', '계란', '양파', '파', '감자'].map((name, index) => item({
        item_id: `i${index}`,
        name,
        quantity: 1,
        price: 1000,
      })),
    };
    const first = marketDetailModel(many, visitList, '2026-10-20', 0, Date.parse('2026-10-20T09:00:00+09:00'));
    const second = marketDetailModel(many, visitList, '2026-10-20', 1, Date.parse('2026-10-20T09:00:00+09:00'));
    expect(first.showPager).toBe(true);
    expect(first.pageCount).toBe(2);
    expect(first.slots.filter(Boolean)).toHaveLength(4);
    expect(second.slots.filter(Boolean)).toHaveLength(1);
    expect(second.slots[1]).toBeNull();
  });

  it('방문이 닫혔거나 마감이 지나면 줄을 모두 잠근다', () => {
    expect(isHistoryVisitLocked(visit, visitList, '2026-10-31', Date.parse('2026-10-20T09:00:00+09:00'))).toBe(true);
    expect(deadlineClosed(visit, visitList, Date.parse('2026-10-28T18:00:00+09:00'))).toBe(true);
    expect(isHistoryVisitLocked(visit, [{ visit_id: 'v1', visit_status: 'CLOSED' }], '2026-10-20')).toBe(true);
    expect(isHistoryVisitLocked(visit, [{ visit_id: 'v1' }], '2026-10-20', Date.parse('2026-10-20T09:00:00+09:00'))).toBe(false);
    const merged = {
      sources: [{ item_id: 'a' }, { item_id: 'b' }],
    };
    // 합친 줄에 준비 완료가 섞여도 마감 전이면 고칠 수 있다. 끝난 상태(받음 등)가 하나라도 있으면 잠근다.
    expect(isHistoryLineLocked(merged, false, visit.items)).toBe(false);
    expect(isHistoryLineLocked(merged, false, [visit.items[0], { ...visit.items[1], status: { code: 'RECEIVED' } }])).toBe(true);
    expect(isHistoryLineLocked({ item_id: 'x', status: { code: 'NOT_RECEIVED' } }, false)).toBe(true);
    expect(isHistoryLineLocked({ item_id: 'x', status: { code: 'SENT' } }, false)).toBe(false);
  });

  it('신청 내역 줄은 visit_id 로 먼저 방문을 찾고, 없으면 방문일로 찾는다', () => {
    const visits = [
      { visit_id: 'v-am', visit_date: '2026-10-30' },
      { visit_id: 'v-pm', visit_date: '2026-10-30' },
    ];
    expect(findDetailVisit(visits, { id: 'v-pm', referenceDate: '2026-10-30' }).visit_id).toBe('v-pm');
    expect(findDetailVisit(visits, { id: '2026-10-30', referenceDate: '2026-10-30' }).visit_id).toBe('v-am');
    expect(findDetailVisit(visits, { id: 'none', referenceDate: '2026-11-01' })).toBeNull();
  });

  it('방문 전체가 잠기면 마감 안내가 회색 문장이다', () => {
    const model = marketDetailModel(visit, visitList, '2026-11-01', 0, Date.parse('2026-11-01T09:00:00+09:00'));
    expect(model.visitLocked).toBe(true);
    expect(model.deadline.text).toBe('마감이 지나 마트에 전달했어요 · 이제 고칠 수 없어요');
    expect(model.rows.every((row) => row.lineLocked)).toBe(true);
  });
});
