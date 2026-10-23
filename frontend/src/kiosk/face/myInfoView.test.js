import { describe, expect, it } from 'vitest';
import { faceManageEntry, myInfoView } from './myInfoView';

describe('내 정보 버튼', () => {
  it('번호로 확인했고 얼굴이 있으면 다시 등록과 지우기다', () => {
    expect(myInfoView({ faceOn: true, method: 'PIN', registered: true })).toBe('manage');
  });

  it('번호로 확인했고 얼굴이 없으면 등록하기다', () => {
    expect(myInfoView({ faceOn: true, method: 'PIN', registered: false })).toBe('register');
  });

  it('얼굴로 들어온 세션은 버튼 없이 안내만 한다', () => {
    expect(myInfoView({ faceOn: true, method: 'FACE', registered: true })).toBe('face-session');
  });

  it('manage 이면 팝업, 나머지는 face 패널이다', () => {
    expect(faceManageEntry('manage')).toBe('popup');
    expect(faceManageEntry('register')).toBe('face');
    expect(faceManageEntry('face-session')).toBe('face');
    expect(faceManageEntry('off')).toBe('face');
  });
});
