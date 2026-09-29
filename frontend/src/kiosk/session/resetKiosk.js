// 이 탭의 세션·초안을 비우고 대기 화면으로 돌아간다. 서버는 부르지 않는다.
import { clearSessionToken } from '../../api/client';
import { clearIdentityDraft } from '../identityDraft';
import { stopSpeaking } from '../speech/speak';
import { clearCaptions } from '../../demo/captions';
import { goToScreen } from '../../screenFlow';

export function resetKiosk() {
  stopSpeaking();
  clearCaptions();
  clearIdentityDraft();
  clearSessionToken();
  window.sessionStorage.clear();
  goToScreen('A-01', { reset: true });
}
