// src/api/fieldErrorMap.js
// API-ACC-03 등 VALIDATION_FAILED 의 field_errors → 키오스크 입력 단계 매핑

/** @type {Record<string, 'PHONE' | 'PIN'>} */
export const FIELD_TO_STEP = {
  phone: 'PHONE',
  birth_date: 'PHONE', // 백엔드가 생년월일을 임시로 받는 동안. 화면은 전화번호 단계로 돌린다.
  pin: 'PIN',
};

/**
 * field_errors 로 돌아갈 단계를 정한다.
 * phone 과 pin 이 둘 다 있으면 앞 단계(PHONE)로 간다.
 * 매핑에 없는 field 만 있으면 null → 단계 이동 없이 문구만.
 * @param {Array<{ field?: string, reason?: string }>|null|undefined} fieldErrors
 * @returns {'PHONE' | 'PIN' | null}
 */
export function resolveIdentityStep(fieldErrors) {
  const list = Array.isArray(fieldErrors) ? fieldErrors : [];
  let hasPhone = false;
  let hasPin = false;

  for (const item of list) {
    const step = FIELD_TO_STEP[item?.field];
    if (step === 'PHONE') hasPhone = true;
    else if (step === 'PIN') hasPin = true;
  }

  if (hasPhone) return 'PHONE';
  if (hasPin) return 'PIN';
  return null;
}
