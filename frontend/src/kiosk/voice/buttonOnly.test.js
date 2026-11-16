// A-09 내 정보 · E-10 내 품앗이 「버튼만 사용」 — 마이크를 끄는 목록에 들어갔는지 (11/15 PM 확정 C안 · 규칙 26번)
import { describe, expect, it } from 'vitest';
import { BUTTON_ONLY_HINT, BUTTON_ONLY_LINE, BUTTON_ONLY_SCREENS, KEYWORD_LOCKED_SCREENS } from '../ai/keywordConfig';
import { TOUCH_ONLY_SCREENS } from './voiceConfig';

describe('버튼만 쓰는 화면', () => {
  it('A-09·E-10 둘뿐이다', () => {
    expect(BUTTON_ONLY_SCREENS).toEqual(['A-09', 'E-10']);
  });

  it('터치 전용 목록에 들어가 마이크가 꺼진다 (얼굴 로그인 화면과 같은 장치)', () => {
    BUTTON_ONLY_SCREENS.forEach((code) => expect(TOUCH_ONLY_SCREENS).toContain(code));
    // 왜: 원래 터치 전용 화면은 그대로 남는다
    ['A-02', 'A-03', 'A-06', 'A-07', 'A-08', 'A-13'].forEach((code) => expect(TOUCH_ONLY_SCREENS).toContain(code));
  });

  it('키워드 말풍선은 계속 잠겨(접힌 채) 있다', () => {
    BUTTON_ONLY_SCREENS.forEach((code) => expect(KEYWORD_LOCKED_SCREENS).toContain(code));
  });

  it('PM 확정 문구 그대로다', () => {
    expect(BUTTON_ONLY_LINE).toBe('이 화면에서는 버튼을 눌러 이용해 주세요.');
  });

  it('동그라미 옆 한 줄은 짧은 문구다 (11/16 다안 — [뒤로] 버튼과 겹치지 않게)', () => {
    expect(BUTTON_ONLY_HINT).toBe('버튼을 눌러 이용해 주세요.');
  });
});
