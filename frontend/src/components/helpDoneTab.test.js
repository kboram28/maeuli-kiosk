// 11/25 동윤: 품앗이 완료 화면 [내역 확인] → 내 품앗이(E-10)의 알맞은 탭으로
//   · 함께하기 지원 완료(E-09) → 「내가 함께할 일」(together)
//   · 모집 완료(E-05)          → 「내가 모집한 일」(recruit)
// 내 품앗이 화면은 sessionStorage 'kiosk-ai-handoff' 의 tab 값으로 첫 탭을 고른다(HelpHomeScreen readMineHandoff).
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const read = (name) => readFileSync(new URL(`./${name}`, import.meta.url), 'utf8');

describe('완료 화면 [내역 확인] 탭', () => {
  it('지원 완료(E-09) [내역 확인]은 together 탭을 남기고 E-10 으로 간다', () => {
    const src = read('HelpTogetherScreen.jsx');
    expect(src).toMatch(/label="내역 확인" onActivate=\{\(\) => \{ writeAiHandoff\(\{ tab: 'together' \}\); goToScreen\('E-10'\); \}\}/);
  });
  it('모집 완료(E-05) [내역 확인]은 recruit 탭을 남기고 E-10 으로 간다', () => {
    const src = read('HelpRecruitScreen.jsx');
    expect(src).toMatch(/label="내역 확인" onActivate=\{\(\) => \{ writeAiHandoff\(\{ tab: 'recruit' \}\); goToScreen\('E-10'\); \}\}/);
  });
  it('내 품앗이는 handoff tab 값으로 첫 탭을 고른다 (together 아니면 recruit)', () => {
    const src = read('HelpHomeScreen.jsx');
    expect(src).toMatch(/readMineHandoff\(\)\?\.tab === 'together' \? 'together' : 'recruit'/);
  });
});
