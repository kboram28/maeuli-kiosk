// F-02(작성하던 내용을 그만둘까요?) 말 대답 시험 — FE-F12 (11/10)
// 「네·나갈래」= 나가기, 「아니·계속 쓸래」= 계속 작성. 다른 화면이거나 다른 말이면 AI 로 넘긴다(null).
import { afterEach, describe, expect, it, vi } from 'vitest';

// 화면 코드는 인자로 넘기므로 주소 읽기는 막아 둔다(node 환경이라 window 가 없다)
vi.mock('../../screenFlow', () => ({ getScreenFromUrl: () => 'F-02' }));

import { matchLeaveAnswer, setLeaveAnswerHandler, tryLeaveAnswer } from './voiceNav';

describe('F-02 대답 알아듣기', () => {
  it('나가기로 알아듣는 말', () => {
    for (const said of ['네', '예', '응', '네.', '그래요', '나가기', '나갈래', '나갈게요', '나가 주세요', '그만둘래요', '그만할게', '지워 줘', '네 나갈래', '응 그만둘래']) {
      expect(matchLeaveAnswer(said, 'F-02'), said).toBe('leave');
    }
  });

  it('계속 작성으로 알아듣는 말', () => {
    for (const said of ['아니', '아니요', '아뇨', '싫어요', '계속', '계속 작성', '계속 쓸래', '계속 할게요', '마저 쓸래', '아니 계속 쓸래']) {
      expect(matchLeaveAnswer(said, 'F-02'), said).toBe('stay');
    }
  });

  it('F-02 가 아니면 같은 말이라도 알아듣지 않는다 (공지·모집 화면의 「네」는 AI 몫)', () => {
    expect(matchLeaveAnswer('네', 'E-02')).toBe(null);
    expect(matchLeaveAnswer('나갈래', 'C-01')).toBe(null);
  });

  it('긴 말·다른 말·숨소리(「어」)는 AI 로 넘긴다', () => {
    for (const said of ['어', '공지 보여줘', '네 그런데 우유도 하나 담아 줘', '']) {
      expect(matchLeaveAnswer(said, 'F-02'), said).toBe(null);
    }
  });
});

describe('F-02 대답 실행', () => {
  afterEach(() => setLeaveAnswerHandler(null));

  it('등록된 버튼 함수를 부른다', () => {
    const stay = vi.fn();
    const leave = vi.fn();
    setLeaveAnswerHandler({ stay, leave });
    expect(tryLeaveAnswer('나갈래', 'F-02')).toBe('leave');
    expect(tryLeaveAnswer('계속 쓸래', 'F-02')).toBe('stay');
    expect(leave).toHaveBeenCalledTimes(1);
    expect(stay).toHaveBeenCalledTimes(1);
  });

  it('F-02 창이 없으면(등록 해제) AI 로 넘긴다', () => {
    const off = setLeaveAnswerHandler({ stay: vi.fn(), leave: vi.fn() });
    off();
    expect(tryLeaveAnswer('나갈래', 'F-02')).toBe(null);
  });
});
