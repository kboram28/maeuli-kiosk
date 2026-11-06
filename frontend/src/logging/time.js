// src/logging/time.js
// ─────────────────────────────────────────────────────────────
// 한국시간(KST) 타임스탬프를 만든다.  예) 2026-11-06 15:17:32.481
// 백엔드 형식(YYYY-MM-DD HH:MM:SS.밀리초)과 똑같다.
//
// ★ 기기 시간대 설정과 상관없이 항상 KST로 만든다.
//   방법: 지금 시각(UTC 기준 숫자)에 9시간을 더한 뒤 UTC 값으로 읽는다.
//   한국은 서머타임이 없어서 +9시간 고정이 안전하다.
// ─────────────────────────────────────────────────────────────

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

// 숫자를 자릿수에 맞춰 앞에 0을 채운다 (5 → "05")
const pad = (n, len = 2) => String(n).padStart(len, '0');

/** Date → "YYYY-MM-DD HH:MM:SS.mmm" (KST) */
export function formatKST(date = new Date()) {
  const k = new Date(date.getTime() + KST_OFFSET_MS);
  return (
    `${k.getUTCFullYear()}-${pad(k.getUTCMonth() + 1)}-${pad(k.getUTCDate())} ` +
    `${pad(k.getUTCHours())}:${pad(k.getUTCMinutes())}:${pad(k.getUTCSeconds())}.` +
    `${pad(k.getUTCMilliseconds(), 3)}`
  );
}

/** 지금 시각 (KST 문자열) */
export const nowKST = () => formatKST(new Date());

/** 걸린 시간 측정용 — 시계를 바꿔도 흔들리지 않는 performance.now() 사용 */
export const monoNow = () =>
  (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now());
