// 이 탭의 세션·초안을 비우고 대기 화면으로 돌아간다. 서버는 부르지 않는다.
import { clearSessionToken } from '../../api/client';
import { clearIdleGreeting } from '../face/idleGreeting';
import { FACE_NEED_LEAVE_KEY } from '../face/faceConfig';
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
  // 왜(11/17 선 멘트): 이용이 끝나면 다음 사람에게 첫 인사(G-00)를 다시 읽게 메모리 표시도 지운다.
  clearIdleGreeting();
  window.sessionStorage.setItem(FACE_NEED_LEAVE_KEY, '1');
  // 방금 끝낸 사람이 아직 앞에 있어도 바로 다시 로그인되지 않게. 얼굴이 2초 안 보이면 풀린다.
  goToScreen('A-01', { reset: true });
}
