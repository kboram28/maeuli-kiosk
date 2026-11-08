// 말로 하는 화면 이동 — 「뒤로 가」「처음으로」 같은 짧은 말은 AI 에 보내지 않고 프론트가 바로 처리한다.
// 왜: AI 서버(supervisor)에 이동 명령 분류가 없어 「뒤로 가」가 '그 밖의 말'로 빠지고 화면이 그대로였다(11/06 음성 시험).
//     버튼 [뒤로]·[처음으로 가기]와 똑같은 동작을 쓰려고, 실제 이동은 KioskBar 가 등록한 함수가 한다.
// 백엔드·AI 코드는 건드리지 않는다. AI 가 나중에 GO_BACK·GO_HOME 을 보내 주면 handleAiResponse 도 같은 함수를 부른다.

import { getScreenFromUrl } from '../../screenFlow';

// 말 끝에 붙는 부탁·어미. 「뒤로 가 줘요」「처음으로 가 주세요」처럼 붙어도 같은 명령으로 본다.
const TAIL = '(?:가|가자|가기|가요|가줘|가줘요|가주세요|가주라|가봐|갈래|갈게|가고싶어|가야지|돌아가|돌아가줘|돌아가줘요|돌아가주세요|돌아가자|돌아갈래|이동|이동해|이동해줘|이동해주세요|해줘|해주세요)?';

// 뒤로: 「뒤로」「뒤로 가」「뒤로 가기」「이전 화면」「전 화면으로」「앞 화면으로 가」「돌아가」
const BACK_RE = new RegExp(`^(?:뒤로|이전화면으로|이전화면|전화면으로|전화면|앞화면으로|앞화면|아까화면으로|아까화면)${TAIL}$`);
const BACK_ONLY_RE = /^(?:돌아가|돌아가줘|돌아가줘요|돌아가주세요|돌아가자|돌아갈래)$/;

// 처음으로: 「처음으로」「홈으로」「첫 화면」「처음 화면으로 가」「메인으로」
const HOME_RE = new RegExp(`^(?:처음으로|처음화면으로|처음화면|첫화면으로|첫화면|홈으로|홈화면으로|홈화면|메인으로|메인화면으로|메인화면)${TAIL}$`);

// 공지 상세(C-02)에서 맨 「뒤로」 한 마디는 AI 가 「이전 공지」로 알아듣는다(notice_query.py 「뒤로」=-1).
// 그 화면에서는 「뒤로 가」처럼 '가'가 붙은 말만 화면 이동으로 본다.
const BARE_BACK_RE = /^뒤로$/;
const NOTICE_DETAIL = 'C-02';

/** 띄어쓰기·문장부호·말끝 「요」 앞 공백을 지워 비교하기 쉽게 만든다. */
function normalize(text) {
  return String(text || '')
    .replace(/[\s.,!?~…·'"“”‘’]/g, '') // 공백과 문장부호 제거
    .trim();
}

/**
 * 말이 이동 명령이면 'back' | 'home', 아니면 null.
 * 문장 전체가 명령일 때만 맞춘다 — 「뒤로 세 번」「처음으로 돌아가서 우유 주문해 줘」 같은 말은 AI 로 보낸다.
 * @param {string} text  STT 로 받은 말
 * @param {string} [screen]  지금 화면 코드(없으면 주소에서 읽음)
 */
export function matchVoiceNav(text, screen = getScreenFromUrl()) {
  const t = normalize(text);
  if (!t || t.length > 14) return null; // 짧은 명령만. 긴 문장은 AI 가 판단한다
  if (HOME_RE.test(t)) return 'home';
  if (screen === NOTICE_DETAIL && BARE_BACK_RE.test(t)) return null; // 공지 상세의 「뒤로」 = 이전 공지
  if (BACK_RE.test(t) || BACK_ONLY_RE.test(t)) return 'back';
  return null;
}

// KioskBar 가 마운트될 때 등록하는 실제 이동 함수. 화면마다 [뒤로] 규칙이 달라 버튼과 같은 함수를 쓴다.
let handler = null;

/**
 * KioskBar 가 부른다. fn(kind) 는 이동했으면 true, 갈 곳이 없으면 false 를 돌려준다.
 * @returns {() => void} 등록 해제 함수
 */
export function setVoiceNavHandler(fn) {
  handler = fn;
  return () => {
    if (handler === fn) handler = null; // 다른 KioskBar 가 이미 덮어썼으면 지우지 않는다
  };
}

/**
 * 이동 명령을 실행한다. 처리했으면 true — 이때는 AI 로 보내지 않는다.
 * 하단 바(KioskBar)가 없는 화면이거나 갈 곳이 없으면 false — 원래대로 AI 로 보낸다.
 */
export function runVoiceNav(kind) {
  if (!handler || (kind !== 'back' && kind !== 'home')) return false;
  try {
    return handler(kind) === true;
  } catch (error) {
    console.warn('[voiceNav] 이동 실패', error); // 실패해도 대화는 이어지게 AI 쪽으로 넘긴다
    return false;
  }
}

/** 말을 보고 바로 이동까지 해 본다. 이동했으면 'back' | 'home', 아니면 null. */
export function tryVoiceNav(text, screen) {
  const kind = matchVoiceNav(text, screen);
  if (!kind) return null;
  return runVoiceNav(kind) ? kind : null;
}
