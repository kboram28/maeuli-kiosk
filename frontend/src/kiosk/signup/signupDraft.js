// 회원가입 도중에만 메모리에 둔다. 생년월일·비밀번호·연락처는 sessionStorage에 넣지 않는다.
// 화면이 A-11 → A-12 → A-13 으로 바뀌며 컴포넌트가 다시 생겨도 같은 값을 쓰게 한다.

const EMPTY = {
  name: '',
  birthDigits: '',
  birthDate: '',
  gender: null,
  phoneDigits: '',
  phone: null,
  pin: '',
  key: '',
};

let draft = { ...EMPTY };

export function readSignupDraft() {
  return { ...draft };
}

export function patchSignupDraft(partial) {
  draft = { ...draft, ...partial };
}

export function clearSignupDraft() {
  draft = { ...EMPTY };
}
