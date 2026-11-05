// 문장을 키워드 조각으로 나눈다. 화면은 이 결과만 그린다.
import { KEYWORD_CHIP_MAX } from './keywordConfig';

function rangesOverlap(a, b) {
  return a.start < b.end && a.end > b.start;
}

/**
 * 문장을 키워드와 나머지 글자 조각으로 나눈다.
 * 반환: [{ text, isKeyword, index }]
 */
export function splitByKeywords(text, keywords) {
  const source = String(text || '');
  const list = Array.isArray(keywords) ? keywords : [];
  const accepted = [];
  list.forEach((keyword, index) => {
    const word = String(keyword?.word || '');
    if (!word) return;
    let start = Number(keyword.start);
    let end = Number(keyword.end);
    const slice = source.slice(start, end);
    if (slice !== word) {
      // 왜: start/end 가 어긋나도 같은 단어가 문장에 있으면 그 위치를 강조한다
      const after = accepted.reduce((max, item) => Math.max(max, item.end), 0);
      const found = source.indexOf(word, after);
      if (found < 0) return;
      start = found;
      end = found + word.length;
    }
    const next = { start, end, index };
    // 왜: 겹치면 문장에서 앞에 있는 키워드만 굵게 한다. 빠진 단어는 칩에만 남는다
    if (accepted.some((item) => rangesOverlap(item, next))) return;
    accepted.push(next);
  });
  accepted.sort((a, b) => a.start - b.start);

  const parts = [];
  let cursor = 0;
  accepted.forEach((item) => {
    if (item.start > cursor) {
      parts.push({ text: source.slice(cursor, item.start), isKeyword: false, index: -1 });
    }
    parts.push({ text: source.slice(item.start, item.end), isKeyword: true, index: item.index });
    cursor = item.end;
  });
  if (cursor < source.length) {
    parts.push({ text: source.slice(cursor), isKeyword: false, index: -1 });
  }
  return parts.filter((part) => part.text);
}

/** 칩에 적을 글자. display 가 있으면 그 이름, 없으면 들린 말. */
export function chipLabel(keyword) {
  // 왜: STT가 잘못 들은 말을 AI가 고쳐 읽은 이름(display)으로 칩에 보여 주기 위해. display 는 선택 칸
  return keyword?.display || keyword?.word || '';
}

/**
 * 한 줄에 보여줄 칩. 앞 max 개만 남기고, 더 있으면 문장 끝에 말줄임을 붙인다.
 * @returns {{ list: object[], more: boolean }}
 */
export function visibleChips(chips, max = KEYWORD_CHIP_MAX) {
  // 왜: 칩은 최대 3개, 넘치면 문장 끝에 「…」(26번 4)
  const list = Array.isArray(chips) ? chips.filter((chip) => chip?.text) : [];
  const limit = Math.max(0, Number(max) || 0);
  return { list: list.slice(0, limit), more: list.length > limit };
}

/** 칩 색. 짐작한 말은 청록, 그 밖(들은 말)은 라임. */
export function chipTone(chip) {
  // 왜: 들은 말과 AI가 바꾸거나 짐작한 말을 색으로 구별한다(26번 4)
  return chip?.source === 'guessed' ? 'teal' : 'lime';
}
