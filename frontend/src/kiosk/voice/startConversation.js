// 사람이 앉거나 상태 버튼을 누르면 먼저 말을 건다.
import { feText } from '../../api/fallbackText';
import { startSession } from '../../api/kiosk';
import { announce } from '../speech/announce';
import { SESSION_ID_KEY } from '../../kioskSession';
import { getScreenFromUrl, goToScreen } from '../../screenFlow';
import { getSessionToken } from '../../api/client';
import { armLoop, loopIsOn, requestListen } from './voiceLoop';

let starting = false;

function rememberGreeting() {
  // 손님 홈이 같은 인사를 한 번 더 읽지 않게, 이동보다 먼저 표시한다.
  window.sessionStorage.setItem('kiosk-said-g06', '1');
  window.sessionStorage.setItem('kiosk-said-g05', '1');
  window.sessionStorage.setItem('kiosk-said-g00', '1');
}

/**
 * 세션을 열고 손님 홈에서 인사한 뒤 듣기를 켠다.
 * 이미 대화 중이면 인사하지 않는다.
 * trigger: presence | touch | operator
 */
export async function startConversation({ trigger = 'presence', skipGreeting = false } = {}) {
  if (getSessionToken() && loopIsOn()) return;
  if (starting) return;
  starting = true;
  try {
    if (!getSessionToken()) {
      const sessionTrigger = trigger === 'touch' ? 'touch' : 'seat_detected';
      const res = await startSession({ trigger: sessionTrigger });
      if (!res?.session_id) throw new Error('세션이 없어요');
      window.sessionStorage.setItem(SESSION_ID_KEY, res.session_id);
    }
    rememberGreeting();
    // 대기 화면에서 시작하면 손님 홈으로 간다. 본인 확인은 로그인 버튼이나 AI 가 연다.
    if (!getScreenFromUrl() || getScreenFromUrl() === 'A-01') goToScreen('A-05');
    armLoop();
    if (skipGreeting) {
      // 왜(11/17 선 멘트): 대기에서 G-00 을 이미 읽었다. 얼굴이 안 맞으면 같은 인사를 다시 읽지 않고 듣기만 켠다.
      requestListen();
      return;
    }
    const { screen, speech } = feText('G-00');
    await announce(screen, { speech, listenAfter: true });
  } catch (error) {
    const line = error?.sentences?.[0] || '지금 시작할 수 없어요. 잠시 뒤 다시 눌러 주세요.';
    await announce([line], { listenAfter: false });
  } finally {
    starting = false;
  }
}
