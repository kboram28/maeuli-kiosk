// 단계 표시 공통 부품 — 상태 계산과 그려지는 모양 (11/09)
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import StepProgress, { stepState } from './StepProgress';

const SIX = ['할 일', '날짜', '시간', '장소', '인원', '준비물'].map((label) => ({ label }));
const html = (current, extra = {}) => renderToStaticMarkup(createElement(StepProgress, { steps: SIX, current, ...extra }));
const count = (text, word) => text.split(word).length - 1;

describe('stepState', () => {
  it('지나간 단계는 완료, 지금은 현재, 앞으로는 대기', () => {
    expect(stepState(1, 3)).toBe('done');
    expect(stepState(3, 3)).toBe('now');
    expect(stepState(4, 3)).toBe('wait');
  });
});

describe('StepProgress', () => {
  it('3단계: 완료 2 · 현재 1 · 대기 3, 체크는 완료 칸에만', () => {
    const out = html(3);
    expect(count(out, 'is-done')).toBe(2);
    expect(count(out, 'is-now')).toBe(1);
    expect(count(out, 'is-wait')).toBe(3);
    expect(count(out, 'step-progress__check')).toBe(2);
    expect(out).toContain('aria-current="step"');
  });

  it('1단계: 체크 없음', () => {
    expect(count(html(1), 'step-progress__check')).toBe(0);
  });

  it('단계 수보다 크면 모두 완료', () => {
    const out = html(7);
    expect(count(out, 'is-done')).toBe(6);
    expect(out).not.toContain('aria-current');
  });

  it('화면 읽기용 상태 말이 붙는다', () => {
    const out = html(2);
    expect(out).toContain('aria-label="1단계 할 일 끝남"');
    expect(out).toContain('aria-label="2단계 날짜 지금 단계"');
    expect(out).toContain('aria-label="3단계 시간"');
  });

  it('화살표는 켰을 때만, 첫 칸을 빼고 붙는다', () => {
    expect(count(html(1), 'step-progress__arrow')).toBe(0);
    expect(count(html(1, { arrows: true }), 'step-progress__arrow')).toBe(5);
  });
});
