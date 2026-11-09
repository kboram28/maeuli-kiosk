// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { RECRUIT_BACK, RECRUIT_STEP_SCREENS, recruitScreenStep, recruitStepScreen } from './recruitSteps';
import { SCREEN_FLOW } from './screenFlow';

// 품앗이 모집 6단계 번호표 (11/09) — AI 서버 PUMASI_STEP_FIELDS 와 같아야 한다
describe('recruitSteps', () => {
  it('6단계 화면 번호는 할 일 → 날짜 → 시간 → 장소 → 인원 → 준비물 순서다', () => {
    expect(RECRUIT_STEP_SCREENS).toEqual(['E-02', 'E-02d', 'E-03', 'E-03p', 'E-03a', 'E-03e']);
  });

  it('단계 번호와 화면 번호를 서로 바꾼다', () => {
    expect(recruitStepScreen(4)).toBe('E-03p');
    expect(recruitScreenStep('E-03e')).toBe(6);
    expect(recruitScreenStep('E-04')).toBeNull(); // 확인 화면은 입력 단계가 아니다
  });

  it('모든 단계 화면이 화면 목록(SCREEN_FLOW)에 있다 — 없으면 주소로 열 때 대기 화면으로 튕긴다', () => {
    RECRUIT_STEP_SCREENS.forEach((screen) => expect(SCREEN_FLOW).toContain(screen));
  });

  it('[뒤로]는 한 단계씩, 확인은 첫 단계로', () => {
    expect(RECRUIT_BACK).toEqual({
      'E-02d': 'E-02', 'E-03': 'E-02d', 'E-03p': 'E-03', 'E-03a': 'E-03p', 'E-03e': 'E-03a', 'E-04': 'E-02',
    });
  });
});
