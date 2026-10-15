import { describe, expect, it } from 'vitest';
import { nextFaceAttempt } from './faceFail';

const faceFail = { code: 'IDENTITY_FAILED', reason: 'FACE_FAILED' };

describe('얼굴 실패 세기', () => {
  it('1·2번째는 다시 찍는다', () => {
    expect(nextFaceAttempt(0, faceFail)).toEqual({ count: 1, action: 'retry' });
    expect(nextFaceAttempt(1, faceFail)).toEqual({ count: 2, action: 'retry' });
  });

  it('3번째는 번호로 보내고 이번 세션은 쉰다', () => {
    expect(nextFaceAttempt(2, faceFail)).toEqual({ count: 3, action: 'pin' });
  });

  it('카메라 오류는 횟수에 넣지 않는다', () => {
    expect(nextFaceAttempt(1, { code: 'CAMERA_ERROR' })).toEqual({ count: 1, action: 'ignore' });
  });
});
