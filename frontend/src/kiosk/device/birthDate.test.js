import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatBirthDateLabel, isValidPin, toApiBirthDate } from './birthDate.js';

describe('toApiBirthDate', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('19480312 → 1948-03-12', () => {
    expect(toApiBirthDate('19480312')).toEqual({ ok: true, birth_date: '1948-03-12' });
  });

  it('윤년 20000229 통과', () => {
    expect(toApiBirthDate('20000229')).toEqual({ ok: true, birth_date: '2000-02-29' });
  });

  it('평년 19000229 실패', () => {
    expect(toApiBirthDate('19000229')).toEqual({ ok: false, field: 'birth_date' });
  });

  it('19481332 실패(없는 날)', () => {
    expect(toApiBirthDate('19481332')).toEqual({ ok: false, field: 'birth_date' });
  });

  it('7자리 1948031 실패', () => {
    expect(toApiBirthDate('1948031')).toEqual({ ok: false, field: 'birth_date' });
  });

  it('미래 날짜 실패', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 8, 22)); // 로컬 2026-09-22
    expect(toApiBirthDate('20260923')).toEqual({ ok: false, field: 'birth_date' });
  });

  it('올해 오늘 이후 날짜 실패', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 8, 22));
    // 같은 해 오늘 다음 날
    expect(toApiBirthDate('20261231').ok).toBe(false);
    // 오늘은 통과
    expect(toApiBirthDate('20260922')).toEqual({ ok: true, birth_date: '2026-09-22' });
  });
});

describe('formatBirthDateLabel / isValidPin', () => {
  it('formatBirthDateLabel', () => {
    expect(formatBirthDateLabel('19480312')).toBe('1948년 3월 12일');
  });

  it('pin "0123" 은 문자열 유지·유효', () => {
    const pin = '0123';
    expect(isValidPin(pin)).toBe(true);
    expect(pin).toBe('0123');
    expect(Number(pin)).not.toBe('0123'); // Number 로 바꾸면 안 됨을 상기
  });
});
