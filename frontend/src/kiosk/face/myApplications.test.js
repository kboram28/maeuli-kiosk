import { describe, expect, it } from 'vitest';
import { applicationCounts, filterRows, formatWon, marketGroupsFromApplications, marketVisitBox, mergeCartLines, nearestUpcoming, rowsFromApplications, rowsFromLegacy, savedRowsFromApplications, welfareRowsFromApplications } from './myApplicationRows';

describe('내 신청 내역 줄', () => {
  const data = {
    pumasi: [{ title: '제초', status: { label: '지원 완료' }, reference_date: '2026-10-17', created_at: '2026-10-01T00:00:00' }],
    market: [{ title: '계란 x1', status: { label: '마트 전달' }, reference_date: '2026-10-16', created_at: '2026-10-02T00:00:00' }],
    equipment: [{ title: '관리기', status: { label: '확인 중' }, reference_date: '2026-10-20', created_at: '2026-10-03T00:00:00' }],
    welfare: [{ title: '돌봄', status: { label: '관심 등록' }, created_at: '2026-10-04T00:00:00' }],
    total_count: 4,
  };

  it('복지 관심은 빼고 최근 순으로 고른다', () => {
    const rows = rowsFromApplications(data);
    expect(rows.map((row) => row.category)).toEqual(['EQUIPMENT', 'MARKET', 'PUMASI']);
    expect(rows[1].title).toBe('10월 16일 (금) 방문');
    expect(rows[1].items.map((line) => line.name)).toEqual(['계란 x1']);
  });

  it('같은 방문일의 공동구매는 한 줄로 묶는다', () => {
    const groups = marketGroupsFromApplications([
      { item_id: 'a', title: '계란 x1', status: { label: '마트 전달' }, reference_date: '2026-10-15', created_at: '2026-10-02' },
      { item_id: 'b', title: '두부 x2', status: { label: '마트 전달' }, reference_date: '2026-10-15', created_at: '2026-10-02' },
      { item_id: 'c', title: '쌀 x1', status: { label: '요청 접수' }, reference_date: '2026-10-16', created_at: '2026-10-03' },
    ]);
    expect(groups).toHaveLength(2);
    expect(groups.find((row) => row.referenceDate === '2026-10-15').items).toHaveLength(2);
  });

  it('내 주문은 방문일 한 줄에 장바구니를 담는다', () => {
    const rows = rowsFromLegacy({}, {
      visits: [{
        visit_id: 'VS-1',
        visit_date: '2026-10-15',
        status: { label: '요청 접수' },
        items: [
          { item_id: 'a', product_name: '신라면', quantity: 1, package_unit: '5입', status: { label: '마트 전달' } },
          { item_id: 'c', product_name: '신라면', quantity: 1, package_unit: '5입', status: { label: '마트 전달' } },
          { item_id: 'b', product_name: '두부', quantity: 2, status: { label: '마트 전달' } },
        ],
      }],
    });
    expect(rows).toHaveLength(1);
    expect(rows[0].title).toBe('10월 15일 (목) 방문');
    expect(rows[0].items.map((line) => [line.name, line.quantity])).toEqual([['신라면', 2], ['두부', 2]]);
  });

  it('같은 이름·같은 단위·같은 상태는 수량만 더한다', () => {
    const lines = mergeCartLines([
      { name: '계란', quantity: 1, unit: '', statusLabel: '마트 전달' },
      { name: '계란', quantity: 3, unit: '', statusLabel: '마트 전달' },
      { name: '우유', quantity: 1, unit: '1L', statusLabel: '마트 전달' },
      { name: '우유', quantity: 2, unit: '1L', statusLabel: '마트 전달' },
    ]);
    expect(lines.map((line) => [line.name, line.quantity, line.unit])).toEqual([['계란', 4, ''], ['우유', 3, '1L']]);
  });

  it('같은 물건이라도 상태가 다르면 두 줄이고 상태 글자를 남긴다', () => {
    const lines = mergeCartLines([
      { name: '두부', quantity: 1, unit: '', statusCode: 'REQUESTED', statusLabel: '요청 접수' },
      { name: '두부', quantity: 2, unit: '', statusCode: 'READY', statusLabel: '준비 완료' },
    ]);
    expect(lines.map((line) => [line.name, line.quantity, line.statusLabel])).toEqual([
      ['두부', 1, '요청 접수'],
      ['두부', 2, '준비 완료'],
    ]);
  });

  it('같은 이름이라도 단위가 다르면 두 줄이다', () => {
    const lines = mergeCartLines([
      { name: '우유', quantity: 1, unit: '1L', statusLabel: '마트 전달' },
      { name: '우유', quantity: 2, unit: '2L', statusLabel: '마트 전달' },
    ]);
    expect(lines.map((line) => [line.name, line.quantity, line.unit])).toEqual([
      ['우유', 1, '1L'],
      ['우유', 2, '2L'],
    ]);
  });

  it('탭 건수는 세 갈래만 센다', () => {
    const rows = rowsFromApplications(data);
    expect(applicationCounts(rows)).toEqual({ ALL: 3, PUMASI: 1, MARKET: 1, EQUIPMENT: 1 });
    expect(filterRows(rows, 'PUMASI')).toHaveLength(1);
  });

  it('복지 관심은 제목과 등록일로만 고른다', () => {
    expect(welfareRowsFromApplications({
      welfare: [{ item_id: 'WP-1', title: '돌봄', created_at: '2026-10-13T09:00:00' }],
    })).toEqual([{ programId: 'WP-1', title: '돌봄', savedAt: '10월 13일 관심 등록' }]);
  });

  it('저장한 소식은 공지와 복지를 저장한 때 최근 순으로 한 목록에 담는다 (11/25)', () => {
    const rows = savedRowsFromApplications({
      welfare: [{ item_id: 'WP-1', title: '돌봄', created_at: '2026-10-13T09:00:00' }],
      notice: [
        { item_id: 'N-1', title: '마을 청소', created_at: '2026-11-25T09:00:00' },
        { item_id: 'N-2', title: '버스 시간', created_at: '2026-10-01T09:00:00' },
      ],
    });
    expect(rows.map((row) => [row.kind, row.id, row.key])).toEqual([
      ['NOTICE', 'N-1', 'NOTICE:N-1'],
      ['WELFARE', 'WP-1', 'WELFARE:WP-1'],
      ['NOTICE', 'N-2', 'NOTICE:N-2'],
    ]);
    expect(rows[0].savedAt).toBe('11월 25일 관심 등록');
    expect(rows[1].programId).toBe('WP-1');
    expect(rows[0].programId).toBe('');
  });

  // 11/25 BE 191ed06: notice[] 에 최신 version_no 가 온다. [보기]는 이 번호로 바로 C-02 를 연다
  it('저장한 공지는 version_no 를 versionNo 로 담고, 복지·구 서버는 null 이다', () => {
    const rows = savedRowsFromApplications({
      welfare: [{ item_id: 'WP-1', title: '돌봄', created_at: '2026-10-13T09:00:00', version_no: null }],
      notice: [
        { item_id: 'N-1', title: '마을 청소', created_at: '2026-11-25T09:00:00', version_no: 3 },
        { item_id: 'N-2', title: '버스 시간', created_at: '2026-10-01T09:00:00' }, // 191ed06 전 서버
      ],
    });
    expect(rows.map((row) => [row.id, row.versionNo])).toEqual([['N-1', 3], ['WP-1', null], ['N-2', null]]);
  });

  it('구 서버처럼 notice 가 없으면 복지만 담는다', () => {
    const rows = savedRowsFromApplications({ welfare: [{ item_id: 'WP-1', title: '돌봄', created_at: '2026-10-13' }] });
    expect(rows.map((row) => row.kind)).toEqual(['WELFARE']);
  });

  it('공동구매 흰 박스는 가까운 방문일의 주문 수와 예상금액만 담는다', () => {
    const rows = rowsFromApplications(data);
    expect(marketVisitBox(rows, [
      { visit_date: '2026-10-16', items: [{}, {}], expected_total: { amount: 18500, excluded_item_count: 0 } },
    ], '2026-10-16')).toEqual({
      when: '10월 16일 (금) 방문',
      orderCount: 2,
      amount: 18500,
    });
    expect(marketVisitBox(rows, [
      { visit_date: '2026-10-16', items: [{}], expected_total: { amount: 0, excluded_item_count: 1 } },
    ], '2026-10-16').amount).toBeNull();
    expect(formatWon(18500)).toBe('18,500원');
    expect(marketVisitBox(rows.filter((row) => row.category !== 'MARKET'), [], '2026-10-16')).toBeNull();
  });

  it('오늘 이후 가장 가까운 신청 한 건만 고른다', () => {
    const rows = rowsFromApplications(data);
    expect(nearestUpcoming(rows, '2026-10-16')?.category).toBe('MARKET');
    expect(nearestUpcoming(rows, '2026-10-21')).toBeNull();
  });

  it('지원 취소한 신청은 가장 가까운 일에서 건너뛴다 (11/21 A안)', () => {
    // 11/21 8002: 11/23 풀 뽑기(지원 취소)가 위 칸에 떠서 그날 가야 하는 줄 알 수 있었다
    const rows = rowsFromApplications({ pumasi: [
      { item_id: 'a1', title: '풀 뽑기', status: { code: 'CANCELLED', label: '지원 취소' }, reference_date: '2026-11-23', created_at: '2026-11-18T00:00:00' },
      { item_id: 'a2', title: '의자 정리', status: { code: 'APPLIED', label: '지원 완료' }, reference_date: '2026-11-24', created_at: '2026-11-17T00:00:00' },
    ] });
    expect(rows).toHaveLength(2); // 목록에는 둘 다 남는다
    expect(nearestUpcoming(rows, '2026-11-21')?.title).toBe('의자 정리');
    expect(nearestUpcoming(rows.slice(0, 1), '2026-11-21')).toBeNull(); // 취소만 있으면 빈 칸 문구
  });
});
