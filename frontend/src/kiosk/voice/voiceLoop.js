// 듣기 고리. 화면은 모르고, 신호와 터치 번호만 본다.
// 상태: off 꺼짐 · paused 쉬는 중 · listening · processing · speaking
// hold 는 터치 직후처럼 다시 들을 수 있는 틈이다. paused 로 두면 다시 듣기가 막힌다.
import { getSessionToken } from '../../api/client';
import { normalizeKeywords, postKeywords } from '../../api/keywords';
import { postStt } from '../../api/speech';
import { classifyConfirmAnswer, replaceDatePart } from '../ai/confirmAnswer';
import {
  CONFIRM_ANSWER_RETRY,
  CONFIRM_ANSWER_WAIT_MS,
  CONFIRM_ASK_DATE_LINE,
  CONFIRM_RETRY_LINE,
  KEYWORD_CONFIRM_ON,
  KEYWORD_LOCKED_SCREENS,
  KEYWORD_SOURCE,
  KEYWORD_WAIT_MS,
  NO_CONFIRM_SCREENS,
  VOICE_HINT_EVENT,
  VOICE_HINT_LINES,
  STT_RETRY_LINE,
} from '../ai/keywordConfig';
import { mockKeywords } from '../ai/mockKeywords';
// 왜(11/19 PM B안): AI 확인 질문(E-08) 뒤 「응·아니」 한 번은 키워드창 없이 바로 보낸다
import {
  ANSWERED_SHOW_MS,
  answeredLine,
  readyQuestion,
  releaseQuestion,
  takeQuestionAnswer,
} from '../ai/answerQuestion';
import {
  answerConfirm,
  askConfirm,
  cancelListening,
  collapse,
  clearForScreenChange,
  dropLowConfidence,
  dropPending,
  onRetryPending,
  retryPending,
  getKeywordBar,
  resetKeywordBar,
  showListening,
  showAnswered,
  showRecognizing,
} from '../ai/keywordStore';
import { runAiTurn } from '../ai/runAiTurn';
import { markActivity, markBusy, setAiStatus } from '../events';
import { announce } from '../speech/announce';
import { isSpeaking, stopSpeaking } from '../speech/speak';
import { getScreenFromUrl } from '../../screenFlow';
import { blockingDialogOpen } from '../dialogs';
import { lowConfidenceRoute } from './lowConfidence';
import { matchVoiceNav, runVoiceNav } from '../menu/voiceNav'; // 「뒤로 가」「처음으로」 바로 이동
import { addCaption } from '../ai/captions'; // 문자로 보기 기록에 말한 문장 남기기
import { finishNow, recordOnce } from './micRecorder';
import { startConversation } from './startConversation';
import { getLastTouchAt, getTouchGen } from './touchGuard';
import {
  TOUCH_ONLY_SCREENS,
  TOUCH_RESUME_MS,
  VOICE_ON,
} from './voiceConfig';

// 왜(11/18 목서버 3번): A-04 는 화면이 10초·15초로 넘긴다. 그보다 길게 기다려 재안내가 먼저 나오지 않게.
// 녹음 상한 MAX_MS(15초)에서 먼저 끝날 수 있음.
const QUIET_SCREENS = { 'A-04': 20000 };

let intent = 'off';
let phase = 'off';
let speakingOn = false;
let turnOpen = false;
// 왜: 같은 화면 코드로 noteScreen 이 다시 불리면 직전 문장을 지우지 않으려고 직전 코드를 기억한다(26번 6)
let lastScreen = null;
let listenGen = 0;
let noSpeechStreak = 0;
let failStreak = 0;
let deferredListen = false;
let recordAbort = null;
let confirmAbort = null;
let sttAbort = null;
let resumeTimer = null;

function hasSession() {
  return Boolean(getSessionToken());
}

function touchOnly() {
  return TOUCH_ONLY_SCREENS.includes(getScreenFromUrl());
}

/** 듣기를 막을 팝업. 장바구니·신청내역(data-voice-allowed)은 빼 둔다. */
function dialogOpen() {
  // 왜: canListen·다시 듣기·canMove 가 이 함수만 본다. 예외는 data-voice-allowed 한 곳으로 모은다
  return blockingDialogOpen();
}

function clearResume() {
  if (resumeTimer) window.clearTimeout(resumeTimer);
  resumeTimer = null;
}

/** 진행 중인 녹음만 버린다. 처리 중인 글자 변환은 건드리지 않는다. */
function dropRecording() {
  listenGen += 1;
  recordAbort?.abort();
  recordAbort = null;
}

/** 확인 질문에 대한 짧은 대답 듣기만 끊는다. 본 듣기 고리는 건드리지 않는다. */
function stopConfirmAnswer(ctrl) {
  // 왜: confirmAbort 가 전역 하나라, 겹친 확인에서 뒤 질문 소리가 끊기지 않게 자기 컨트롤러만 끊는다
  if (ctrl && confirmAbort !== ctrl) return;
  const current = confirmAbort;
  if (!current) return;
  confirmAbort = null;
  // 왜: 질문을 읽는 중에 버튼으로 끝나면 그 소리를 끊고, 끝나기 전에 마이크를 열지 않는다
  current.abort();
  stopSpeaking();
}

/** 녹음과 글자 변환을 모두 끊고 고리를 한 세대 넘긴다. */
function dropAll() {
  stopConfirmAnswer();
  dropRecording();
  sttAbort?.abort();
  sttAbort = null;
}

export function loopIsOn() {
  return intent !== 'off';
}

/** 시험이 고리 단계를 본다. */
export function loopPhase() {
  return phase;
}

/** 인사가 끝나 듣기를 켤 수 있게 고리를 켠다. */
export function armLoop() {
  if (!VOICE_ON) return;
  intent = 'run';
  if (phase === 'off') phase = 'hold';
}

function canListen() {
  if (!VOICE_ON || intent !== 'run') return false;
  if (!hasSession() || touchOnly() || speakingOn || dialogOpen()) return false;
  if (phase === 'listening' || phase === 'processing' || phase === 'confirming') return false;
  return true;
}

/** 터치가 멈춘 뒤 다시 듣는다. 쉬는 중·꺼짐·세션 없음은 건너뛴다. */
function scheduleResume() {
  clearResume();
  resumeTimer = window.setTimeout(() => {
    resumeTimer = null;
    if (intent !== 'run' || phase === 'paused' || phase === 'off' || phase === 'confirming' || !hasSession()) return;
    if (Date.now() - getLastTouchAt() < TOUCH_RESUME_MS - 50) {
      scheduleResume();
      return;
    }
    if (dialogOpen() || touchOnly() || speakingOn || phase === 'processing' || phase === 'listening') {
      scheduleResume();
      return;
    }
    listen();
  }, TOUCH_RESUME_MS);
}

async function sayAndMaybeListen(lines, my) {
  phase = 'hold';
  await announce(lines, { listenAfter: false });
  if (my !== listenGen || intent !== 'run') return false;
  return true;
}

async function handleNoSpeech(my) {
  if (QUIET_SCREENS[getScreenFromUrl()]) {
    phase = 'hold';
    markBusy(false);
    // 왜(11/18 목서버 재시험): 제안 15초와 녹음 상한 15초가 겹쳐 막 시작한 선 멘트를 끊었다.
    // 말하는 중이면 다시 듣지 않는다. 읽기가 끝나면 그 announce 의 listenAfter 가 듣기를 연다.
    if (isSpeaking()) return;
    // 왜(11/18 목서버 3번): 재안내를 읽으면 듣기가 다시 켜져 10초·15초가 처음부터 센다. 횟수는 올리지 않고 조용히 다시 듣는다.
    await listen();
    return;
  }
  noSpeechStreak += 1;
  if (noSpeechStreak === 1) {
    const again = await sayAndMaybeListen(['말씀이 없으시면', '화면을 눌러도 돼요.'], my);
    if (again) await listen();
    return;
  }
  noSpeechStreak = 0;
  phase = 'paused';
  intent = 'rest';
  setAiStatus('idle');
  markBusy(false);
  showVoiceHint('rest');    // [UX-011②] 말 없음 두 번 → 쉼
}

/**
 * 화면 아래 한 줄 안내를 띄우라고 알린다(AiKeywordBar 가 듣는다). 소리는 내지 않는다 — 소리는 각 자리의 announce 가 맡는다.
 * 왜(11/23 UX-011): 마이크 불가·쉼일 때 AI 아이콘은 대기 그림 그대로라 화면만 봐서는 알 수 없었다
 * @param {'mic'|'rest'} kind
 */
function showVoiceHint(kind) {
  if (typeof window === 'undefined') return;   // 왜: 화면 없이 도는 시험(node)에서도 안 깨지게
  window.dispatchEvent(new CustomEvent(VOICE_HINT_EVENT, { detail: { kind } }));
}

async function handleMicError(error) {
  const code = error?.code;
  if (code === 'INSECURE') console.warn('[voice] https 또는 localhost 에서만 마이크를 쓸 수 있습니다');
  phase = 'off';
  intent = 'off';
  markBusy(false);
  if (code === 'MIC_DENIED' || code === 'MIC_MISSING' || code === 'INSECURE') {
    showVoiceHint('mic');   // [UX-011①] 소리 1번 + 화면 한 줄
    // 왜(11/23 UX-011 PM 확정): 소리도 화면 두 줄과 같은 글 — 이 자리에서 한 번만 읽는다
    await announce(VOICE_HINT_LINES.mic, { listenAfter: false });
    return;
  }
  await announce(['잠시 뒤에 다시 말씀해 주세요.'], { listenAfter: false });
}

async function handleSttError(error, my) {
  const code = error?.code;
  if (code === 'ABORTED') {
    phase = 'hold';
    markBusy(false);
    return;
  }
  if (code === 'SPEECH_RECOGNITION_FAILED' || code === 'VALIDATION_FAILED') {
    failStreak += 1;
    // 왜: 「다시 말씀해 주세요」라고 하고 마이크를 닫으면 앞뒤가 안 맞는다(28번 5)
    if (failStreak >= 2) {
      await restAfterFailures();
      return;
    }
    const lines = error.sentences?.length
      ? error.sentences
      : ['잘 못 들었어요. 다시 한번 말씀해 주세요.'];
    const again = await sayAndMaybeListen(lines, my);
    if (again) await listen();
    return;
  }
  phase = 'paused';
  intent = 'rest';
  markBusy(false);
  showVoiceHint('rest');    // [UX-011②] 서버 오류 뒤 쉼도 같은 두 줄 (PM 확정 11/23)
  await announce(VOICE_HINT_LINES.rest, { listenAfter: false });   // 왜: 원래 읽던 자리에서 화면과 같은 글로 한 번
}

/**
 * 말이 이동 명령이면 화면을 옮기고 true. 아니면(또는 갈 곳이 없으면) 아무것도 바꾸지 않고 false.
 * true 면 AI 로 보내지 않는다.
 */
async function runNavTurn(text, startGen, my) {
  if (dialogOpen() || getTouchGen() !== startGen) return false; // 팝업 중·터치 뒤에는 옮기지 않는다
  const kind = matchVoiceNav(text);
  if (!kind) return false;
  // 화면이 바뀌는 순간 noteScreen 이 「사람이 옮긴 이동」으로 보고 직전 문장을 지우도록 처리 중 상태를 먼저 푼다.
  const before = { phase, turnOpen };
  phase = 'hold';
  turnOpen = false;
  if (!runVoiceNav(kind)) {
    // 하단 바가 없는 화면이거나 [뒤로]가 꺼져 있으면 원래대로 AI 에 보낸다
    phase = before.phase;
    turnOpen = before.turnOpen;
    return false;
  }
  cancelListening(); // 「알아듣는 중」 표시를 접는다
  markBusy(false);
  setAiStatus('idle'); // 상단 AI 버튼을 「생각하는 중」에서 대기로
  addCaption('user', `나 : ${text}`); // 문자로 보기에 남긴다
  failStreak = 0;
  if (my !== listenGen || intent === 'off') return true;
  // 같은 화면 안 이동(상품 고르기 → 분류, 내 정보 안쪽 → 고르는 화면)은 noteScreen 이 안 불리므로 직접 다시 듣기를 예약한다
  scheduleResume();
  return true;
}

/**
 * AI 확인 질문에 대한 확실한 짧은 대답 한 번을 키워드창 없이 바로 보낸다(11/19 PM B안).
 * 「「응」으로 답했어요」를 잠깐 보이고, 화면 이동·다시 듣기는 [맞아요] 뒤와 같은 길(finishHeard)로 간다.
 */
async function runDirectAnswer(text, answer, stt, startGen, my) {
  cancelListening();
  showAnswered(answeredLine(answer.word), ANSWERED_SHOW_MS);
  let result = null;
  try {
    result = await runAiTurn(text, {
      source: 'voice',
      // 왜: 말하는 사이 화면을 눌렀으면 AI 답으로 화면을 옮기지 않는다(다른 음성 경로와 같은 규칙)
      canMove: () => getTouchGen() === startGen && !dialogOpen(),
      sttTranscriptId: stt.sttTranscriptId ?? null,
    });
  } finally {
    turnOpen = false;
  }
  await finishHeard(result, startGen, my);
}

async function handleHeard(blob, my, heard = {}) {
  noSpeechStreak = 0;
  phase = 'processing';
  turnOpen = true;
  setAiStatus('process');
  markBusy(true);
  const startGen = getTouchGen();
  const sttCtrl = new AbortController();
  sttAbort = sttCtrl;
  let text = '';
  let stt = null;
  try {
    stt = await postStt(blob, { signal: sttCtrl.signal });
    text = stt.text;
  } catch (error) {
    turnOpen = false;
    sttAbort = null;
    if (my !== listenGen) return;
    // 왜: 글자 변환이 실패하면 「듣고 있어요」를 직전 상태로 되돌린다
    cancelListening();
    await handleSttError(error, my);
    return;
  }
  sttAbort = null;
  if (my !== listenGen) {
    turnOpen = false;
    return;
  }
  if (!text) {
    turnOpen = false;
    cancelListening();
    await handleSttError({
      code: 'SPEECH_RECOGNITION_FAILED',
      sentences: ['잘 못 들었어요. 다시 한번 말씀해 주세요.'],
    }, my);
    return;
  }
  // 왜(11/19 PM B안 3번): 유효한 지원 확인 질문 뒤, 확실한 「응·아니」만이면 [맞아요] 없이 바로 AI 에 보낸다.
  // 다른 말·낮은/모르는 신뢰도면 null 이고, 질문은 이 자리에서 풀려(소진) 아래 기존 흐름으로 간다.
  const direct = takeQuestionAnswer({
    text,
    confidence: stt.confidence,
    lowConfidence: stt.lowConfidence === true,
    screen: getScreenFromUrl(),
  });
  if (direct) {
    await runDirectAnswer(text, direct, stt, startGen, my);
    return;
  }
  if (stt.lowConfidence) {
    const screen = getScreenFromUrl();
    if (lowConfidenceRoute(screen, KEYWORD_CONFIRM_ON) === 'retry') {
      turnOpen = false;
      // 왜: 이 화면은 [맞아요]를 누를 수 없어 문장 없이 다시 듣는다(28번 4). 입력칸·AI 로 보내지 않는다
      cancelListening();
      await handleSttError({ code: 'SPEECH_RECOGNITION_FAILED', sentences: [STT_RETRY_LINE] }, my);
      return;
    }
    await runLowConfidenceTurn(text, my, 'voice', {
      ...heard,
      confidence: stt.confidence,
      sttTranscriptId: stt.sttTranscriptId,
    });
    return;
  }
  // 「뒤로 가」「처음으로」 같은 짧은 이동 명령은 AI 로 보내지 않고 버튼과 같은 이동을 바로 한다(voiceNav).
  // 왜: AI 서버에 이동 명령 분류가 없어 말로 뒤로가기가 안 됐다(11/06 음성 시험). 확인창(키워드창)도 띄우지 않는다.
  // 팝업이 떠 있거나 말하는 사이 화면을 눌렀으면 하지 않는다 — AI 답으로 화면을 옮기는 규칙(canMove)과 같다.
  if (await runNavTurn(text, startGen, my)) return;
  // 회원가입 이름·성별은 AI로 넘기지 않는다. 그 화면이 글자를 받아 칸에 적는다.
  if (getScreenFromUrl() === 'A-11' || getScreenFromUrl() === 'A-12') {
    turnOpen = false;
    markBusy(false);
    window.dispatchEvent(new CustomEvent('kiosk-signup-heard', { detail: { text } }));
    if (my !== listenGen || intent === 'off') return;
    phase = 'hold';
    await listen();
    return;
  }
  // 왜: false 로 끄면 확인창 없이 예전처럼 말하자마자 실행한다
  // 왜(11/26 얼굴 로그인 A-04): 잠긴 화면(KEYWORD_LOCKED_SCREENS)은 키워드창을 펼치지 않고, 말 대답도 막는다(confirmMicBlocked).
  //     그런데도 확인창 흐름으로 보내면 보이지 않는 [맞아요]를 영원히 기다려 「처리 중 → 대기 중」에서 멈췄다.
  //     A-04 선 멘트(「말씀하시면 바로 도와드릴게요」) 뒤 「홈 화면 보여줘」가 이렇게 멈춘 경우다.
  //     잠긴 화면은 확인창 없이 바로 AI 에 보낸다 — 말풍선을 안 띄우니 개인정보 규칙(10/29)도 그대로다.
  if (!KEYWORD_CONFIRM_ON || KEYWORD_LOCKED_SCREENS.includes(getScreenFromUrl())) {
    cancelListening();
    let result = null;
    try {
      result = await runAiTurn(text, {
        source: 'voice',
        canMove: () => getTouchGen() === startGen && !dialogOpen(),
        // 왜(11/18): 확인창을 끈 경로도 이 문장을 낸 인식 id 를 보낸다.
        sttTranscriptId: stt.sttTranscriptId ?? null,
      });
    } finally {
      turnOpen = false;
    }
    await finishHeard(result, startGen, my);
    return;
  }
  await runConfirmedTurn(text, my, 'voice', { ...heard, sttTranscriptId: stt.sttTranscriptId ?? null });
}

/** 키워드를 기다리다 늦거나 실패하면 문장만 남긴다. */
async function loadKeywordTurn(text) {
  const fallback = { text, intent: null, keywords: [] };
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), KEYWORD_WAIT_MS);
  try {
    // 왜: 주소가 정해지기 전에는 mock, 회신 뒤에는 api 만 고른다
    const raw = KEYWORD_SOURCE === 'api'
      ? await postKeywords(text, { signal: ctrl.signal, screen: getScreenFromUrl() })
      : await mockKeywords(text, { signal: ctrl.signal });
    return normalizeKeywords(raw, text);
  } catch {
    return fallback;
  } finally {
    window.clearTimeout(timer);
  }
}

/** 확인 뒤의 종료·다시 듣기. 맞아요를 누른 뒤와 확인을 끈 경로가 같이 쓴다. */
async function finishHeard(result, startGen, my) {
  failStreak = 0;
  if (my !== listenGen || intent === 'off') return;
  if (result?.shouldEnd || result?.screen === 'F-03') {
    deferredListen = false;
    phase = 'paused';
    intent = 'rest';
    markBusy(false);
    return;
  }
  phase = 'hold';
  deferredListen = false;
  // 처리 중에 화면을 건드렸으면 답이 끝난 뒤 바로 열지 않고 터치 규칙을 따른다.
  if (getTouchGen() !== startGen || dialogOpen()) {
    scheduleResume();
    return;
  }
  await listen();
}

function confirmMicBlocked(my, { requirePending = true } = {}) {
  const screen = getScreenFromUrl();
  const bar = getKeywordBar();
  return KEYWORD_LOCKED_SCREENS.includes(screen)
    || touchOnly()
    || NO_CONFIRM_SCREENS.includes(screen)
    || dialogOpen()
    || !hasSession()
    || (requirePending && !bar.pending)
    || my !== listenGen;
}

/**
 * 확인 대답용으로 말 시작을 5초만 기다린다.
 * 말이 없거나 끊기면 null. 글자가 비거나 인식이 실패하면 빈 문자열.
 */
async function hearConfirmSpeech(my, parent, options) {
  if (confirmMicBlocked(my, options) || parent.aborted) return null;
  setAiStatus('listen');
  const ctrl = new AbortController();
  const stopChild = () => ctrl.abort();
  if (parent.aborted) ctrl.abort();
  else parent.addEventListener('abort', stopChild, { once: true });
  recordAbort = ctrl;
  let result;
  try {
    result = await recordOnce({ signal: ctrl.signal, noSpeechMs: CONFIRM_ANSWER_WAIT_MS });
  } catch {
    // 왜: 마이크가 안 열려도 맞아요 버튼은 그대로 둔다
    setAiStatus('idle');
    return null;
  } finally {
    parent.removeEventListener('abort', stopChild);
    if (recordAbort === ctrl) recordAbort = null;
  }
  if (parent.aborted || my !== listenGen) return null;
  if (!result.heardSpeech || result.reason === 'aborted' || result.reason === 'no_speech') {
    setAiStatus('idle');
    return null;
  }
  if (confirmMicBlocked(my, options)) {
    setAiStatus('idle');
    return null;
  }
  try {
    const stt = await postStt(result.blob, { signal: parent });
    if (parent.aborted || confirmMicBlocked(my, options)) return null;
    // 왜: 「응」을 잘못 알아들어 실행되면 안 된다(28번 6)
    // 왜(11/18): 확인 대답의 인식 id 는 문장이 아니다. 날짜를 고쳐 문장이 될 때만 나중에 쓴다.
    if (stt.lowConfidence) return { text: '', sttTranscriptId: null };
    return { text: stt.text, sttTranscriptId: stt.sttTranscriptId ?? null };
  } catch {
    if (parent.aborted || !getKeywordBar().pending) return null;
    return { text: '', sttTranscriptId: null };
  }
}

/**
 * 들은 글자를 맞아요·아니·날짜 고치기·다시 말하기·모름으로 처리한다.
 * 모름이고 아직 다시 묻지 않았으면 'retry' 를 돌려준다.
 */
async function applyHeardConfirm(raw, { my, signal, tries, sttTranscriptId = null }) {
  const judged = classifyConfirmAnswer(raw);
  if (signal?.aborted || my !== listenGen || !getKeywordBar().pending) return 'stop';
  if (judged.kind === 'yes') {
    // 왜(11/18): 「맞아요」를 들은 인식은 message 가 아니라서 그 id 를 보내지 않는다.
    answerConfirm('yes');
    return 'done';
  }
  if (judged.kind === 'no') {
    answerConfirm({ kind: 'no' });
    return 'done';
  }
  if (judged.kind === 'redo') {
    // 왜(11/18): 「다시 말할게요」는 버튼 [다시 말할게요]와 같은 함수로 간다(문장 버리고 바로 다시 듣기).
    //     「아니」처럼 날짜만 다시 묻지 않는다. 다시 듣기는 onRetryPending 이 연다
    retryPending();
    return 'done';
  }
  if (judged.kind === 'fix') {
    // 왜(11/18): 날짜를 고쳐 문장이 되면, 그 새 인식 id 를 고친 문장과 함께 보낸다.
    answerConfirm({ kind: 'fix', fix: judged.fix, sttTranscriptId });
    return 'done';
  }
  if (tries >= CONFIRM_ANSWER_RETRY) {
    setAiStatus('idle');
    return 'stop';
  }
  return 'retry';
}

/**
 * 확인 질문을 읽은 뒤 짧은 대답만 받는다. 없으면 아무것도 하지 않는다.
 * 대답 글자는 AI 로 보내지 않고 버튼과 같은 확인만 끝낸다.
 */
async function listenForConfirmAnswer(turn, my, given) {
  // 왜: 27번 1~3. 대답 글자는 AI(/api/ai/chat)에 보내지 않는다
  if (!turn?.confirmText) return;
  const ctrl = given || new AbortController();
  confirmAbort = ctrl;
  let tries = 0;
  try {
    await announce([turn.confirmText], { listenAfter: false });
    while (!ctrl.signal.aborted && my === listenGen) {
      if (confirmMicBlocked(my)) return;
      const raw = await hearConfirmSpeech(my, ctrl.signal);
      if (raw == null || ctrl.signal.aborted || !getKeywordBar().pending) return;
      const next = await applyHeardConfirm(raw.text, {
        my, signal: ctrl.signal, tries, sttTranscriptId: raw.sttTranscriptId,
      });
      if (next !== 'retry') return;
      tries = CONFIRM_ANSWER_RETRY;
      await announce([CONFIRM_RETRY_LINE], { listenAfter: false });
    }
  } finally {
    if (confirmAbort === ctrl) confirmAbort = null;
    if (recordAbort?.signal?.aborted) recordAbort = null;
  }
}

/** 날짜만 다시 물을 때 5초 듣고, 들은 글자를 돌려준다. 없으면 null. */
async function hearReplacementDate(my) {
  const ctrl = new AbortController();
  confirmAbort = ctrl;
  try {
    await announce([CONFIRM_ASK_DATE_LINE], { listenAfter: false });
    if (ctrl.signal.aborted || my !== listenGen || !hasSession() || dialogOpen() || touchOnly()) return null;
    const raw = await hearConfirmSpeech(my, ctrl.signal, { requirePending: false });
    if (raw == null || ctrl.signal.aborted) return null;
    const next = String(raw.text || '').trim().replace(/^[.,!?~\s]+|[.,!?~\s]+$/g, '').trim();
    return next ? { text: next, sttTranscriptId: raw.sttTranscriptId ?? null } : null;
  } finally {
    if (confirmAbort === ctrl) confirmAbort = null;
  }
}

/** 아니·날짜 고치기 뒤. 날짜만 바꿔 다시 확인하거나, 문장을 버리고 새로 듣는다. */
async function followSpokenRedo(choice, text, turn, my, source, loopWasOff) {
  // 왜: 날짜만 다시 묻고 할 일·장소는 두 번 말하지 않게 한다(27번 4)
  const dateText = turn.dateCheck?.text || '';
  let nextDate = choice.kind === 'fix' ? String(choice.fix || '').trim() : '';
  // 왜(11/18): 다시 말해 고친 문장은 그 새 인식 id 를 보낸다. 「아니요」만인 인식 id 는 문장이 아니다.
  let spokenId = choice.kind === 'fix' ? (choice.sttTranscriptId ?? null) : null;
  if (dateText) {
    if (!nextDate) {
      const heardDate = await hearReplacementDate(my);
      nextDate = heardDate?.text || '';
      if (heardDate?.sttTranscriptId) spokenId = heardDate.sttTranscriptId;
    }
    const replaced = nextDate ? replaceDatePart(text, dateText, nextDate) : null;
    if (replaced && my === listenGen) {
      await runConfirmedTurn(replaced, my, source, { sttTranscriptId: spokenId });
      return;
    }
    dropPending();
    phase = loopWasOff ? 'off' : 'hold';
    return;
  }
  dropPending();
  phase = 'hold';
  if (!loopWasOff && intent !== 'off') {
    intent = 'run';
    listen();
  }
}

/**
 * 두 번 못 들으면 다시 하라는 말 대신 화면을 눌러 달라고 하고 쉰다.
 */
async function restAfterFailures() {
  // 왜: 쉬고 난 뒤 다시 말하면 처음부터 2번 기회를 준다. 안 돌리면 한 번 쉰 세션은 모든 실패가 1번 만에 쉰다(261104 시험)
  failStreak = 0;
  phase = 'paused';
  intent = 'rest';
  markBusy(false);
  resetKeywordBar();
  setAiStatus('idle');
  showVoiceHint('rest');    // [UX-011②] 두 번 못 알아들음 → 쉼
  await announce(VOICE_HINT_LINES.rest, { listenAfter: false });   // 왜(11/23 PM 확정): 화면 두 줄과 같은 글
}

/**
 * [맞아요] 뒤. 원문만 AI 에 한 번 보내고, 바쁘면 확인을 다시 연다.
 * @returns {Promise<'busy'|'done'|'stale'>}
 */
async function runAcceptedTurn(text, my, source, loopWasOff, sttTranscriptId = null) {
  phase = 'processing';
  turnOpen = true;
  const startGen = getTouchGen();
  let result = null;
  try {
    result = await runAiTurn(text, {
      source,
      canMove: () => getTouchGen() === startGen && !dialogOpen(),
      // 왜(11/18): 맞아요로 보내는 문장은 처음 들은 인식 id. 확인 대답의 id 는 여기 오지 않는다.
      sttTranscriptId,
    });
  } finally {
    turnOpen = false;
  }
  if (my !== listenGen) return 'stale';
  // 왜: 앞 답이 아직이면 확인을 지우지 않고 맞아요를 다시 누를 수 있게 연다
  if (result?.busy) {
    phase = 'confirming';
    markBusy(false);
    setAiStatus('idle');
    return 'busy';
  }
  // 왜: 고리가 꺼진 시험 호출은 답을 실행한 뒤 마이크를 열지 않는다
  if (loopWasOff || intent === 'off') {
    phase = intent === 'off' ? 'off' : 'hold';
    return 'done';
  }
  await finishHeard(result, startGen, my);
  return 'done';
}

/**
 * 낮은 신뢰도 문장을 키워드 없이 확인하고, 맞아요일 때만 AI 로 보낸다.
 */
async function runLowConfidenceTurn(text, my, source, extra = {}) {
  // 왜: 확실하지 않은 문장에서 키워드를 뽑으면 틀린 칩이 확실해 보인다(28번 2)
  const turn = {
    text,
    intent: null,
    keywords: [],
    lowConfidence: true,
    confidence: typeof extra.confidence === 'number' ? extra.confidence : null,
    sttTranscriptId: extra.sttTranscriptId ?? null,
    cutOff: extra.cutOff === true,
  };
  if (my !== listenGen) return;
  phase = 'confirming';
  turnOpen = false;
  markBusy(false);
  setAiStatus('idle');
  clearResume();
  // 왜: 콘솔 시험은 고리가 꺼져 있어도 확인창까지는 그대로 탄다
  const loopWasOff = intent === 'off';
  while (my === listenGen && (intent !== 'off' || loopWasOff)) {
    const choice = await askConfirm(turn);
    if (my !== listenGen) return;
    if (choice === 'dropped') {
      phase = loopWasOff ? 'off' : 'hold';
      return;
    }
    if (choice?.kind === 'retry') {
      failStreak += 1;
      if (failStreak >= 2) {
        await restAfterFailures();
        return;
      }
      phase = 'hold';
      intent = 'run';
      if (!loopWasOff) await listen();
      return;
    }
    const accepted = await runAcceptedTurn(text, my, source, loopWasOff, turn.sttTranscriptId ?? null);
    if (accepted === 'busy') continue;
    return;
  }
}

/**
 * 키워드를 받아 맞아요를 기다린 뒤, 원문만 AI 에 보낸다.
 * source 가 operator 이면 시험 호출이다. 듣기 고리의 나머지 처리는 같다.
 */
async function runConfirmedTurn(text, my, source, heard = {}) {
  showRecognizing();
  const loaded = await loadKeywordTurn(text);
  // 왜: 키워드 확인 단계의 turn 에 끊김만 남긴다. 안내 문장은 키워드창 v2 뒤에 붙인다
  const turn = {
    ...loaded,
    cutOff: heard.cutOff === true,
    // 왜(11/18): 이 문장을 낸 인식 id. 맞아요를 누르면 이 값을 AI 채팅에 싣는다.
    sttTranscriptId: heard.sttTranscriptId ?? null,
  };
  if (my !== listenGen) return;
  phase = 'confirming';
  turnOpen = false;
  markBusy(false);
  setAiStatus('idle');
  clearResume();
  // 왜: 콘솔 시험은 고리가 꺼져 있어도 확인창까지는 그대로 탄다
  const loopWasOff = intent === 'off';
  while (my === listenGen && (intent !== 'off' || loopWasOff)) {
    const pending = askConfirm(turn);
    const confirmCtrl = new AbortController();
    const answerTask = listenForConfirmAnswer(turn, my, confirmCtrl);
    const choice = await pending;
    stopConfirmAnswer(confirmCtrl);
    await answerTask;
    if (my !== listenGen) return;
    // 왜: 화면 이동·상단 버튼으로 버린 문장은 실행하지 않고 듣지도 않는다. 접기는 확인을 유지한다
    if (choice === 'dropped') {
      phase = loopWasOff ? 'off' : 'hold';
      return;
    }
    if (choice?.kind === 'no' || choice?.kind === 'fix') {
      await followSpokenRedo(choice, text, turn, my, source, loopWasOff);
      return;
    }
    const accepted = await runAcceptedTurn(text, my, source, loopWasOff, turn.sttTranscriptId ?? null);
    if (accepted === 'busy') continue;
    return;
  }
}

/** 조건이 맞을 때만 녹음을 시작한다. */
export async function listen() {
  if (!canListen()) return;
  const my = ++listenGen;
  // 왜(11/19 PM B안 2번): E-08 이 떠 있고 AI 질문 소리가 끝난 뒤 시작된 듣기부터 짧은 대답을 바로 받는다.
  // canListen 이 말하는 중이면 막으므로 여기는 소리가 끝난 뒤다.
  readyQuestion({ screen: getScreenFromUrl(), speaking: speakingOn || isSpeaking() });
  phase = 'listening';
  stopSpeaking();
  setAiStatus('listen');
  markBusy(true);
  const ctrl = new AbortController();
  recordAbort = ctrl;
  let result;
  try {
    const screen = getScreenFromUrl();
    const quietMs = QUIET_SCREENS[screen];
    result = await recordOnce({
      signal: ctrl.signal,
      // 왜: 말소리가 시작된 순간에만 확인창을 올린다
      onSpeechStart: () => {
        showListening(screen);
        // 왜: 말소리가 시작되면 자리 비움 시간을 끊는다. 무응답 시간도 다시 센다
        markActivity();
      },
      // 왜(11/18 목서버 3번): A-04 만 무응답 대기를 화면 타이머보다 길게 둔다. 다른 화면은 기본 8초.
      ...(quietMs ? { noSpeechMs: quietMs } : {}),
    });
  } catch (error) {
    recordAbort = null;
    if (my !== listenGen) return;
    cancelListening();
    await handleMicError(error);
    return;
  }
  recordAbort = null;
  if (my !== listenGen) return;
  if (result.reason === 'aborted' || !result.heardSpeech) {
    cancelListening();
    if (result.reason === 'aborted') {
      if (!speakingOn && phase === 'listening') {
        phase = 'hold';
        markBusy(false);
      }
      return;
    }
    // 버튼으로 끊었는데 말이 없으면 서버에 보내지 않는다.
    if (result.reason === 'manual') {
      phase = 'hold';
      setAiStatus('idle');
      markBusy(false);
      return;
    }
    await handleNoSpeech(my);
    return;
  }
  // 왜: 서버(/api/stt)는 뒤가 잘렸는지 모른다. Front 만 알 수 있다(11/04 AI 회신)
  await handleHeard(result.blob, my, { cutOff: result.reason === 'max' });
}

/** 인사를 다 읽었거나, 답을 다 읽은 뒤에 온다. 처리 중이면 끝난 뒤로 미룬다. */
export function requestListen() {
  if (intent !== 'run') return;
  if (turnOpen || phase === 'processing' || speakingOn) {
    deferredListen = true;
    return;
  }
  listen();
}

/** 스피커가 말하는 동안에는 녹음을 연 채로 두지 않는다. */
export function noteSpeaking(on) {
  // 왜: 확인 대기 중 화면 안내 소리가 나도 「확인 대기」가 「hold」로 풀려 마이크가 열리면 안 된다(정한 동작 10)
  if (phase === 'confirming') {
    speakingOn = on;
    return;
  }
  speakingOn = on;
  if (on) {
    if (phase === 'listening') dropRecording();
    if (intent === 'run') {
      phase = 'speaking';
      markBusy(true);
    }
    return;
  }
  if (phase === 'speaking') phase = intent === 'run' ? 'hold' : phase;
  if (!on && !turnOpen && phase !== 'listening' && phase !== 'processing') markBusy(false);
  if (deferredListen && intent === 'run' && !turnOpen && !speakingOn) {
    deferredListen = false;
    listen();
  }
}

/** 터치가 말보다 우선이다. 듣는 중이면 녹음을 버리고, 처리 중이면 화면 이동만 막는다. */
export function noteTouch() {
  // 왜(11/19 PM B안 해제 조건): 질문 뒤 화면을 누르면 말 대답 바로 보내기를 푼다. E-08 버튼은 그 버튼 동작대로
  releaseQuestion();
  if (intent === 'off') return;
  if (phase === 'listening') {
    dropRecording();
    cancelListening();
    phase = 'hold';
    markBusy(false);
  }
  // 왜: 확인을 기다리는 동안은 터치가 끝나도 마이크를 다시 열지 않는다
  if (phase === 'confirming') {
    // 왜: 확실하지 않은 문장은 다른 곳을 누르거나 화면을 옮기면 버린다(28번 3)
    if (getKeywordBar().turn?.lowConfidence && getKeywordBar().pending) {
      dropLowConfidence();
      phase = 'hold';
    } else {
      return;
    }
  }
  if (intent === 'run' && phase !== 'processing') scheduleResume();
}

/** 전화번호·비밀번호에 들어가면 녹음을 버리고, 나오면 잠시 뒤 다시 듣는다. */
export function noteScreen() {
  const screen = getScreenFromUrl();
  // 왜: 같은 화면 안(쪽 넘김·팝업)은 여기로 오지 않는다. 같은 코드로 다시 불리면 직전 문장을 지우지 않는다(26번 6)
  if (lastScreen === screen) return;
  lastScreen = screen;
  // 왜(11/19 PM B안 해제 조건): 질문을 건 확인 화면(E-08)에서 다른 화면으로 옮기면 푼다
  if (screen !== 'E-08') releaseQuestion();
  // 왜: 화면이 바뀌면 확인 대답 듣기를 멈추고 대답 기다림을 지운다(27번 5)
  stopConfirmAnswer();
  // 왜: 확실하지 않은 문장은 다른 곳을 누르거나 화면을 옮기면 버린다(28번 3)
  dropLowConfidence();
  // 왜: [맞아요] 뒤 AI가 화면을 옮기는 중(turnOpen)이면 방금 한 말을 남긴다. 사람이 옮긴 것만 지운다(26번 6)
  if (!turnOpen && phase !== 'processing') {
    clearForScreenChange();
    if (phase === 'confirming') phase = 'hold';
  }
  if (touchOnly()) {
    if (phase === 'listening') {
      dropRecording();
      cancelListening();
    }
    // 왜: 로그인처럼 터치만 쓰는 화면으로 가면 고리가 꺼져 있어도 기다리던 확인을 버리고 창을 접는다
    dropPending();
    collapse();
  }
  if (intent !== 'run') return;
  if (touchOnly()) {
    if (phase !== 'processing') {
      phase = 'hold';
      markBusy(false);
    }
    clearResume();
    return;
  }
  if (phase !== 'listening' && phase !== 'processing' && phase !== 'speaking' && phase !== 'confirming') scheduleResume();
}

/** 상단 AI 버튼. 세션이 없으면 인사를 시작하고, 듣는 중이면 바로 보낸다. */
export function onVoiceToggle() {
  const screen = getScreenFromUrl();
  // 왜: 상단 AI 버튼을 누르면 기다리던 문장을 버리고 바로 새로 듣는다
  if (phase === 'confirming') {
    stopConfirmAnswer();
    const bar = getKeywordBar();
    // 왜: 확실하지 않은 문장은 상단 AI 버튼으로 버릴 때도 남기지 않는다(28번 3). 터치·화면 이동과 같게
    if (bar.pending && bar.turn?.lowConfidence) dropLowConfidence();
    else dropPending();
    phase = 'hold';
    intent = 'run';
    listen();
    return;
  }
  if (touchOnly() || phase === 'processing' || turnOpen) return;
  if (!hasSession() || screen === 'A-01') {
    startConversation({ trigger: 'touch' });
    return;
  }
  if (speakingOn || phase === 'speaking') {
    stopSpeaking();
    intent = 'run';
    phase = 'hold';
    speakingOn = false;
    listen();
    return;
  }
  if (phase === 'listening') {
    finishNow();
    return;
  }
  intent = 'run';
  noSpeechStreak = 0;
  listen();
}

/** 녹음 중지, 트랙 끄기, 고리 끄기. 세션 종료와 탭 숨김에서 부른다. */
export function stop() {
  // 왜(11/19 PM B안 해제 조건): 로그아웃·세션 종료면 걸린 질문을 지운다
  releaseQuestion();
  intent = 'off';
  phase = 'off';
  deferredListen = false;
  noSpeechStreak = 0;
  failStreak = 0;
  clearResume();
  dropAll();
  // 왜: 세션이 끝나면 기다리던 문장과 직전 문장을 모두 지운다
  resetKeywordBar();
  markBusy(false);
  setAiStatus('idle');
}

onRetryPending(() => {
  // 왜: [다시 말할게요] — 잘못 들은 말을 고치려고 다시 말하는 것이라 STT 실패가 아니다(28번과 같은 기준)
  stopConfirmAnswer();
  phase = 'hold';
  intent = 'run';
  listen();
});

if (import.meta.env.DEV) {
  // 왜: 내장 브라우저는 마이크가 막혀 있어 낮은 신뢰도 흐름을 콘솔로 시험한다
  window.__maeuliLowConfidenceTest = (text) => {
    if (lowConfidenceRoute(getScreenFromUrl(), KEYWORD_CONFIRM_ON) === 'retry') {
      turnOpen = false;
      cancelListening();
      return handleSttError({ code: 'SPEECH_RECOGNITION_FAILED', sentences: [STT_RETRY_LINE] }, listenGen);
    }
    return runLowConfidenceTurn(String(text || ''), listenGen, 'operator', {});
  };
  // 왜: 마이크 없이 조종 창·콘솔에서 표시창 흐름을 시험하기 위해. 조종 창 기존 동작은 바꾸지 않는다
  // 왜: 두 번째 인자로 15초 끊김을 흉내 내 turn.cutOff 를 남긴다
  window.__maeuliKeywordTest = (text, options) => runConfirmedTurn(
    String(text || ''),
    listenGen,
    'operator',
    { cutOff: options?.cutOff === true },
  );
  // 왜: 마이크 없이 응/아니/아니 8일 흐름을 시험하기 위해
  window.__maeuliConfirmAnswerTest = async (text) => {
    const signal = confirmAbort?.signal;
    const next = await applyHeardConfirm(String(text ?? ''), { my: listenGen, signal, tries: 0 });
    if (next !== 'retry') return;
    await announce([CONFIRM_RETRY_LINE], { listenAfter: false });
    const again = await hearConfirmSpeech(listenGen, signal || new AbortController().signal);
    if (again == null) return;
    await applyHeardConfirm(again.text, {
      my: listenGen, signal, tries: CONFIRM_ANSWER_RETRY, sttTranscriptId: again.sttTranscriptId,
    });
  };
}
