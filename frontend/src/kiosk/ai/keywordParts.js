// 문장을 키워드 조각으로 나눈다. 화면은 이 결과만 그린다.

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

/** 칩 색. 0부터 세어 짝수는 라임, 홀수는 청록. */
export function chipTone(index) {
  // 왜: 시안은 나온 순서대로 라임·청록을 번갈아 쓴다
  return index % 2 === 0 ? 'lime' : 'teal';
}
