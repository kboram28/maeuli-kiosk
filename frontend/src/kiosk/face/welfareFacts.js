// S-35r 「맞춤 안내에 쓰는 정보」 칸 — 화면과 API 사이 값 바꾸기만 모아 둔 곳 (11/25 [바꾸기] 구현)
// API: GET·PUT /api/me/category-values (API-INF-10) · POST /api/me/consents (welfare_matching)
// 결정(10/29): 바꾸기 전에 welfare_matching 동의를 먼저 받는다 · 가구·농업 답은 터치로만 받는다(말로 안 받음)
import { SESSION_ID_KEY } from '../../kioskSession';

// 화면에 보이는 두 줄. category_code·field_code 는 BE CATEGORY_VALUE_FIELDS 와 같은 이름
export const WELFARE_FACTS = [
  { categoryCode: 'household', fieldCode: 'lives_alone', label: '혼자 사세요?' },
  { categoryCode: 'farming', fieldCode: 'is_farmer', label: '농사를 지으세요?' },
];

// P-22 답 버튼 세 개 (Figma 순서 예 → 아니오 → 모름)
export const FACT_ANSWERS = [
  { id: 'yes', label: '예' },
  { id: 'no', label: '아니오' },
  { id: 'unknown', label: '모름' },
];

/** GET 응답 items 에서 이 줄의 값을 찾는다. 없으면 null */
export function findFact(items, fact) {
  return (items || []).find((row) => row.category_code === fact.categoryCode && row.field_code === fact.fieldCode) || null;
}

/** 저장값 → 지금 답 id. KNOWN 이 아니면(모름·안 넣음) 'unknown' */
export function answerOf(row) {
  if (!row || row.value_status !== 'KNOWN') return 'unknown';
  const v = String(row.value).toLowerCase();
  return v === 'true' || v === '1' ? 'yes' : 'no';
}

/**
 * 칩 글자와 색 이름. Figma S-35r·S-35ra·S-35rb
 * - 불러오기 실패 → 「불러오지 못함」(흰 바탕 회색 테두리)
 * - 예 → 연두 · 아니오 → 연한 노랑(S-35ra 임시 색) · 모름 → 회색
 */
export function chipOf(row, loadFailed = false) {
  if (loadFailed) return { text: '불러오지 못함', tone: 'is-failed' };
  const a = answerOf(row);
  if (a === 'yes') return { text: '예', tone: 'is-yes' };
  if (a === 'no') return { text: '아니오', tone: 'is-no' };
  return { text: '모름', tone: 'is-unknown' };
}

/** 고른 답 → PUT 본문 값. 모름은 값 없이 UNKNOWN (BE: KNOWN 이 아니면 value 를 같이 보내면 400) */
export function answerPayload(fact, answerId) {
  if (answerId === 'yes') return { categoryCode: fact.categoryCode, fieldCode: fact.fieldCode, value: 'true', valueStatus: 'KNOWN' };
  if (answerId === 'no') return { categoryCode: fact.categoryCode, fieldCode: fact.fieldCode, value: 'false', valueStatus: 'KNOWN' };
  return { categoryCode: fact.categoryCode, fieldCode: fact.fieldCode, value: null, valueStatus: 'UNKNOWN' };
}

/** PUT 응답 한 줄을 items 에 넣거나 바꾼다 (화면 칩을 바로 갱신) */
export function mergeFact(items, saved) {
  const rest = (items || []).filter((row) => !(row.category_code === saved.category_code && row.field_code === saved.field_code));
  return [...rest, saved];
}

// 동의 기억 — BE 에 동의를 다시 읽는 GET 이 없어서, 이번 이용(세션 번호) 동안만 기억한다
const CONSENT_KEY = 'kiosk-welfare-consent';

/** 이번 세션에서 welfare_matching 동의를 받았는지 */
export function hasWelfareConsent(storage = window.sessionStorage) {
  const sid = storage.getItem(SESSION_ID_KEY) || 'no-session';
  return storage.getItem(CONSENT_KEY) === sid;
}

/** 동의를 받았다고 이 세션에 적어 둔다 */
export function rememberWelfareConsent(storage = window.sessionStorage) {
  storage.setItem(CONSENT_KEY, storage.getItem(SESSION_ID_KEY) || 'no-session');
}
