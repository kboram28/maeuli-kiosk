// 「같은 사람 바로 재로그인 막기」 판단만 한다. 화면·카메라를 모른다.
import { clearIdleGreeting } from './idleGreeting';

export function createIdleFaceGate({ needLeave = false, leaveMs, now = () => Date.now() } = {}) {
  // 세션을 막 끝낸 사람은 얼굴이 계속 보여도 바로 다시 들이지 않는다.
  let waiting = needLeave;
  // NO_FACE 가 이어진 시작 시각. 다른 상태가 오면 비운다.
  let noFaceAt = null;
  // 왜(11/17 선 멘트): 자리 비움은 한 번만 알린다. 얼굴이 다시 보이면 다음 비움에서 또 알린다.
  let sawLeave = false;

  return {
    onStatus(code) {
      if (code !== 'NO_FACE') {
        // 다른 코드가 오면 NO_FACE 시작 시각을 지운다.
        noFaceAt = null;
        sawLeave = false;
        return;
      }
      // 이미 비운 뒤의 NO_FACE 는 다시 재지 않는다. 재로그인 막기가 켜져 있으면 아래서 계속 센다.
      if (!waiting && sawLeave) return;
      if (noFaceAt == null) noFaceAt = now();
      if (now() - noFaceAt < leaveMs) return;
      if (!sawLeave) {
        sawLeave = true;
        // 왜(11/17 선 멘트): NO_FACE 가 자리 비움으로 판단되면 다음 사람에게 첫 인사(G-00)를 다시 읽는다.
        clearIdleGreeting();
      }
      if (!waiting) return;
      // 얼굴이 leaveMs 동안 안 보이면 다음 사람을 받아도 된다.
      waiting = false;
      noFaceAt = null;
    },
    canUse() {
      // needLeave 가 false 일 때만 결과를 써도 된다.
      return !waiting;
    },
    requireLeave() {
      // 시도 뒤·오류 뒤에 다시 자리를 비울 때까지 막는다.
      waiting = true;
      noFaceAt = null;
    },
  };
}
