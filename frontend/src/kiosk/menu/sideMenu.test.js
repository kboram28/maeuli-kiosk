import { describe, expect, it } from 'vitest';
import { sideMenuItems, usesSideMenu } from './sideMenu';

describe('usesSideMenu', () => {
  it('메인은 메뉴를 쓴다', () => {
    expect(usesSideMenu('A-05')).toBe(true);
  });

  it('공지 상세와 복지 목록도 메뉴를 쓴다', () => {
    expect(usesSideMenu('C-02')).toBe(true);
    expect(usesSideMenu('W-01')).toBe(true);
  });

  it('품앗이·공동구매·얼굴·내 정보도 메뉴를 쓴다', () => {
    expect(usesSideMenu('E-01')).toBe(true);
    expect(usesSideMenu('E-10')).toBe(true);
    expect(usesSideMenu('D-01')).toBe(true);
    expect(usesSideMenu('D-06')).toBe(true);
    expect(usesSideMenu('A-06')).toBe(true);
    expect(usesSideMenu('A-07')).toBe(true);
    expect(usesSideMenu('A-08')).toBe(true);
    expect(usesSideMenu('A-09')).toBe(true);
    // 목록에 없는 화면은 하단 바를 남긴다.
    expect(usesSideMenu('Z-99')).toBe(false);
  });
});

describe('sideMenuItems', () => {
  it('회원은 내 정보와 로그아웃, 소리, 닫기 순서다', () => {
    expect(sideMenuItems({ member: true, backEnabled: true }).map((item) => item.label)).toEqual([
      '처음으로 가기',
      '내 정보',
      '로그아웃',
      '소리',
      '닫기',
    ]);
  });

  it('비회원은 로그인과 회원가입이 있고 내 정보는 없다', () => {
    const labels = sideMenuItems({ member: false, backEnabled: true }).map((item) => item.label);
    expect(labels).toEqual([
      '처음으로 가기',
      '로그인',
      '회원가입',
      '소리',
      '닫기',
    ]);
    expect(labels).not.toContain('내 정보');
    expect(labels).not.toContain('문자로 보기');
    expect(labels).not.toContain('뒤로');
  });

  it('대기와 본인 확인도 메뉴를 쓴다', () => {
    expect(usesSideMenu('A-01')).toBe(true);
    expect(usesSideMenu('A-02')).toBe(true);
    expect(usesSideMenu('A-10')).toBe(true);
  });
});
