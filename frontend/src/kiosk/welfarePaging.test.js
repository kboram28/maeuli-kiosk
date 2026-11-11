import { describe, expect, it } from 'vitest';
import { pageWelfareRows } from './welfarePaging';

// 시험용 줄 수: 10글자마다 한 줄
const linesOf = (text) => Math.max(1, Math.ceil(String(text).length / 10));
const OPTS = { lineHeight: 60, limit: 300, gap: 20 }; // 한 쪽 최대 5줄

describe('pageWelfareRows', () => {
  it('빈 값 줄도 남고 값은 안내 없음', () => {
    // 왜(11/11): 빈 항목을 빼면 6줄이 줄어 공지 상세와 줄 수가 달라진다.
    const pages = pageWelfareRows([
      { label: '신청 기간', value: null },
      { label: '전화', value: '061-000-2222' },
      { label: '장소', value: '' },
      { label: '준비', value: 'not_stated' },
    ], () => 1, OPTS);
    expect(pages).toEqual([[
      { label: '신청 기간', value: '안내 없음' },
      { label: '전화', value: '061-000-2222' },
      { label: '장소', value: '안내 없음' },
      { label: '준비', value: '안내 없음' },
    ]]);
  });

  it('칸이 차면 다음 항목은 다음 쪽으로 (항목 순서 유지)', () => {
    const pages = pageWelfareRows([
      { label: '신청 방법', value: 'a'.repeat(30) }, // 3줄 = 180
      { label: '문의 기관', value: 'b'.repeat(10) }, // 1줄 = 60 → 180+20+60 = 260
      { label: '쉽게 말하면', value: 'c'.repeat(20) }, // 2줄 → 260+20+120 > 300
    ], linesOf, OPTS);
    expect(pages.map((p) => p.map((r) => r.label))).toEqual([['신청 방법', '문의 기관'], ['쉽게 말하면']]);
  });

  it('한 항목이 칸보다 길면 글을 나눠 이름을 다시 달고 이어서 보여 준다', () => {
    const long = '가'.repeat(80); // 8줄 > 5줄
    const pages = pageWelfareRows([{ label: '쉽게 말하면', value: long }], linesOf, OPTS);
    expect(pages.length).toBe(2);
    expect(pages.flat().every((r) => r.label === '쉽게 말하면')).toBe(true);
    expect(pages.flat().map((r) => r.value).join('')).toBe(long); // 글자 손실 없음
  });

  it('항목이 하나도 없으면 빈 1쪽', () => {
    expect(pageWelfareRows([], linesOf, OPTS)).toEqual([[]]);
  });
});
