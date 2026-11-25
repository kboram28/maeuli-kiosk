// E-08 [다시 보기] 이동 시험 — 11/25 PM A안: 버튼도 말 「다른 거 볼래」(AI pumasi_apply_selection → E-06)와 같은 목록으로 간다.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { ROUTES } from './flowRoutes';

describe('E-08 [다시 보기] (PM A안)', () => {
  it('화면 연결표에서 [다시 보기]는 목록(E-06)', () => {
    expect(ROUTES['E-08']['다시 보기']).toBe('E-06');
  });
  it('확인 화면 버튼도 E-06 으로 간다 (상세 E-07 아님)', () => {
    // 왜: 버튼 onActivate 는 화면 파일에 직접 적혀 있어 연결표만 고치면 놓친다. 두 곳을 같이 본다.
    const src = readFileSync(new URL('./components/HelpTogetherScreen.jsx', import.meta.url), 'utf8');
    expect(src).toMatch(/label="다시 보기" onActivate=\{\(\) => goToScreen\('E-06'\)\}/);
    expect(src).not.toMatch(/label="다시 보기" onActivate=\{\(\) => goToScreen\('E-07'\)\}/);
  });
});
