import { describe, expect, it } from 'vitest';
import { applyRegistered, confirmedKey, buildRegistration, checkBirthDate, extractName, formatPhone, isAllowedPin, normalizePhone, parseGender, signupErrorScreen } from './signupRules';

describe('회원가입 입력 규칙', () => {
  it('쉬운 번호는 서버보다 먼저 막는다', () => {
    expect(isAllowedPin('1234')).toBe(false);
    expect(isAllowedPin('0000')).toBe(false);
    expect(isAllowedPin('0381')).toBe(true);      // 0으로 시작해도 문자열이면 된다
    expect(isAllowedPin(381)).toBe(false);         // Number 는 3자리가 되어 거절
  });

  it('STT 문장에서 이름만 뽑는다', () => {
    expect(extractName('홍길동이요')).toBe('홍길동');
    expect(extractName('제 이름은 홍 길 동입니다.')).toBe('홍길동');
    expect(extractName('김순자예요')).toBe('김순자');
    expect(extractName('네')).toBe('');            // 한 글자 대답은 이름이 아님
    expect(extractName('잘 모르겠는데요 그냥 해 주세요')).toBe('');
    // 11/16 끝말·군말·두 번 말하기
    expect(extractName('신동윤 입니다')).toBe('신동윤');
    expect(extractName('신동윤 이야')).toBe('신동윤');
    expect(extractName('신동윤야')).toBe('신동윤');
    expect(extractName('신동윤이고요')).toBe('신동윤');
    expect(extractName('저 신동윤이에요')).toBe('신동윤');
    expect(extractName('저는 신동윤입니다')).toBe('신동윤');
    expect(extractName('네 신동윤')).toBe('신동윤');
    expect(extractName('음 신동윤이요')).toBe('신동윤');
    expect(extractName('저기요 신동윤')).toBe('신동윤');
    expect(extractName('이름 신동윤')).toBe('신동윤');
    expect(extractName('신동윤 입니다, 신동윤 이야')).toBe('신동윤');
    expect(extractName('신동윤 입니다 신동윤 이야')).toBe('신동윤');
    expect(extractName('신동윤이라고 합니다')).toBe('신동윤');
    expect(extractName('신동윤이라고 해요')).toBe('신동윤');
    expect(extractName('신동윤입니다…')).toBe('신동윤');
    expect(extractName('남궁민수예요')).toBe('남궁민수');
    expect(extractName('예지원')).toBe('예지원');          // 붙어 있는 '예'는 군말로 안 뗀다
    expect(extractName('김민이요')).toBe('김민');           // 알려진 한계 — [다시 말하기]로 고침
    // 대답은 이름이 아니다
    expect(extractName('아니요')).toBe('');
    expect(extractName('아니야')).toBe('');
    expect(extractName('네 맞아요')).toBe('');
    expect(extractName('몰라요')).toBe('');
    expect(extractName('괜찮아요')).toBe('');
  });

  it('성별은 한쪽만 들릴 때만 고른다', () => {
    expect(parseGender('여자예요')).toBe('F');
    expect(parseGender('할아버지')).toBe('M');
    expect(parseGender('남자 말고 여자')).toBe(null);
    expect(parseGender('글쎄요')).toBe(null);
  });

  it('연락처는 010 다음 8자리만', () => {
    expect(normalizePhone('12345678')).toBe('01012345678');
    expect(normalizePhone('1234')).toBe(null);
    expect(formatPhone('01012345678')).toBe('010-1234-5678');
  });

  it('없는 날짜와 미래 날짜를 막는다', () => {
    const today = new Date(2026, 9, 21);
    expect(checkBirthDate('19480312', today)).toEqual({ ok: true, value: '1948-03-12' });
    expect(checkBirthDate('19520230', today).reason).toBe('NOT_EXIST');
    expect(checkBirthDate('20270101', today).reason).toBe('FUTURE');
    expect(checkBirthDate('1948031', today).reason).toBe('FORMAT');
  });

  it('필수 값이 빠지면 그 단계로 돌려보낸다', () => {
    expect(buildRegistration({ name: ' ', birthDate: '1948-03-12', pin: '0381' })).toEqual({ ok: false, step: 'S-36' });
    expect(buildRegistration({ name: '홍길동', birthDate: '1948-03-12', pin: '1111', phone: '01012345678' })).toEqual({ ok: false, step: 'S-38' });
    expect(buildRegistration({ name: '홍길동', birthDate: '1948-03-12', pin: '0381' })).toEqual({ ok: false, step: 'S-37' });
    const ok = buildRegistration({ name: '홍길동 ', birthDate: '1948-03-12', pin: '0381', gender: 'F', phone: '01012345678' });
    expect(ok.payload).toEqual({ name: '홍길동', birthDate: '1948-03-12', pin: '0381', gender: 'F', phone: '01012345678' });
  });

  it('서버 오류를 화면으로 바꾼다', () => {
    expect(signupErrorScreen({ code: 'DUPLICATE_REQUEST' })).toBe('P-19');
    expect(signupErrorScreen({ code: 'PIN_NOT_ALLOWED' })).toBe('S-38p');
    expect(signupErrorScreen({ code: 'VALIDATION_FAILED', fieldErrors: [{ field: 'pin' }] })).toBe('S-38');
    expect(signupErrorScreen({ code: 'VALIDATION_FAILED', fieldErrors: [{ field: 'birth_date' }] })).toBe('S-36');
    expect(signupErrorScreen({ code: 'SESSION_INVALID' })).toBe(null);
  });

  it('가입 응답이 verified 면 회원 이름을 남긴다', () => {
    const store = {};
    globalThis.window = { sessionStorage: { setItem: (k, v) => { store[k] = v; } } };
    expect(applyRegistered({ identity_status: 'verified' }, '홍길동')).toBe(true);
    expect(store['kiosk-member-name']).toBe('홍길동');
    expect(applyRegistered({ identity_status: 'unverified' }, '홍길동')).toBe(false);
    expect(confirmedKey('k1')).toBe('k1-confirmed');
  });
});
