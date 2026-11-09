// @vitest-environment jsdom
// 동의 화면 읽는 순서 강조 — 줄 번호 → 안내 문구·강조 항목 (11/09)
import { describe, expect, it } from 'vitest';
import { CONSENT_GUIDE, CONSENT_LINES, consentReadState } from '../../components/FaceConsentScreen';

describe('consentReadState', () => {
  it('읽기 전·소리 꺼짐·실패면 강조 없이 「내용을 확인해주세요.」', () => {
    expect(consentReadState(-1, -1)).toEqual({ guide: CONSENT_GUIDE.quiet, row: -1 });
  });

  it('제목·시작 안내를 읽는 동안은 번호 없이 「읽어드리는 중」', () => {
    expect(consentReadState(0, 0)).toEqual({ guide: CONSENT_GUIDE.reading, row: -1 });
    expect(consentReadState(1, 1)).toEqual({ guide: CONSENT_GUIDE.reading, row: -1 });
  });

  it('항목 1~4를 읽을 때 그 항목만 강조하고 n/4', () => {
    [1, 2, 3, 4].forEach((n) => {
      const line = 1 + n;
      expect(consentReadState(line, line)).toEqual({ guide: `${CONSENT_GUIDE.reading} · ${n}/4`, row: n - 1 });
    });
    expect(consentReadState(3, 3).guide).toBe('AI가 동의 내용을 읽어드리는 중 · 2/4');
  });

  it('아래 안내를 읽기 시작하면 다 읽음 — 강조 끄고 「내용을 확인하고 골라주세요.」', () => {
    expect(consentReadState(6, 6)).toEqual({ guide: CONSENT_GUIDE.done, row: -1 });
    // 끝까지 읽어 소리가 멈춰도(line -1) 다 읽음 유지
    expect(consentReadState(-1, 6)).toEqual({ guide: CONSENT_GUIDE.done, row: -1 });
  });

  it('항목 중간에 멈추면 강조 없이 「내용을 확인해주세요.」 (n/4 가 멈춘 채 남지 않음)', () => {
    expect(consentReadState(-1, 3)).toEqual({ guide: CONSENT_GUIDE.quiet, row: -1 });
  });

  it('소리 문장은 제목·시작·항목 4개·아래 안내 순서 7줄', () => {
    expect(CONSENT_LINES).toHaveLength(7);
    expect(CONSENT_LINES[2].startsWith('쓰는 곳')).toBe(true);
    expect(CONSENT_LINES[5].startsWith('불이익 없음')).toBe(true);
    expect(CONSENT_LINES[6]).toContain('내 정보에서');
  });
});
