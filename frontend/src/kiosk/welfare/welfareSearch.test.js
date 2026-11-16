// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { WELFARE_SEARCH_KEY } from '../../kioskSession';
import { loadWelfareByIds, readWelfareSearch, saveWelfareSearch } from './welfareSearch';

describe('복지 검색 결과 저장', () => {
  beforeEach(() => window.sessionStorage.clear());

  it('순서대로 저장하고 다시 읽는다', () => {
    saveWelfareSearch({ ids: ['p-2', 'p-1'], keywords: ['노인'] });
    const saved = readWelfareSearch();
    expect(saved.ids).toEqual(['p-2', 'p-1']);
    expect(saved.keywords).toEqual(['노인']);
    expect(typeof saved.savedAt).toBe('number');
  });

  it('중복은 첫 자리만 남기고, 검색어가 없으면 빈 배열이다', () => {
    saveWelfareSearch({ ids: ['p-2', 'p-1', 'p-2'] });
    expect(readWelfareSearch().ids).toEqual(['p-2', 'p-1']);
    expect(readWelfareSearch().keywords).toEqual([]);
  });

  it('빈 배열도 검색 0건으로 저장해 지난 목록을 덮어쓴다', () => {
    saveWelfareSearch({ ids: ['p-1'], keywords: ['경로'] });
    saveWelfareSearch({ ids: [], keywords: ['없는말'] });
    expect(readWelfareSearch().ids).toEqual([]);
    expect(readWelfareSearch().keywords).toEqual(['없는말']);
  });

  it('null 은 지난 검색을 지우지 않는다', () => {
    saveWelfareSearch({ ids: ['p-1'], keywords: ['노인'] });
    saveWelfareSearch({ ids: null, keywords: ['다른말'] });
    expect(readWelfareSearch().ids).toEqual(['p-1']);
    expect(readWelfareSearch().keywords).toEqual(['노인']);
  });

  it('JSON 이 깨졌으면 null', () => {
    window.sessionStorage.setItem(WELFARE_SEARCH_KEY, '{');
    expect(readWelfareSearch()).toBe(null);
  });
});

describe('loadWelfareByIds', () => {
  it('두 쪽에 걸친 ID를 요청 순서대로 모은다', async () => {
    const fetchPage = vi.fn()
      .mockResolvedValueOnce({ items: [{ program_id: 'a', title: '가' }], next_cursor: '20' })
      .mockResolvedValueOnce({ items: [{ program_id: 'c', title: '다' }], next_cursor: '40' });
    const rows = await loadWelfareByIds(['a', 'c'], fetchPage);
    expect(rows).toEqual([{ program_id: 'a', title: '가' }, { program_id: 'c', title: '다' }]);
    expect(fetchPage).toHaveBeenCalledTimes(2);
    expect(fetchPage).toHaveBeenNthCalledWith(1, { limit: 20 });
    expect(fetchPage).toHaveBeenNthCalledWith(2, { limit: 20, cursor: '20' });
  });

  it('끝까지 없는 ID는 빼고 나머지 순서는 그대로 둔다', async () => {
    const fetchPage = vi.fn().mockResolvedValueOnce({
      items: [{ program_id: 'a', title: '가' }, { program_id: 'c', title: '다' }],
      next_cursor: null,
    });
    const rows = await loadWelfareByIds(['a', 'z', 'c'], fetchPage);
    expect(rows).toEqual([{ program_id: 'a', title: '가' }, { program_id: 'c', title: '다' }]);
    expect(fetchPage).toHaveBeenCalledTimes(1);
  });

  it('찾는 ID를 다 채우면 다음 쪽을 부르지 않는다', async () => {
    const fetchPage = vi.fn().mockResolvedValueOnce({
      items: [{ program_id: 'a' }, { program_id: 'b' }],
      next_cursor: '20',
    });
    const rows = await loadWelfareByIds(['b', 'a'], fetchPage);
    expect(rows.map((row) => row.program_id)).toEqual(['b', 'a']);
    expect(fetchPage).toHaveBeenCalledTimes(1);
  });

  // 11/16 FE-F09: 10쪽 상한을 없앴다 — 같은 cursor 가 다시 오면 멈춘다
  it('같은 cursor 가 다시 오면 멈춘다', async () => {
    const fetchPage = vi.fn().mockResolvedValue({ items: [{ program_id: 'other' }], next_cursor: 'next' });
    const rows = await loadWelfareByIds(['missing'], fetchPage);
    expect(fetchPage).toHaveBeenCalledTimes(2); // 첫 쪽 + 'next' 한 번
    expect(rows).toEqual([]);
  });

  it('cursor 가 계속 바뀌어도 100쪽에서 멈춘다 (안전장치)', async () => {
    let n = 0;
    const fetchPage = vi.fn(async () => { n += 1; return { items: [{ program_id: 'other' }], next_cursor: `c${n}` }; });
    const rows = await loadWelfareByIds(['missing'], fetchPage);
    expect(fetchPage).toHaveBeenCalledTimes(100);
    expect(rows).toEqual([]);
  });
});
