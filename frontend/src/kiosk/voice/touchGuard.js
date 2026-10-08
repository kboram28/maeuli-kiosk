// 화면 터치는 여기 한 곳만 듣는다. 화면마다 따로 붙이지 않는다.
// 숫자 키 · 빈 곳 · 버튼이 모두 window pointerdown 으로 들어온다.

let touchGen = 0;
let lastTouchAt = 0;
let installed = false;
const handlers = new Set();

function onPointerDown(event) {
  const node = event.target;
  // AI 상태 버튼은 음성 조작이다. 터치가 말을 이긴 것으로 보지 않는다.
  if (node?.closest?.('[data-voice-control]')) return;
  touchGen += 1;
  lastTouchAt = Date.now();
  handlers.forEach((handler) => handler({ touchGen, lastTouchAt }));
}

/** 캡처 단계에서 한 번만 붙인다. */
export function installTouchGuard() {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  window.addEventListener('pointerdown', onPointerDown, true);
}

/** 터치마다 부른다. 돌려받은 함수를 부르면 구독을 끈다. */
export function onTouch(handler) {
  installTouchGuard();
  handlers.add(handler);
  return () => handlers.delete(handler);
}

/** 처리 시작 뒤에 터치가 있었는지 비교하는 번호. */
export function getTouchGen() {
  return touchGen;
}

/** 마지막 터치 시각. 다시 듣기까지 기다리는 시간을 재는 데 쓴다. */
export function getLastTouchAt() {
  return lastTouchAt;
}
