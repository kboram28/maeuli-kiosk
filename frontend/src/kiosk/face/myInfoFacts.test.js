import { describe, expect, it } from 'vitest';
import { helpBalanceFromApi, profileFromApi } from './myInfoFacts';

describe('내 정보 프로필', () => {
  it('이름·마을·가입 상태만 고르고 빈 값은 비운다', () => {
    expect(profileFromApi({
      display_name: '김영수',
      village_name: '',
      registration_status: { code: 'REGISTERED', label: '등록됨' },
    })).toEqual({ name: '김영수', village: '', statusLabel: '등록됨' });
  });
});

describe('도움 기록', () => {
  it('최근 3줄과 역할 문구만 고른다', () => {
    const balance = helpBalanceFromApi({
      received: 1,
      given: 2,
      sentences: ['갚을 품앗이가 없어요.'],
      recent: [
        { help_request_id: 'a', role: 'helper', work_date: '2026-10-09', task: '고추 따기', counterpart_display_name: null },
        { help_request_id: 'b', role: 'requester', work_date: '2026-10-02', task: '감 따기', counterpart_display_name: null },
        { help_request_id: 'c', role: 'helper', work_date: '2026-09-28', task: '마당 풀 뽑기', counterpart_display_name: null },
        { help_request_id: 'd', role: 'helper', work_date: '2026-09-01', task: '네 번째', counterpart_display_name: null },
      ],
    });
    expect(balance.given).toBe(2);
    expect(balance.received).toBe(1);
    expect(balance.sentence).toBe('갚을 품앗이가 없어요.');
    expect(balance.recent.map((row) => row.when)).toEqual([
      '10월 9일 · 도와줬어요',
      '10월 2일 · 도움 받았어요',
      '9월 28일 · 도와줬어요',
    ]);
  });
});
