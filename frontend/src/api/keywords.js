// 말한 문장의 키워드를 받는다. 주소는 keywordConfig 한 곳만 본다.
import { api } from './client';
import { KEYWORD_PATH } from '../kiosk/ai/keywordConfig';

/**
 * 문장 하나의 키워드를 요청한다.
 * 응답: { text, intent, keywords, chips: [{ text, source, type }] }
 * start 는 0부터, end 글자는 포함하지 않는다. 실패해도 서버는 200 과 빈 목록을 준다.
 * display 는 선택이다. 칩에만 쓰고 문장 강조는 word 를 쓴다.
 */
export async function postKeywords(text, { signal, screen } = {}) {
  // 왜: 지금 화면 코드를 같이 보내 그 화면 상품으로 짐작하게 한다(11/05).
  // 왜: 서버는 10/28부터 /api/stt 와 같이 세션 토큰을 확인한다(BE a4466ba · require_valid_session).
  //     예전처럼 토큰 없이(noAuth) 보내면 실서버에서 늘 401 SESSION_INVALID → 키워드 없이 문장만 보였다(11/09 실서버 확인)
  return api(KEYWORD_PATH, { method: 'POST', body: { text, screen: screen || null }, signal });
}

function chipFromKeyword(item) {
  const text = String(item?.display || item?.word || '').trim();
  // 왜: 「취소」 같은 동작 말은 들은 내용 칩이 아니다(26번 4)
  if (!text || text === '취소') return null;
  return { text, source: 'heard', type: item?.type ?? null };
}

function chipFromServer(item) {
  const text = String(item?.text || '').trim();
  if (!text || text === '취소') return null;
  // 왜: 서버가 들은 말과 짐작한 말을 칩마다 구분해 준다. 모르는 값은 들은 말로 둔다
  const source = item?.source === 'guessed' ? 'guessed' : 'heard';
  return { text, source, type: item?.type ?? null };
}

/** 응답의 chips 를 화면 모양으로 맞춘다. 없으면 keywords 로 같은 모양을 만든다. */
export function chipsOfResponse(res) {
  if (Array.isArray(res?.chips)) {
    return res.chips.map(chipFromServer).filter(Boolean);
  }
  const keywords = Array.isArray(res?.keywords) ? res.keywords : [];
  // 왜: 목 서버·옛 응답에서도 같은 모양으로 그리기 위해
  return keywords.map(chipFromKeyword).filter(Boolean);
}

/** 서버 응답을 화면이 기대하는 모양으로 맞춘다. 필드 이름은 서버 그대로 둔다. */
export function normalizeKeywords(res, text) {
  // 왜: 배열이 아니거나 intent 가 없어도 문장만 띄울 수 있게 빈 값으로 맞춘다
  return {
    text,
    intent: res?.intent ?? null,
    keywords: Array.isArray(res?.keywords) ? res.keywords : [],
    chips: chipsOfResponse(res),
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
