// @vitest-environment jsdom
// ISSUE-018 품앗이 모집 [뒤로]·입력 유지·새로 쓰기 (11/09)
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./api/kiosk', () => ({ clearMarketCart: vi.fn(() => Promise.resolve({})) }));
vi.mock('./guestAccess', () => ({ isMember: vi.fn(() => true) }));

import { clearMarketCart } from './api/kiosk';
import { isMember } from './guestAccess';
import {
  backLeavesHelpDraft, clearHelpDraft, discardUnsaved, hasHelpDraft, hasUnsavedWork,
  aiLeaveTarget, leaveOrAsk, readLeaveFrom, readLeaveTo, rememberLeaveFrom,
} from './draftGuard';
import { HELP_DRAFT_KEY, MARKET_CART_CLEARED_KEY, MARKET_CART_KEY } from './kioskSession';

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

  it('「나가기」는 초안을 지운다', async () => {
    putDraft({ task: '심기' });
    await expect(discardUnsaved('E-02')).resolves.toEqual({ ok: true });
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

  it('[나가기]를 고르면 초안을 지운다 → 다시 [모집하기]는 빈 칸', async () => {
    putDraft({ task: '풀 뽑기' });
    leaveOrAsk('E-02', 'A-09');
    await expect(discardUnsaved(readLeaveFrom())).resolves.toEqual({ ok: true });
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

  it('장바구니 [나가기]는 담은 수량을 비운다', async () => {
    putCart({ qtys: { egg: 2 } });
    leaveOrAsk('D-02', 'A-09');
    await expect(discardUnsaved(readLeaveFrom())).resolves.toEqual({ ok: true });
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

// FE-F12 (11/10): 말(AI)로 화면을 옮길 때도 버튼처럼 묻는다 — 같은 구역 안 이동과 F-02 위 이동은 예외
describe('⑤ 말(AI) 이동 나가기 확인 (aiLeaveTarget)', () => {
  beforeEach(() => window.sessionStorage.clear());
  const putCart = (cart) => window.sessionStorage.setItem(MARKET_CART_KEY, JSON.stringify(cart));

  it('모집을 쓰다가 「공지 보여줘」(C-01) → F-02, [나가기] 뒤 갈 곳은 AI 가 고른 C-01', () => {
    putDraft({ task: '풀 뽑기' });
    expect(aiLeaveTarget('E-02', 'C-01')).toBe('F-02');
    expect(readLeaveFrom()).toBe('E-02');
    expect(readLeaveTo()).toBe('C-01');
  });

  it('AI 가 모집 칸을 채우며 다음 단계로 넘기는 것은 묻지 않는다 (E-02 → E-03 · E-04 · E-05)', () => {
    putDraft({ task: '심기' });
    for (const to of ['E-02d', 'E-03', 'E-04', 'E-05']) expect(aiLeaveTarget('E-02', to)).toBe(to);
  });

  it('모집 중 다른 품앗이 지원 상세(E-07)로 가면 묻는다', () => {
    putDraft({ task: '심기' });
    expect(aiLeaveTarget('E-03', 'E-07')).toBe('F-02');
  });

  it('말로 물건을 담으며 고르기·장바구니·신청내역을 오가는 것은 묻지 않는다', () => {
    putCart({ qtys: { egg: 1 } });
    for (const to of ['D-00', 'D-01', 'D-02', 'D-04', 'D-06']) expect(aiLeaveTarget('D-01', to)).toBe(to);
  });

  it('장바구니에 담은 채 「복지 소식 보여줘」(W-01) → F-02', () => {
    putCart({ qtys: { egg: 1 } });
    expect(aiLeaveTarget('D-02', 'W-01')).toBe('F-02');
    expect(readLeaveTo()).toBe('W-01');
  });

  it('쓰던 내용이 없으면 그대로 간다', () => {
    expect(aiLeaveTarget('E-02', 'C-01')).toBe('C-01');
    expect(aiLeaveTarget('A-05', 'C-01')).toBe('C-01');
  });

  it('F-02 위에서 AI 가 또 밖으로 옮기면 F-02 를 두고 갈 곳만 바꾼다', () => {
    putDraft({ task: '심기' });
    aiLeaveTarget('E-02', 'C-01');
    expect(aiLeaveTarget('F-02', 'W-01')).toBe('F-02');
    expect(readLeaveFrom()).toBe('E-02');
    expect(readLeaveTo()).toBe('W-01');
  });

  it('F-02 위에서 AI 가 모집 칸을 이어 채우면(같은 구역) 그 단계로 간다 — 이어서 쓰기', () => {
    putDraft({ task: '심기' });
    aiLeaveTarget('E-02', 'C-01');
    expect(aiLeaveTarget('F-02', 'E-03')).toBe('E-03');
  });
});

// 11/14 A안: [나가기]는 화면 장바구니를 바로 비우고, 회원이면 서버 장바구니도 비운다.
describe('⑥ 나가기 때 서버 장바구니', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    clearMarketCart.mockClear();
    isMember.mockReset();
    isMember.mockReturnValue(true);
  });
  const putCart = (cart) => window.sessionStorage.setItem(MARKET_CART_KEY, JSON.stringify(cart));

  it('G1 회원 DELETE 200 이면 화면 장바구니를 비우고 표시를 켠다', async () => {
    putCart({ visitId: 'VS-401', qtys: { milk: 1 } });
    await expect(discardUnsaved('D-02')).resolves.toEqual({ ok: true });
    expect(clearMarketCart).toHaveBeenCalledTimes(1);
    expect(clearMarketCart).toHaveBeenCalledWith('VS-401');
    expect(hasUnsavedWork('D-02')).toBe(false);
    expect(window.sessionStorage.getItem(MARKET_CART_CLEARED_KEY)).toBe('1');
  });

  it('G2 회원 DELETE 500 이면 화면 장바구니는 그대로 두고 표시만 켠다', async () => {
    clearMarketCart.mockRejectedValueOnce(Object.assign(new Error('fail'), { status: 500, code: 'INTERNAL_ERROR' }));
    putCart({ visitId: 'VS-401', qtys: { milk: 2 } });
    await expect(discardUnsaved('D-02')).resolves.toEqual({ ok: false, status: 500, code: 'INTERNAL_ERROR' });
    expect(hasUnsavedWork('D-02')).toBe(true);
    expect(window.sessionStorage.getItem(MARKET_CART_CLEARED_KEY)).toBe('1');
  });

  it('G3 회원 DELETE 가 3초 안에 끝나지 않으면 화면 장바구니를 그대로 둔다', async () => {
    vi.useFakeTimers();
    try {
      clearMarketCart.mockImplementationOnce(() => new Promise(() => {}));
      putCart({ visitId: 'VS-401', qtys: { milk: 1 } });
      let settled = false;
      const pending = discardUnsaved('D-02').then((result) => {
        settled = true;
        return result;
      });
      await vi.advanceTimersByTimeAsync(2999);
      expect(settled).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      await expect(pending).resolves.toEqual({ ok: false, timedOut: true });
      expect(hasUnsavedWork('D-02')).toBe(true);
      expect(window.sessionStorage.getItem(MARKET_CART_CLEARED_KEY)).toBe('1');
    } finally {
      vi.useRealTimers();
    }
  });

  it('G4 비회원이면 서버는 부르지 않고 화면 장바구니만 비운다', async () => {
    isMember.mockReturnValue(false);
    putCart({ visitId: 'VS-401', qtys: { milk: 1 } });
    await expect(discardUnsaved('D-02')).resolves.toEqual({ ok: true });
    expect(clearMarketCart).not.toHaveBeenCalled();
    expect(hasUnsavedWork('D-02')).toBe(false);
  });

  it('방문 번호가 없으면 서버는 부르지 않는다', async () => {
    putCart({ qtys: { milk: 1 } });
    await expect(discardUnsaved('D-01')).resolves.toEqual({ ok: true });
    expect(clearMarketCart).not.toHaveBeenCalled();
    expect(hasUnsavedWork('D-01')).toBe(false);
  });

  it('G5 품앗이는 서버 장바구니를 부르지 않고 초안만 지운다', async () => {
    putDraft({ task: '심기' });
    await expect(discardUnsaved('E-02')).resolves.toEqual({ ok: true });
    expect(clearMarketCart).not.toHaveBeenCalled();
    expect(hasHelpDraft()).toBe(false);
  });

  it('공동구매 [나가기]는 다음 AI 요청에 장바구니를 버렸다고 남긴다', async () => {
    // 왜(11/19): 비회원·서버 실패와 상관없이 표시를 켠다.
    putCart({ qtys: { egg: 1 } });
    await discardUnsaved('D-02');
    expect(window.sessionStorage.getItem(MARKET_CART_CLEARED_KEY)).toBe('1');
  });

  it('품앗이 [나가기]는 장바구니를 버렸다는 표시를 남기지 않는다', async () => {
    putDraft({ task: '심기' });
    await discardUnsaved('E-02');
    expect(window.sessionStorage.getItem(MARKET_CART_CLEARED_KEY)).toBeNull();
  });
});
