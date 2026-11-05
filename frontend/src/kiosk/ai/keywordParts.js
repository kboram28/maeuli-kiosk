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

// ── 긴 말 조각 넘기기 (26번 5 · 11/06) ─────────────────────────────────────────
// 왜: 문장이 칸(687)을 넘으면 흘리지 않고 낱말 경계에서 앞 → 가운데 → 끝 조각으로 나눠 바꿔 보여 준다.
//     Figma S-10(앞 「…」) → S-11(「…가운데…」) → S-10c(「…끝」).

/**
 * 키워드 조각(splitByKeywords 결과)을 띄어쓰기 기준 낱말로 묶는다.
 * 한 낱말 안에 키워드(굵게)와 보통 글자가 섞일 수 있다(예: 「7일」+「에」).
 * 반환: [{ pieces: [{ text, isKeyword }] }]
 */
export function sentenceWords(parts) {
  const words = [];
  let current = null;
  (parts || []).forEach((part) => {
    String(part.text || '').split(/(\s+)/).forEach((segment) => {
      if (!segment) return;
      if (/^\s+$/.test(segment)) {
        current = null; // 왜: 띄어쓰기에서 낱말을 끊는다
        return;
      }
      if (!current) {
        current = { pieces: [] };
        words.push(current);
      }
      current.pieces.push({ text: segment, isKeyword: Boolean(part.isKeyword) });
    });
  });
  return words;
}

/** 낱말 하나의 글자. */
export function wordText(word) {
  return word.pieces.map((piece) => piece.text).join('');
}

/**
 * 낱말들을 칸 폭(maxWidth)에 맞게 조각으로 나눈다.
 * measure(text, bold) → 글자 폭(px). 앞 조각이 아니면 앞에 「…」, 끝 조각이 아니면 뒤에 「…」가 붙는 것까지 폭에 넣는다.
 * 한 낱말이 칸보다 길면 그 낱말 혼자 한 조각(화면에서 끝을 자른다).
 * 반환: [{ words, start, end }] — start/end 는 낱말들을 띄어쓰기 하나로 이은 글자에서의 위치
 */
export function sentenceChunks(words, measure, maxWidth) {
  if (!words?.length) return [];
  const width = (word) => word.pieces.reduce((sum, piece) => sum + measure(piece.text, piece.isKeyword), 0);
  const space = measure(' ', false);
  const quotes = measure('「」', false);
  const dots = measure('…', false);
  const all = words.reduce((sum, word) => sum + width(word), 0) + space * (words.length - 1);
  // 왜: 한 줄에 다 들어가면 나누지 않는다(짧은 말 = 02 짧은 말 그대로)
  if (all + quotes <= maxWidth) return [{ words, start: 0, end: words.map(wordText).join(' ').length }];

  const chunks = [];
  let current = [];
  let used = 0;
  words.forEach((word) => {
    const w = width(word);
    const head = chunks.length > 0 ? dots : 0;
    // 왜: 뒤에 낱말이 더 남을 수 있으니 끝 「…」 자리를 늘 비워 두고 잰다
    const next = used + (current.length ? space : 0) + w;
    if (current.length && quotes + head + next + dots > maxWidth) {
      chunks.push(current);
      current = [word];
      used = w;
      return;
    }
    current.push(word);
    used = next;
  });
  if (current.length) chunks.push(current);

  let cursor = 0;
  return chunks.map((list) => {
    const text = list.map(wordText).join(' ');
    const chunk = { words: list, start: cursor, end: cursor + text.length };
    cursor += text.length + 1;
    return chunk;
  });
}

/**
 * 조각에 맞는 칩. 조각 안에 나온 칩을 먼저, 3개가 안 되면 바로 앞 조각에 나온 칩으로 채운다(문장 순서로 정렬).
 * 문장에 글자가 없는 칩(짐작한 말 등)은 첫 조각에 둔다.
 * Figma: S-10 「7일·마을회관 주변 제초」 → S-11 「7일·마을회관 주변 제초·2명」 → S-10c 「2명·장갑·모자」
 */
export function chipsForChunk(chips, chunk, joined, max = KEYWORD_CHIP_MAX) {
  const list = (Array.isArray(chips) ? chips : []).filter((chip) => chip?.text);
  if (!chunk) return list.slice(0, max);
  const placed = list.map((chip, order) => {
    const at = joined.indexOf(chip.text);
    return { chip, order, at: at < 0 ? 0 : at };
  });
  const inside = placed.filter((item) => item.at >= chunk.start && item.at < chunk.end);
  const before = placed.filter((item) => item.at < chunk.start).sort((a, b) => b.at - a.at);
  const picked = [...inside.slice(0, max), ...before].slice(0, max);
  return picked.sort((a, b) => a.at - b.at || a.order - b.order).map((item) => item.chip);
}
