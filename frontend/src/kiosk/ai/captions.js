// 「문자로 표시」에 쌓는 대화. 조종 창이 아니라 키오스크 창만 적는다.
// 화면이 시연 폴더를 직접 가져오지 않도록 키오스크 AI 쪽에 둔다.

const listeners = new Set();
let lines = [];

export function addCaption(role, text) {
  lines = [...lines, { role, text }];
  listeners.forEach((listen) => listen(lines));
}

export function clearCaptions() {
  lines = [];
  listeners.forEach((listen) => listen(lines));
}

export function subscribeCaptions(listen) {
  listeners.add(listen);
  listen(lines);
  return () => listeners.delete(listen);
}
