// src/kiosk/signup/signupRules.js
// ─────────────────────────────────────────────────────────────────────────────
// 회원가입(S-36 이름·생년월일 → S-37 성별·연락처 → S-38 비밀번호) 입력 규칙 한 곳.
// API는 api/kiosk.js registerMember 하나. 이 파일은 화면이 서버에 보내기 전에 쓰는 순수 함수만 둔다.
//
// ★ 서버가 막지 않는 것(빈 이름 · 미래 생년월일 · 연락처 형식)은 여기서 막는다. (BE 244ce88 확인 · 10/21)
// ★ 쉬운 번호 목록은 서버 app/core/member_rules.py BLOCKED_PINS 와 같게 둔다.
//   서버 목록이 바뀌면 이 목록도 같이 바꾼다 — 다르면 어르신이 끝까지 갔다가 S-38p로 되돌아온다.
// ★ 성별 값·연락처 형식은 서버에 규칙이 없어서 프론트가 정한다(BE 10/21 회신) → F/M · 숫자 11자리로 확정.
// ★ 생년월일 범위도 서버가 안 본다(BE 10/21) → checkBirthDate 가 미래·1900년 이전을 막는다.
// ★ 연락처는 서버 필수(10/22 · BE e1a2a76)
// ★ 가입 성공 = 바로 본인확인(identity_status:'verified') → applyRegistered 로 이름을 남기고 회원 홈으로.
// ─────────────────────────────────────────────────────────────────────────────
import { MEMBER_NAME_KEY, IDENTITY_METHOD_KEY } from '../../kioskSession';   // 가입 성공 뒤 회원 이름·확인 방법 저장용

/** 서버가 422 PIN_NOT_ALLOWED 로 거절하는 쉬운 번호 (member_rules.py 와 같음 · BE 10/21 회신: 0000·같은 숫자 4개·1234·4321·1212·0123) */
export const BLOCKED_PINS = new Set([
  '0000', '1111', '2222', '3333', '4444', '5555', '6666', '7777',
  '8888', '9999', '1234', '4321', '1212', '0123',
]);

/** 성별 값 — 프론트가 정함: F/M (BE 10/21 「형식 제한 없음, 프론트가 정해도 됨」 · DB VARCHAR30 · AI 목업도 M/F) */
export const GENDER_VALUE = { FEMALE: 'F', MALE: 'M' };

/** 숫자 4자리이고 쉬운 번호가 아니면 true. S-38a [확인] 때 서버보다 먼저 막는다. */
export function isAllowedPin(pin) {
  const value = String(pin ?? '');
  if (!/^\d{4}$/.test(value)) return false;   // 형식부터 — Number 로 바꾸지 않는다(0으로 시작하는 번호)
  return !BLOCKED_PINS.has(value);
}

// 이름 앞 군말 — 뒤에 띄어쓰기가 있을 때만 뗀다. ('예지원'처럼 붙어 있는 이름은 안 건드림)
const NAME_FILLER = /^(?:(?:네|예|음|어|아|저기요?|저|그러니까|그)\s+)+/;
// 이름 앞에 붙는 말
const NAME_PREFIX = /^(제\s*이름은|내\s*이름은|이름은|저는|나는|성함은|제가|이름)\s*/;
// 문장 끝말 — 여기서 문장을 자르고 앞부분만 쓴다. 이름을 두 번 말해도 첫 이름만 남는다.
// (띄어쓰기를 지운 뒤에 쓰므로 '이라고 합니다'도 '이라고합니다'로 맞춘다)
const NAME_SENTENCE_END = /(?:입니다|이에요|예요|이야|이고요|이라고합니다|라고합니다|이라고해요|라고해요|합니다)/;
// 맨 끝에 남은 짧은 끝말
const NAME_SUFFIX = /(이요|요|이다|다|야|이고)$/;
// 끝말을 떼고 나면 2~5자가 되는 대답 — 이름이 아니다
const NOT_NAME = new Set(['아니', '맞아', '몰라', '모르', '그래', '싫어', '좋아', '다시', '처음', '뒤로',
  '글쎄', '잠깐', '됐어', '괜찮아', '여보세', '네네', '예예', '아니야']);

/** 한 덩어리(쉼표·마침표로 나눈 조각)에서 이름을 뽑는다. 못 뽑으면 '' */
function nameFromChunk(raw) {
  let s = String(raw).trim();
  s = s.replace(NAME_FILLER, '');          // '네 신동윤' → '신동윤'
  s = s.replace(NAME_PREFIX, '');          // '제 이름은 신동윤' → '신동윤'
  s = s.replace(/\s+/g, '');               // '홍 길 동' 처럼 띄어 들린 것을 붙인다
  s = s.split(NAME_SENTENCE_END)[0];       // '신동윤입니다신동윤이야' → '신동윤'
  s = s.replace(NAME_SUFFIX, '');          // '신동윤야' → '신동윤'
  return /^[가-힣]{2,5}$/.test(s) && !NOT_NAME.has(s) ? s : '';
}

/**
 * STT 글자에서 이름만 뽑는다. 못 뽑으면 '' (화면은 「한 번 더 말씀해 주세요」).
 * 예) '홍길동이요' → '홍길동' · '제 이름은 홍 길 동입니다' → '홍길동' · '신동윤 입니다, 신동윤 이야' → '신동윤'
 * 쉼표·마침표로 나눈 조각을 앞에서부터 보고, 처음 이름이 나온 조각을 쓴다.
 * ⚠ '이요'·'이야'·'야'를 떼므로 끝 글자가 '이'·'야'인 이름(예: 김민이)은 잘릴 수 있다 →
 *   화면은 뽑은 이름을 보여 주고 [다시 말하기]로 고칠 수 있게 둔다(지금 그대로).
 */
export function extractName(text) {
  for (const chunk of String(text ?? '').split(/[.,!?~…。、]/)) {
    const name = nameFromChunk(chunk);
    if (name) return name;
  }
  return '';
}

/**
 * STT 글자로 성별을 고른다. 못 고르면 null (화면은 두 칸 그대로 · 터치로 골라도 됨).
 * '여자'와 '남자'가 같이 들리면(예: '남자 말고 여자') 판정하지 않는다.
 */
export function parseGender(text) {
  const s = String(text ?? '').replace(/\s+/g, '');
  const female = /(여자|여성|여|할머니|아주머니)/.test(s);
  const male = /(남자|남성|남|할아버지|아저씨)/.test(s);
  if (female && !male) return GENDER_VALUE.FEMALE;
  if (male && !female) return GENDER_VALUE.MALE;
  return null;
}

/**
 * 연락처 → 서버에 보낼 값. 010 다음 8자리(키패드 S-37k)만 받는다.
 * @param {string} last8  가운데 4 + 끝 4 숫자
 * @returns {string|null} '01012345678' · 비었거나 모자라면 null(필수 — null 이면 가입 요청을 보내지 않는다)
 */
export function normalizePhone(last8) {
  const digits = String(last8 ?? '').replace(/\D/g, '');
  return digits.length === 8 ? `010${digits}` : null;
}

/** 연락처 화면 표시용 '010-1234-5678' */
export function formatPhone(phone) {
  const d = String(phone ?? '').replace(/\D/g, '');
  return d.length === 11 ? `${d.slice(0, 3)}-${d.slice(3, 7)}-${d.slice(7)}` : '';
}

/**
 * 생년월일 8자리 검사 — 없는 날짜(RUN013 S-36x)와 미래 날짜를 막는다. 서버는 미래 날짜를 막지 않는다.
 * @param {string} yyyymmdd  '19480312'
 * @param {Date} [today]     시험용
 * @returns {{ ok:true, value:string } | { ok:false, reason:'FORMAT'|'NOT_EXIST'|'FUTURE' }}
 */
export function checkBirthDate(yyyymmdd, today = new Date()) {
  const s = String(yyyymmdd ?? '');
  if (!/^\d{8}$/.test(s)) return { ok: false, reason: 'FORMAT' };
  const y = Number(s.slice(0, 4)), m = Number(s.slice(4, 6)), d = Number(s.slice(6, 8));
  const date = new Date(y, m - 1, d);
  // 2월 30일처럼 넘친 날짜는 Date 가 다음 달로 바꾸므로, 다시 꺼내 비교해 없는 날짜를 잡는다
  if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d || y < 1900) {
    return { ok: false, reason: 'NOT_EXIST' };
  }
  const endOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  if (date > endOfToday) return { ok: false, reason: 'FUTURE' };
  return { ok: true, value: `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}` };   // 서버 형식 YYYY-MM-DD
}

/**
 * 화면 초안 → registerMember 인자. 빠진 필수 값이 있으면 그 단계 이름을 돌려준다.
 * @param {{ name?:string, birthDate?:string, gender?:string|null, phone?:string|null, pin?:string }} draft
 * @returns {{ ok:true, payload:object } | { ok:false, step:'S-36'|'S-37'|'S-38' }}
 */
export function buildRegistration(draft = {}) {
  const name = String(draft.name ?? '').trim();
  if (!name) return { ok: false, step: 'S-36' };                                       // 이름 없음
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(draft.birthDate ?? ''))) return { ok: false, step: 'S-36' };
  const phone = String(draft.phone ?? '').replace(/\D/g, '');
  if (!/^010\d{8}$/.test(phone)) return { ok: false, step: 'S-37' };                   // 연락처 없음 — 요청 전에 2단계로
  if (!isAllowedPin(draft.pin)) return { ok: false, step: 'S-38' };
  return {
    ok: true,
    payload: {
      name,
      birthDate: draft.birthDate,
      pin: String(draft.pin),
      gender: draft.gender || null,     // 선택 — 안 골랐으면 null
      phone,                             // 필수 — 숫자 11자리
    },
  };
}

/**
 * 가입 API 오류 → 갈 화면. 화면은 이 결과만 보고 움직인다.
 * @param {{ code?:string, fieldErrors?:Array<{field:string}> }} error  ApiError
 * @returns {'P-19'|'S-38p'|'S-36'|'S-37'|'S-38'|null}  null 이면 공통 오류 처리(SESSION_INVALID 전역 P-01 · 저장 실패 P-04)
 */
export function signupErrorScreen(error) {
  switch (error?.code) {
    case 'DUPLICATE_REQUEST': return 'P-19';      // 같은 사람 확인 → confirmed:true 로 다시
    case 'PIN_NOT_ALLOWED': return 'S-38p';       // 쓸 수 없는 번호 → S-38a 부터 새 번호
    // IDEMPOTENCY_KEY_REUSED(409) 는 프론트 키 실수 — 공통 오류 처리로 넘긴다(null). confirmedKey 로 막는다.
    case 'VALIDATION_FAILED': {
      const fields = (error.fieldErrors ?? []).map((e) => e.field);
      if (fields.includes('pin')) return 'S-38';
      if (fields.includes('phone')) return 'S-37';
      return 'S-36';                              // birth_date · name 등은 1단계로
    }
    default: return null;
  }
}

// ── 가입 성공 뒤 (BE 10/21: 응답 identity_status 'verified' — 세션이 바로 회원 상태) ─────────────

/**
 * 가입 응답을 받은 뒤 부른다. 서버가 세션을 verified 로 바꿨을 때만 이름·확인 방법을 남긴다.
 * 응답에 회원 이름(display_name)이 없어서 화면에서 받은 이름을 그대로 쓴다.
 * @param {{ identity_status?:string }} res  registerMember 응답
 * @param {string} name  가입할 때 보낸 이름
 * @returns {boolean} true 면 회원 홈(A-05 회원)으로, false 면 본인 확인(A-02)으로 보낸다
 */
export function applyRegistered(res, name) {
  if (res?.identity_status !== 'verified') return false;     // 서버가 확인 상태를 안 줬으면 번호로 다시 확인
  if (name) window.sessionStorage.setItem(MEMBER_NAME_KEY, name);
  window.sessionStorage.setItem(IDENTITY_METHOD_KEY, 'PIN');  // 번호(PIN)로 만든 계정 — 얼굴 등록·지우기가 가능한 세션
  return true;
}

/**
 * P-19 [네, 가입할게요] 재전송용 키. 첫 요청과 내용(confirmed)이 달라서 같은 키를 쓰면 안 된다.
 * 첫 키 뒤에 '-confirmed' 를 붙여 「같은 가입 시도의 확인 재전송」임을 남긴다.
 * @param {string} firstKey  화면에 들어올 때 만든 키
 */
export const confirmedKey = (firstKey) => `${firstKey}-confirmed`;
