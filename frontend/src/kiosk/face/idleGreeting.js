// 대기 화면에서 지금 앞에 있는 사람에게 G-00 을 이미 읽었는지.
// 세션 저장이 아니다. 이용을 끝내면 sessionStorage 와 함께 여기도 비운다.
// 왜(11/17 선 멘트): 같은 사람에게 첫 인사를 두 번 읽지 않으려고 메모리에만 둔다.

let greetedAtIdle = false;

export function hasIdleGreeted() {
  return greetedAtIdle;
}

export function markIdleGreeted() {
  greetedAtIdle = true;
}

export function clearIdleGreeting() {
  greetedAtIdle = false;
}
