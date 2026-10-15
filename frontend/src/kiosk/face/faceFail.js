// 이 파일은 이번 세션에서만 3번을 센다.
// 서버는 단말 기준으로도 막는다(10분 10번 실패 → 10분 잠금, app_config). 잠긴 동안 응답은 평소 FACE_FAILED 와 같다.
// 그래서 여기 3번 세기는 그대로 두면 된다. 세션을 새로 열어도 서버 잠금은 남는다(BE 10/14).
import { FACE_MAX_FAILS } from './faceConfig';

/**
 * 서버가 「다른 얼굴」이라고 답한 것만 센다.
 * 1·2번째는 다시 찍고, 3번째에 이번 세션은 번호로 보낸다.
 * 카메라 오류·시간 초과는 action 이 ignore 다.
 */
export function nextFaceAttempt(count, { code, reason } = {}) {
  const failed = code === 'IDENTITY_FAILED' && reason === 'FACE_FAILED';
  if (!failed) return { count, action: 'ignore' };
  const next = (Number(count) || 0) + 1;
  if (next >= FACE_MAX_FAILS) return { count: next, action: 'pin' };
  return { count: next, action: 'retry' };
}
