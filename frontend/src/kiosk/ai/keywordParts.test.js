import { describe, expect, it } from 'vitest';
import { chipLabel, chipTone, splitByKeywords } from './keywordParts';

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

describe('칩 색', () => {
  it('짝수는 라임, 홀수는 청록이다', () => {
    expect(chipTone(0)).toBe('lime');
    expect(chipTone(1)).toBe('teal');
    expect(chipTone(2)).toBe('lime');
  });
});
