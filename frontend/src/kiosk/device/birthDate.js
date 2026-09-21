// src/kiosk/device/birthDate.js
// 생년월일 8자리 ↔ API 형식(YYYY-MM-DD) 변환·검증.
// Date 라이브러리 없이 Date 역검산만 쓴다. (규칙: 날짜 라이브러리 금지)

/**
 * 키패드 8자리 → API birth_date.
 * 프론트에서 먼저 막아 잘못된 형식이 ACC-03 잠금 횟수를 깎지 않게 한다.
 * @param {string} digits8
 * @returns {{ ok: true, birth_date: string } | { ok: false, field: 'birth_date' }}
 */
export function toApiBirthDate(digits8) {
  const raw = digits8 == null ? '' : String(digits8);
  if (!/^\d{8}$/.test(raw)) return { ok: false, field: 'birth_date' };

  const year = Number(raw.slice(0, 4));
  const month = Number(raw.slice(4, 6));
  const day = Number(raw.slice(6, 8));

  // 1900년 이전 차단
  if (year < 1900) return { ok: false, field: 'birth_date' };
  if (month < 1 || month > 12) return { ok: false, field: 'birth_date' };

  // Date 역검산 — 2/30, 평년 2/29 등 없는 날 걸러냄 (로컬 자정 기준)
  const date = new Date(year, month - 1, day);
  if (
    date.getFullYear() !== year
    || date.getMonth() !== month - 1
    || date.getDate() !== day
  ) {
    return { ok: false, field: 'birth_date' };
  }

  // 미래 날짜(오늘 로컬 날짜 이후) 차단
  const today = new Date();
  const todayYmd = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  if (date > todayYmd) return { ok: false, field: 'birth_date' };

  const mm = String(month).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  return { ok: true, birth_date: `${year}-${mm}-${dd}` };
}

/**
 * 화면 표시용. 예: "19480312" → "1948년 3월 12일"
 * @param {string} digits8
 */
export function formatBirthDateLabel(digits8) {
  const parsed = toApiBirthDate(digits8);
  if (!parsed.ok) return '';
  const [y, m, d] = parsed.birth_date.split('-').map(Number);
  return `${y}년 ${m}월 ${d}일`;
}

/**
 * 입력 중 표시. 예: "194803" → "1948 · 03"
 * @param {string} digits
 */
export function formatBirthDisplay(digits) {
  const year = digits.slice(0, 4);
  const month = digits.slice(4, 6);
  const day = digits.slice(6, 8);
  return [year, month, day].filter(Boolean).join(' · ');
}

/** PIN 은 문자열 4자리 숫자. Number 로 바꾸면 앞자리 0 이 사라진다. */
export function isValidPin(pin) {
  return /^\d{4}$/.test(pin == null ? '' : String(pin));
}
