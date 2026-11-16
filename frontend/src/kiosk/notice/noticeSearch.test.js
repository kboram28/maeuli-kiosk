// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NOTICE_SEARCH_KEY } from '../../kioskSession';
import { loadNoticesByIds, readNoticeSearch, saveNoticeSearch } from './noticeSearch';

describe('공지 검색 결과 저장', () => {
  beforeEach(() => window.sessionStorage.clear());

  it('순서대로 저장하고 다시 읽는다', () => {
    saveNoticeSearch({ ids: ['n-2', 'n-1'], keywords: ['마을회관'] });
    const saved = readNoticeSearch();
    expect(saved.ids).toEqual(['n-2', 'n-1']);
    expect(saved.keywords).toEqual(['마을회관']);
    expect(typeof saved.savedAt).toBe('number');
  });

  it('중복은 첫 자리만 남기고, 검색어가 없으면 빈 배열이다', () => {
    saveNoticeSearch({ ids: ['n-2', 'n-1', 'n-2'] });
    expect(readNoticeSearch().ids).toEqual(['n-2', 'n-1']);
    expect(readNoticeSearch().keywords).toEqual([]);
  });

  it('빈 배열도 검색 0건으로 저장해 지난 목록을 덮어쓴다', () => {
    saveNoticeSearch({ ids: ['n-1'], keywords: ['경로'] });
    saveNoticeSearch({ ids: [], keywords: ['없는말'] });
    expect(readNoticeSearch().ids).toEqual([]);
    expect(readNoticeSearch().keywords).toEqual(['없는말']);
  });

  it('새 검색 결과가 오면 덮어쓴다', () => {
    saveNoticeSearch({ ids: ['n-1'], keywords: ['예전'] });
    saveNoticeSearch({ ids: ['n-9', 'n-8'], keywords: ['마을회관'] });
    expect(readNoticeSearch().ids).toEqual(['n-9', 'n-8']);
    expect(readNoticeSearch().keywords).toEqual(['마을회관']);
  });

  it('JSON 이 깨졌으면 null', () => {
    window.sessionStorage.setItem(NOTICE_SEARCH_KEY, '{');
    expect(readNoticeSearch()).toBe(null);
  });
});

describe('loadNoticesByIds', () => {
  it('두 쪽에 걸친 ID를 요청 순서대로 모은다', async () => {
    const fetchPage = vi.fn()
      .mockResolvedValueOnce({ items: [{ notice_id: 'a', title: '가' }], next_cursor: '20' })
      .mockResolvedValueOnce({ items: [{ notice_id: 'c', title: '다' }], next_cursor: '40' });
    const rows = await loadNoticesByIds(['a', 'c'], fetchPage);
    expect(rows).toEqual([{ notice_id: 'a', title: '가' }, { notice_id: 'c', title: '다' }]);
    expect(fetchPage).toHaveBeenCalledTimes(2);
    expect(fetchPage).toHaveBeenNthCalledWith(1, { limit: 20 });
    expect(fetchPage).toHaveBeenNthCalledWith(2, { limit: 20, cursor: '20' });
  });

  it('끝까지 없는 ID는 빼고 나머지 순서는 그대로 둔다', async () => {
    const fetchPage = vi.fn().mockResolvedValueOnce({ items: [{ notice_id: 'a', title: '가' }, { notice_id: 'c', title: '다' }], next_cursor: null });
    const rows = await loadNoticesByIds(['a', 'z', 'c'], fetchPage);
    expect(rows).toEqual([{ notice_id: 'a', title: '가' }, { notice_id: 'c', title: '다' }]);
    expect(fetchPage).toHaveBeenCalledTimes(1);
  });

  it('찾는 ID를 다 채우면 다음 쪽을 부르지 않는다', async () => {
    const fetchPage = vi.fn().mockResolvedValueOnce({
      items: [{ notice_id: 'a' }, { notice_id: 'b' }],
      next_cursor: '20',
    });
    const rows = await loadNoticesByIds(['b', 'a'], fetchPage);
    expect(rows.map((row) => row.notice_id)).toEqual(['b', 'a']);
    expect(fetchPage).toHaveBeenCalledTimes(1);
  });

  // 11/16 FE-F09: 10쪽 상한을 없앴다 — 같은 cursor 가 다시 오면 멈춘다
  it('같은 cursor 가 다시 오면 멈춘다', async () => {
    const fetchPage = vi.fn().mockResolvedValue({ items: [{ notice_id: 'other' }], next_cursor: 'next' });
    const rows = await loadNoticesByIds(['missing'], fetchPage);
    expect(fetchPage).toHaveBeenCalledTimes(2); // 첫 쪽 + 'next' 한 번
    expect(rows).toEqual([]);
  });

  it('cursor 가 계속 바뀌어도 100쪽에서 멈춘다 (안전장치)', async () => {
    let n = 0;
    const fetchPage = vi.fn(async () => { n += 1; return { items: [{ notice_id: 'other' }], next_cursor: `c${n}` }; });
    const rows = await loadNoticesByIds(['missing'], fetchPage);
    expect(fetchPage).toHaveBeenCalledTimes(100);
    expect(rows).toEqual([]);
  });
});
