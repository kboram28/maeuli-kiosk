import { describe, expect, it } from 'vitest';
import { chipLabel, chipTone, splitByKeywords, visibleChips } from './keywordParts';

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

describe('보이는 칩', () => {
  const chips = ['배추', '계란', '라면', '휴지'].map((text) => ({ text, source: 'heard' }));

  it('4개면 앞 3개만 보이고 더 있음을 알린다', () => {
    expect(visibleChips(chips)).toEqual({ list: chips.slice(0, 3), more: true });
  });

  it('2개면 더 없음을 알린다', () => {
    expect(visibleChips(chips.slice(0, 2))).toEqual({ list: chips.slice(0, 2), more: false });
  });

  it('짐작한 말은 청록, 들은 말은 라임', () => {
    expect(chipTone({ source: 'heard' })).toBe('lime');
    expect(chipTone({ source: 'guessed' })).toBe('teal');
    expect(chipTone({ source: 'other' })).toBe('lime');
  });
});

// ── 긴 말 조각 넘기기 (11/06) ────────────────────────────────────────────────
import { chipsForChunk, sentenceChunks, sentenceWords, wordText } from './keywordParts';

// 왜: 글자 수 × 36 으로 폭을 흉내 낸다(굵은 글자는 조금 더 넓게)
const fakeMeasure = (text, bold) => [...text].length * (bold ? 38 : 36);

describe('긴 말 조각', () => {
  const LONG = '7일 수요일 마을회관 주변 제초 2명 모집하고 장갑, 모자 필요해';
  const parts = splitByKeywords(LONG, [{ word: '7일', start: 0, end: 2 }]);

  it('키워드와 붙은 글자는 한 낱말로 묶는다', () => {
    const words = sentenceWords(splitByKeywords('7일에 제초', [{ word: '7일', start: 0, end: 2 }]));
    expect(words.map(wordText)).toEqual(['7일에', '제초']);
    expect(words[0].pieces.map((piece) => piece.isKeyword)).toEqual([true, false]);
  });

  it('칸에 다 들어가면 한 조각이다', () => {
    const chunks = sentenceChunks(sentenceWords(splitByKeywords('독감 주사 공지 보여 줘', [])), fakeMeasure, 687);
    expect(chunks).toHaveLength(1);
  });

  it('넘치면 낱말 경계에서 나누고, 조각을 이으면 원래 문장이다', () => {
    const chunks = sentenceChunks(sentenceWords(parts), fakeMeasure, 687);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.map((chunk) => chunk.words.map(wordText).join(' ')).join(' ')).toBe(LONG);
    // 왜: 「…」와 따옴표까지 넣어도 칸을 넘지 않아야 한다
    chunks.forEach((chunk) => {
      const text = chunk.words.map(wordText).join(' ');
      expect(fakeMeasure(`「…${text}…」`, false)).toBeLessThanOrEqual(687 + 38 * 2);
    });
  });

  it('조각 칩은 그 조각 칩부터, 모자라면 앞 조각 칩으로 채운다', () => {
    const chips = [{ text: '7일' }, { text: '마을회관 주변 제초' }, { text: '2명' }, { text: '장갑' }, { text: '모자' }];
    const joined = LONG;
    const last = { start: joined.indexOf('2명'), end: joined.length };
    expect(chipsForChunk(chips, last, joined).map((chip) => chip.text)).toEqual(['2명', '장갑', '모자']);
    const first = { start: 0, end: joined.indexOf('2명') - 1 };
    expect(chipsForChunk(chips, first, joined).map((chip) => chip.text)).toEqual(['7일', '마을회관 주변 제초']);
  });

  it('문장에 없는 칩(짐작한 말)은 첫 조각에 둔다', () => {
    const chips = [{ text: '어르신 독감 예방접종 안내', source: 'guessed' }];
    expect(chipsForChunk(chips, { start: 0, end: 5 }, '독감 주사 공지').map((chip) => chip.text)).toEqual(['어르신 독감 예방접종 안내']);
  });
});
