/*
 * longPressRelease — 길게 눌렀다 뗀 것(롱 릴리즈)도 짧게 누른 것과 같은 「누름」으로 처리
 * ─────────────────────────────────────────────────────────────
 * 왜 필요한가 (11/25 동동 요청)
 *  · 터치 화면에서 손가락을 오래 대고 있으면 브라우저가 「길게 누르기」로 보고
 *    오른쪽 클릭 메뉴(contextmenu)·글자 선택을 띄우고, 손을 떼도 click 을 보내지 않는다.
 *  · 어르신은 버튼을 천천히·꾹 누르는 경우가 많아서, onClick 으로 만든 버튼
 *    (연습 화면 칸, 대기 화면 카드, 사이드 메뉴 등)이 「눌렀는데 안 됨」이 된다.
 *  · usePressFeedback(pointerup 기반) 버튼도, 메뉴·글자 선택이 뜨면 pointercancel 이 와서 취소된다.
 *
 * 어떻게 하나 (버튼마다 고치지 않고 화면 전체에 감시 장치 하나만 둔다)
 *  1) 손가락·펜으로 누른 동안 뜨는 contextmenu(길게 누르기 메뉴)를 막는다
 *     → 메뉴가 안 뜨니 pointercancel 이 오지 않고, pointerup 버튼(usePressFeedback)은 그대로 동작한다.
 *  2) LONG_MS 이상 누르고 같은 버튼 안에서 뗐는데, 브라우저가 click 을 보내지 않으면
 *     WAIT_NATIVE_MS 뒤에 그 버튼에 click 을 대신 한 번 보낸다.
 *     → 브라우저가 스스로 click 을 보낸 경우에는 아무것도 하지 않는다(두 번 눌림 방지).
 *  3) 누른 채 손가락을 MOVE_PX 넘게 움직였거나(밀기), 버튼 밖에서 뗐거나,
 *     잠긴(disabled) 버튼이면 누름으로 치지 않는다 — 짧은 누름과 같은 규칙.
 *  4) 마우스 왼쪽 버튼은 오래 눌러도 원래 click 이 오므로 건드리지 않는다.
 *  5) 11/25 터치 모니터 시험: 크롬이 터치 모니터를 「마우스」로 인식하는 경우가 있다(터치 점 0개).
 *     이런 모니터는 꾹 누르면 「오른쪽 클릭」(button 2)으로 바꿔 보내서 click 이 안 온다.
 *     → 키오스크에는 오른쪽 클릭 쓸 일이 없으니, 오른쪽 버튼으로 누르고 뗀 것도 같은 누름으로 본다
 *       (오래 눌렀는지와 상관없이). 오른쪽 클릭 메뉴도 막는다.
 */

// 이 시간(ms) 이상 누르고 있었으면 「길게 누름」으로 본다 (브라우저 길게 누르기 기준보다 조금 짧게)
export const LONG_MS = 400;
// 손을 뗀 뒤 브라우저 click 을 기다리는 시간(ms) — 안 오면 대신 보낸다
export const WAIT_NATIVE_MS = 120;
// 누른 채 이만큼(px) 넘게 움직이면 밀기로 보고 누름으로 치지 않는다
export const MOVE_PX = 24;

// 「누를 수 있는 것」 — 여기서 가장 가까운 요소를 누름 대상으로 본다
const CLICKABLE = [
  'button',
  '[role="button"]',
  'a[href]',
  'label',
  'summary',
  'input[type="checkbox"]',
  'input[type="radio"]',
  '[data-long-release]', // 위 목록에 없는 요소도 이 표시를 붙이면 같은 처리를 받는다
].join(',');

let down = null; // 지금 누르고 있는 손가락 { id, el, x, y, at, right }
let pending = null; // 손을 뗀 뒤 click 을 기다리는 중 { el, got, timer }
let touchActiveUntil = 0; // 이 시각까지는 터치 중으로 보고 contextmenu 를 막는다
let synthesizing = false; // 우리가 대신 보내는 click 인지 표시
let installed = false;

/** 버튼이 잠겨 있는지 (disabled 또는 aria-disabled) */
function isDisabled(el) {
  return Boolean(el.disabled) || el.getAttribute('aria-disabled') === 'true';
}

/** 뗀 위치가 버튼 안인지 — 터치는 누른 요소에 묶여 event.target 이 바뀌지 않으므로 좌표로 본다 */
function isInside(el, x, y) {
  const r = el.getBoundingClientRect();
  return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
}

function clearPending() {
  if (pending?.timer) clearTimeout(pending.timer);
  pending = null;
}

/** 오른쪽 버튼(button 2) 누름인지 — 꾹 누르면 오른쪽 클릭으로 바꿔 보내는 터치 모니터 대응 */
function isRightButton(event) {
  return event.button === 2;
}

export function handlePointerDown(event) {
  const right = isRightButton(event);
  // 마우스 왼쪽 버튼은 원래 click 이 온다 → 건드리지 않음
  if (event.pointerType === 'mouse' && !right) return;
  touchActiveUntil = Number.POSITIVE_INFINITY; // 누르고 있는 동안은 계속 메뉴를 막는다
  if (event.isPrimary === false) return; // 두 번째 손가락은 무시
  const el = event.target?.closest?.(CLICKABLE);
  down = el ? { id: event.pointerId, el, x: event.clientX, y: event.clientY, at: Date.now(), right } : null;
}

export function handlePointerUp(event) {
  const d = down;
  if (event.pointerType === 'mouse' && !d?.right && !isRightButton(event)) return;
  // 손을 뗀 직후 늦게 오는 contextmenu 도 막기 위해 잠깐 더 막아 둔다
  touchActiveUntil = Date.now() + 500;
  if (!d || d.id !== event.pointerId) return;
  down = null;

  // 짧은 누름 → 브라우저 click 그대로 (오른쪽 버튼은 click 이 안 오므로 길이와 상관없이 처리)
  if (!d.right && Date.now() - d.at < LONG_MS) return;
  if (Math.hypot(event.clientX - d.x, event.clientY - d.y) > MOVE_PX) return; // 밀기
  if (!d.el.isConnected || isDisabled(d.el)) return;
  if (!isInside(d.el, event.clientX, event.clientY)) return; // 버튼 밖에서 뗌 → 취소

  clearPending();
  const p = { el: d.el, got: false, timer: null };
  p.timer = setTimeout(() => {
    if (pending === p) pending = null;
    // 브라우저가 click 을 보냈거나, 그사이 화면이 바뀌어 버튼이 사라졌으면 아무것도 안 함
    if (p.got || !p.el.isConnected || isDisabled(p.el)) return;
    synthesizing = true;
    try {
      p.el.click(); // 짧게 누른 것과 똑같이 onClick 이 불린다
    } finally {
      synthesizing = false;
    }
  }, WAIT_NATIVE_MS);
  pending = p;
}

export function handlePointerCancel(event) {
  if (down && down.id === event.pointerId) down = null;
  touchActiveUntil = Date.now() + 500;
}

/** 브라우저가 스스로 click 을 보냈는지 표시 → 대신 보내지 않는다 */
export function handleClick(event) {
  if (synthesizing || !pending) return;
  if (pending.el === event.target || pending.el.contains(event.target)) pending.got = true;
}

/** 길게 누르기·오른쪽 클릭 메뉴 막기 — 키오스크 화면에서만 켜므로 메뉴가 필요한 곳은 없다 */
export function handleContextMenu(event) {
  event.preventDefault();
}

/** 감시 시작 (키오스크 앱 시작 때 한 번) — 캡처 단계라 화면이 이벤트를 막아도 받는다 */
export function installLongPressRelease(root = document) {
  if (installed) return;
  installed = true;
  root.addEventListener('pointerdown', handlePointerDown, true);
  root.addEventListener('pointerup', handlePointerUp, true);
  root.addEventListener('pointercancel', handlePointerCancel, true);
  root.addEventListener('click', handleClick, true);
  root.addEventListener('contextmenu', handleContextMenu, true);
}

/** 테스트 전용 */
export function _resetLongPressForTest() {
  clearPending();
  down = null;
  touchActiveUntil = 0;
  synthesizing = false;
  installed = false;
}
