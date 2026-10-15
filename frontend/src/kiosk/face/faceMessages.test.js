import { describe, expect, it } from 'vitest';
import { lineCopy, statusCopy, WARN_CODES } from './faceMessages';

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

  it('번호 재확인 안내는 서버 문장을 그대로 읽지 않는다', () => {
    const copy = lineCopy('PIN_REQUIRED');
    expect(copy.title).toBe('얼굴을 바꾸거나 지우려면 번호로 로그인해 주세요');
    expect(copy.sub).toBe('로그아웃한 뒤 다시 로그인할 때 [번호로 확인하기]를 눌러 주세요');
    expect(copy.title).not.toBe('번호로 다시 확인해 주세요.');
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
    expect(statusCopy('NOT_LIVE').sub).toBe('사진이나 화면은 안 돼요');
  });

  it('빛이 너무 강하면 옆으로 서라는 문장이다', () => {
    expect(statusCopy('TOO_BRIGHT')).toEqual({
      title: '빛이 너무 강해요',
      sub: '조금 옆으로 서 주세요',
    });
  });

  it('고개 위아래는 단계와 상관없이 같은 행동 안내다', () => {
    expect(statusCopy('LOOKING_UP', 'front').title).toBe('고개를 조금 숙여 주세요');
    expect(statusCopy('LOOKING_DOWN', 'left').title).toBe('고개를 조금 들어 주세요');
    expect(statusCopy('LOOKING_UP', 'right')).toEqual(statusCopy('LOOKING_UP', 'front'));
    expect(statusCopy('LOOKING_DOWN', 'front')).toEqual(statusCopy('LOOKING_DOWN', 'left'));
  });

  it('강한 빛은 주황 표시다', () => {
    expect(WARN_CODES.has('TOO_BRIGHT')).toBe(true);
  });

  it('새 상태 코드는 얼굴이 안 보이는 문장으로 떨어지지 않는다', () => {
    for (const code of ['TOO_BRIGHT', 'LOOKING_UP', 'LOOKING_DOWN']) {
      expect(statusCopy(code).title).not.toBe(statusCopy('NO_FACE').title);
    }
  });
});
