/*
 * useFlowNavigation — 화면 전환 연결 훅 (App에서 한 번만 호출)
 * ─────────────────────────────────────────────
 * 역할:
 *  1) 'kiosk-action' 이벤트를 받아 연결표(flowRoutes.js)대로 화면을 이동한다.
 *     이벤트 detail은 { screen, label } 객체가 기본. 예전 문자열 형태도 받되,
 *     문자열은 발생 화면을 알 수 없어 무시한다 (늦게 도착한 이벤트가 새 화면에서
 *     처리되는 것을 막기 위해 화면 코드가 꼭 필요하다).
 *  2) '@tap' 처리: A-01~A-04 본문(.idle-stage, .a02-content, .a03-content, .a04-content)에서
 *     버튼이 아닌 곳을 누르면 발생한다.
 *  3) 대상 화면이 아직 없으면(SCREEN_FLOW에 없음) FALLBACK_ROUTES를 보고,
 *     그것도 없으면 화면 위에 "준비 중" 토스트를 2초 띄운다.
 *  4) 개발 모드에서는 화면이 바뀔 때마다 연결표와 실제 버튼을 대조해
 *     console.table로 점검 결과를 출력한다.
 */
import { useEffect, useRef } from 'react';
import { COMMON_ROUTES, FALLBACK_ROUTES, ROUTES } from './flowRoutes';
import { goToScreen, isValidScreen, SCREEN_FLOW } from './screenFlow';

// '@tap'을 발생시키는 본문 컨테이너들 (A-01~A-04)
const TAP_AREA_SELECTOR = '.idle-stage, .a02-content, .a03-content, .a04-content';
// '@tap'을 발생시키지 않는 상호작용 요소 (버튼류)
const TAP_EXCLUDE_SELECTOR = 'button, a, input, select, textarea, [role="button"], .prototype-navigator';
// '글씨 크게'는 각 화면 독에서 직접 처리하므로 자동 점검에서는 정상 라벨로 인정
const FONT_SIZE_LABEL = '글씨 크게';

// 이동 대상 결정: 현재 화면 표 → 공통 표 순서
function resolveTarget(screen, label) {
  const local = ROUTES[screen];
  if (local && Object.prototype.hasOwnProperty.call(local, label)) {
    return { found: true, target: local[label] };
  }
  if (Object.prototype.hasOwnProperty.call(COMMON_ROUTES, label)) {
    return { found: true, target: COMMON_ROUTES[label] };
  }
  return { found: false, target: undefined };
}

// 개발 모드 자동 점검: 화면의 버튼 라벨 ↔ 연결표 대조
function runDevCheck(screen) {
  const root = document.querySelector('.kiosk-frame');
  if (!root) return;

  // 화면에 실제 보이는 버튼 라벨 수집
  const visibleLabels = [...root.querySelectorAll('button')]
    .filter((btn) => !btn.disabled && !btn.closest('.prototype-navigator'))
    .filter((btn) => !btn.closest('.idle-dots'))
    .filter((btn) => !btn.closest('.home-modal'))
    .filter((btn) => !btn.closest('.notice-row'))
    .filter((btn) => !btn.closest('.idle-home-btn'))
    .filter((btn) => !btn.closest('.help-tile'))
    .filter((btn) => !btn.closest('.help-choice'))
    .filter((btn) => !btn.closest('.help-day'))
    .filter((btn) => !btn.closest('.help-card'))
    .filter((btn) => !btn.closest('.kiosk-ai-bar') && !btn.closest('.ai-chat') && !btn.closest('.idle-ai-status'))
    .filter((btn) => !(btn.closest('.id-pad') && !btn.classList.contains('id-key--next')))
    .map((btn) => btn.textContent.trim())
    .filter(Boolean);

  // 연결표에 있는 라벨 (현재 화면 + 공통 + '글씨 크게')
  const knownLabels = new Set([
    ...Object.keys(ROUTES[screen] ?? {}).filter((label) => label !== '@tap'),
    ...Object.keys(COMMON_ROUTES),
    FONT_SIZE_LABEL,
  ]);

  const rows = [];

  // ① 화면에는 있는데 연결표에 없는 라벨
  visibleLabels.forEach((label) => {
    if (!knownLabels.has(label)) {
      rows.push({ 화면: screen, 종류: '연결 없는 버튼', 라벨: label, 대상: '' });
    }
  });

  // ② 연결표에는 있는데 화면에 없는 라벨 ('@tap' 제외)
  Object.keys(ROUTES[screen] ?? {}).forEach((label) => {
    if (label !== '@tap' && !visibleLabels.includes(label)) {
      rows.push({ 화면: screen, 종류: '화면에 없는 라벨', 라벨: label, 대상: ROUTES[screen][label] ?? '(없음)' });
    }
  });

  // ③ 연결 대상이 SCREEN_FLOW에도 FALLBACK_ROUTES에도 없는 것 (준비 중 목록)
  const missingTargets = new Set();
  Object.values(ROUTES[screen] ?? {}).forEach((target) => {
    if (target && !isValidScreen(target) && !FALLBACK_ROUTES[target]) {
      missingTargets.add(target);
    }
  });
  Object.values(COMMON_ROUTES).forEach((target) => {
    if (target && !isValidScreen(target) && !FALLBACK_ROUTES[target]) {
      missingTargets.add(target);
    }
  });
  missingTargets.forEach((target) => {
    rows.push({ 화면: screen, 종류: '준비 중 화면', 라벨: '', 대상: target });
  });

  console.groupCollapsed(`[flow] 연결 점검 — ${screen}`);
  if (rows.length === 0) {
    console.table([{ 화면: screen, 종류: '이상 없음', 라벨: '', 대상: '' }]);
  } else {
    console.table(rows);
  }
  console.groupEnd();
}

export default function useFlowNavigation(screen) {
  // 최신 화면 코드를 이벤트 핸들러 안에서 읽기 위한 ref
  const screenRef = useRef(screen);
  screenRef.current = screen;

  // 준비 중 토스트 타이머 (화면 이동과 무관하게 2초 뒤 제거)
  const toastTimerRef = useRef(null);

  useEffect(() => {
    // 개발 모드에서만 화면이 바뀔 때마다 자동 점검
    if (import.meta.env.DEV) {
      runDevCheck(screen);
    }

    // 버튼 라벨로 화면 이동 (kiosk-action 이벤트)
    const handleAction = (event) => {
      const detail = event.detail;
      // 예전 문자열 형태는 발생 화면을 알 수 없어 무시 (규칙 5: 늦은 이벤트 오작동 방지)
      if (!detail || typeof detail !== 'object') {
        console.warn('[flow] 화면 코드 없는 이벤트는 무시', detail);
        return;
      }
      const { screen: from, label } = detail;
      // 화면이 바뀐 뒤 도착한 이벤트는 무시
      if (from !== screenRef.current) return;

      const { found, target } = resolveTarget(from, label);
      if (!found) {
        console.warn('[flow] 연결 없음', from, label);
        return;
      }
      if (target === null) return; // null = 이동 없음, 이벤트만 발생

      goToTarget(target);
    };

    // 본문 빈 곳 터치 → '@tap' 발생
    const handleTap = (event) => {
      const current = screenRef.current;
      const target = ROUTES[current]?.['@tap'];
      if (!target) return; // 이 화면에 '@tap' 연결이 없으면 아무 일도 없음

      const area = event.target.closest(TAP_AREA_SELECTOR);
      if (!area) return; // 본문 영역 밖 (상단바·음성바 등)
      if (event.target.closest(TAP_EXCLUDE_SELECTOR)) return; // 버튼류 위에서는 '@tap' 발생 금지

      goToTarget(target);
    };

    // 실제 이동 (또는 준비 중 토스트)
    const goToTarget = (target) => {
      if (isValidScreen(target)) {
        goToScreen(target);
        return;
      }
      // 대체 연결이 있으면 그 화면으로
      if (FALLBACK_ROUTES[target]) {
        goToScreen(FALLBACK_ROUTES[target]);
        return;
      }
      // 둘 다 없으면 준비 중 토스트만
      showToast(`${target} 화면은 아직 준비 중이에요`);
    };

    // 토스트 치우기: 타이머와 DOM을 반드시 함께 지운다.
    // (타이머만 끄면 화면이 바뀐 뒤에도 문구가 화면에 남는다)
    const clearToast = () => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }
      // 여러 개가 남아 있을 수 있으므로 전부 제거
      document.querySelectorAll('.flow-toast').forEach((el) => el.remove());
    };

    // 토스트: kiosk-frame 바깥에 fixed로 띄워 레이아웃·글씨 크게 측정에 영향 없게 함
    const showToast = (message) => {
      clearToast(); // 앞의 토스트는 타이머까지 정리하고 새로 띄운다

      const toast = document.createElement('div');
      toast.className = 'flow-toast';
      toast.setAttribute('role', 'status');
      toast.textContent = message;
      document.body.appendChild(toast);

      toastTimerRef.current = setTimeout(() => {
        toast.remove();
        toastTimerRef.current = null;
      }, 2000);
    };

    window.addEventListener('kiosk-action', handleAction);
    document.addEventListener('click', handleTap);
    return () => {
      window.removeEventListener('kiosk-action', handleAction);
      document.removeEventListener('click', handleTap);
      // 화면이 바뀌면 남아 있던 '준비 중' 문구도 같이 치운다
      clearToast();
    };
  }, [screen]);
}
