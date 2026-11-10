// @vitest-environment jsdom
// 말(AI)로 화면을 옮길 때 쓰던 내용이 있으면 버튼처럼 F-02(나갈까요?)부터 — FE-F12 (11/10)
// [나가기]를 고르면 AI 가 고른 화면으로 가므로 최종 화면은 AI 와 같다.
import { beforeEach, describe, expect, it, vi } from 'vitest';

// 소리·세션 종료는 이 시험과 상관없으니 가짜로 바꾼다(서버·스피커를 부르지 않게)
vi.mock('../speech/speak', () => ({ stopSpeaking: () => {}, speak: () => {} }));
vi.mock('../session/endSession', () => ({ endSession: async () => {} }));

import { handleAiResponse } from './handleAiResponse';
import { getScreenFromUrl, goToScreen } from '../../screenFlow';
import { discardUnsaved, hasHelpDraft, readLeaveFrom, readLeaveTo } from '../../draftGuard';
import { HELP_DRAFT_KEY } from '../../kioskSession';

const putDraft = (draft) => window.sessionStorage.setItem(HELP_DRAFT_KEY, JSON.stringify(draft));

describe('AI 이동 직전 나가기 확인', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    goToScreen('E-02');
  });

  it('모집 중 AI 가 공지 목록(C-01)으로 옮기라 하면 F-02 가 뜨고, 갈 곳은 C-01', async () => {
    putDraft({ task: '풀 뽑기' });
    await handleAiResponse({ action: 'OPEN_NOTICE_LIST', screen: 'C-01' }, { fromAi: true });
    expect(getScreenFromUrl()).toBe('F-02');
    expect(readLeaveFrom()).toBe('E-02');
    expect(readLeaveTo()).toBe('C-01');
  });

  it('F-02 [나가기]와 같은 처리 뒤에는 AI 가 고른 C-01 이고 초안은 지워진다', async () => {
    putDraft({ task: '풀 뽑기' });
    await handleAiResponse({ action: 'OPEN_NOTICE_LIST', screen: 'C-01' }, { fromAi: true });
    discardUnsaved(readLeaveFrom()); // LeaveDraftScreen [나가기]가 하는 일
    goToScreen(readLeaveTo());
    expect(getScreenFromUrl()).toBe('C-01');
    expect(hasHelpDraft()).toBe(false);
  });

  it('쓰던 내용이 없으면 AI 가 고른 화면으로 바로 간다', async () => {
    await handleAiResponse({ action: 'OPEN_NOTICE_LIST', screen: 'C-01' }, { fromAi: true });
    expect(getScreenFromUrl()).toBe('C-01');
  });
});
