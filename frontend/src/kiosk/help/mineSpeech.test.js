// 내 품앗이(E-10) 읽어 주는 말 시험 — 11/26 (개수만 읽고 카드 내용은 안 읽음)
import { describe, expect, it } from 'vitest';
import { MINE_EMPTY_LINES, MINE_INTRO_LINES, MINE_TOGETHER_NOTE, mineSpokenLines } from './mineSpeech';

describe('mineSpokenLines', () => {
  it('처음 문장은 PM 확정 그대로 (11/26)', () => {
    expect(MINE_INTRO_LINES).toEqual(['내 품앗이예요.', '내가 모집한 일과 함께할 일을 봐요.']);
  });

  it('처음 들어오면 화면 이름·설명 뒤에 모집 탭 건수', () => {
    expect(mineSpokenLines({ tab: 'recruit', count: 2, intro: true }))
      .toEqual([...MINE_INTRO_LINES, '내가 모집한 일, 2건이에요.']);
  });

  it('결과 알릴 일이 있으면 한 줄 더', () => {
    expect(mineSpokenLines({ tab: 'recruit', count: 3, reportCount: 1 }))
      .toEqual(['내가 모집한 일, 3건이에요.', '결과를 알릴 일이 1건 있어요.']);
  });

  it('함께할 일 탭은 건수만 — 취소 마감 안내는 대기(11/26 PM)라 읽지 않음', () => {
    expect(mineSpokenLines({ tab: 'together', count: 2 }))
      .toEqual(['내가 함께할 일, 2건이에요.']);
    expect(mineSpokenLines({ tab: 'together', count: 2 })).not.toContain(MINE_TOGETHER_NOTE);
  });

  it('함께할 일 탭에서는 결과 알릴 일 수를 읽지 않음', () => {
    expect(mineSpokenLines({ tab: 'together', count: 1, reportCount: 2 })).not.toContain('결과를 알릴 일이 2건 있어요.');
  });

  it('0건이면 화면의 빈 목록 문장만', () => {
    expect(mineSpokenLines({ tab: 'recruit', count: 0 })).toEqual([MINE_EMPTY_LINES.recruit]);
    expect(mineSpokenLines({ tab: 'together', count: 0, intro: true }))
      .toEqual([...MINE_INTRO_LINES, MINE_EMPTY_LINES.together]);
  });

  it('쪽을 넘기면 쪽 안내만 (화면 이름·건수 다시 안 읽음)', () => {
    expect(mineSpokenLines({ tab: 'recruit', count: 7, page: 1, pageCount: 3, what: 'page', intro: true }))
      .toEqual(['3쪽 중 2쪽이에요.']);
  });

  it('한 쪽뿐이면 쪽 안내 대신 탭 안내', () => {
    expect(mineSpokenLines({ tab: 'together', count: 2, pageCount: 1, what: 'page' }))
      .toEqual(['내가 함께할 일, 2건이에요.']);
  });

  it('카드 내용(할 일·날짜)은 넣지 않음 — 줄은 정해진 문장뿐', () => {
    const all = mineSpokenLines({ tab: 'together', count: 5, intro: true }).join(' ');
    expect(all).toBe([...MINE_INTRO_LINES, '내가 함께할 일, 5건이에요.'].join(' '));
  });
});
