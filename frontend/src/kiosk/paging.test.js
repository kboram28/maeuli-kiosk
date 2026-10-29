import { describe, expect, it } from 'vitest';
import { pageWindow } from './market/marketLine';
import { packByHeight, pageByLines, splitSentences } from './paging';

describe('pageWindow', () => {
  it('0개면 1쪽의 빈 목록', () => {
    expect(pageWindow([], 0, 4)).toEqual({ page: 0, count: 1, items: [] });
  });

  it('정확히 n개면 1쪽', () => {
    const items = [1, 2, 3, 4];
    expect(pageWindow(items, 0, 4)).toEqual({ page: 0, count: 1, items });
  });

  it('n+1개면 2쪽이고 둘째 쪽은 1개', () => {
    const view = pageWindow([1, 2, 3, 4, 5], 1, 4);
    expect(view.count).toBe(2);
    expect(view.items).toEqual([5]);
  });

  it('범위를 넘는 쪽 번호는 마지막 쪽', () => {
    const view = pageWindow([1, 2, 3, 4, 5], 9, 4);
    expect(view.page).toBe(1);
    expect(view.items).toEqual([5]);
  });
});

describe('요약 문장 나누기', () => {
  it('마침표·느낌표·물음표·요. 뒤에서 나눈다', () => {
    expect(splitSentences('안녕하세요. 오세요! 갈까요? 끝')).toEqual([
      '안녕하세요.',
      '오세요!',
      '갈까요?',
      '끝',
    ]);
  });

  it('3줄에 들어가면 문장째 한 쪽에 둔다', () => {
    const measure = (value) => (value.length > 20 ? 4 : 1);
    const pages = pageByLines('짧은 문장. 다음 문장.', measure, 3);
    expect(pages).toEqual(['짧은 문장. 다음 문장.']);
  });

  it('다음 문장이 3줄을 넘기면 새 쪽으로 넘긴다', () => {
    const measure = (value) => (value.includes('짧') && value.includes('긴') ? 4 : 1);
    const pages = pageByLines('짧다. 긴 문장이다.', measure, 3);
    expect(pages).toEqual(['짧다.', '긴 문장이다.']);
  });

  it('한 문장이 3줄을 넘으면 그 문장만 글자로 나눈다', () => {
    const measure = (value) => (value.length > 3 ? 4 : 1);
    const pages = pageByLines('가나다라.', measure, 3);
    expect(pages.join('')).toBe('가나다라.');
    expect(pages.length).toBeGreaterThan(1);
    expect(pages.every((page) => page.length <= 3)).toBe(true);
  });
});

describe('packByHeight', () => {
  it('최대 장수 안이면 한 쪽', () => {
    expect(packByHeight([100, 100], 400, 16, 3)).toEqual([[0, 1]]);
  });

  it('칸을 넘는 줄은 다음 쪽 첫 줄', () => {
    expect(packByHeight([200, 200, 200], 420, 16, 3)).toEqual([[0, 1], [2]]);
  });

  it('방문 높이 [300, 500, 200, 800] · 칸 716 · 사이 20 · 최대 5', () => {
    // 왜: 300+20+500=820 > 716, 500+20+200=720 > 716, 800은 칸보다 커도 혼자 한 쪽
    expect(packByHeight([300, 500, 200, 800], 716, 20, 5)).toEqual([[0], [1], [2], [3]]);
  });

  it('방문 높이 [200, 200, 200]은 한 쪽', () => {
    // 왜: 200×3 + 20×2 = 640 ≤ 716
    expect(packByHeight([200, 200, 200], 716, 20, 5)).toEqual([[0, 1, 2]]);
  });
});

