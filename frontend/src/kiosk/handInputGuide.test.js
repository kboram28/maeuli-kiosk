// 번호 화면 손 입력 안내 — 회원가입 상태별로 맞는 안내를 고르는지 (11/25)
import { describe, expect, it } from 'vitest';
import { HAND_INPUT_GUIDE, signupHandGuide } from './handInputGuide';

const base = { step: 1, phase: 'listen', born: false, hasGender: false, hasPhone: false };

describe('회원가입 손 입력 안내', () => {
  it('이름 듣는 중에는 안내하지 않는다', () => {
    expect(signupHandGuide(base)).toBeNull();
  });
  it('이름 뒤 생년월일 전이면 [입력하기] 안내 (S-36b)', () => {
    expect(signupHandGuide({ ...base, phase: 'form' })).toBe(HAND_INPUT_GUIDE.birthForm);
  });
  it('생년월일 키패드 (S-36k)', () => {
    expect(signupHandGuide({ ...base, phase: 'pad' })).toBe(HAND_INPUT_GUIDE.birthPad);
  });
  it('생년월일을 적었으면 안내하지 않는다', () => {
    expect(signupHandGuide({ ...base, phase: 'form', born: true })).toBeNull();
  });
  it('성별 듣는 중에는 안내하지 않는다', () => {
    expect(signupHandGuide({ ...base, step: 2 })).toBeNull();
  });
  it('성별 뒤 연락처 전이면 [입력하기] 안내 (S-37b)', () => {
    expect(signupHandGuide({ ...base, step: 2, phase: 'form', hasGender: true })).toBe(HAND_INPUT_GUIDE.phoneForm);
  });
  it('연락처 키패드 (S-37k)', () => {
    expect(signupHandGuide({ ...base, step: 2, phase: 'pad', hasGender: true })).toBe(HAND_INPUT_GUIDE.phonePad);
  });
  it('연락처를 적었거나 비밀번호 단계면 안내하지 않는다', () => {
    expect(signupHandGuide({ ...base, step: 2, phase: 'form', hasGender: true, hasPhone: true })).toBeNull();
    expect(signupHandGuide({ ...base, step: 3, phase: 'enter' })).toBeNull();
  });
  it('소리에는 까닭을 앞에 붙이고, 화면 글에는 붙이지 않는다', () => {
    Object.values(HAND_INPUT_GUIDE).forEach((g) => {
      expect(g.speech.startsWith('다른 사람이 들을 수 있어서')).toBe(true);
      expect(g.screen.includes('다른 사람')).toBe(false);
    });
  });
});
