// src/api/fieldErrorMap.js
// API-ACC-03 등 VALIDATION_FAILED 의 field_errors → 키오스크 입력 단계 매핑

/** @type {Record<string, 'BIRTH_DATE' | 'PIN'>} */
export const FIELD_TO_STEP = {
  birth_date: 'BIRTH_DATE',
  pin: 'PIN',
};

/**
 * field_errors 로 돌아갈 단계를 정한다.
 * birth_date 와 pin 이 둘 다 있으면 앞 단계(BIRTH_DATE)로 간다.
 * 매핑에 없는 field 만 있으면 null → 단계 이동 없이 문구만.
 * @param {Array<{ field?: string, reason?: string }>|null|undefined} fieldErrors
 * @returns {'BIRTH_DATE' | 'PIN' | null}
 */
export function resolveIdentityStep(fieldErrors) {
  const list = Array.isArray(fieldErrors) ? fieldErrors : [];
  let hasBirth = false;
  let hasPin = false;

  for (const item of list) {
    const step = FIELD_TO_STEP[item?.field];
    if (step === 'BIRTH_DATE') hasBirth = true;
    else if (step === 'PIN') hasPin = true;
  }

  if (hasBirth) return 'BIRTH_DATE';
  if (hasPin) return 'PIN';
  return null;
}
