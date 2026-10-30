import { describe, expect, it } from 'vitest';
import { chipLabel, chipState, revealedCountAt, splitByKeywords } from './keywordParts';

const NOTICE = '이번 주 이장님 공지가 뭐야?';
const NOTICE_KEYWORDS = [
  { word: '이번 주', type: 'date_range', value: null, start: 0, end: 4 },
  { word: '이장님', type: 'notice_category', value: 'VILLAGE_HEAD', start: 5, end: 8 },
  { word: '공지', type: 'domain', value: 'NOTICE', start: 9, end: 11 },
];

describe('문장 키워드 조각', () => {
  it('예시 구간을 키워드 세 조각과 나머지 글자 순서로 나눈다', () => {
    const parts = splitByKeywords(NOTICE, NOTICE_KEYWORDS);
    expect(parts.map((part) => part.text).join('')).toBe(NOTICE);
    expect(parts.filter((part) => part.isKeyword).map((part) => part.text)).toEqual(['이번 주', '이장님', '공지']);
    expect(parts.filter((part) => !part.isKeyword).map((part) => part.text)).toEqual([' ', ' ', '가 뭐야?']);
  });

  it('start/end 가 틀려도 단어로 다시 찾아 강조한다', () => {
    const parts = splitByKeywords(NOTICE, [{ word: '이장님', start: 0, end: 2 }]);
    expect(parts.filter((part) => part.isKeyword).map((part) => part.text)).toEqual(['이장님']);
  });

  it('문장에 없는 단어는 강조에서 뺀다', () => {
    const parts = splitByKeywords('계란', [{ word: '라면', start: 0, end: 2 }]);
    expect(parts.some((part) => part.isKeyword)).toBe(false);
    expect(parts.map((part) => part.text).join('')).toBe('계란');
  });

  it('겹치는 키워드는 앞의 것만 남긴다', () => {
    const parts = splitByKeywords('이장님 공지', [
      { word: '이장님', start: 0, end: 3 },
      { word: '장님', start: 1, end: 3 },
    ]);
    expect(parts.filter((part) => part.isKeyword).map((part) => part.text)).toEqual(['이장님']);
  });
});

describe('칩 글자', () => {
  it('display 가 있으면 그 이름을 쓰고 없으면 들린 말을 쓴다', () => {
    expect(chipLabel({ word: '계란', display: '달걀' })).toBe('달걀');
    expect(chipLabel({ word: '계란' })).toBe('계란');
  });

  it('문장 강조는 display 가 있어도 들린 글자를 쓴다', () => {
    const parts = splitByKeywords('계란 사 줘', [
      { word: '계란', display: '달걀', start: 0, end: 2 },
    ]);
    expect(parts.filter((part) => part.isKeyword).map((part) => part.text)).toEqual(['계란']);
  });
});

describe('칩 상태', () => {
  it('나타난 개수에 따라 숨김·라임·청록을 정한다', () => {
    expect(chipState(0, 0)).toBe('hidden');
    expect(chipState(0, 1)).toBe('lime');
    expect(chipState(0, 2)).toBe('teal');
    expect(chipState(1, 2)).toBe('lime');
    expect(chipState(2, 2)).toBe('hidden');
  });
});

describe('문장 창에 들어온 키워드 수', () => {
  const spans = [40, 330, 420, 610, 700].map((right, index) => ({ index, right }));

  it('오른쪽 끝이 520px 창 안으로 들어온 개수를 센다', () => {
    const base = { windowWidth: 520, spans, total: 5 };
    expect(revealedCountAt({ ...base, trackX: 520 })).toBe(0);
    expect(revealedCountAt({ ...base, trackX: 150 })).toBe(2);
    expect(revealedCountAt({ ...base, trackX: 0 })).toBe(3);
    expect(revealedCountAt({ ...base, trackX: -200 })).toBe(5);
  });

  it('문장에 없는 키워드는 앞 키워드와 함께 센다', () => {
    const withGap = [
      { index: 0, right: 40 },
      { index: 2, right: 420 },
    ];
    expect(revealedCountAt({ trackX: 150, windowWidth: 520, spans: withGap, total: 3 })).toBe(2);
    expect(revealedCountAt({ trackX: 0, windowWidth: 520, spans: withGap, total: 3 })).toBe(3);
    expect(revealedCountAt({
      trackX: 0,
      windowWidth: 520,
      spans: [{ index: 1, right: 40 }],
      total: 2,
    })).toBe(0);
  });
});
