// @vitest-environment jsdom
// AI searched_help_ids → E-06 에 후보만 (11/20). 공지 검색(C-08)으로 가지 않는다.
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../speech/speak', () => ({ stopSpeaking: () => {}, speak: () => {} }));
vi.mock('../session/endSession', () => ({ endSession: async () => {} }));

import { handleAiResponse } from './handleAiResponse';
import { readHelpSearch, HELP_SEARCH_REFRESH } from '../help/helpSearch';
import { readNoticeSearch } from '../notice/noticeSearch';
import { getScreenFromUrl, goToScreen } from '../../screenFlow';

const SELECTION = {
  action: 'pumasi_apply_selection',
  screen: 'E-06',
  help_request_id: null,
  response: "'풀 뽑기' 조건으로 지원할 수 있는 품앗이입니다.\n1. 풀 뽑기 / 2026-11-23 / 오전 9시 ~ 오전 11시 / 윗마을 밭 / 남은 인원 2명\n2. 풀 뽑기 / 2026-11-26 / 오후 2시 ~ 오후 4시 / 아랫마을 밭 / 남은 인원 3명",
  searched_help_ids: ['HR011', 'HR014'],
};

describe('품앗이 지원 후보 목록', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    goToScreen('A-05');
  });

  it('후보 ID를 순서대로 저장하고 E-06 으로 간다(공지 검색은 건드리지 않는다)', async () => {
    await handleAiResponse(SELECTION, { fromAi: true });
    expect(getScreenFromUrl()).toBe('E-06');
    expect(readHelpSearch().ids).toEqual(['HR011', 'HR014']);
    expect(readNoticeSearch()).toBeNull();
  });

  it('이미 E-06 이면 화면을 다시 열지 않고 다시 읽기 신호만 보낸다', async () => {
    goToScreen('E-06');
    const heard = vi.fn();
    window.addEventListener(HELP_SEARCH_REFRESH, heard);
    await handleAiResponse(SELECTION, { fromAi: true });
    window.removeEventListener(HELP_SEARCH_REFRESH, heard);
    expect(heard).toHaveBeenCalledTimes(1);
    expect(getScreenFromUrl()).toBe('E-06');
  });

  it('다음 응답에 값이 없으면 후보를 그대로 둔다', async () => {
    await handleAiResponse(SELECTION, { fromAi: true });
    await handleAiResponse({ action: 'pumasi_apply_selection', screen: 'E-06', response: '몇 번째 품앗이인가요?' }, { fromAi: true });
    expect(readHelpSearch().ids).toEqual(['HR011', 'HR014']);
  });

  it('빈 배열은 0건으로 저장한다', async () => {
    await handleAiResponse({ ...SELECTION, searched_help_ids: [] }, { fromAi: true });
    expect(getScreenFromUrl()).toBe('E-06');
    expect(readHelpSearch().ids).toEqual([]);
  });
});
