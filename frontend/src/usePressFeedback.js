/*
 * usePressFeedback — 버튼 눌림 표시 공통 훅
 * ─────────────────────────────────────────────
 * 키오스크 버튼이 같이 쓴다. 화면마다 따로 만들지 않는다.
 *
 * 동작 순서
 *  1) 누르는 순간(pointerdown) 바로 눌린 모습(.is-pressed)으로 바꾼다.
 *     CSS :active는 터치 화면에서 안정적이지 않아 쓰지 않는다.
 *  2) 손을 뗀 뒤(pointerup) 눌린 모습을 PRESS_HOLD_MS(300ms) 유지하고,
 *     그다음에 실제 동작(onActivate → 화면 전환)을 실행한다.
 *     이동 대상이 null이거나 '준비 중' 토스트인 경우에도 300ms 동안 눌린 모습은 그대로 보인다.
 *  3) 눌린 모습이 보이는 동안에는 잠금을 쥐고 있어, 같은 버튼 연타와
 *     화면의 다른 버튼 누름이 모두 무시된다 (두 화면 건너뛰기 방지).
 *  4) 누른 채 버튼 밖으로 손을 빼면(pointerleave/pointercancel, 또는 버튼 밖에서 뗌)
 *     눌림을 취소하고 아무 동작도 하지 않는다.
 *  5) 화면이 바뀌어 버튼이 사라지면 눌림 상태와 잠금을 되돌린다.
 *  6) 키보드(Enter/Space)도 같은 순서로 동작한다.
 *
 * 반환값: { pressed, handlers }
 *   pressed  - 지금 눌린 모습인지 (버튼에 .is-pressed / aria-busy를 붙이는 데 사용)
 *   handlers - 버튼에 그대로 펼쳐 넣을 이벤트 묶음
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { PRESS_HOLD_MS, acquirePressLock, releasePressLock } from './pressFeedback';

// 키보드에서 버튼을 누르는 키 (브라우저마다 Space 이름이 다름)
const ACTIVATION_KEYS = ['Enter', ' ', 'Spacebar'];

// 손가락(마우스)이 버튼 안에서 떨어졌는지 확인.
// 화면 전체가 scale로 줄어 있어도 getBoundingClientRect와 clientX/Y는 같은 기준이라 그대로 비교할 수 있다.
function isInsideTarget(event) {
  const rect = event.currentTarget.getBoundingClientRect();
  return event.clientX >= rect.left && event.clientX <= rect.right
    && event.clientY >= rect.top && event.clientY <= rect.bottom;
}

export default function usePressFeedback(onActivate, { enabled = true } = {}) {
  const [pressed, setPressed] = useState(false);
  // 이 버튼만의 표식 (잠금 주인 구분용)
  const ownerRef = useRef({});
  // 300ms 대기 타이머
  const timerRef = useRef(null);
  // 지금 이 버튼이 눌림을 쥐고 있는지
  const holdingRef = useRef(false);
  // 버튼이 아직 화면에 있는지 (사라진 뒤 상태 바꾸기 방지)
  const mountedRef = useRef(true);
  // 항상 최신 동작을 부르기 위한 보관함
  const activateRef = useRef(onActivate);
  activateRef.current = onActivate;

  // 눌림 되돌리기 (타이머·잠금·모습 전부 초기화)
  const reset = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    holdingRef.current = false;
    releasePressLock(ownerRef.current);
    if (mountedRef.current) setPressed(false);
  }, []);

  // 화면이 바뀌면 눌림 상태 초기화 (규칙 6)
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      reset();
    };
  }, [reset]);

  // 누르기 시작
  const begin = useCallback(() => {
    if (holdingRef.current) return; // 같은 버튼 다시 누르기 무시
    if (!acquirePressLock(ownerRef.current)) return; // 다른 버튼이 눌림 중이면 무시
    holdingRef.current = true;
    setPressed(true);
  }, []);

  // 손 떼기 → 300ms 뒤 실제 동작
  const finish = useCallback(() => {
    if (!holdingRef.current) return; // 이 버튼에서 시작한 누름이 아님
    if (timerRef.current) return; // 이미 대기 중 (연타 무시)
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      holdingRef.current = false;
      releasePressLock(ownerRef.current);
      if (mountedRef.current) setPressed(false);
      activateRef.current?.();
    }, PRESS_HOLD_MS);
  }, []);

  // 누르다 만 경우 취소 (규칙 4)
  const cancel = useCallback(() => {
    if (timerRef.current) return; // 이미 손을 뗀 뒤 대기 중이면 취소하지 않는다
    if (!holdingRef.current) return;
    reset();
  }, [reset]);

  const handlers = enabled ? {
    onPointerDown: (event) => {
      // 왼쪽 버튼·터치 + 오른쪽 버튼(button 2)
      // 왜(11/25): 터치 모니터가 마우스로 잡히면 꾹 누르기를 오른쪽 클릭으로 바꿔 보낸다 → 그것도 누름으로 본다
      if (event.button !== 0 && event.button !== 2) return;
      // 터치에서는 브라우저가 포인터를 버튼에 자동으로 묶어 버려 pointerleave가 오지 않는다.
      // 묶음을 풀어야 "누른 채 버튼 밖으로 빼기"를 알아챌 수 있다.
      if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
      begin();
    },
    onPointerUp: (event) => {
      // 버튼 밖에서 뗐으면 아무 동작도 하지 않는다
      if (!isInsideTarget(event)) {
        cancel();
        return;
      }
      finish();
    },
    onPointerLeave: cancel,
    onPointerCancel: cancel,
    onKeyDown: (event) => {
      if (!ACTIVATION_KEYS.includes(event.key)) return;
      // 브라우저 기본 click(중복 실행)과 Space 스크롤을 막는다 — 동작은 keyup에서만
      event.preventDefault();
      if (event.repeat) return; // 꾹 누르고 있을 때 반복 무시
      begin();
    },
    onKeyUp: (event) => {
      if (!ACTIVATION_KEYS.includes(event.key)) return;
      event.preventDefault();
      finish();
    },
  } : {};

  return { pressed, handlers };
}
