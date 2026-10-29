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

/**
 * 칩 상태. 아직 안 나온 것은 hidden, 가장 최근만 lime, 그 앞은 teal.
 * @returns {'hidden'|'lime'|'teal'}
 */
export function chipState(index, revealedCount) {
  // 왜: 지금 문장 창에 들어온 키워드만 라임으로 두고, 이미 지나간 말은 청록으로 남긴다
  const shown = Number(revealedCount) || 0;
  if (index >= shown) return 'hidden';
  if (index === shown - 1) return 'lime';
  return 'teal';
}

/**
 * 지금 트랙 위치에서 문장 창 안으로 들어온 키워드 수.
 * spans 는 문장에 있는 키워드만 [{ index, right }]. right 는 트랙 기준 오른쪽 끝(px).
 */
export function revealedCountAt({ trackX, windowWidth, spans, total }) {
  const limit = Math.max(0, Number(total) || 0);
  const x = Number(trackX) || 0;
  const width = Number(windowWidth) || 0;
  const byIndex = new Map();
  (Array.isArray(spans) ? spans : []).forEach((span) => {
    const index = Number(span?.index);
    if (!Number.isInteger(index) || index < 0 || index >= limit) return;
    byIndex.set(index, Number(span.right) || 0);
  });

  let count = 0;
  for (let index = 0; index < limit; index += 1) {
    if (byIndex.has(index)) {
      // 왜: 키워드 글자의 오른쪽 끝이 문장 창 안에 들어와야 그 칩을 보여 준다
      if (byIndex.get(index) + x > width) break;
      count += 1;
      continue;
    }
    // 왜: 문장에서 빠지고 칩에만 있는 키워드는 바로 앞 키워드가 나타날 때 같이 센다
    if (index > 0 && count === index) {
      count += 1;
      continue;
    }
    // 왜: 앞에 키워드가 없으면 첫 흐름이 끝날 때까지 기다린다. 그 고정은 화면이 한다
    break;
  }
  return Math.max(0, Math.min(limit, count));
}
