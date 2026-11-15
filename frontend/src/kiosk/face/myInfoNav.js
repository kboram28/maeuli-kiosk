export const MY_INFO_PANEL_KEY = 'kiosk-myinfo-panel'; // 왜(11/16): 화면·AI 이동·메뉴가 같은 값을 쓴다
export const MY_INFO_PANEL_EVENT = 'kiosk-myinfo-panel'; // 왜(11/16): 이미 A-09 에 있을 때 칸만 바꾸는 신호 (E-10 의 kiosk-help-tab 과 같은 방식)

// 내 정보(A-09) 안의 뒤로. 표에 없는 hub 는 null 이라 키오스크 [뒤로]가 앞 화면으로 나간다.
// 신청 내역만 예외: 도움 기록의 [내 신청 내역 전체 보기]로 들어왔으면 help 로 돌아간다.

export const PANEL_PARENT = {
  edit: 'hub', // S-35n → S-35
  face: 'edit', // S-35o·S-35m → S-35n
  editList: 'edit', // S-35p → S-35n
  profile: 'editList', // S-35q → S-35p
  help: 'editList', // S-35t → S-35p
  welfare: 'hub', // S-35r → S-35 ([저장한 소식]에서 들어옴)
  history: 'hub', // S-35h → S-35 (단, 도움 기록에서 들어왔으면 'help')
  visit: 'history', // 공동구매 방문 장바구니 → S-35h
};

/** 지금 패널의 뒤로 한 칸. hub 와 표에 없는 값은 null. */
export function myInfoBackTarget(panel, historyFrom = 'hub') {
  if (panel === 'history' && historyFrom === 'help') return 'help';
  return PANEL_PARENT[panel] ?? null;
}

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
