import { describe, expect, it } from 'vitest';
import { kioskBackTarget } from './kioskBack';

describe('kioskBackTarget', () => {
  it('대분류 하위 화면은 그 첫 화면으로 간다', () => {
    expect(kioskBackTarget('C-06')).toBe('C-01');
    expect(kioskBackTarget('C-02')).toBe('C-01');
    expect(kioskBackTarget('E-03a')).toBe('E-01');
    expect(kioskBackTarget('E-10')).toBe('E-01');
    expect(kioskBackTarget('D-04')).toBe('D-00');
  });

  it('대분류 첫 화면은 홈으로 간다', () => {
    expect(kioskBackTarget('C-01')).toBe('A-05');
    expect(kioskBackTarget('E-01')).toBe('A-05');
    expect(kioskBackTarget('D-00')).toBe('A-05');
    expect(kioskBackTarget('A-10')).toBe('A-05');
  });

  it('대분류가 아닌 화면은 목적지를 정하지 않는다', () => {
    expect(kioskBackTarget('W-02')).toBeNull();
    expect(kioskBackTarget('A-09')).toBeNull();
    expect(kioskBackTarget('A-05')).toBeNull();
    expect(kioskBackTarget('F-02')).toBeNull();
  });
});
