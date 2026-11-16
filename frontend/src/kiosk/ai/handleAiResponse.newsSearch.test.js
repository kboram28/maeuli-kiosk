// @vitest-environment jsdom
// 세 분류 통합 검색(11/16 FE-F09 (가)안 · AI 0696d1a) — searched_items 는 C-08, 상세 [뒤로]는 C-08
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../speech/speak', () => ({ stopSpeaking: () => {}, speak: () => {} }));
vi.mock('../session/endSession', () => ({ endSession: async () => {} }));

import { aiResponseNeedsLook, handleAiResponse } from './handleAiResponse';
import { getScreenFromUrl, goToScreen } from '../../screenFlow';
import { kioskBackTarget } from '../../kioskBack';
import { NOTICE_RETURN_KEY, WELFARE_RETURN_KEY } from '../../kioskSession';
import { readNoticeSearch } from '../notice/noticeSearch';

const ITEMS = [
  { type: 'LOCAL_GOV', id: 'n-1' },
  { type: 'VILLAGE_HEAD', id: 'n-2' },
  { type: 'WELFARE', id: 'p-1' },
];

describe('AI 통합 검색 결과', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    goToScreen('C-01');
  });

  it('searched_items 가 오면 저장하고 C-08 로 간다 (searched_ids 는 null)', async () => {
    const moved = await handleAiResponse({
      action: 'OPEN_NEWS_SEARCH_RESULT', screen: 'C-08', searched_items: ITEMS, searched_ids: null, searched_keywords: ['어르신'],
    }, { fromAi: true });
    expect(moved).toBe('C-08');
    expect(getScreenFromUrl()).toBe('C-08');
    expect(readNoticeSearch().items).toEqual(ITEMS);
    expect(readNoticeSearch().keywords).toEqual(['어르신']);
  });

  it('0건(빈 배열)도 C-08 로 가서 0건 화면을 보인다', async () => {
    const moved = await handleAiResponse({ action: 'OPEN_NEWS_SEARCH_RESULT', screen: 'C-08', searched_items: [] }, { fromAi: true });
    expect(moved).toBe('C-08');
    expect(readNoticeSearch().items).toEqual([]);
  });

  it('이미 C-08 이면 화면은 두고 다시 읽기 신호만 보낸다', async () => {
    goToScreen('C-08');
    const refresh = vi.fn();
    window.addEventListener('kiosk-notice-search-refresh', refresh);
    const moved = await handleAiResponse({ action: 'OPEN_NEWS_SEARCH_RESULT', screen: 'C-08', searched_items: ITEMS }, { fromAi: true });
    window.removeEventListener('kiosk-notice-search-refresh', refresh);
    expect(moved).toBe('C-08');
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('목록 밖 번호(ITEM_NOT_IN_LIST, 화면 없음)면 C-08 에 그대로 있고 다시 읽지 않는다', async () => {
    goToScreen('C-08');
    const refresh = vi.fn();
    window.addEventListener('kiosk-notice-search-refresh', refresh);
    const moved = await handleAiResponse({ action: 'ITEM_NOT_IN_LIST', response: '30번은 목록에 없어요.' }, { fromAi: true });
    window.removeEventListener('kiosk-notice-search-refresh', refresh);
    expect(moved).toBeNull();
    expect(getScreenFromUrl()).toBe('C-08');
    expect(refresh).not.toHaveBeenCalled();
  });

  it('C-08 에서 말로 연 복지 상세의 [뒤로]는 C-08 이다', async () => {
    goToScreen('C-08');
    await handleAiResponse({ action: 'SHOW_WELFARE_ANSWER', screen: 'W-02', focus_record_id: 'p-1' }, { fromAi: true });
    expect(getScreenFromUrl()).toBe('W-02');
    expect(window.sessionStorage.getItem(WELFARE_RETURN_KEY)).toBe('C-08');
    expect(kioskBackTarget('W-02')).toBe('C-08');
  });

  it('C-08 에서 연 복지 상세에서 다시 공지 번호를 말해도 공지 상세 [뒤로]는 C-08 이다', async () => {
    goToScreen('C-08');
    await handleAiResponse({ action: 'SHOW_WELFARE_ANSWER', screen: 'W-02', focus_record_id: 'p-1' }, { fromAi: true });
    await handleAiResponse({ action: 'SHOW_NOTICE_ANSWER', screen: 'C-01', notice_id: 'n-1', notice_version_no: 1 }, { fromAi: true });
    expect(getScreenFromUrl()).toBe('C-02');
    expect(window.sessionStorage.getItem(NOTICE_RETURN_KEY)).toBe('C-08');
    expect(kioskBackTarget('C-02')).toBe('C-08');
  });

  it('C-08 에서 연 공지 상세에서 다시 복지 번호를 말해도 복지 상세 [뒤로]는 C-08 이다', async () => {
    goToScreen('C-08');
    await handleAiResponse({ action: 'SHOW_NOTICE_ANSWER', screen: 'C-01', notice_id: 'n-1', notice_version_no: 1 }, { fromAi: true });
    expect(getScreenFromUrl()).toBe('C-02');
    await handleAiResponse({ action: 'SHOW_WELFARE_ANSWER', screen: 'W-02', focus_record_id: 'p-1' }, { fromAi: true });
    expect(kioskBackTarget('W-02')).toBe('C-08');
  });

  it('W-01 에서 연 복지 상세는 예전처럼 검색 결과로 돌아가지 않는다', async () => {
    goToScreen('W-01');
    await handleAiResponse({ action: 'SHOW_WELFARE_ANSWER', screen: 'W-02', focus_record_id: 'p-1' }, { fromAi: true });
    expect(kioskBackTarget('W-02')).toBeNull();
  });

  it('새 action 이름은 조종 창을 주황색으로 칠하지 않는다', () => {
    for (const action of ['OPEN_NEWS_SEARCH_RESULT', 'ITEM_NOT_IN_LIST', 'NOTICE_NOT_IN_LIST', 'WELFARE_NOT_IN_LIST']) {
      expect(aiResponseNeedsLook({ action, screen: action === 'OPEN_NEWS_SEARCH_RESULT' ? 'C-08' : null }), action).toBe(false);
    }
  });
});
