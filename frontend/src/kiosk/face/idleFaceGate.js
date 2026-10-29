// 「같은 사람 바로 재로그인 막기」 판단만 한다. 화면·카메라를 모른다.

export function createIdleFaceGate({ needLeave = false, leaveMs, now = () => Date.now() } = {}) {
  // 세션을 막 끝낸 사람은 얼굴이 계속 보여도 바로 다시 들이지 않는다.
  let waiting = needLeave;
  // NO_FACE 가 이어진 시작 시각. 다른 상태가 오면 비운다.
  let noFaceAt = null;

  return {
    onStatus(code) {
      if (!waiting) return;
      if (code === 'NO_FACE') {
        if (noFaceAt == null) noFaceAt = now();
        // 얼굴이 leaveMs 동안 안 보이면 다음 사람을 받아도 된다.
        if (now() - noFaceAt >= leaveMs) {
          waiting = false;
          noFaceAt = null;
        }
        return;
      }
      // 다른 코드가 오면 NO_FACE 시작 시각을 지운다.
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
