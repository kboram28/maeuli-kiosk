/*
 * pressFeedback — 눌림 표시 공통 설정
 * ─────────────────────────────────────────────
 * 1) PRESS_HOLD_MS : 손을 뗀 뒤 눌린 모습을 유지하는 시간(ms).
 *    이 숫자 하나만 고치면 모든 버튼의 대기 시간이 함께 바뀐다.
 * 2) 눌림 잠금    : 한 번에 한 버튼만 눌린 모습이 되도록,
 *    화면 전체에서 공유하는 자물쇠 하나를 둔다.
 *    눌림이 보이는 동안(연타·다른 버튼)에는 잠금을 얻지 못해 아무 일도 일어나지 않는다.
 */

// 눌린 모습 → 이 시간만큼 기다린 뒤 → 화면 전환
export const PRESS_HOLD_MS = 300;

// 지금 눌림을 차지한 버튼의 표식 (없으면 null)
let pressLockOwner = null;

// 잠금 얻기: 비어 있을 때만 성공한다
export function acquirePressLock(owner) {
  if (pressLockOwner !== null) return false;
  pressLockOwner = owner;
  return true;
}

// 잠금 풀기: 자기가 가진 잠금만 푼다 (남의 잠금을 건드리지 않게)
export function releasePressLock(owner) {
  if (pressLockOwner === owner) pressLockOwner = null;
}

// 지금 눌림이 진행 중인지 (점검용)
export function isPressLocked() {
  return pressLockOwner !== null;
}
