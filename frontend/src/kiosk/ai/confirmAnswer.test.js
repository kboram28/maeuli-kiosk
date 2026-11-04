import { describe, expect, it } from 'vitest';
import { classifyConfirmAnswer, replaceDatePart } from './confirmAnswer';

describe('확인 대답 나누기', () => {
  it('응·네·맞아요는 맞아요다', () => {
    expect(classifyConfirmAnswer('응')).toEqual({ kind: 'yes' });
    expect(classifyConfirmAnswer('네.')).toEqual({ kind: 'yes' });
    expect(classifyConfirmAnswer('맞아요')).toEqual({ kind: 'yes' });
  });

  it('아니·아뇨는 다시다', () => {
    expect(classifyConfirmAnswer('아니')).toEqual({ kind: 'no' });
    expect(classifyConfirmAnswer('아뇨')).toEqual({ kind: 'no' });
  });

  it('아니 뒤에 날짜가 있으면 그 날짜로 고친다', () => {
    expect(classifyConfirmAnswer('아니 8일')).toEqual({ kind: 'fix', fix: '8일' });
    expect(classifyConfirmAnswer('아니요, 11월 8일')).toEqual({ kind: 'fix', fix: '11월 8일' });
  });

  it('그 밖과 빈 말은 모름이다', () => {
    expect(classifyConfirmAnswer('계란 두 판')).toEqual({ kind: 'other' });
    expect(classifyConfirmAnswer('응 그리고 우유도')).toEqual({ kind: 'other' });
    expect(classifyConfirmAnswer('')).toEqual({ kind: 'other' });
  });
});

describe('날짜 부분만 바꾸기', () => {
  it('원문의 날짜·요일만 바꾼다', () => {
    expect(replaceDatePart('7일 수요일 마을회관 제초', '7일 수요일', '8일')).toBe('8일 마을회관 제초');
  });

  it('그 부분이 없으면 null 이다', () => {
    expect(replaceDatePart('마을회관 제초', '7일 수요일', '8일')).toBeNull();
  });
});
