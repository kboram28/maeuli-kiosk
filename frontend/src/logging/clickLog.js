// src/logging/clickLog.js
// ─────────────────────────────────────────────────────────────
// 클릭(터치) 기록 — "이름표 붙은 것만" 기록한다.
//
// 이름표 붙이는 방법:  <button data-log="D-01_담기_버튼">담기</button>
// 이름표 규칙:         화면코드_기능_요소   예) D-01_담기_버튼, C-01_지자체소식_카드
//
// 동작
//  - 화면 전체에 감시 장치 하나만 둔다 (버튼마다 코드를 넣지 않음)
//  - pointerup 하나로 마우스·손가락 터치를 모두 잡는다 → 한 번 누르면 한 줄
//  - 같은 이름표를 0.4초 안에 또 누르면 한 번으로 친다 (손 떨림 중복 방지)
//  - ★ 입력창 글자, 버튼 안 글자는 기록하지 않는다 (이름표만)
//
// + kiosk-action 이벤트도 기록한다
//  - 키오스크 버튼(HelpPress 등)은 눌리면 'kiosk-action' 이벤트를 쏘고,
//    useFlowNavigation이 그걸 받아 flowRoutes 표대로 화면을 옮긴다.
//  - 이 이벤트의 버튼 이름(flowRoutes 표의 키 — '공동구매', '다음' 같은 고정 문구)을
//    "화면코드_버튼이름"으로 기록한다 → 이런 버튼에는 data-log를 따로 붙이지 않아도 된다.
//  - ★ 한 버튼에 data-log와 kiosk-action을 둘 다 쓰면 두 줄이 찍힌다. 둘 중 하나만 쓴다.
// ─────────────────────────────────────────────────────────────
import { log, getLogContext } from './logger';

const DEDUPE_MS = 400;
let lastTarget = null;
let lastAt = 0;
let installed = false;

/** 눌린 요소에서 가장 가까운 이름표를 찾아 기록한다 */
export function handlePointerUp(event) {
  const el = event.target?.closest?.('[data-log]');
  if (!el) return; // 이름표가 없으면 무시
  const target = el.getAttribute('data-log');
  const now = Date.now();
  if (target === lastTarget && now - lastAt < DEDUPE_MS) return;
  lastTarget = target;
  lastAt = now;
  log('INFO', 'click', {
    target,
    input: event.pointerType || 'unknown', // touch / mouse / pen
    ...(el.disabled || el.getAttribute('aria-disabled') === 'true' ? { disabled: true } : {}),
  });
}

/**
 * kiosk-action 이벤트 → 클릭 로그
 * detail 모양을 넓게 받는다: { label } 또는 { action } 또는 문자열
 */
export function handleKioskAction(event) {
  const d = event.detail;
  const label = typeof d === 'string' ? d : (d?.label ?? d?.action ?? null);
  if (typeof label !== 'string' || !label) return;
  const screen = getLogContext().screen || 'unknown';
  log('INFO', 'click', {
    target: `${screen}_${label.slice(0, 40)}`, // 이름이 너무 길면 자른다
    source: 'kiosk-action',
  });
}

/** 감시 시작 (앱 시작 때 한 번) — 캡처 단계라 화면이 이벤트를 막아도 기록된다 */
export function installClickLog(root = document) {
  if (installed) return;
  installed = true;
  root.addEventListener('pointerup', handlePointerUp, true);
  window.addEventListener('kiosk-action', handleKioskAction);
}

/** 테스트 전용 */
export function _resetClickLogForTest() { lastTarget = null; lastAt = 0; installed = false; }
