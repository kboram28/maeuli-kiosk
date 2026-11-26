// 말로 화면 이동(voiceNav) 시험 — 「뒤로 가」「처음으로」를 알아듣고, 다른 말은 AI 로 넘기는지 본다.
import { afterEach, describe, expect, it, vi } from 'vitest';

// 화면 코드는 인자로 넘기므로 주소 읽기는 막아 둔다(node 환경이라 window 가 없다)
vi.mock('../../screenFlow', () => ({ getScreenFromUrl: () => 'A-05' }));

import { matchVoiceNav, runVoiceNav, setVoiceNavHandler, tryVoiceNav } from './voiceNav';

describe('이동 명령 알아듣기', () => {
  it('뒤로 가는 여러 말투를 알아듣는다', () => {
    for (const said of ['뒤로', '뒤로 가', '뒤로 가 줘', '뒤로가기', '뒤로 가 주세요', '뒤로 돌아가', '이전 화면', '이전 화면으로 가', '전 화면으로', '앞 화면으로 가줘', '돌아가', '돌아가 줘요', '뒤로 가.', '뒤로 가요!']) {
      expect(matchVoiceNav(said, 'E-02'), said).toBe('back');
    }
  });

  it('처음으로 가는 여러 말투를 알아듣는다', () => {
    for (const said of ['처음으로', '처음으로 가', '처음으로 돌아가', '처음 화면', '첫 화면으로 가 줘', '홈으로', '홈 화면으로', '메인으로 가']) {
      expect(matchVoiceNav(said, 'D-01'), said).toBe('home');
    }
  });

  // 왜(11/26 얼굴 로그인 A-04): 「홈 화면 보여줘」가 AI 로 가서 A-04 에서 멈췄다
  it('「보여줘·열어줘」로 끝나는 처음 화면 말도 처음으로 간다', () => {
    for (const said of ['홈 화면 보여줘', '홈 화면 보여 주세요', '처음 화면 보여줘', '메인 화면 열어 줘', '첫 화면 보여줘요']) {
      expect(matchVoiceNav(said, 'A-04'), said).toBe('home');
    }
    // 화면 이름이 아닌 말은 그대로 AI 로 간다
    for (const said of ['공지 보여줘', '장바구니 보여줘', '품앗이 열어 줘']) {
      expect(matchVoiceNav(said, 'A-04'), said).toBe(null);
    }
  });

  it('다른 일이 섞인 말은 AI 로 넘긴다', () => {
    for (const said of ['뒤로 세 번', '처음으로 돌아가서 우유 주문해 줘', '이전 공지', '앞으로 2칸', '우유 두 개', '그만하자', '', '   ']) {
      expect(matchVoiceNav(said, 'E-02'), said).toBe(null);
    }
  });

  it('공지 상세(C-02)에서 맨 「뒤로」는 이전 공지라 AI 로 넘기고, 「뒤로 가」는 화면 이동이다', () => {
    expect(matchVoiceNav('뒤로', 'C-02')).toBe(null);
    expect(matchVoiceNav('뒤로 가', 'C-02')).toBe('back');
    expect(matchVoiceNav('처음으로', 'C-02')).toBe('home');
  });
});

describe('이동 실행', () => {
  let off = null;
  afterEach(() => {
    off?.();
    off = null;
  });

  it('하단 바가 없으면(등록 전) 처리하지 않아 AI 로 간다', () => {
    expect(runVoiceNav('back')).toBe(false);
    expect(tryVoiceNav('뒤로 가', 'E-02')).toBe(null);
  });

  it('등록된 함수가 이동하면 처리한 것으로 본다', () => {
    const fn = vi.fn(() => true);
    off = setVoiceNavHandler(fn);
    expect(tryVoiceNav('뒤로 가 줘', 'E-02')).toBe('back');
    expect(tryVoiceNav('처음으로', 'E-02')).toBe('home');
    expect(fn.mock.calls).toEqual([['back'], ['home']]);
  });

  it('갈 곳이 없다고 하면(false) AI 로 넘긴다', () => {
    off = setVoiceNavHandler(() => false);
    expect(tryVoiceNav('뒤로', 'A-05')).toBe(null);
  });

  it('이동 중 오류가 나도 멈추지 않고 AI 로 넘긴다', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    off = setVoiceNavHandler(() => { throw new Error('boom'); });
    expect(runVoiceNav('back')).toBe(false);
    warn.mockRestore();
  });

  it('해제하면 다시 처리하지 않는다', () => {
    off = setVoiceNavHandler(() => true);
    off();
    off = null;
    expect(runVoiceNav('home')).toBe(false);
  });
});
