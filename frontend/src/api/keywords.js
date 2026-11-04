// 말한 문장의 키워드를 받는다. 주소는 keywordConfig 한 곳만 본다.
import { api } from './client';
import { KEYWORD_PATH } from '../kiosk/ai/keywordConfig';

/**
 * 문장 하나의 키워드를 요청한다.
 * 응답: { text, intent, keywords: [{ word, type, value, start, end, display? }] }
 * start 는 0부터, end 글자는 포함하지 않는다. 실패해도 서버는 200 과 빈 목록을 준다.
 * display 는 선택이다. 칩에만 쓰고 문장 강조는 word 를 쓴다.
 */
export async function postKeywords(text, { signal } = {}) {
  // 왜: 확인창이 문장을 보여 주기 전에만 부른다. 이 주소는 토큰 없이 받는다
  return api(KEYWORD_PATH, { method: 'POST', body: { text }, signal, noAuth: true });
}

/** 서버 응답을 화면이 기대하는 모양으로 맞춘다. 필드 이름은 서버 그대로 둔다. */
export function normalizeKeywords(res, text) {
  // 왜: 배열이 아니거나 intent 가 없어도 문장만 띄울 수 있게 빈 값으로 맞춘다
  return {
    text,
    intent: res?.intent ?? null,
    keywords: Array.isArray(res?.keywords) ? res.keywords : [],
    // 왜: 02 에서 읽을 확인 질문과 「날짜만 다시 묻기」에 쓸 값(11/04 AI 요청)
    confirmText: typeof res?.confirm_text === 'string' && res.confirm_text.trim() ? res.confirm_text.trim() : null,
    dateCheck: res?.date_check && typeof res.date_check === 'object' ? {
      date: res.date_check.date || null,
      saidWeekday: res.date_check.said_weekday || null,
      weekday: res.date_check.weekday || null,
      text: res.date_check.text || null,
    } : null,
  };
}
