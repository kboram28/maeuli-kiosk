import { describe, expect, it } from 'vitest';
import {
  firstMissingPage,
  otherPageMissingNote,
  resultStatusText,
} from './resultStatus';

const people = (n) => Array.from({ length: n }, (_, i) => ({ applicationId: `A-${i}` }));

describe('resultStatusText', () => {
  it('아직 남은 분(주황) 문구', () => {
    expect(resultStatusText({
      remaining: 3,
      yesCount: 1,
      noCount: 1,
      correcting: false,
      changedCount: 0,
      otherNote: '',
    })).toEqual({ kind: 'left', text: '아직 3분 남았어요' });
  });

  it('모두 고름(초록) 문구', () => {
    expect(resultStatusText({
      remaining: 0,
      yesCount: 4,
      noCount: 1,
      correcting: false,
      changedCount: 0,
      otherNote: '',
    })).toEqual({ kind: 'ready', text: '모두 골랐어요 · 왔어요 4분 · 못 왔어요 1분' });
  });

  it('고치기(청록) 문구', () => {
    expect(resultStatusText({
      remaining: 0,
      yesCount: 3,
      noCount: 1,
      correcting: true,
      changedCount: 1,
      otherNote: '',
    })).toEqual({ kind: 'correct', text: '바꾼 줄 1 · 왔어요 3분 · 못 왔어요 1분' });
  });

  it('빠진 분 강조 문구', () => {
    expect(resultStatusText({
      highlightMissing: true,
      remaining: 2,
      yesCount: 1,
      noCount: 0,
      correcting: false,
      changedCount: 0,
      otherNote: '다음 쪽 1분 포함',
    })).toEqual({ kind: 'missing', text: '빠진 분이 있어요 · 표시된 줄을 골라 주세요' });
  });
});

describe('otherPageMissingNote · firstMissingPage', () => {
  it('다음 쪽 n분 포함을 센다', () => {
    const list = people(5);
    const choices = { 'A-0': true, 'A-1': false };
    expect(otherPageMissingNote(list, choices, 0, 4)).toBe('다음 쪽 1분 포함');
    expect(resultStatusText({
      remaining: 3,
      yesCount: 1,
      noCount: 1,
      correcting: false,
      changedCount: 0,
      otherNote: otherPageMissingNote(list, choices, 0, 4),
    }).text).toBe('아직 3분 남았어요 (다음 쪽 1분 포함)');
  });

  it('앞 쪽 n분 포함을 센다', () => {
    const list = people(5);
    const choices = { 'A-4': true };
    expect(otherPageMissingNote(list, choices, 1, 4)).toBe('앞 쪽 4분 포함');
  });

  it('빠진 분이 있는 첫 쪽으로 이동한다', () => {
    const list = people(5);
    const choices = { 'A-0': true, 'A-1': true, 'A-2': true, 'A-3': true };
    expect(firstMissingPage(list, choices, 4)).toBe(1);
  });
});
