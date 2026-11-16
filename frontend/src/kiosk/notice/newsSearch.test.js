// @vitest-environment jsdom
// 통합 검색 저장·불러오기(11/16 FE-F09 · AI 0696d1a searched_items)
import { beforeEach, describe, expect, it } from 'vitest';
import { loadNewsByItems, readNoticeSearch, saveNewsSearch, saveNoticeSearch } from './noticeSearch';

describe('통합 검색 저장', () => {
  beforeEach(() => window.sessionStorage.clear());

  it('분류·ID 를 받은 순서대로 저장하고, 모르는 분류·빈 ID·중복은 뺀다', () => {
    saveNewsSearch({
      items: [
        { type: 'LOCAL_GOV', id: 'n-1' },
        { type: 'ETC', id: 'x' },
        { type: 'WELFARE', id: '' },
        { type: 'VILLAGE_HEAD', id: 'n-2' },
        { type: 'LOCAL_GOV', id: 'n-1' },
        { type: 'WELFARE', id: 31 },
      ],
      keywords: ['어르신'],
    });
    const saved = readNoticeSearch();
    expect(saved.items).toEqual([
      { type: 'LOCAL_GOV', id: 'n-1' },
      { type: 'VILLAGE_HEAD', id: 'n-2' },
      { type: 'WELFARE', id: '31' },
    ]);
    expect(saved.ids).toEqual(['n-1', 'n-2', '31']);
    expect(saved.keywords).toEqual(['어르신']);
  });

  it('빈 배열은 0건으로 저장하고, null 은 지난 검색을 둔다', () => {
    saveNoticeSearch({ ids: ['n-9'], keywords: [] });
    saveNewsSearch({ items: null });
    expect(readNoticeSearch().ids).toEqual(['n-9']);
    saveNewsSearch({ items: [] });
    expect(readNoticeSearch().items).toEqual([]);
  });

  it('한 분류 검색(searched_ids)이 오면 통합 표시(items)가 사라진다', () => {
    saveNewsSearch({ items: [{ type: 'LOCAL_GOV', id: 'n-1' }] });
    saveNoticeSearch({ ids: ['n-1'], keywords: [] });
    expect(readNoticeSearch().items).toBeUndefined();
  });
});

describe('통합 검색 불러오기', () => {
  it('공지·복지를 각각 찾아 저장 순서대로 돌려주고, 못 찾은 항목은 뺀다', async () => {
    const fetchNotices = async () => ({ items: [{ notice_id: 'n-1', title: '공지1' }, { notice_id: 'n-2', title: '공지2' }], next_cursor: null });
    const fetchWelfare = async () => ({ items: [{ program_id: 'p-1', title: '복지1' }], next_cursor: null });
    const rows = await loadNewsByItems([
      { type: 'LOCAL_GOV', id: 'n-2' },
      { type: 'VILLAGE_HEAD', id: 'n-gone' },
      { type: 'VILLAGE_HEAD', id: 'n-1' },
      { type: 'WELFARE', id: 'p-1' },
    ], { fetchNotices, fetchWelfare });
    expect(rows.map((row) => [row.type, row.id, row.item.title])).toEqual([
      ['LOCAL_GOV', 'n-2', '공지2'],
      ['VILLAGE_HEAD', 'n-1', '공지1'],
      ['WELFARE', 'p-1', '복지1'],
    ]);
  });
});
