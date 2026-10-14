import { describe, expect, it } from 'vitest';
import { lineCopy, statusCopy } from './faceMessages';

describe('얼굴 안내 문장', () => {
  it('모르는 코드는 얼굴이 안 보이는 문장으로 본다', () => {
    expect(statusCopy('NOT_A_CODE')).toEqual(statusCopy('NO_FACE'));
  });

  it('가림은 흐릿하다는 문장이다', () => {
    expect(statusCopy('OCCLUDED').title).toBe('얼굴이 흐릿해요. 잠깐 그대로 계세요');
  });

  it('준비 중 문장이 있다', () => {
    expect(lineCopy('PREPARING').title).toBe('카메라를 준비하고 있어요');
  });

  it('1·2번째 실패는 한 번 더 본다는 문장이다', () => {
    expect(lineCopy('FACE_RETRY')).toEqual({
      title: '얼굴로 확인이 안 됐어요',
      sub: '한 번 더 볼게요',
    });
  });

  it('각도 문구는 단계마다 다르다', () => {
    expect(statusCopy('WRONG_ANGLE').title).toBe('정면을 바라봐 주세요');
    expect(statusCopy('WRONG_ANGLE', 'front').title).toBe('정면을 바라봐 주세요');
    expect(statusCopy('WRONG_ANGLE', 'left').title).toBe('왼쪽으로 고개를 조금 더 돌려 주세요');
    expect(statusCopy('WRONG_ANGLE', 'right').title).toBe('오른쪽으로 고개를 조금 더 돌려 주세요');
  });

  it('너무 돌린 각도와 라이브니스 문장이 있다', () => {
    expect(statusCopy('TOO_MUCH_ANGLE')).toEqual({
      title: '고개를 너무 돌리셨어요',
      sub: '조금만 돌아오세요',
    });
    expect(statusCopy('NOT_LIVE').title).toBe('카메라를 직접 봐 주세요');
  });
});
