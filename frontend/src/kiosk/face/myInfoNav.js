// 내 정보(A-09) 안의 뒤로. 신청 내역·얼굴 관리에서 누르면 고르는 화면으로 돌아간다.
// 고르는 화면에서는 false 를 돌려, 키오스크 뒤로가기가 앞 화면으로 나간다.

let inner = false;
let handler = null;

export function setMyInfoInner(value) {
  inner = Boolean(value);
  window.dispatchEvent(new CustomEvent('kiosk-myinfo-nav'));
}

export function myInfoHasInner() {
  return inner;
}

export function setMyInfoBackHandler(fn) {
  handler = fn;
  return () => {
    if (handler === fn) handler = null;
  };
}

/** 화면 안 뒤로를 처리했으면 true. 아니면 키오스크 뒤로가기가 이어서 한다. */
export function consumeMyInfoBack() {
  if (!handler) return false;
  return handler() === true;
}
