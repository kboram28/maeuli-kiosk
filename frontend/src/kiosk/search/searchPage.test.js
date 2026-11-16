// @vitest-environment jsdom
// 검색 결과 쪽 기억 (11/16 FE-F09) — 같은 검색일 때만 보던 쪽을 되살린다
import { beforeEach, describe, expect, it } from 'vitest';
import { SEARCH_PAGE_KEY } from '../../kioskSession';
import { readSearchPage, saveSearchPage } from './searchPage';

describe('검색 결과 쪽 기억', () => {
  beforeEach(() => window.sessionStorage.clear());

  it('같은 검색이면 적어 둔 쪽을 돌려준다', () => {
    saveSearchPage('C-08', 111, 2);
    expect(readSearchPage('C-08', 111)).toBe(2);
  });

  it('다른 검색(저장 시각이 다름)이면 0 이다', () => {
    saveSearchPage('C-08', 111, 2);
    expect(readSearchPage('C-08', 222)).toBe(0);
  });

  it('C-08 과 W-03 은 따로 적는다', () => {
    saveSearchPage('C-08', 111, 1);
    saveSearchPage('W-03', 333, 2);
    expect(readSearchPage('C-08', 111)).toBe(1);
    expect(readSearchPage('W-03', 333)).toBe(2);
  });

  it('검색 저장 시각이 없거나 쪽이 이상하면 적지 않는다', () => {
    saveSearchPage('C-08', null, 1);
    saveSearchPage('C-08', 111, -1);
    saveSearchPage('C-08', 111, 1.5);
    expect(window.sessionStorage.getItem(SEARCH_PAGE_KEY)).toBeNull();
    expect(readSearchPage('C-08', 111)).toBe(0);
  });

  it('기록이 깨졌으면 0 이다', () => {
    window.sessionStorage.setItem(SEARCH_PAGE_KEY, '{깨짐');
    expect(readSearchPage('C-08', 111)).toBe(0);
  });
});
