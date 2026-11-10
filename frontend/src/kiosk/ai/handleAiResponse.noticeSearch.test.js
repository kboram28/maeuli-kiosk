// @vitest-environment jsdom
// searched_ids 가 오면 화면을 고르기 전에 저장하고 C-08 로 간다 (11/10)
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../speech/speak', () => ({ stopSpeaking: () => {}, speak: () => {} }));
vi.mock('../session/endSession', () => ({ endSession: async () => {} }));

import { handleAiResponse } from './handleAiResponse';
import { getScreenFromUrl, goToScreen } from '../../screenFlow';
import { readNoticeSearch } from '../notice/noticeSearch';
import { kioskBackTarget } from '../../kioskBack';
import { NOTICE_RETURN_KEY } from '../../kioskSession';

describe('AI 공지 검색 결과', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    goToScreen('A-05');
  });

  it('searched_ids 2건과 screen C-01 이면 C-08 로 가고 저장된다', async () => {
    const moved = await handleAiResponse({
      action: 'OPEN_NOTICE_LIST',
      screen: 'C-01',
      searched_ids: ['n-2', 'n-1'],
      searched_keywords: ['마을회관'],
    }, { fromAi: true });
    expect(moved).toBe('C-08');
    expect(getScreenFromUrl()).toBe('C-08');
    expect(readNoticeSearch().ids).toEqual(['n-2', 'n-1']);
    expect(readNoticeSearch().keywords).toEqual(['마을회관']);
  });

  it('searched_ids 가 빈 배열이면 C-08 로 가고 빈 배열을 저장한다', async () => {
    const moved = await handleAiResponse({
      action: 'OPEN_NOTICE_LIST',
      screen: 'C-01',
      searched_ids: [],
      searched_keywords: ['없는말'],
    }, { fromAi: true });
    expect(moved).toBe('C-08');
    expect(getScreenFromUrl()).toBe('C-08');
    expect(readNoticeSearch().ids).toEqual([]);
    expect(readNoticeSearch().keywords).toEqual(['없는말']);
  });

  it('다음 응답의 searched_ids 가 null 이면 저장값을 그대로 둔다', async () => {
    await handleAiResponse({
      screen: 'C-01',
      searched_ids: ['n-2', 'n-1'],
      searched_keywords: ['마을회관'],
    }, { fromAi: true });
    await handleAiResponse({
      screen: 'C-06',
      action: 'OPEN_LOCAL_GOV_NOTICE_LIST',
      searched_ids: null,
    }, { fromAi: true });
    expect(getScreenFromUrl()).toBe('C-06');
    expect(readNoticeSearch().ids).toEqual(['n-2', 'n-1']);
    expect(readNoticeSearch().keywords).toEqual(['마을회관']);
  });

  it('이미 C-08 이면 화면은 두고 다시 읽기 이벤트를 보낸다', async () => {
    goToScreen('C-08');
    let refreshes = 0;
    const onRefresh = () => { refreshes += 1; };
    window.addEventListener('kiosk-notice-search-refresh', onRefresh);
    const moved = await handleAiResponse({
      screen: 'C-01',
      searched_ids: ['n-9', 'n-8'],
      searched_keywords: ['경로'],
    }, { fromAi: true });
    window.removeEventListener('kiosk-notice-search-refresh', onRefresh);
    expect(moved).toBe('C-08');
    expect(getScreenFromUrl()).toBe('C-08');
    expect(refreshes).toBe(1);
    expect(readNoticeSearch().ids).toEqual(['n-9', 'n-8']);
  });
});

// 말로 연 공지 상세의 [뒤로] — 버튼으로 연 것과 같게 (11/10)
describe('말로 연 공지 상세의 [뒤로] 갈 곳', () => {
  beforeEach(() => window.sessionStorage.clear());
  const openByVoice = () => handleAiResponse({
    action: 'SHOW_NOTICE_ANSWER', screen: 'C-01', notice_id: 'n-1', notice_version_no: 1,
  }, { fromAi: true });

  it('검색 결과(C-08)에서 말로 「두 번째 거」 → 상세의 [뒤로]는 C-08', async () => {
    goToScreen('C-08');
    await openByVoice();
    expect(getScreenFromUrl()).toBe('C-02');
    expect(kioskBackTarget('C-02')).toBe('C-08');
  });

  it('검색 결과에서 눌러 연 표시가 남아 있어도, 다른 곳에서 말로 연 상세의 [뒤로]는 C-01', async () => {
    window.sessionStorage.setItem(NOTICE_RETURN_KEY, 'C-08'); // 앞서 검색 목록에서 눌러 연 흔적
    goToScreen('A-05');
    await openByVoice();
    expect(getScreenFromUrl()).toBe('C-02');
    expect(kioskBackTarget('C-02')).not.toBe('C-08');
  });
});
