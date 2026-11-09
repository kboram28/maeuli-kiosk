// @vitest-environment jsdom
// ISSUE-018 품앗이 모집 [뒤로]·입력 유지·새로 쓰기 (11/09)
import { beforeEach, describe, expect, it } from 'vitest';
import {
  backLeavesHelpDraft, clearHelpDraft, discardUnsaved, hasHelpDraft, hasUnsavedWork,
  readLeaveFrom, readLeaveTo, rememberLeaveFrom,
} from './draftGuard';
import { HELP_DRAFT_KEY } from './kioskSession';

const putDraft = (draft) => window.sessionStorage.setItem(HELP_DRAFT_KEY, JSON.stringify(draft));

describe('품앗이 초안 있음/없음', () => {
  beforeEach(() => window.sessionStorage.clear());

  it('화면만 열고 아무것도 안 고쳤으면 초안이 없다', () => {
    expect(hasHelpDraft()).toBe(false);
    expect(hasUnsavedWork('E-02')).toBe(false);
  });

  it('한 칸이라도 고쳤으면 초안이 있다 — E-02·E-03·E-03a·E-04 모두', () => {
    putDraft({ task: '심기', workDate: '2026-11-11' });
    for (const screen of ['E-02', 'E-03', 'E-03a', 'E-04']) expect(hasUnsavedWork(screen)).toBe(true);
  });

  it('음성으로 채운 칸 표시(aiFilled)만 있으면 쓰던 내용으로 보지 않는다', () => {
    putDraft({ aiFilled: ['task'] });
    expect(hasHelpDraft()).toBe(false);
  });

  it('깨진 초안 값은 없는 것으로 본다', () => {
    window.sessionStorage.setItem(HELP_DRAFT_KEY, '{깨짐');
    expect(hasHelpDraft()).toBe(false);
  });
});

describe('① [뒤로]는 입력을 지우지 않는다', () => {
  beforeEach(() => window.sessionStorage.clear());

  it('입력 단계 안의 [뒤로]는 묻지 않는다 (E-04 → E-02)', () => {
    putDraft({ task: '심기' });
    expect(backLeavesHelpDraft('E-04', 'E-02')).toBe(false);
    expect(backLeavesHelpDraft('E-03a', 'E-03')).toBe(false);
  });
});

describe('② 쓰다가 밖으로 나가면 「계속 작성·나가기」', () => {
  beforeEach(() => window.sessionStorage.clear());

  it('E-02 [뒤로]로 품앗이 첫 화면에 나가면 묻는다', () => {
    putDraft({ task: '심기' });
    expect(backLeavesHelpDraft('E-02', 'E-01')).toBe(true);
  });

  it('쓴 게 없으면 묻지 않고 나간다', () => {
    expect(backLeavesHelpDraft('E-02', 'E-01')).toBe(false);
  });

  it('공동구매 화면은 지금 동작 그대로 (뒤로 확인 없음)', () => {
    expect(backLeavesHelpDraft('D-02', 'D-00')).toBe(false);
  });

  it('나가기 뒤 갈 곳: [뒤로]면 E-01, [홈]이면 A-05', () => {
    rememberLeaveFrom('E-02', 'E-01');
    expect(readLeaveFrom()).toBe('E-02');
    expect(readLeaveTo()).toBe('E-01');
    rememberLeaveFrom('E-04');
    expect(readLeaveTo()).toBe('A-05');
  });

  it('「나가기」는 초안을 지운다', () => {
    putDraft({ task: '심기' });
    discardUnsaved('E-02');
    expect(hasHelpDraft()).toBe(false);
  });
});

describe('③ 새로 쓰면 비어 있다', () => {
  beforeEach(() => window.sessionStorage.clear());

  it('[모집하기]가 부르는 clearHelpDraft 는 지난 입력을 지운다', () => {
    putDraft({ task: '심기', workDate: '2026-11-11' });
    clearHelpDraft();
    expect(window.sessionStorage.getItem(HELP_DRAFT_KEY)).toBeNull();
  });
});
