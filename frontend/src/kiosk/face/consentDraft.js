// 동의 여부만 메모리에 둔다. sessionStorage 에 넣지 않는다.
// 성공·거절·세션 종료 때 지운다. 읽자마자 지우면 개발 모드가 화면을 두 번 열 때 동의가 사라진다.

let agreed = false;

export function setConsentDraft(value) {
  agreed = value === true;
}

export function readConsentDraft() {
  return agreed;
}

export function clearConsentDraft() {
  agreed = false;
}
