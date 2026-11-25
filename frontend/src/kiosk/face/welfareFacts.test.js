// S-35r 맞춤 안내 값 바꾸기 도우미 시험 — 칩 글자, PUT 본문, 동의 기억
import { describe, expect, it } from 'vitest';
import { answerOf, answerPayload, chipOf, findFact, hasWelfareConsent, mergeFact, rememberWelfareConsent, WELFARE_FACTS } from './welfareFacts';
import { SESSION_ID_KEY } from '../../kioskSession';

const alone = WELFARE_FACTS[0];
const farm = WELFARE_FACTS[1];
const items = [
  { category_code: 'household', field_code: 'lives_alone', value: 'false', value_status: 'KNOWN' },
  { category_code: 'farming', field_code: 'is_farmer', value: null, value_status: 'NOT_ENTERED' },
];

// sessionStorage 대신 쓰는 작은 저장소
function memStore(init = {}) {
  const m = new Map(Object.entries(init));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) };
}

describe('welfareFacts (S-35r 바꾸기)', () => {
  it('저장값을 칩으로 — 아니오 · 안 넣음은 모름 · 불러오기 실패', () => {
    expect(chipOf(findFact(items, alone))).toEqual({ text: '아니오', tone: 'is-no' });
    expect(chipOf(findFact(items, farm))).toEqual({ text: '모름', tone: 'is-unknown' });
    expect(chipOf({ value: 'true', value_status: 'KNOWN' })).toEqual({ text: '예', tone: 'is-yes' });
    expect(chipOf(null, true)).toEqual({ text: '불러오지 못함', tone: 'is-failed' });
  });
  it('지금 답 — True·1 도 예', () => {
    expect(answerOf({ value: 'True', value_status: 'KNOWN' })).toBe('yes');
    expect(answerOf({ value: '1', value_status: 'KNOWN' })).toBe('yes');
    expect(answerOf({ value: 'false', value_status: 'KNOWN' })).toBe('no');
    expect(answerOf({ value: null, value_status: 'UNKNOWN' })).toBe('unknown');
  });
  it('PUT 본문 — 모름은 값 없이 UNKNOWN (BE 400 규칙)', () => {
    expect(answerPayload(alone, 'yes')).toEqual({ categoryCode: 'household', fieldCode: 'lives_alone', value: 'true', valueStatus: 'KNOWN' });
    expect(answerPayload(farm, 'no')).toEqual({ categoryCode: 'farming', fieldCode: 'is_farmer', value: 'false', valueStatus: 'KNOWN' });
    expect(answerPayload(farm, 'unknown')).toEqual({ categoryCode: 'farming', fieldCode: 'is_farmer', value: null, valueStatus: 'UNKNOWN' });
  });
  it('저장 응답으로 그 줄만 바뀐다', () => {
    const next = mergeFact(items, { category_code: 'farming', field_code: 'is_farmer', value: 'true', value_status: 'KNOWN' });
    expect(chipOf(findFact(next, farm)).text).toBe('예');
    expect(chipOf(findFact(next, alone)).text).toBe('아니오');
  });
  it('동의는 같은 세션에서만 기억한다', () => {
    const s = memStore({ [SESSION_ID_KEY]: 'S1' });
    expect(hasWelfareConsent(s)).toBe(false);
    rememberWelfareConsent(s);
    expect(hasWelfareConsent(s)).toBe(true);
    s.setItem(SESSION_ID_KEY, 'S2'); // 다음 사람
    expect(hasWelfareConsent(s)).toBe(false);
  });
});
