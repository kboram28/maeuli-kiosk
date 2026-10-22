import { describe, expect, it } from 'vitest';
import { resolveIdentityStep } from './fieldErrorMap.js';

describe('resolveIdentityStep', () => {
  it('field_errors 두 개(phone+pin) → PHONE', () => {
    expect(resolveIdentityStep([
      { field: 'phone', reason: 'missing' },
      { field: 'pin', reason: 'string_pattern_mismatch' },
    ])).toBe('PHONE');
  });

  it('birth_date 도 전화번호 단계(PHONE)로 돌린다', () => {
    expect(resolveIdentityStep([
      { field: 'birth_date', reason: 'date_from_datetime_inexact' },
    ])).toBe('PHONE');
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
