// @vitest-environment jsdom
// 복지 searched_ids 는 W-03 으로 간다. 공지 검색(C-08)은 그대로다 (11/16)
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../speech/speak', () => ({ stopSpeaking: () => {}, speak: () => {} }));
vi.mock('../session/endSession', () => ({ endSession: async () => {} }));

import { handleAiResponse, aiResponseNeedsLook } from './handleAiResponse';
import { getScreenFromUrl, goToScreen } from '../../screenFlow';
import { kioskBackTarget } from '../../kioskBack';
import { NOTICE_SEARCH_KEY, WELFARE_RETURN_KEY } from '../../kioskSession';
import { readNoticeSearch } from '../notice/noticeSearch';
import { readWelfareSearch, saveWelfareSearch } from '../welfare/welfareSearch';

describe('AI 복지 검색 결과', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    goToScreen('A-05');
  });

  it('OPEN_WELFARE_NOTICE_LIST 와 searched_ids 면 W-03 으로 가고 공지 검색은 덮지 않는다', async () => {
    window.sessionStorage.setItem(NOTICE_SEARCH_KEY, JSON.stringify({ ids: ['n-1'], keywords: ['공지'], savedAt: 1 }));
    const moved = await handleAiResponse({
      action: 'OPEN_WELFARE_NOTICE_LIST',
      screen: 'W-01',
      searched_ids: ['p-2', 'p-1'],
      searched_keywords: ['노인'],
    }, { fromAi: true });
    expect(moved).toBe('W-03');
    expect(getScreenFromUrl()).toBe('W-03');
    expect(readWelfareSearch().ids).toEqual(['p-2', 'p-1']);
    expect(readWelfareSearch().keywords).toEqual(['노인']);
    expect(readNoticeSearch().ids).toEqual(['n-1']);
  });

  it('searched_ids 가 빈 배열이면 W-03 으로 가고 빈 배열을 저장한다', async () => {
    const moved = await handleAiResponse({
      action: 'OPEN_WELFARE_NOTICE_LIST',
      screen: 'W-01',
      searched_ids: [],
      searched_keywords: ['없는말'],
    }, { fromAi: true });
    expect(moved).toBe('W-03');
    expect(getScreenFromUrl()).toBe('W-03');
    expect(readWelfareSearch().ids).toEqual([]);
    expect(readWelfareSearch().keywords).toEqual(['없는말']);
  });

  it('이미 W-03 이면 화면은 두고 다시 읽기 이벤트를 보낸다', async () => {
    goToScreen('W-03');
    let refreshes = 0;
    const onRefresh = () => { refreshes += 1; };
    window.addEventListener('kiosk-welfare-search-refresh', onRefresh);
    const moved = await handleAiResponse({
      action: 'OPEN_WELFARE_NOTICE_LIST',
      screen: 'W-01',
      searched_ids: ['p-9'],
      searched_keywords: ['경로'],
    }, { fromAi: true });
    window.removeEventListener('kiosk-welfare-search-refresh', onRefresh);
    expect(moved).toBe('W-03');
    expect(getScreenFromUrl()).toBe('W-03');
    expect(refreshes).toBe(1);
    expect(readWelfareSearch().ids).toEqual(['p-9']);
  });

  it('searched_ids 가 null 이면 W-01 로 가고 지난 복지 검색은 그대로 둔다', async () => {
    saveWelfareSearch({ ids: ['p-2', 'p-1'], keywords: ['노인'] });
    const moved = await handleAiResponse({
      action: 'OPEN_WELFARE_NOTICE_LIST',
      screen: 'W-01',
      searched_ids: null,
    }, { fromAi: true });
    expect(moved).toBe('W-01');
    expect(getScreenFromUrl()).toBe('W-01');
    expect(readWelfareSearch().ids).toEqual(['p-2', 'p-1']);
    expect(readWelfareSearch().keywords).toEqual(['노인']);
  });

  it('공지 OPEN_NOTICE_LIST 와 searched_ids 는 C-08 로 간다', async () => {
    const moved = await handleAiResponse({
      action: 'OPEN_NOTICE_LIST',
      screen: 'C-01',
      searched_ids: ['n-2', 'n-1'],
      searched_keywords: ['마을회관'],
    }, { fromAi: true });
    expect(moved).toBe('C-08');
    expect(getScreenFromUrl()).toBe('C-08');
    expect(readNoticeSearch().ids).toEqual(['n-2', 'n-1']);
    expect(readWelfareSearch()).toBeNull();
  });

  it('W-03 에서 복지 상세를 열면 [뒤로]는 W-03 이다', async () => {
    goToScreen('W-03');
    const moved = await handleAiResponse({
      action: 'SHOW_WELFARE_ANSWER',
      screen: 'W-02',
      focus_record_id: 'p-1',
    }, { fromAi: true });
    expect(moved).toBe('W-02');
    expect(getScreenFromUrl()).toBe('W-02');
    expect(window.sessionStorage.getItem(WELFARE_RETURN_KEY)).toBe('W-03');
    expect(kioskBackTarget('W-02')).toBe('W-03');
  });

  it('W-01 에서 복지 상세를 열면 검색 결과로 돌아가지 않는다', async () => {
    goToScreen('W-01');
    await handleAiResponse({
      action: 'SHOW_WELFARE_ANSWER',
      screen: 'W-02',
      focus_record_id: 'p-1',
    }, { fromAi: true });
    expect(getScreenFromUrl()).toBe('W-02');
    expect(window.sessionStorage.getItem(WELFARE_RETURN_KEY)).toBeNull();
    expect(kioskBackTarget('W-02')).toBeNull();
  });

  it('W-03 은 조종 창을 주황색으로 칠하지 않는다', () => {
    expect(aiResponseNeedsLook({ action: 'OPEN_WELFARE_NOTICE_LIST', screen: 'W-03' })).toBe(false);
  });

  // 11/16 FE-F09 A안 — 목록 밖 번호는 검색 결과·쪽을 그대로 두고 번호만 다시 묻는다
  it('W-03 에서 「목록에 없는 번호」 답(화면 없음)이 오면 W-03 에 그대로 있고 검색 결과도 다시 읽지 않는다', async () => {
    goToScreen('W-03');
    saveWelfareSearch({ ids: ['p-1', 'p-2', 'p-3', 'p-4', 'p-5', 'p-6'], keywords: ['돌봄'] });
    const refresh = vi.fn(); // 다시 읽으면 쪽이 1쪽으로 돌아갈 수 있어 신호가 없어야 한다
    window.addEventListener('kiosk-welfare-search-refresh', refresh);
    const moved = await handleAiResponse({
      action: 'WELFARE_NOT_IN_LIST',
      response: '말씀하신 번호의 복지 사업이 목록에 없어요. 번호를 다시 말씀해 주세요.',
    }, { fromAi: true });
    window.removeEventListener('kiosk-welfare-search-refresh', refresh);
    expect(moved).toBeNull();
    expect(getScreenFromUrl()).toBe('W-03');
    expect(refresh).not.toHaveBeenCalled();
    expect(readWelfareSearch().ids).toEqual(['p-1', 'p-2', 'p-3', 'p-4', 'p-5', 'p-6']);
  });

  it('「목록에 없는 번호」 답은 조종 창을 주황색으로 칠하지 않는다', () => {
    expect(aiResponseNeedsLook({ action: 'WELFARE_NOT_IN_LIST' })).toBe(false);
  });
});
