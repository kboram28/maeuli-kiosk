// 이용 종료는 이 함수 하나만 쓴다. AI · 종료 버튼 · 무응답이 모두 여기로 온다.
import { getSessionToken } from '../../api/client';
import { endSession as postSessionEnd } from '../../api/kiosk';
// 작별은 화면 문구(G-07)와 같은 줄을 읽는다. 끝난 사실은 신호로만 알린다.
import { feText } from '../../api/fallbackText';
import { emit, SESSION_ENDED } from '../events';
import { announce } from '../speech/announce';
import { SESSION_ID_KEY } from '../../kioskSession';
import { resetKiosk } from './resetKiosk';
// 왜(11/16 FE-F17): 종료 요청이 서버 고장으로 실패한 것을 따로 남긴다 (Back이 남은 세션을 찾게)
import { logger } from '../../logging';

// 왜: 작별 소리가 늦거나 안 끝나도 다음 주민이 기다리지 않게. 3.65초 소리 + 여유 (11/16 FE-F17 61·72초 멈춤)
export const FAREWELL_MAX_MS = 6000;
// 왜: 자막·소리를 적어도 이만큼은 보여 준다 (기존 3000 그대로, 이름만 붙임)
export const FAREWELL_MIN_MS = 3000;

let ending = false;
let unsavedWait = null;

function setTouchLock(on) {
  if (typeof document === 'undefined') return;
  // 왜: 서버 종료·작별 인사 동안 메뉴·뒤로·다른 버튼을 눌러 화면이 움직이지 않게 화면 전체 터치를 막는다.
  if (on) document.body.dataset.ending = '1';
  else delete document.body.dataset.ending;
}
// 무응답(no_touch)·이탈(leave) 종료 중이면 true. 이때 난 401 로는 P-01 팝업을 띄우지 않는다.
let quietEnding = false;
export const isQuietEnding = () => quietEnding;

/** 저장 안 된 내용 팝업의 답을 기다린다. */
function askUnsaved() {
  // 왜: 저장 안 된 내용 팝업에는 답해야 하므로, 마치는 중 터치 잠금을 잠깐 푼다.
  setTouchLock(false);
  return new Promise((resolve) => {
    unsavedWait = (leave) => {
      if (leave) setTouchLock(true);
      resolve(leave);
    };
    window.dispatchEvent(new CustomEvent('kiosk-unsaved-end'));
  });
}

/** 팝업에서 [그만할래요] true, [계속할래요] false. */
export function settleUnsavedEnd(leave) {
  const resolve = unsavedWait;
  unsavedWait = null;
  resolve?.(leave);
}

function wait(ms) {
  return new Promise((resolve) => { window.setTimeout(resolve, ms); });
}

function tellOperatorEnded() {
  emit(SESSION_ENDED);
}

async function farewell() {
  const { screen, speech } = feText('G-07');
  // 왜: 소리 실패가 밖으로 새면 runEnd 가 resetKiosk 를 건너뛰고, 대기 화면으로 못 간다.
  let soundSettled = false;
  const sound = announce(screen, { speech, listenAfter: false })
    .then(() => {
      // 왜: 상한 전에 소리가 끝나면 그 시각을 기준으로 최소 시간과 맞춰 넘어간다.
      soundSettled = true;
    })
    .catch(() => {
      // 왜: 읽기가 거절돼도 멈춤으로 보지 않고, 최소 시간만 채운 뒤 대기 화면으로 간다.
      soundSettled = true;
    });
  // 왜: 소리 끝과 최대 시간 중 먼저 온 쪽까지만 기다리고, 자막은 최소 시간은 보여 준다.
  await Promise.all([
    Promise.race([sound, wait(FAREWELL_MAX_MS)]),
    wait(FAREWELL_MIN_MS),
  ]);
  if (!soundSettled) {
    // 왜: 상한으로 끝났다. 이 파일에는 로그 함수가 없어 session_farewell_timeout { waited_ms: FAREWELL_MAX_MS } 는 남기지 않는다.
    // 왜: 소리는 여기서 끄지 않는다. 바로 뒤 resetKiosk() 가 stopSpeaking() 으로 끈다.
  }
}

/** 서버 고장(5xx)인가 — 502·503·504 처럼 서버가 답을 못 준 경우 (11/16 FE-F17) */
export function isServerFault(error) {
  return Number(error?.status) >= 500;
}

/** 종료 요청 실패를 로그로 남긴다. 세션 ID 는 서버 기록과 짝지을 수 있게 넣고, 토큰은 넣지 않는다. */
function logSessionEndFailed(error, reason) {
  try {
    logger.error('session_end_failed', {
      status: error?.status ?? 0,           // 0 = 서버에 닿지 못함(NETWORK)
      code: error?.code ?? 'UNKNOWN',
      reason,                                // button · speech · no_touch · leave
      server_session_id: window.sessionStorage.getItem(SESSION_ID_KEY),
      local_cleanup: true,                   // 기기 쪽은 정리했다는 뜻
    });
  } catch {
    // 왜: 로그를 남기다 실패해도 대기 화면으로 가는 일은 막지 않는다
  }
}

async function runEnd({ reason, confirmed }) {
  const sessionId = window.sessionStorage.getItem(SESSION_ID_KEY);
  try {
    if (sessionId && getSessionToken()) {
      await postSessionEnd(sessionId, { reason, confirmed });
    }
    // 왜: 떠난 뒤에는 작별 소리를 틀 사람이 없다. no_touch 의 조용한 복귀와 같이 간다
    if (reason !== 'leave') await farewell();
    resetKiosk();
    tellOperatorEnded();
    ending = false;
  } catch (error) {
    if (error?.code === 'CONFIRMATION_REQUIRED') {
      // 왜: 이탈은 물어볼 사람이 없다. 저장 안 된 초안이 있어도 묻지 않고 끝낸다
      if (reason === 'leave') {
        resetKiosk();
        tellOperatorEnded();
        ending = false;
        return;
      }
      const leave = await askUnsaved();
      if (!leave) {
        ending = false;
        return;
      }
      await runEnd({ reason, confirmed: true });
      return;
    }
    // 세션이 이미 끝나 있었다.
    if (error?.code === 'SESSION_INVALID') {
      if (reason === 'no_touch' || reason === 'leave') {
        // 아무도 없는 키오스크다. 소리 없이 대기 화면으로만 간다 (10/12 결정 T-2).
        resetKiosk();
      }
      // 그 밖(버튼·말)은 SessionEndedPopup 이 대기 화면과 P-01 을 맡는다. 여기서는 읽지 않는다.
      tellOperatorEnded();
      ending = false;
      return;
    }
    // 서버에 닿지 못하면 문장 없이 처음으로 돌린다.
    if (error?.code === 'NETWORK' || error?.status === 401) {
      // 왜(11/16): 끊김으로 종료 요청이 못 갔다는 사실은 남겨 둔다 (서버 세션이 남아 있을 수 있음)
      if (error?.code === 'NETWORK') logSessionEndFailed(error, reason);
      resetKiosk();
      tellOperatorEnded();
      ending = false;
      return;
    }
    // 서버 고장(5xx) — 11/16 FE-F17 8002 시험: /end 502 를 받고 「마치실까요?」에 안내 없이 멈췄다.
    // 왜: 주민은 이미 마치겠다고 했다. 서버가 잠깐 고장 나도 기기는 끊김과 같게 정리한다.
    //     · 작별 인사(최대 6초)는 하고 → 대기 화면 + 개인정보·임시 입력 지움(resetKiosk)
    //     · 서버에 남았을 수 있는 세션은 로그(session_end_failed)로 알려 Back 이 만료로 정리한다
    if (isServerFault(error)) {
      logSessionEndFailed(error, reason);
      if (reason !== 'leave') await farewell();
      resetKiosk();
      tellOperatorEnded();
      ending = false;
      return;
    }
    ending = false;
    throw error;
  }
}

/**
 * reason: 'speech' | 'button' | 'no_touch' | 'leave'
 * confirmed 는 기본 false. 팝업에서 그만두겠다고 한 뒤, 또는 이탈(leave)에서만 true.
 */
export async function endSession({ reason = 'button', confirmed = false } = {}) {
  if (ending) return;
  ending = true;
  setTouchLock(true);
  // 왜: 무응답·이탈은 키오스크가 스스로 끝낸 것이다. P-01 을 띄우지 않는다
  if (reason === 'no_touch' || reason === 'leave') quietEnding = true;
  try {
    await runEnd({ reason, confirmed });
  } finally {
    quietEnding = false;
    setTouchLock(false);
  }
}
