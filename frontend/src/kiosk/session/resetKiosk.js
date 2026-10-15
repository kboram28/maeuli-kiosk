// 이 탭의 세션·초안을 비우고 대기 화면으로 돌아간다. 서버는 부르지 않는다.
import { clearSessionToken } from '../../api/client';
import { clearConsentDraft } from '../face/consentDraft';
import { clearIdentityDraft } from '../identityDraft';
import { stopSpeaking } from '../speech/speak';
// 자막 저장소는 시연 폴더가 아니라 키오스크 AI 에 있다.
import { clearCaptions } from '../ai/captions';
import { goToScreen } from '../../screenFlow';
import { stop as stopVoice } from '../voice/voiceLoop';

export function resetKiosk() {
  // 대기 화면으로 돌아가면 마이크 빨간 점도 끈다.
  stopVoice();
  stopSpeaking();
  clearCaptions();
  clearIdentityDraft();
  clearConsentDraft();
  clearSessionToken();
  window.sessionStorage.clear();
  goToScreen('A-01', { reset: true });
}
