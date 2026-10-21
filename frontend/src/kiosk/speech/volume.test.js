import { describe, expect, it } from 'vitest';
import { VOLUME_GAINS, clampVolumeLevel, getVolumeLevel } from './volume';

describe('volume', () => {
  it('기본은 3단계이고 배율은 1.0 이다', () => {
    expect(getVolumeLevel()).toBe(3);
    expect(VOLUME_GAINS[3]).toBe(1);
    expect(VOLUME_GAINS[4]).toBeGreaterThan(1);
    expect(VOLUME_GAINS[1]).toBeLessThan(1);
  });

  it('1에서 5 밖은 기본 단계로 되돌린다', () => {
    expect(clampVolumeLevel(0)).toBe(3);
    expect(clampVolumeLevel(6)).toBe(3);
    expect(clampVolumeLevel(5)).toBe(5);
  });
});
