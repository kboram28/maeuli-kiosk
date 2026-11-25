// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { isBackOff, kioskBackTarget, marketCatalogBack, marketHistoryBack } from './kioskBack';
import { goToScreen, previousScreen } from './screenFlow';

describe('isBackOff', () => {
  it('홈만 [뒤로]가 없다', () => {
    // 왜(11/18 FE-F27 캡처 17·18): 홈에서 기록으로 돌아가면 분류 첫 화면과 끝없이 오간다.
    expect(isBackOff('A-05')).toBe(true);
    for (const screen of ['E-01', 'C-01', 'D-00', 'A-10', 'E-03']) {
      expect(isBackOff(screen)).toBe(false);
    }
  });
});

describe('kioskBackTarget', () => {
  it('대분류 하위 화면은 그 첫 화면으로 간다', () => {
    expect(kioskBackTarget('C-06')).toBe('C-01');
    expect(kioskBackTarget('C-02')).toBe('C-01');
    expect(kioskBackTarget('E-10')).toBe('E-01');
    expect(kioskBackTarget('D-04')).toBe('D-00');
  });

  it('품앗이 모집 입력은 입력 단계 안에서 한 단계씩 돌아간다 (ISSUE-018)', () => {
    expect(kioskBackTarget('E-04')).toBe('E-02'); // PM 11/06: 확인 → 입력 첫 단계, 입력 유지
    // 6단계 (11/09): 준비물 → 인원 → 장소 → 시간 → 날짜 → 할 일
    expect(kioskBackTarget('E-03e')).toBe('E-03a');
    expect(kioskBackTarget('E-03a')).toBe('E-03p');
    expect(kioskBackTarget('E-03p')).toBe('E-03');
    expect(kioskBackTarget('E-03')).toBe('E-02d');
    expect(kioskBackTarget('E-02d')).toBe('E-02');
    expect(kioskBackTarget('E-02')).toBe('E-01'); // 입력 밖으로 — KioskBar 가 F-02 로 먼저 묻는다
  });

  it('기존 목적지는 그대로다', () => {
    expect(kioskBackTarget('E-03')).toBe('E-02d');
    expect(kioskBackTarget('E-02')).toBe('E-01');
    expect(kioskBackTarget('E-01')).toBe('A-05');
    expect(kioskBackTarget('C-02')).toBe('C-01');
    expect(kioskBackTarget('D-06')).toBe('D-00');
    expect(kioskBackTarget('A-10')).toBe('A-05');
  });

  it('대분류 첫 화면은 홈으로 간다', () => {
    expect(kioskBackTarget('C-01')).toBe('A-05');
    expect(kioskBackTarget('E-01')).toBe('A-05');
    expect(kioskBackTarget('D-00')).toBe('A-05');
    expect(kioskBackTarget('A-10')).toBe('A-05');
  });

  it('D-01 분류 고르기는 공동구매 첫 화면으로 간다', () => {
    expect(marketCatalogBack('')).toBe('D-00');
    expect(marketCatalogBack(null)).toBe('D-00');
  });

  it('D-01 상품 고르기는 화면을 옮기지 않는다', () => {
    expect(marketCatalogBack('veg')).toBeNull();
  });

  it('신청내역은 바로 앞 공동구매 화면으로 돌아간다', () => {
    // 왜(11/18 FE-F27 캡처 25·26): D-00·D-01은 그 화면, 그 밖과 앞 화면 없음은 D-00. [뒤로]도 같은 값.
    const cases = [
      ['D-00', 'D-00'],
      ['D-01', 'D-01'],
      ['D-05', 'D-00'],
      ['C-02', 'D-00'],
    ];
    for (const [prev, dest] of cases) {
      goToScreen(prev, { reset: true });
      goToScreen('D-06');
      expect(previousScreen()).toBe(prev);
      expect(marketHistoryBack()).toBe(dest);
      expect(kioskBackTarget('D-06')).toBe(dest);
    }
    goToScreen('D-06', { reset: true });
    expect(previousScreen()).toBeNull();
    expect(marketHistoryBack()).toBe('D-00');
    expect(kioskBackTarget('D-06')).toBe('D-00');
  });

  it('대분류가 아닌 화면은 목적지를 정하지 않는다', () => {
    expect(kioskBackTarget('W-02')).toBeNull();
    expect(kioskBackTarget('A-09')).toBeNull();
    expect(kioskBackTarget('A-05')).toBeNull();
    expect(kioskBackTarget('F-02')).toBeNull();
  });
});

describe('저장한 소식에서 연 공지 (11/25)', () => {
  it('저장한 소식에서 연 공지(C-02)의 [뒤로]는 내 정보(A-09)다', () => {
    window.sessionStorage.setItem('kiosk-notice-return', 'A-09');
    expect(kioskBackTarget('C-02')).toBe('A-09');
    window.sessionStorage.setItem('kiosk-notice-return', 'C-08');
    expect(kioskBackTarget('C-02')).toBe('C-08');
    window.sessionStorage.removeItem('kiosk-notice-return');
    expect(kioskBackTarget('C-02')).toBe('C-01');
  });
});
