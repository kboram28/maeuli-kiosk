// 얼굴 실패는 서버가 잠그지 않는다. 이 세션에서만 프론트가 센다.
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
