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

// 11/16 FE-F09 8002 — 200건(10쪽) 뒤의 검색 결과도 찾아야 화면 번호가 AI 번호와 같다
describe('200건 뒤의 항목도 찾는다', () => {
  // 20건씩 n쪽. cursor 는 "20"·"40"… (8002 와 같은 모양)
  const pages = (n, key, prefix) => async ({ cursor } = {}) => {
    const at = Number(cursor || 0) / 20;
    const items = Array.from({ length: 20 }, (_, i) => ({ [key]: `${prefix}${at * 20 + i}`, title: `${prefix}${at * 20 + i}` }));
    return { items, next_cursor: at + 1 < n ? String((at + 1) * 20) : null };
  };

  it('공지: 15쪽 중 12쪽(240번째)에 있는 공지도 찾는다', async () => {
    const { loadNoticesByIds } = await import('./noticeSearch');
    const rows = await loadNoticesByIds(['n5', 'n240'], pages(15, 'notice_id', 'n'));
    expect(rows.map((r) => r.notice_id)).toEqual(['n5', 'n240']);
  });

  it('복지: 15쪽 중 12쪽에 있는 사업도 찾는다', async () => {
    const { loadWelfareByIds } = await import('../welfare/welfareSearch');
    const rows = await loadWelfareByIds(['p240'], pages(15, 'program_id', 'p'));
    expect(rows.map((r) => r.program_id)).toEqual(['p240']);
  });

  it('같은 cursor 가 다시 오면 멈춘다 (끝없이 돌지 않음)', async () => {
    const { loadNoticesByIds } = await import('./noticeSearch');
    let calls = 0;
    const stuck = async () => { calls += 1; return { items: [{ notice_id: 'n0' }], next_cursor: '20' }; };
    const rows = await loadNoticesByIds(['n0', 'n-없음'], stuck);
    expect(rows.map((r) => r.notice_id)).toEqual(['n0']);
    expect(calls).toBe(2); // 첫 쪽 + cursor 20 한 번 → 다시 20 이 와서 멈춤
  });
});
