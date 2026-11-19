import { describe, expect, it } from 'vitest';
import { marketRowTitle, rowsFromApplications } from './myApplicationRows';
import { pumasiRecruitLines } from './pumasiDetail';

// 11/19 서버 연결 확인 — 8001 실제 응답 모양 그대로 넣어 화면 줄이 맞게 나오는지 본다.

// GET /api/help-requests/HR005 (8001 · 11/19 17:0x 실제 응답에서 필요한 칸만)
const HR005 = {
  help_request_id: 'HR005',
  request_version: 1,
  work_date: '2026-11-23',
  time_slot: { code: 'ALL_DAY', label: '종일' },
  start_time: '07:00',
  end_time: '18:00',
  place: '경로당 앞',
  place_detail: null,
  task: '풀 뽑기',
  equipment: '장갑, 모자',
  headcount: 2,
  applied_count: 1,
  remaining_count: 1,
  status: { code: 'RECRUITING', label: '모집 중' },
  apply_deadline_at: '2026-11-22T09:00:00Z',
  my_application_status: null,
  requester_display_name: null,
};

describe('서버 응답 모양 — 내 품앗이 모집한 일 상세', () => {
  it('실서버 상세 응답으로 줄이 빠짐없이 나온다(모집한 분은 서버가 안 줘서 없음)', () => {
    const lines = pumasiRecruitLines(HR005);
    expect(lines.map((line) => line.key)).toEqual(['date', 'time', 'place', 'people', 'gear', 'status']);
    expect(lines.find((line) => line.key === 'people').value).toBe('2명 모집 · 1명 함께해요');
    expect(lines.find((line) => line.key === 'status')).toMatchObject({ value: '모집 중', past: false });
  });
});

describe('서버 응답 모양 — 내 신청 내역 공동구매 줄 제목', () => {
  // GET /api/me/applications market[] — 서버는 물건마다 한 줄, 제목 끝에 「 x개수」 (app/api/my_page.py)
  const data = {
    pumasi: [],
    equipment: [],
    welfare: [],
    market: [
      { category: 'MARKET', item_id: 'RI1', title: '계란 30구 x1', status: { code: 'REQUESTED', label: '요청 접수' }, reference_date: '2026-11-21', created_at: '2026-11-19T01:00:00Z' },
      { category: 'MARKET', item_id: 'RI2', title: '두부 x2', status: { code: 'REQUESTED', label: '요청 접수' }, reference_date: '2026-11-21', created_at: '2026-11-19T01:00:00Z' },
    ],
    total_count: 2,
  };

  it('개수(x1)를 떼고 「첫 물건 외 n가지」', () => {
    const [row] = rowsFromApplications(data);
    expect(marketRowTitle(row)).toBe('계란 30구 외 1가지');
  });

  it('물건 하나면 이름만 · 없으면 「공동구매 주문」', () => {
    expect(marketRowTitle({ items: [{ name: '두부 x2' }] })).toBe('두부');
    expect(marketRowTitle({ items: [] })).toBe('공동구매 주문');
  });
});
