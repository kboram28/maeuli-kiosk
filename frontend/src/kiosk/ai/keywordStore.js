// 키워드 확인창 상태. captions.js 처럼 구독만 하고 화면은 여기서 고르지 않는다.
import { TOUCH_ONLY_SCREENS } from '../voice/voiceConfig';
import { KEYWORD_LOCKED_SCREENS, NO_CONFIRM_SCREENS } from './keywordConfig';

const listeners = new Set();

const EMPTY = { open: false, phase: 'empty', turn: null, pending: false, retry: false };

let state = { ...EMPTY };
let waiter = null;
let afterRetry = null;
// 왜: 듣다가 말이 없으면 「듣고 있어요」 전 단계로 되돌리기 위해 그 순간만 기억한다
let beforeListening = null;

function emit() {
  const snap = {
    open: state.open,
    phase: state.phase,
    pending: state.pending,
    turn: state.turn,
    retry: state.retry === true,
  };
  listeners.forEach((listen) => listen(snap));
}

function skippedScreen(screen) {
  // 왜: 회원가입과 터치 전용 화면은 말소리가 나도 확인창을 올리지 않는다
  return NO_CONFIRM_SCREENS.includes(screen) || TOUCH_ONLY_SCREENS.includes(screen);
}

function screenNow(screen) {
  if (screen) return screen;
  // 왜: 테스트처럼 창이 없으면 잠금 화면이 아닌 것으로 본다. 주소는 goToScreen 이 이미 화면 코드로 적는다
  if (typeof window === 'undefined' || !window.location) return '';
  return new URLSearchParams(window.location.search).get('screen') || '';
}

function lockedScreen(screen) {
  // 왜: 개인 정보가 말풍선에 뜨는 화면은 동그라미만 두고 펼치지 않는다
  return KEYWORD_LOCKED_SCREENS.includes(screenNow(screen));
}

export function subscribeKeywordBar(listen) {
  listeners.add(listen);
  listen(getKeywordBar());
  return () => listeners.delete(listen);
}

export function getKeywordBar() {
  return {
    open: state.open,
    phase: state.phase,
    pending: state.pending,
    turn: state.turn,
    retry: state.retry === true,
  };
}

/** 말소리가 시작된 순간. 화면 코드는 듣기 고리가 넘긴다. 확인을 쓰지 않는 화면이면 그대로 둔다. */
export function showListening(screen = '') {
  if (skippedScreen(screen)) return;
  beforeListening = { phase: state.phase, open: state.open };
  // 왜: 잠긴 화면에서 말을 시작해도 말풍선을 열지 않는다
  state = { ...state, phase: 'listening', open: lockedScreen(screen) ? false : true };
  emit();
}

/**
 * AI 확인 질문에 짧은 대답을 키워드창 없이 바로 보냈을 때 잠깐 보이는 한 줄(「「응」으로 답했어요」).
 * 왜(11/19 PM B안): 무엇이 전달됐는지 어르신이 볼 수 있게. [맞아요]·[다시 말할게요]는 없다. ms 뒤 스스로 접는다.
 */
export function showAnswered(line, ms = 3000) {
  beforeListening = null;
  const turn = { text: '', keywords: [], chips: [], answeredLine: String(line || '') };
  state = { open: lockedScreen() ? false : true, phase: 'answered', pending: false, turn, retry: false };
  emit();
  if (typeof window !== 'undefined') {
    window.setTimeout(() => {
      // 왜: 그 사이 새 말·확인이 시작됐으면 건드리지 않는다
      if (state.phase === 'answered' && state.turn === turn) {
        state = { ...state, open: false };
        emit();
      }
    }, ms);
  }
}

/** 글자로 바뀐 뒤 키워드를 기다리는 동안. */
export function showRecognizing() {
  beforeListening = null;
  // 왜: 알아듣는 중에도 잠긴 화면이면 펼침만 막는다
  // 왜: 새 말을 알아듣는 중에는 「다시 말씀해 주세요」 표시를 끈다
  state = { ...state, phase: 'recognizing', open: lockedScreen() ? false : true, retry: false };
  emit();
}

/**
 * 문장과 키워드를 보여주고 맞아요·버림·짧은 대답을 기다린다.
 * @returns {Promise<'yes'|'dropped'|{kind:'no'}|{kind:'fix', fix?: string}|{kind:'retry'}>}
 */
export function askConfirm(turn) {
  beforeListening = null;
  if (waiter) {
    const previous = waiter;
    waiter = null;
    // 왜: 앞 확인이 끝나지 않고 남으면 그 흐름이 영원히 멈춰 있다
    previous('dropped');
  }
  // 왜: 확인 대기는 그대로 두고, 잠긴 화면에서는 말풍선만 열지 않는다
  // 왜: 15초에 녹음이 끊겼는지는 turn.cutOff 로만 남긴다. 화면 안내는 이번에 그리지 않는다
  // 왜: 확인 질문과 날짜 다시 묻기 값은 창이 열려 있는 동안 그대로 읽힌다
  const kept = turn ? {
    ...turn,
    cutOff: turn.cutOff === true,
    confirmText: turn.confirmText || null,
    dateCheck: turn.dateCheck || null,
    // 왜(11/18): 낮은 신뢰도 값은 서버로 보내지 않는다. 음성 인식 id 는 맞아요로 그 문장을 보낼 때 /api/ai/chat 에 싣는다.
    lowConfidence: turn.lowConfidence === true,
    confidence: typeof turn.confidence === 'number' ? turn.confidence : null,
    sttTranscriptId: turn.sttTranscriptId ?? null,
  } : null;
  state = { open: lockedScreen() ? false : true, phase: 'confirm', pending: true, turn: kept, retry: false };
  emit();
  return new Promise((resolve) => {
    waiter = resolve;
  });
}

/**
 * 말로 들은 짧은 대답으로 확인을 끝낸다.
 * 'yes' 는 맞아요 버튼과 같다. no·fix 는 맞아요만 숨기고 창은 연 채로 둔다.
 * @param {'yes'|{kind:'no'}|{kind:'fix', fix?: string}} result
 */
export function answerConfirm(result) {
  if (result === 'yes') {
    confirmYes();
    return;
  }
  if (!state.pending || !waiter) return;
  if (result?.kind !== 'no' && result?.kind !== 'fix') return;
  // 왜: 아니·날짜 고치기는 누른 맞아요와 다른 길이라 창을 접지 않고 버튼만 숨긴다
  state = { ...state, phase: 'heard', pending: false };
  const resolve = waiter;
  waiter = null;
  emit();
  resolve(result.kind === 'fix'
    ? { kind: 'fix', fix: result.fix, ...(result.sttTranscriptId ? { sttTranscriptId: result.sttTranscriptId } : {}) }
    : { kind: 'no' });
}

/**
 * 낮은 신뢰도에서 [다시 말하기]. 문장을 비우고 다시 듣는 안내로 바꾼다.
 */
export function retryLowConfidence() {
  if (!state.pending || !state.turn?.lowConfidence || !waiter) return;
  // 왜: [다시 말하기]는 문장을 비우고 「다시 말씀해 주세요 / 듣고 있어요」로 바로 바꾼다(시안 2765:24362)
  state = { open: true, phase: 'listening', pending: false, turn: null, retry: true };
  const resolve = waiter;
  waiter = null;
  emit();
  resolve({ kind: 'retry' });
}

/**
 * 낮은 신뢰도 문장만 지운다. 일반 확인은 그대로 둔다.
 */
export function dropLowConfidence() {
  if (!state.pending || !state.turn?.lowConfidence) return;
  // 왜: 확실하지 않은 문장은 터치·화면 이동 때 남기지 않는다(28번 3)
  resetKeywordBar();
}

/** 맞아요. 기다리던 확인을 yes 로 끝내고 창을 접는다. */
export function confirmYes() {
  if (!state.pending || !waiter) return;
  // 왜: 한 번 보낸 문장은 맞아요를 숨겨 두 번 실행되지 않게 한다
  state = { ...state, phase: 'sent', pending: false, open: false };
  const resolve = waiter;
  waiter = null;
  emit();
  resolve('yes');
}

/**
 * 확인을 포기한다. 직전 문장은 남기고 맞아요만 숨긴다.
 * 세션을 끄는 reset 과 달리 문장을 지우지 않는다.
 */
export function dropPending() {
  const resolve = waiter;
  waiter = null;
  // 왜: 동그라미를 누르면 직전 문장은 보이되, 이미 버린 확인은 다시 실행하지 않는다
  state = {
    ...state,
    pending: false,
    retry: false,
    phase: state.turn ? 'sent' : state.phase,
  };
  emit();
  if (resolve) resolve('dropped');
}

/** 다시 말할게요 다음에 바로 듣도록 듣기 고리가 붙인다. */
export function onRetryPending(handler) {
  afterRetry = handler;
}

/** 기다리던 일반 문장을 버리고 바로 다시 듣는다. 실패 횟수는 세지 않는다. */
export function retryPending() {
  if (!state.pending || !waiter) return false;
  // 왜: [다시 말할게요] — 잘못 들은 말을 고치려고 다시 말하는 것이라 STT 실패가 아니다(28번과 같은 기준)
  const resolve = waiter;
  waiter = null;
  beforeListening = null;
  state = { ...EMPTY };
  emit();
  resolve('dropped');
  if (afterRetry) afterRetry();
  return true;
}

/** 창만 접는다. 확인을 기다리던 문장은 그대로 둔다. */
export function collapse() {
  state = { ...state, open: false };
  emit();
}

/** 동그라미로 다시 연다. 말한 적이 없으면 안내 문구만 보인다. */
export function expand() {
  // 왜: 잠긴 화면의 동그라미는 보이되 눌러도 펼치지 않는다
  if (lockedScreen()) return;
  let phase = state.phase;
  // 왜: 듣는 중·알아듣는 중에 접었다가 열면 그 문구를 유지한다. 문장이 없을 때만 안내로 바꾼다
  if (!state.turn && phase !== 'listening' && phase !== 'recognizing') phase = 'empty';
  state = { ...state, open: true, phase };
  emit();
}

/** 사람이 화면을 옮겼을 때. 듣는 중·알아듣는 중이 아니면 문장과 기다리던 확인을 지운다. */
export function clearForScreenChange() {
  // 왜: 새 말을 듣거나 알아듣는 중에는 곧 새 문장이 들어오므로 건드리지 않는다
  if (state.phase === 'listening' || state.phase === 'recognizing') return;
  if (!state.turn && !state.pending) return;
  // 왜: 다른 화면에 옛 문장·옛 [맞아요]가 남지 않게(26번 6, 11/04)
  resetKeywordBar();
}

/** 세션이 끝날 때 문장과 확인을 모두 지우고 접는다. */
export function resetKeywordBar() {
  const resolve = waiter;
  waiter = null;
  beforeListening = null;
  state = { ...EMPTY };
  emit();
  // 왜: 고리가 꺼진 뒤에도 맞아요 대기가 남아 있으면 다음 듣기를 막는다
  if (resolve) resolve('dropped');
}

/** 듣다가 말이 없거나 실패하면 직전 단계로 되돌리고 접는다. */
export function cancelListening() {
  if (!beforeListening) return;
  state = { ...state, phase: beforeListening.phase, open: false, retry: false };
  beforeListening = null;
  emit();
}
