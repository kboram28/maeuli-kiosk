// 쪽 나누기. 화면은 칸 크기를 바꾸지 않고 이 결과만 그린다.

// 왜: 「요.」도 마침표로 끝나므로 . ! ? 뒤에서 문장을 끊는다.
export function splitSentences(text) {
  const src = String(text || '').replace(/\r\n/g, '\n').trim();
  if (!src) return [];
  const out = [];
  let buf = '';
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    buf += ch;
    if (ch === '.' || ch === '!' || ch === '?') {
      out.push(buf.trim());
      buf = '';
      while (src[i + 1] === ' ' || src[i + 1] === '\n') i += 1;
    }
  }
  if (buf.trim()) out.push(buf.trim());
  return out;
}

// 왜: 요약 칸은 3줄이다. 문장이 그 안에 들어가면 문장째 넣고, 한 문장이 넘치면 그 문장만 글자로 나눈다.
export function pageByLines(text, measureLines, maxLines) {
  const sentences = splitSentences(text);
  if (!sentences.length) return [''];
  const linesOf = (value) => {
    const count = Number(measureLines(value));
    return Number.isFinite(count) && count > 0 ? count : 1;
  };
  const pages = [];
  let current = '';
  const takeChars = (sentence) => {
    let piece = '';
    for (const ch of sentence) {
      const next = piece + ch;
      if (piece && linesOf(next) > maxLines) {
        pages.push(piece);
        piece = ch;
      } else {
        piece = next;
      }
    }
    return piece;
  };
  sentences.forEach((sentence) => {
    if (linesOf(sentence) > maxLines) {
      if (current) {
        pages.push(current);
        current = '';
      }
      current = takeChars(sentence);
      return;
    }
    const next = current ? `${current} ${sentence}` : sentence;
    if (current && linesOf(next) > maxLines) {
      pages.push(current);
      current = sentence;
    } else {
      current = next;
    }
  });
  if (current) pages.push(current);
  return pages.length ? pages : [''];
}

// 왜: 줄 높이가 제목 길이에 따라 달라지므로, 칸에 들어가는 데까지만 한 쪽으로 묶는다.
export function packByHeight(heights, limit, gap, maxPerPage) {
  const pages = [];
  let bucket = [];
  let used = 0;
  heights.forEach((height, index) => {
    const add = bucket.length ? used + gap + height : height;
    const full = bucket.length >= maxPerPage || (bucket.length > 0 && add > limit);
    if (full) {
      pages.push(bucket);
      bucket = [index];
      used = height;
      return;
    }
    bucket.push(index);
    used = add;
  });
  if (bucket.length) pages.push(bucket);
  if (!pages.length) pages.push([]);
  return pages;
}

/**
 * 왜(11/16 FE-F09 (가)안): 통합 검색 결과는 분류가 바뀌는 줄과 쪽 첫 줄 위에 분류 제목을 붙인다.
 *   제목이 붙는 줄은 그만큼 높으므로, 줄마다 「제목 없이」·「제목 붙여」 두 높이를 재서 나눈다.
 *   스크롤 없이 한 쪽에 들어가는 만큼만, 최대 maxPerPage 줄.
 * @param {number[]} plain   제목 없는 줄 높이
 * @param {number[]} headed  분류 제목을 붙인 줄 높이
 * @param {string[]} keys    줄마다 분류 값(LOCAL_GOV·VILLAGE_HEAD·WELFARE)
 * @returns {number[][]} 쪽마다 줄 순번
 */
export function packGrouped(plain, headed, keys, limit, gap, maxPerPage) {
  const pages = [];
  let bucket = [];
  let used = 0;
  plain.forEach((height, index) => {
    // 쪽 첫 줄이거나 앞 줄과 분류가 다르면 제목이 붙는다
    const needsHead = bucket.length === 0 || keys[index] !== keys[index - 1];
    const own = needsHead ? headed[index] : height;
    const add = bucket.length ? used + gap + own : own;
    const full = bucket.length >= maxPerPage || (bucket.length > 0 && add > limit);
    if (full) {
      pages.push(bucket);
      bucket = [index];
      used = headed[index]; // 왜: 새 쪽 첫 줄은 언제나 제목을 붙인다
      return;
    }
    bucket.push(index);
    used = add;
  });
  if (bucket.length) pages.push(bucket);
  if (!pages.length) pages.push([]);
  return pages;
}
