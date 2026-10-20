import { createContext, useLayoutEffect } from 'react';

/*
 * 글씨 크게(LARGE) 접근성 모듈
 * ─────────────────────────────────────────────
 * - AccessibleText : 글자만 렌더링한다. 크기 계산은 하지 않는다.
 * - useAutoFit     : App에서 한 번만 호출. 화면 안의 모든 "고정 박스"를 찾아
 *                    박스 단위로 글씨 크기를 맞춘다.
 *
 * 고정 박스 = data-geometry-lock 이 붙은 요소 (카드, 안내문, 버튼)
 * 박스 안의 AccessibleText 들은 "같은 비율"로 함께 커진다.
 * NORMAL 글씨 크기·행간은 styles.css 한 곳에서만 관리한다(JSX에 숫자 없음).
 */

export const AccessibilityContext = createContext('normal');

const MAX_SCALE = 1.2; // 최대 1.2배까지만 확대
const SEARCH_STEPS = 8; // 이진 탐색 횟수 (오차 약 0.1%)
const TEXT_SELECTOR = '[data-accessible-text="true"]';
const BOX_SELECTOR = '[data-geometry-lock]';

// 인라인 스타일을 지워서 styles.css 원본(NORMAL) 상태로 되돌린다
function resetText(el) {
  el.style.fontSize = '';
  el.style.lineHeight = '';
}

// 넘침 검사
// scroll*/client* 값은 둘 다 "축소(transform: scale) 전" 단위라서 화면 배율과 무관하다.
function isOverflowing(box, texts) {
  if (box.scrollHeight > box.clientHeight + 1) return true; // 박스 세로 넘침
  if (box.scrollWidth > box.clientWidth + 1) return true; // 박스 가로 넘침
  return texts.some((t) => {
    // 한 줄 고정(nowrap) 글자가 자기 폭을 넘는 경우 (버튼·상태줄)
    if (t.scrollWidth > t.clientWidth + 1) return true;
    // 묶음 상자(예: 선택 버튼 묶음) 안에서, 글자를 감싼 버튼 자체가 넘치는 경우
    const holder = t.parentElement;
    return holder && holder !== box
      && (holder.scrollHeight > holder.clientHeight + 1 || holder.scrollWidth > holder.clientWidth + 1);
  });
}

// 같은 박스 안의 글자 전부에 같은 배율 적용
function applyScale(texts, scale) {
  texts.forEach((t) => {
    t.style.fontSize = `${Number(t.dataset.baseFs) * scale}px`;
    t.style.lineHeight = t.dataset.baseLh; // 비율 값 → 글씨와 함께 행간도 커짐
  });
}

// 박스 하나를 맞춘다. 반환값: 적용된 배율 (검증용)
function fitBox(box) {
  // 중첩 박스(예: 카드 안 버튼)의 글자는 그 박스가 따로 처리하므로 제외
  const texts = [...box.querySelectorAll(TEXT_SELECTOR)].filter(
    (t) => t.closest(BOX_SELECTOR) === box,
  );
  if (!texts.length) return 1;

  // 1) NORMAL 기준값 기록 (CSS에서 계산된 값을 읽음)
  texts.forEach((t) => {
    resetText(t);
    const cs = getComputedStyle(t);
    const fs = parseFloat(cs.fontSize);
    const lh = parseFloat(cs.lineHeight); // 'normal'이면 NaN
    t.dataset.baseFs = String(fs);
    t.dataset.baseLh = String(Number.isFinite(lh) ? lh / fs : 1.5);
  });

  // 2) NORMAL에서 이미 넘치면 → CSS(디자인) 문제. 키우지 않고 경고만.
  if (isOverflowing(box, texts)) {
    console.warn('[autoFit] NORMAL 상태부터 넘칩니다. styles.css 크기를 확인하세요:', box.className, box.textContent.trim());
    return 1;
  }

  // 3) 1.2배로 들어가면 그대로 사용
  applyScale(texts, MAX_SCALE);
  if (!isOverflowing(box, texts)) return MAX_SCALE;

  // 4) 안 들어가면 1.0 ~ 1.2 사이에서 들어가는 최대 배율을 이진 탐색
  let low = 1;
  let high = MAX_SCALE;
  for (let i = 0; i < SEARCH_STEPS; i += 1) {
    const mid = (low + high) / 2;
    applyScale(texts, mid);
    if (isOverflowing(box, texts)) high = mid;
    else low = mid;
  }
  applyScale(texts, low); // 확실히 들어가는 값으로 확정
  return low;
}

/**
 * 화면 전체 자동 맞춤 훅
 * @param {'normal'|'large'} mode  현재 글씨 모드
 * @param {string} screen          현재 화면 코드 (화면이 바뀌면 다시 계산)
 */
export function useAutoFit(mode, screen) {
  useLayoutEffect(() => {
    const frame = document.querySelector('.kiosk-frame');
    if (!frame) return undefined;
    const boxes = [...frame.querySelectorAll(BOX_SELECTOR)];
    const allTexts = [...frame.querySelectorAll(TEXT_SELECTOR)];

    // 박스 고정 해제 + 글자 원상복구 = 완전한 NORMAL
    const restoreNormal = () => {
      allTexts.forEach(resetText);
      boxes.forEach((b) => {
        b.style.height = '';
        b.style.width = '';
      });
    };

    let cancelled = false;
    // warnNormal: 글꼴 로딩이 끝난 뒤 호출에서만 NORMAL 넘침 경고 (로딩 전엔 폭이 달라 오경고)
    const run = (warnNormal = false) => {
      if (cancelled) return;
      restoreNormal();
      if (mode !== 'large') {
        if (!warnNormal) return;
        // NORMAL에서도 넘침이 있는지 콘솔로 알려준다 (디자인 점검용)
        boxes.forEach((b) => {
          const texts = [...b.querySelectorAll(TEXT_SELECTOR)].filter((t) => t.closest(BOX_SELECTOR) === b);
          // 이 상자 글꼴이 아직 다운로드 전이면 검사하지 않음 (다운로드 후 loadingdone에서 다시 검사)
          const fontReady = texts.every((t) => {
            const cs = getComputedStyle(t);
            // 글꼴 이름을 못 읽는 경우(빈 칸 등) 검사가 예외를 던지므로 '준비됨'으로 보고 넘어간다
            try {
              return !document.fonts || document.fonts.check(`${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`, t.textContent);
            } catch {
              return true;
            }
          });
          if (fontReady && isOverflowing(b, texts)) console.warn('[autoFit] NORMAL 넘침:', b.className, b.textContent.trim());
        });
        return;
      }
      // NORMAL 크기로 박스를 고정 → 글씨가 커져도 박스 크기·위치는 그대로
      // offsetWidth는 정수로 반올림되므로 소수점까지 있는 computed 값을 사용 (화면 배율 영향 없음)
      const sizes = boxes.map((b) => {
        const cs = getComputedStyle(b);
        return [parseFloat(cs.width), parseFloat(cs.height)];
      });
      boxes.forEach((b, i) => {
        b.style.width = `${sizes[i][0]}px`;
        b.style.height = `${sizes[i][1]}px`;
      });
      boxes.forEach(fitBox);
    };

    run(false);
    // 웹폰트가 늦게 도착하면 글자 폭이 달라지므로 다시 계산
    (document.fonts ? document.fonts.ready : Promise.resolve()).then(() => run(true));
    const onResize = () => run(true);
    window.addEventListener('resize', onResize);
    // 글꼴 파일이 늦게 도착하면 다시 계산 (Noto Sans KR은 글자 묶음별로 나눠 받음)
    document.fonts?.addEventListener('loadingdone', onResize);
    return () => {
      cancelled = true;
      window.removeEventListener('resize', onResize);
      document.fonts?.removeEventListener('loadingdone', onResize);
    };
  }, [mode, screen]);
}

// 글자 렌더러: 크기 계산 없음. data 속성만 붙인다.
export default function AccessibleText({ as: Element = 'p', children, className = '', ...props }) {
  return (
    <Element {...props} className={`accessible-text ${className}`.trim()} data-accessible-text="true">
      {children}
    </Element>
  );
}
