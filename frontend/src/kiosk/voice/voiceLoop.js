// 듣기 고리. 화면은 모르고, 신호와 터치 번호만 본다.
// 상태: off 꺼짐 · paused 쉬는 중 · listening · processing · speaking
// hold 는 터치 직후처럼 다시 들을 수 있는 틈이다. paused 로 두면 다시 듣기가 막힌다.
import { getSessionToken } from '../../api/client';
import { normalizeKeywords, postKeywords } from '../../api/keywords';
import { postStt } from '../../api/speech';
import { KEYWORD_CONFIRM_ON, KEYWORD_SOURCE, KEYWORD_WAIT_MS } from '../ai/keywordConfig';
import { mockKeywords } from '../ai/mockKeywords';
import {
  askConfirm,
  cancelListening,
  collapse,
  dropPending,
  resetKeywordBar,
  showListening,
  showRecognizing,
} from '../ai/keywordStore';
import { runAiTurn } from '../ai/runAiTurn';
import { markActivity, markBusy, setAiStatus } from '../events';
import { announce } from '../speech/announce';
import { stopSpeaking } from '../speech/speak';
import { getScreenFromUrl } from '../../screenFlow';
import { blockingDialogOpen } from '../dialogs';
import { finishNow, recordOnce } from './micRecorder';
import { startConversation } from './startConversation';
import { getLastTouchAt, getTouchGen } from './touchGuard';
import {
  TOUCH_ONLY_SCREENS,
  TOUCH_RESUME_MS,
  VOICE_ON,
} from './voiceConfig';

let intent = 'off';
let phase = 'off';
let speakingOn = false;
let turnOpen = false;
let listenGen = 0;
let noSpeechStreak = 0;
let failStreak = 0;
let deferredListen = false;
let recordAbort = null;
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

/** 녹음과 글자 변환을 모두 끊고 고리를 한 세대 넘긴다. */
function dropAll() {
  dropRecording();
  sttAbort?.abort();
  sttAbort = null;
}

export function loopIsOn() {
  return intent !== 'off';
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
}

async function handleMicError(error) {
  const code = error?.code;
  if (code === 'INSECURE') console.warn('[voice] https 또는 localhost 에서만 마이크를 쓸 수 있습니다');
  phase = 'off';
  intent = 'off';
  markBusy(false);
  if (code === 'MIC_DENIED' || code === 'MIC_MISSING' || code === 'INSECURE') {
    await announce(['마이크를 쓸 수 없어요.', '화면을 눌러 이용해 주세요.'], { listenAfter: false });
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
    const lines = error.sentences?.length
      ? error.sentences
      : ['잘 못 들었어요. 다시 한번 말씀해 주세요.'];
    const again = await sayAndMaybeListen(lines, my);
    if (failStreak >= 2) {
      phase = 'paused';
      intent = 'rest';
      markBusy(false);
      return;
    }
    if (again) await listen();
    return;
  }
  phase = 'paused';
  intent = 'rest';
  markBusy(false);
  await announce(['잠시 뒤에 다시 말씀해 주세요.'], { listenAfter: false });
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
  try {
    text = await postStt(blob, { signal: sttCtrl.signal });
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
  if (!KEYWORD_CONFIRM_ON) {
    cancelListening();
    let result = null;
    try {
      result = await runAiTurn(text, {
        source: 'voice',
        canMove: () => getTouchGen() === startGen && !dialogOpen(),
      });
    } finally {
      turnOpen = false;
    }
    await finishHeard(result, startGen, my);
    return;
  }
  await runConfirmedTurn(text, my, 'voice', heard);
}

/** 키워드를 기다리다 늦거나 실패하면 문장만 남긴다. */
async function loadKeywordTurn(text) {
  const fallback = { text, intent: null, keywords: [] };
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), KEYWORD_WAIT_MS);
  try {
    // 왜: 주소가 정해지기 전에는 mock, 회신 뒤에는 api 만 고른다
    const raw = KEYWORD_SOURCE === 'api'
      ? await postKeywords(text, { signal: ctrl.signal })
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

/**
 * 키워드를 받아 맞아요를 기다린 뒤, 원문만 AI 에 보낸다.
 * source 가 operator 이면 시험 호출이다. 듣기 고리의 나머지 처리는 같다.
 */
async function runConfirmedTurn(text, my, source, heard = {}) {
  showRecognizing();
  const loaded = await loadKeywordTurn(text);
  // 왜: 키워드 확인 단계의 turn 에 끊김만 남긴다. 안내 문장은 키워드창 v2 뒤에 붙인다
  const turn = { ...loaded, cutOff: heard.cutOff === true };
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
    // 왜: 화면 이동·상단 버튼으로 버린 문장은 실행하지 않고 듣지도 않는다. 접기는 확인을 유지한다
    if (choice === 'dropped') {
      phase = loopWasOff ? 'off' : 'hold';
      return;
    }
    phase = 'processing';
    turnOpen = true;
    const startGen = getTouchGen();
    let result = null;
    try {
      result = await runAiTurn(text, {
        source,
        canMove: () => getTouchGen() === startGen && !dialogOpen(),
      });
    } finally {
      turnOpen = false;
    }
    if (my !== listenGen) return;
    // 왜: 앞 답이 아직이면 확인을 지우지 않고 맞아요를 다시 누를 수 있게 연다
    if (result?.busy) {
      phase = 'confirming';
      markBusy(false);
      setAiStatus('idle');
      continue;
    }
    // 왜: 고리가 꺼진 시험 호출은 답을 실행한 뒤 마이크를 열지 않는다
    if (loopWasOff || intent === 'off') {
      phase = intent === 'off' ? 'off' : 'hold';
      return;
    }
    await finishHeard(result, startGen, my);
    return;
  }
}

/** 조건이 맞을 때만 녹음을 시작한다. */
export async function listen() {
  if (!canListen()) return;
  const my = ++listenGen;
  phase = 'listening';
  stopSpeaking();
  setAiStatus('listen');
  markBusy(true);
  const ctrl = new AbortController();
  recordAbort = ctrl;
  let result;
  try {
    result = await recordOnce({
      signal: ctrl.signal,
      // 왜: 말소리가 시작된 순간에만 확인창을 올린다
      onSpeechStart: () => {
        showListening(getScreenFromUrl());
        // 왜: 말소리가 시작되면 자리 비움 시간을 끊는다. 무응답 시간도 다시 센다
        markActivity();
      },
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
  if (intent === 'off') return;
  if (phase === 'listening') {
    dropRecording();
    cancelListening();
    phase = 'hold';
    markBusy(false);
  }
  // 왜: 확인을 기다리는 동안은 터치가 끝나도 마이크를 다시 열지 않는다
  if (phase === 'confirming') return;
  if (intent === 'run' && phase !== 'processing') scheduleResume();
}

/** 전화번호·비밀번호에 들어가면 녹음을 버리고, 나오면 잠시 뒤 다시 듣는다. */
export function noteScreen() {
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
    dropPending();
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

if (import.meta.env.DEV) {
  // 왜: 마이크 없이 조종 창·콘솔에서 표시창 흐름을 시험하기 위해. 조종 창 기존 동작은 바꾸지 않는다
  // 왜: 두 번째 인자로 15초 끊김을 흉내 내 turn.cutOff 를 남긴다
  window.__maeuliKeywordTest = (text, options) => runConfirmedTurn(
    String(text || ''),
    listenGen,
    'operator',
    { cutOff: options?.cutOff === true },
  );
}
