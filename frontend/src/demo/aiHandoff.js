// 완료 화면이 서버에서 다시 읽을 번호. 화면에 남아 있던 초안은 쓰지 않는다.
const HANDOFF_KEY = 'kiosk-ai-handoff';

export function writeAiHandoff(handoff) {
  window.sessionStorage.setItem(HANDOFF_KEY, JSON.stringify(handoff));
}

export function readAiHandoff() {
  try {
    return JSON.parse(window.sessionStorage.getItem(HANDOFF_KEY) || 'null');
  } catch {
    return null;
  }
}

export function clearAiHandoff() {
  window.sessionStorage.removeItem(HANDOFF_KEY);
}
