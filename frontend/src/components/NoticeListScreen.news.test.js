// @vitest-environment jsdom
// 세 분류 통합 검색 결과(C-08 · 11/16 FE-F09 (가)안 · Figma S-04u) — 분류 제목·전체 번호·visible_items·복지 상세 [뒤로]
import { createElement } from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { saveNewsSearch } from '../kiosk/notice/noticeSearch';
import { clearVisibleList, currentScreenContext } from '../kiosk/ai/screenContext';
import { kioskBackTarget } from '../kioskBack';
import { getScreenFromUrl } from '../screenFlow';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const NOTICES = [
  { notice_id: 'n-1', title: '지자체공지1', version_no: 1, application_deadline: '2026-12-20', origin: { code: 'OFFICE' } },
  { notice_id: 'n-2', title: '지자체공지2', version_no: 1, application_deadline: '2026-12-21', origin: { code: 'OFFICE' } },
  { notice_id: 'n-3', title: '이장공지3', version_no: 1, application_deadline: '2026-12-22', origin: { code: 'VILLAGE_HEAD' } },
  { notice_id: 'n-4', title: '이장공지4', version_no: 1, application_deadline: '2026-12-23', origin: { code: 'VILLAGE_HEAD' } },
];
const PROGRAMS = [
  { program_id: 'p-5', title: '복지사업5', application_end: '2026-12-24' },
  { program_id: 'p-6', title: '복지사업6', application_end: '2026-12-25' },
  { program_id: 'p-7', title: '복지사업7', application_end: '2026-12-26' },
];
const ITEMS = [
  { type: 'LOCAL_GOV', id: 'n-1' }, { type: 'LOCAL_GOV', id: 'n-2' },
  { type: 'VILLAGE_HEAD', id: 'n-3' }, { type: 'VILLAGE_HEAD', id: 'n-4' },
  { type: 'WELFARE', id: 'p-5' }, { type: 'WELFARE', id: 'p-6' }, { type: 'WELFARE', id: 'p-7' },
];

const api = vi.hoisted(() => vi.fn(async (path, options) => {
  if (String(path).startsWith('/api/notices')) return { items: NOTICES, next_cursor: null };
  if (String(path).startsWith('/api/welfare-programs')) return { items: PROGRAMS, next_cursor: null };
  return { path, options };
}));

vi.mock('../api/client', () => ({ api, setSessionToken: vi.fn() }));
vi.mock('../ensureSession', () => ({ ensureSession: async () => {} }));
vi.mock('../kiosk/speech/announce', () => ({ useSpokenLines: () => {}, announce: () => {} }));
vi.mock('../guestAccess', async (importOriginal) => ({ ...(await importOriginal()), isMember: () => true }));

import NoticeListScreen from './NoticeListScreen';
import { postAiChat } from '../api/kiosk';

function button(label) {
  return [...document.querySelectorAll('button')].find((node) => node.textContent.includes(label));
}

async function press(label) {
  const node = button(label);
  expect(node, label).toBeTruthy();
  await act(async () => {
    node.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    node.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', bubbles: true }));
    await new Promise((resolve) => { setTimeout(resolve, 350); });
  });
}

describe('통합 검색 결과 화면(C-08)', () => {
  let host;
  let root;

  beforeEach(() => {
    api.mockClear();
    window.sessionStorage.clear();
    clearVisibleList('C-08');
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(10000);
    globalThis.ResizeObserver = class {
      constructor(callback) { this.callback = callback; }
      observe() {
        if (this.timer) return;
        this.timer = setTimeout(() => this.callback(), 0);
      }
      disconnect() { clearTimeout(this.timer); }
    };
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      height: 100, width: 800, top: 0, left: 0, bottom: 100, right: 800, x: 0, y: 0, toJSON() { return {}; },
    });
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => { root.unmount(); });
    host.remove();
    vi.restoreAllMocks();
  });

  async function show() {
    await act(async () => {
      root.render(createElement(NoticeListScreen, { mode: 'search' }));
      await new Promise((resolve) => { setTimeout(resolve, 30); });
    });
  }

  const rowsText = () => document.querySelector('.photo-notice-rows').textContent;
  const numbers = () => [...document.querySelectorAll('.photo-notice-rows .photo-notice-no')].map((node) => node.textContent);
  const heads = () => [...document.querySelectorAll('.photo-notice-rows .news-group-head')].map((node) => node.textContent);

  it('1쪽: 제목·분류별 건수, 지자체 1·2 → 마을이장 3 (Figma S-04u)', async () => {
    saveNewsSearch({ items: ITEMS, keywords: ['어르신'] });
    await show();
    const text = document.body.textContent;
    expect(text).toContain('마을소식 검색 결과');
    expect(text).toContain("'어르신' 검색 결과 7건");
    expect(text).toContain('지자체 2 · 마을이장 2 · 복지 3 · 기준');
    expect(text).toContain('1 / 3쪽');
    expect(numbers()).toEqual(['1', '2', '3']);
    expect(heads()).toEqual(['지자체 공지', '마을이장 공지']);
  });

  it('2쪽: 번호가 4부터 이어지고 쪽 첫 줄에 분류 제목을 다시 붙인다 · visible_items 를 보낸다', async () => {
    saveNewsSearch({ items: ITEMS, keywords: ['어르신'] });
    await show();
    await press('다음');
    expect(numbers()).toEqual(['4', '5', '6']);
    expect(heads()).toEqual(['마을이장 공지', '복지 소식']);
    expect(rowsText()).toContain('신청 마감'); // 복지 줄은 W-01 과 같은 「신청 마감」
    const context = currentScreenContext('C-08');
    const sent = await postAiChat({ message: '5번', ...context });
    expect(sent.options.body.visible_ids).toEqual(['n-4', 'p-5', 'p-6']);
    expect(sent.options.body.visible_items).toEqual([
      { no: 4, type: 'VILLAGE_HEAD', id: 'n-4' },
      { no: 5, type: 'WELFARE', id: 'p-5' },
      { no: 6, type: 'WELFARE', id: 'p-6' },
    ]);
    expect(sent.options.body.page).toBe(1);
    expect(sent.options.body.page_count).toBe(3);
  });

  it('2쪽 복지 줄을 누르면 W-02, [뒤로]는 C-08 이고 돌아오면 다시 2쪽', async () => {
    saveNewsSearch({ items: ITEMS, keywords: ['어르신'] });
    await show();
    await press('다음');
    await press('복지사업5');
    expect(getScreenFromUrl()).toBe('W-02');
    expect(kioskBackTarget('W-02')).toBe('C-08');
    act(() => { root.unmount(); });
    root = createRoot(host);
    await show();
    expect(document.body.textContent).toContain('2 / 3쪽');
    expect(numbers()).toEqual(['4', '5', '6']);
  });

  it('공지 줄을 누르면 C-02, [뒤로]는 C-08', async () => {
    saveNewsSearch({ items: ITEMS, keywords: ['어르신'] });
    await show();
    await press('이장공지3');
    expect(getScreenFromUrl()).toBe('C-02');
    expect(kioskBackTarget('C-02')).toBe('C-08');
  });

  it('게시가 끝난 항목은 빼고 남은 순서로 번호를 매긴다', async () => {
    saveNewsSearch({ items: [{ type: 'LOCAL_GOV', id: 'n-gone' }, { type: 'WELFARE', id: 'p-5' }], keywords: ['어르신'] });
    await show();
    expect(numbers()).toEqual(['1']);
    expect(document.body.textContent).toContain("'어르신' 검색 결과 1건");
  });

  it('0건이면 「소식은 없어요」 화면이다', async () => {
    saveNewsSearch({ items: [], keywords: ['어르신'] });
    await show();
    expect(document.body.textContent).toContain("'어르신' 소식은 없어요");
    expect(button('마을소식 보기')).toBeTruthy();
  });

  it('한 분류 검색(searched_ids)은 예전처럼 번호·분류 제목 없이 보인다', async () => {
    const { saveNoticeSearch } = await import('../kiosk/notice/noticeSearch');
    saveNoticeSearch({ ids: ['n-1', 'n-3'], keywords: ['공지'] });
    await show();
    expect(document.body.textContent).toContain('공지 검색 결과');
    expect(numbers()).toEqual([]);
    expect(heads()).toEqual([]);
  });
});
