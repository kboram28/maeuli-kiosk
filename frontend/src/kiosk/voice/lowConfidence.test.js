import { describe, expect, it } from 'vitest';
import { lowConfidenceRoute } from './lowConfidence';

describe('낮은 신뢰도 길', () => {
  it('일반 화면은 키워드창에서 확인한다', () => {
    expect(lowConfidenceRoute('E-02', true)).toBe('confirm');
  });

  it('잠금·칩만·회원가입은 다시 듣는다', () => {
    expect(lowConfidenceRoute('A-11', true)).toBe('retry');
    expect(lowConfidenceRoute('A-12', true)).toBe('retry');
    expect(lowConfidenceRoute('A-09', true)).toBe('retry');
    expect(lowConfidenceRoute('E-10', true)).toBe('retry');
    expect(lowConfidenceRoute('D-06', true)).toBe('retry');
  });

  it('확인창을 끄면 다시 듣는다', () => {
    expect(lowConfidenceRoute('E-02', false)).toBe('retry');
  });
});
