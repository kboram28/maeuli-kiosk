import { describe, expect, it } from 'vitest';
import { identityCancelScreen } from './identityReturn';

describe('본인 확인 취소 때 갈 화면', () => {
  it('품앗이 상세에서 열면 상세로 돌아간다', () => {
    expect(identityCancelScreen('E-07', 'E-07')).toBe('E-07');
  });

  it('품앗이 홈에서 모집하기를 누르면 품앗이 홈으로 돌아간다', () => {
    expect(identityCancelScreen('E-01', 'E-02')).toBe('E-01');
  });

  it('홈에서 말로 모집을 시작했으면 품앗이 홈으로 간다', () => {
    expect(identityCancelScreen('A-05', 'E-02')).toBe('E-01');
  });

  it('공동구매에서 열면 공동구매 화면으로 간다', () => {
    expect(identityCancelScreen('D-01', 'D-02')).toBe('D-01');
    expect(identityCancelScreen('D-02', 'D-02')).toBe('D-01');
    expect(identityCancelScreen('A-05', 'D-06')).toBe('D-01');
  });

  it('홈에서 본인 확인만 열었으면 홈으로 간다', () => {
    expect(identityCancelScreen('A-05', 'A-05')).toBe('A-05');
  });

  it('얼굴 로그인에서 취소하면 생년월일 화면과 같은 곳으로 간다', () => {
    expect(identityCancelScreen('A-06', 'E-02')).toBe(identityCancelScreen('A-02', 'E-02'));
  });
});
