import { describe, expect, it } from 'vitest';
import { statusCopy } from './faceMessages';

describe('얼굴 안내 문장', () => {
  it('모르는 코드는 얼굴이 안 보이는 문장으로 본다', () => {
    expect(statusCopy('NOT_A_CODE')).toEqual(statusCopy('NO_FACE'));
  });
});
