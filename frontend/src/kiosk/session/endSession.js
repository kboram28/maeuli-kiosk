// 이용 종료는 이 함수 하나만 쓴다. AI · 종료 버튼 · 무응답이 모두 여기로 온다.
import { getSessionToken } from '../../api/client';
import { endSession as postSessionEnd } from '../../api/kiosk';
// 작별은 화면 문구(G-07)와 같은 줄을 읽는다. 끝난 사실은 신호로만 알린다.
import { feText } from '../../api/fallbackText';
import { emit, SESSION_ENDED } from '../events';
import { announce } from '../speech/announce';
import { SESSION_ID_KEY } from '../../kioskSession';
import { resetKiosk } from './resetKiosk';

let ending = false;
let unsavedWait = null;

/** 저장 안 된 내용 팝업의 답을 기다린다. */
function askUnsaved() {
  return new Promise((resolve) => {
    unsavedWait = resolve;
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
  // 자막과 소리를 적어도 3초는 보여 준 뒤 대기 화면으로 간다.
  await Promise.all([
    announce(screen, { speech, listenAfter: false }),
    wait(3000),
  ]);
}

async function runEnd({ reason, confirmed }) {
  const sessionId = window.sessionStorage.getItem(SESSION_ID_KEY);
  try {
    if (sessionId && getSessionToken()) {
      await postSessionEnd(sessionId, { reason, confirmed });
    }
    await farewell();
    resetKiosk();
    tellOperatorEnded();
    ending = false;
  } catch (error) {
    if (error?.code === 'CONFIRMATION_REQUIRED') {
      const leave = await askUnsaved();
      if (!leave) {
        ending = false;
        return;
      }
      await runEnd({ reason, confirmed: true });
      return;
    }
    // 세션이 없으면 대기 화면으로 가기 직전에 G-08 을 읽는다. 서버는 이 오류 문장을 주지 않는다.
    if (error?.code === 'SESSION_INVALID') {
      const { screen, speech } = feText('G-08');
      await announce(screen, { speech, listenAfter: false });
      resetKiosk();
      tellOperatorEnded();
      ending = false;
      return;
    }
    // 서버에 닿지 못하면 문장 없이 처음으로 돌린다.
    if (error?.code === 'NETWORK' || error?.status === 401) {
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
 * reason: 'speech' | 'button' | 'no_touch'
 * confirmed 는 기본 false. 팝업에서 그만두겠다고 한 뒤에만 true.
 */
export async function endSession({ reason = 'button', confirmed = false } = {}) {
  if (ending) return;
  ending = true;
  await runEnd({ reason, confirmed });
}
