import { describe, expect, it } from 'vitest';
import { resolveIdentityStep } from './fieldErrorMap.js';

describe('resolveIdentityStep', () => {
  it('field_errors 두 개(birth_date+pin) → BIRTH_DATE', () => {
    expect(resolveIdentityStep([
      { field: 'birth_date', reason: 'date_from_datetime_inexact' },
      { field: 'pin', reason: 'string_pattern_mismatch' },
    ])).toBe('BIRTH_DATE');
  });

  it('pin 만 → PIN', () => {
    expect(resolveIdentityStep([
      { field: 'pin', reason: 'string_pattern_mismatch' },
    ])).toBe('PIN');
  });

  it('모르는 field → 이동 없음(null)', () => {
    expect(resolveIdentityStep([
      { field: 'village_id', reason: 'NOT_REGISTERED' },
    ])).toBe(null);
  });

  it('빈 배열 → null', () => {
    expect(resolveIdentityStep([])).toBe(null);
  });
});
