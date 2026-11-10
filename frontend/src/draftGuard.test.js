// @vitest-environment jsdom
// ISSUE-018 품앗이 모집 [뒤로]·입력 유지·새로 쓰기 (11/09)
import { beforeEach, describe, expect, it } from 'vitest';
import {
  backLeavesHelpDraft, clearHelpDraft, discardUnsaved, hasHelpDraft, hasUnsavedWork,
  leaveOrAsk, readLeaveFrom, readLeaveTo, rememberLeaveFrom,
} from './draftGuard';
import { HELP_DRAFT_KEY, MARKET_CART_KEY } from './kioskSession';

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

// FE-F12 · UX-T-003 (11/10): 메뉴 [내 정보]도 [처음으로 가기]처럼 쓰던 내용이 있으면 F-02부터 묻는다
describe('④ [내 정보]·[처음으로 가기] 나가기 확인 (leaveOrAsk)', () => {
  beforeEach(() => window.sessionStorage.clear());
  const putCart = (cart) => window.sessionStorage.setItem(MARKET_CART_KEY, JSON.stringify(cart));

  it('품앗이 모집 중 「풀 뽑기」를 골랐으면 [내 정보] → F-02, [나가기] 뒤 갈 곳은 A-09', () => {
    putDraft({ task: '풀 뽑기' });
    expect(leaveOrAsk('E-02', 'A-09')).toBe('F-02');
    expect(readLeaveFrom()).toBe('E-02'); // [계속 작성]은 이 단계로 돌아온다
    expect(readLeaveTo()).toBe('A-09');
  });

  it('6단계 중 어느 단계에서 눌러도 그 단계를 기억한다 (E-03a)', () => {
    putDraft({ task: '거두기', workDate: '2026-11-19' });
    expect(leaveOrAsk('E-03a', 'A-09')).toBe('F-02');
    expect(readLeaveFrom()).toBe('E-03a');
  });

  it('[나가기]를 고르면 초안을 지운다 → 다시 [모집하기]는 빈 칸', () => {
    putDraft({ task: '풀 뽑기' });
    leaveOrAsk('E-02', 'A-09');
    discardUnsaved(readLeaveFrom());
    expect(hasHelpDraft()).toBe(false);
  });

  it('화면만 열고 아무것도 안 고쳤으면 묻지 않고 바로 A-09', () => {
    expect(leaveOrAsk('E-02', 'A-09')).toBe('A-09');
  });

  it('공동구매 장바구니에 담은 게 있으면 D-01~D-04 모두 F-02', () => {
    putCart({ qtys: { egg: 1 } });
    for (const screen of ['D-01', 'D-02', 'D-04']) {
      expect(leaveOrAsk(screen, 'A-09')).toBe('F-02');
      expect(readLeaveTo()).toBe('A-09');
    }
  });

  it('장바구니 [나가기]는 담은 수량을 비운다', () => {
    putCart({ qtys: { egg: 2 } });
    leaveOrAsk('D-02', 'A-09');
    discardUnsaved(readLeaveFrom());
    expect(hasUnsavedWork('D-02')).toBe(false);
  });

  it('장바구니가 비었거나 0개뿐이면 묻지 않는다', () => {
    putCart({ qtys: { egg: 0 } });
    expect(leaveOrAsk('D-01', 'A-09')).toBe('A-09');
  });

  it('신청내역(D-06)·공지 같은 보기 화면은 묻지 않는다', () => {
    putCart({ qtys: { egg: 1 } });
    putDraft({ task: '심기' });
    expect(leaveOrAsk('D-06', 'A-09')).toBe('A-09');
    expect(leaveOrAsk('C-01', 'A-09')).toBe('A-09');
  });

  it('[처음으로 가기]는 그대로 A-05 로 기억한다', () => {
    putDraft({ task: '심기' });
    expect(leaveOrAsk('E-02', 'A-05')).toBe('F-02');
    expect(readLeaveTo()).toBe('A-05');
  });
});
