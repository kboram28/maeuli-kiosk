// 02 확인 질문에 대한 짧은 대답만 가른다. AI 로 보내지 않는다.
import { CONFIRM_NO_WORDS, CONFIRM_REDO_WORDS, CONFIRM_YES_WORDS } from './keywordConfig';

const NO_WORDS = [...CONFIRM_NO_WORDS].sort((a, b) => b.length - a.length);

// 왜: 「8일」「11월 8일」「내일」「모레」「토요일」만 날짜 고치기로 본다
const DATE_PART = /^(?:내일|모레|\d{1,2}월\s*\d{1,2}일|\d{1,2}일|[월화수목금토일]요일)$/;

function cleanAnswer(text) {
  return String(text || '').trim().replace(/^[.,!?~\s]+|[.,!?~\s]+$/g, '').trim();
}

// 왜(11/18): 「다시 말할게요」「다시말할게요」를 같게 본다
function isRedoWord(spoken) {
  return CONFIRM_REDO_WORDS.includes(spoken.replace(/\s+/g, ''));
}

function isYesWord(spoken) {
  return CONFIRM_YES_WORDS.some((word) => spoken === word || spoken === `${word}요`);
}

/**
 * 들은 짧은 말을 맞아요·아니·날짜 고치기·다시 말하기·모름으로 나눈다.
 * 'redo' 는 [다시 말할게요] 버튼과 같다(문장을 버리고 바로 다시 듣기).
 * @returns {{ kind: 'yes'|'no'|'fix'|'redo'|'other', fix?: string }}
 */
export function classifyConfirmAnswer(text) {
  // 왜: 짧은 대답만 받고 다른 말은 새 명령으로 보내지 않는다(27번 3)
  const spoken = cleanAnswer(text);
  if (!spoken) return { kind: 'other' };
  if (isYesWord(spoken)) return { kind: 'yes' };
  if (isRedoWord(spoken)) return { kind: 'redo' };
  const noWord = NO_WORDS.find((word) => spoken === word || spoken.startsWith(word));
  if (!noWord) return { kind: 'other' };
  const rest = spoken.slice(noWord.length).replace(/^[.,!?~\s]+/, '').trim();
  if (!rest) return { kind: 'no' };
  // 왜(11/18): 「아니, 다시 말할게요」도 버튼 [다시 말할게요]와 같다
  if (isRedoWord(rest)) return { kind: 'redo' };
  if (DATE_PART.test(rest)) return { kind: 'fix', fix: rest };
  return { kind: 'other' };
}

/**
 * 원문에서 날짜·요일을 말한 부분만 새 날짜로 바꾼다.
 * 그 부분이 없으면 null.
 */
export function replaceDatePart(text, dateText, nextDate) {
  // 왜: 할 일·장소는 두고 날짜만 바꾼다(27번 4)
  const source = String(text || '');
  const part = String(dateText || '');
  const next = String(nextDate || '');
  if (!part || !next || !source.includes(part)) return null;
  const at = source.indexOf(part);
  return `${source.slice(0, at)}${next}${source.slice(at + part.length)}`;
}
