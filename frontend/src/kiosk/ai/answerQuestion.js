// AI 확인 질문(「'풀 뽑기' 품앗이에 지원하시겠어요?」)에 대한 짧은 대답 한 번을 키워드창 없이 바로 보내기 위한 상태.
// PM 확정(11/19 「지원 확인 질문은 E-08에서」 B안):
//   - 같은 세션·같은 품앗이·같은 질문이 유효하고 E-08 이 떠 있을 때, 질문 소리가 끝난 뒤 들어온 다음 대답 한 번에만 쓴다.
//   - 화면 터치·이동, 다른 말, 다른 AI 답, 로그아웃·세션 종료가 생기면 풀린다.
//   - 한 번 쓰면 바로 소진해 같은 대답·늦은 응답이 다시 실행되지 않게 한다.
//   - 다른 말이 붙거나 신뢰도가 낮거나 알 수 없으면 기존 「이렇게 들었어요」 확인으로 간다.
// 화면 이동·소리는 여기서 하지 않는다. voiceLoop·handleAiResponse 가 이 함수들을 부른다.

import { HELP_ID_KEY } from '../../kioskSession';

// 왜: PM 확정 목록 그대로. 02 확인 대답(CONFIRM_YES_WORDS)보다 좁게 둔다(「맞아」「그래요」 등은 기존 확인으로)
export const ANSWER_YES_WORDS = ['응', '네', '예', '맞아요', '그래', '좋아요'];
export const ANSWER_NO_WORDS = ['아니', '아니요', '아뇨'];
// 질문을 걸어 두는 화면. 지금은 품앗이 지원 확인 하나다.
export const ANSWER_QUESTION_SCREEN = 'E-08';
// 왜: 대답을 보낸 뒤 「「응」으로 답했어요」를 잠깐 보이는 시간
export const ANSWERED_SHOW_MS = 3000;

// question: { seq, kind, id, text, ready } | null
let question = null;
let seq = 0;

/** 앞뒤 공백·문장부호를 지운 전체 문장이 짧은 대답 목록 하나와 같으면 그 낱말을, 아니면 null. */
export function matchShortAnswer(text) {
  const t = String(text ?? '').trim().replace(/^[\s.,!?~…]+|[\s.,!?~…]+$/g, '');
  if (ANSWER_YES_WORDS.includes(t)) return { word: t, kind: 'yes' };
  if (ANSWER_NO_WORDS.includes(t)) return { word: t, kind: 'no' };
  return null;
}

/** 「응」→「「응」으로 답했어요」, 「네」→「「네」로 답했어요」. 받침(ㄹ 빼고)이 있으면 「으로」. */
export function answeredLine(word) {
  const last = String(word || '').slice(-1);
  const code = last.charCodeAt(0) - 0xac00;
  const jong = code >= 0 && code <= 11171 ? code % 28 : 0;
  const josa = jong !== 0 && jong !== 8 ? '으로' : '로';
  return `「${word}」${josa} 답했어요`;
}

/** AI 가 확인 질문을 했다. 아직 유효하지 않다 — E-08 이 뜨고 질문 소리가 끝난 뒤 듣기가 시작될 때 유효해진다. */
export function armQuestion({ kind, id, text }) {
  seq += 1;
  question = { seq, kind, id: String(id || ''), text: String(text || ''), ready: false };
  return seq;
}

/** 걸어 둔 질문을 푼다. 터치·화면 이동·다른 답·세션 종료에서 부른다. */
export function releaseQuestion() {
  question = null;
}

/** 지금 걸려 있는 질문(시험·화면 표시용 복사본). */
export function currentQuestion() {
  return question ? { ...question } : null;
}

function sameTarget(q) {
  // 왜: 확인 화면이 연 품앗이와 질문의 품앗이가 같아야 한다(다른 품앗이로 바뀌었으면 쓰지 않는다)
  if (typeof window === 'undefined' || !window.sessionStorage) return false;
  return window.sessionStorage.getItem(HELP_ID_KEY) === q.id;
}

/**
 * 듣기가 시작될 때 부른다. 질문이 걸려 있고, E-08 이 떠 있고, 소리가 나오는 중이 아니면 유효로 둔다.
 * 왜: 「E-08 표시와 AI 질문 재생 완료를 확인한 뒤 다음 대답을 받는다」(PM 2번)
 */
export function readyQuestion({ screen, speaking }) {
  if (!question || question.ready) return;
  if (speaking || screen !== ANSWER_QUESTION_SCREEN || !sameTarget(question)) return;
  question = { ...question, ready: true };
}

/**
 * 말 한 마디가 글자로 바뀐 뒤 부른다. 어떤 말이든 걸린 질문은 여기서 소진된다(다른 말이면 해제).
 * 바로 보내도 되면 { word, kind, seq } 를, 아니면 null 을 돌려준다(기존 키워드 확인으로 간다).
 * @param {{ text: string, confidence: number|null, lowConfidence: boolean, screen: string }} heard
 */
export function takeQuestionAnswer({ text, confidence, lowConfidence, screen }) {
  const q = question;
  question = null; // 왜: 대답이든 다른 말이든 한 번 쓰면 끝이다(PM 「한 번 전달한 뒤」·「해제 조건: 다른 발화」)
  if (!q || !q.ready) return null;
  if (screen !== ANSWER_QUESTION_SCREEN || !sameTarget(q)) return null;
  // 왜: 신뢰도가 낮거나 숫자로 받지 못했으면 판단할 수 없으므로 기존 확인으로(PM 「기존 키워드 확인을 사용할 때」)
  if (lowConfidence || typeof confidence !== 'number') return null;
  const hit = matchShortAnswer(text);
  if (!hit) return null;
  return { ...hit, seq: q.seq };
}
