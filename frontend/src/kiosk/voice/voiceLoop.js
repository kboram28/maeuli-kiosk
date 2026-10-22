// 듣기 고리. 화면은 모르고, 신호와 터치 번호만 본다.
// 상태: off 꺼짐 · paused 쉬는 중 · listening · processing · speaking
// hold 는 터치 직후처럼 다시 들을 수 있는 틈이다. paused 로 두면 다시 듣기가 막힌다.
import { getSessionToken } from '../../api/client';
import { postStt } from '../../api/speech';
import { runAiTurn } from '../ai/runAiTurn';
import { markBusy, setAiStatus } from '../events';
import { announce } from '../speech/announce';
import { stopSpeaking } from '../speech/speak';
import { getScreenFromUrl } from '../../screenFlow';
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

/** 응/아니요 팝업이 떠 있으면 듣지 않는다. 자막 창도 떠 있을 때만 잡힌다. */
function dialogOpen() {
  return Boolean(document.querySelector('[role="dialog"]'));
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
  if (phase === 'listening' || phase === 'processing') return false;
  return true;
}

/** 터치가 멈춘 뒤 다시 듣는다. 쉬는 중·꺼짐·세션 없음은 건너뛴다. */
function scheduleResume() {
  clearResume();
  resumeTimer = window.setTimeout(() => {
    resumeTimer = null;
    if (intent !== 'run' || phase === 'paused' || phase === 'off' || !hasSession()) return;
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

async function handleHeard(blob, my) {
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
  let result = null;
  try {
    result = await runAiTurn(text, {
      source: 'voice',
      canMove: () => getTouchGen() === startGen && !dialogOpen(),
    });
  } finally {
    turnOpen = false;
  }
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
    result = await recordOnce({ signal: ctrl.signal });
  } catch (error) {
    recordAbort = null;
    if (my !== listenGen) return;
    await handleMicError(error);
    return;
  }
  recordAbort = null;
  if (my !== listenGen) return;
  if (result.reason === 'aborted' || !result.heardSpeech) {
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
  await handleHeard(result.blob, my);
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
    phase = 'hold';
    markBusy(false);
  }
  if (intent === 'run' && phase !== 'processing') scheduleResume();
}

/** 전화번호·비밀번호에 들어가면 녹음을 버리고, 나오면 잠시 뒤 다시 듣는다. */
export function noteScreen() {
  if (intent !== 'run') return;
  if (touchOnly()) {
    if (phase === 'listening') dropRecording();
    if (phase !== 'processing') {
      phase = 'hold';
      markBusy(false);
    }
    clearResume();
    return;
  }
  if (phase !== 'listening' && phase !== 'processing' && phase !== 'speaking') scheduleResume();
}

/** 상단 AI 버튼. 세션이 없으면 인사를 시작하고, 듣는 중이면 바로 보낸다. */
export function onVoiceToggle() {
  const screen = getScreenFromUrl();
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
  markBusy(false);
  setAiStatus('idle');
}
