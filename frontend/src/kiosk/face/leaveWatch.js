// 자리 비움 판단만 한다. 화면·카메라를 모른다. idleFaceGate.js 와 같은 방식.

export function createLeaveWatch({ hideAfterMs, endAfterMs, now = () => Date.now() }) {
  // NO_FACE 가 이어진 시작 시각. 다른 상태가 오면 비운다.
  let noFaceAt = null;
  // 얼굴 없음이 1.5초 넘은 시각. 보류가 끝나면 여기서부터 다시 10초를 센다.
  let hiddenAt = null;
  let holding = false;
  let ended = false;

  function present() {
    noFaceAt = null;
    hiddenAt = null;
  }

  return {
    onStatus(code) {
      if (ended) return;
      if (code === 'NO_FACE') {
        // 왜: 중간에 다른 코드가 끼면 1.5초를 처음부터 다시 센다
        if (noFaceAt == null) noFaceAt = now();
        return;
      }
      // 왜: 얼굴이 다시 잡히면 로그아웃으로 가지 않고 이어 한다
      present();
    },
    onActivity() {
      if (ended) return;
      // 왜: 말·터치는 사람이 돌아온 것으로 본다
      present();
    },
    setHold(hold) {
      const next = Boolean(hold);
      if (next === holding) return;
      holding = next;
      // 왜: 처리·읽기가 끝난 뒤 다시 10초를 센다. 그 전에 쌓인 시간은 쓰지 않는다
      if (!holding && hiddenAt != null) hiddenAt = now();
    },
    tick() {
      if (ended) return 'hidden';
      const time = now();
      if (hiddenAt == null) {
        if (noFaceAt == null || time - noFaceAt < hideAfterMs) return 'present';
        hiddenAt = time;
        return 'hidden';
      }
      // 왜: 20-kiosk 우선순위 — 처리 중에는 10초가 다 돼도 끝내지 않는다
      if (holding) return 'hidden';
      if (time - hiddenAt >= endAfterMs) {
        ended = true;
        return 'end';
      }
      return 'hidden';
    },
  };
}
