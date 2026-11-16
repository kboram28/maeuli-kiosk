// @vitest-environment jsdom
// 공지 검색 결과(C-08)는 읽어 준 순서 그대로, 쪽은 지자체 공지와 같이 나눈다.
import { createElement } from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { saveNoticeSearch } from '../kiosk/notice/noticeSearch';
import { clearVisibleList, currentScreenContext } from '../kiosk/ai/screenContext';
import { kioskBackTarget } from '../kioskBack';
import { getScreenFromUrl } from '../screenFlow';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const NOTICES = [
  { notice_id: 'n-late', title: '늦은마감', version_no: 1, application_deadline: '2026-12-20', origin: { code: 'OFFICE' } },
  { notice_id: 'n-soon', title: '빠른마감', version_no: 1, application_deadline: '2026-11-01', origin: { code: 'VILLAGE_HEAD' } },
  { notice_id: 'n-mid', title: '중간마감', version_no: 1, application_deadline: '2026-11-15', origin: { code: 'OFFICE' }, member_only: true },
  { notice_id: 'n-last', title: '맨끝', version_no: 1, application_deadline: '2026-11-02', origin: { code: 'OFFICE' } },
];

const api = vi.hoisted(() => vi.fn(async (path, options) => {
  if (String(path).startsWith('/api/notices')) return { items: NOTICES, next_cursor: null };
  return { path, options };
}));

vi.mock('../api/client', () => ({ api, setSessionToken: vi.fn() }));
vi.mock('../ensureSession', () => ({ ensureSession: async () => {} }));
vi.mock('../kiosk/speech/announce', () => ({ useSpokenLines: () => {}, announce: () => {} }));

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

describe('공지 검색 결과 화면', () => {
  let host;
  let root;

  beforeEach(() => {
    api.mockClear();
    window.sessionStorage.clear();
    clearVisibleList('C-08');
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(10000);
    // 목록이 들어온 뒤 레이아웃을 한 번 비우므로, 크기 변화를 한 박자 뒤에 한 번만 알려 줘야 쪽 수가 남는다.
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

  it('저장한 순서를 유지하고 출처를 붙이며, 끝난 공지는 건수에서 뺀다', async () => {
    saveNoticeSearch({ ids: ['n-late', 'n-gone', 'n-soon', 'n-mid'], keywords: ['마을회관'] });
    await show();
    const text = document.body.textContent;
    expect(text.indexOf('늦은마감')).toBeLessThan(text.indexOf('빠른마감'));
    expect(text.indexOf('빠른마감')).toBeLessThan(text.indexOf('중간마감'));
    expect(text).not.toContain('n-gone');
    expect(text).toContain("'마을회관' 검색 결과 3건");
    expect(text).toContain('말씀드린 순서대로 보여 드려요.');
    expect(text).toContain('지자체 공지');
    expect(text).toContain('마을이장 공지');
    expect(text).toContain('본인 확인');
    expect(currentScreenContext('C-08').screen).toBe('C-08');
    expect(currentScreenContext('C-08').visibleIds).toEqual(['n-late', 'n-soon', 'n-mid']);
  });

  it('검색 결과도 정보 카드에 기준 날짜를 보여 준다 (Figma S-04s · C-06 과 같게)', async () => {
    saveNoticeSearch({ ids: ['n-late', 'n-soon'], keywords: ['마을회관'] });
    await show();
    const asof = document.querySelector('.photo-notice-info .photo-notice-info-asof'); // 정보 카드 안 기준 줄
    expect(asof).toBeTruthy();
    expect(asof.textContent).toMatch(/^기준 \d{1,2}월 \d{1,2}일/); // 오늘 날짜(한국 시간)
  });

  it('키워드가 없으면 찾은 공지 건수로 보여 준다', async () => {
    saveNoticeSearch({ ids: ['n-late'], keywords: [] });
    await show();
    expect(document.body.textContent).toContain('찾은 공지 1건');
  });

  it('저장이 없으면 0건 화면이고, 공지 목록 보기는 C-01 로 간다', async () => {
    await show();
    expect(document.body.textContent).toContain('지금 볼 수 있는');
    expect(document.body.textContent).toContain('찾은 공지는 없어요');
    expect(currentScreenContext('C-08').visibleIds).toBeNull();
    await press('공지 목록 보기');
    expect(getScreenFromUrl()).toBe('C-01');
  });

  it('키워드가 있는 0건은 그 낱말을 제목에 넣는다', async () => {
    saveNoticeSearch({ ids: [], keywords: ['마을회관'] });
    await show();
    expect(document.body.textContent).toContain("'마을회관' 공지는 없어요");
  });

  it('4건은 1쪽에 3건, 2쪽의 첫 항목이 「첫 번째 거」의 visible_ids 이다', async () => {
    saveNoticeSearch({ ids: ['n-late', 'n-soon', 'n-mid', 'n-last'], keywords: ['마을회관'] });
    await show();
    expect(document.body.textContent).toContain('1 / 2쪽');
    const visible = () => document.querySelector('.photo-notice-rows').textContent;
    expect(visible()).not.toContain('맨끝');
    await press('다음');
    expect(visible()).toContain('맨끝');
    const context = currentScreenContext('C-08');
    const sent = await postAiChat({ message: '첫 번째 거', ...context });
    expect(sent.options.body.visible_ids).toEqual(['n-last']);
    expect(sent.options.body.page).toBe(1);
    expect(sent.options.body.screen).toBe('C-08');
  });

  it('검색 결과에서 연 공지의 뒤로는 C-08 이다', async () => {
    saveNoticeSearch({ ids: ['n-late'], keywords: ['마을회관'] });
    await show();
    await press('늦은마감');
    expect(getScreenFromUrl()).toBe('C-02');
    expect(kioskBackTarget('C-02')).toBe('C-08');
  });

  // 11/16 FE-F09 — PM 8002 검수 항목: 상세에서 돌아올 때 보던 결과와 쪽 유지
  async function remount() {
    act(() => { root.unmount(); });
    root = createRoot(host);
    await show();
  }

  it('2쪽에서 상세를 열고 돌아오면 다시 2쪽이고, 2쪽 visible_ids 를 보낸다', async () => {
    saveNoticeSearch({ ids: ['n-late', 'n-soon', 'n-mid', 'n-last'], keywords: ['마을회관'] });
    await show();
    await press('다음');
    expect(document.body.textContent).toContain('2 / 2쪽');
    await press('맨끝'); // 상세(C-02)로 간다 — 검색 화면은 내려간다
    expect(getScreenFromUrl()).toBe('C-02');
    await remount(); // [뒤로] 로 C-08 이 다시 열린 것과 같다
    expect(document.body.textContent).toContain('2 / 2쪽');
    expect(document.querySelector('.photo-notice-rows').textContent).toContain('맨끝');
    expect(currentScreenContext('C-08').visibleIds).toEqual(['n-last']);
    expect(currentScreenContext('C-08').page).toBe(1);
  });

  it('새 검색이 오면 보던 쪽을 쓰지 않고 1쪽부터 보인다', async () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(1000);
    saveNoticeSearch({ ids: ['n-late', 'n-soon', 'n-mid', 'n-last'], keywords: ['마을회관'] });
    await show();
    await press('다음');
    expect(document.body.textContent).toContain('2 / 2쪽');
    now.mockReturnValue(2000); // 다른 시각에 저장한 새 검색
    saveNoticeSearch({ ids: ['n-late', 'n-soon', 'n-mid', 'n-last'], keywords: ['회관'] });
    await remount();
    expect(document.body.textContent).toContain('1 / 2쪽');
  });

  it('번호 동그라미는 AI 번호 규칙이 정해지기 전까지 꺼져 있다', async () => {
    saveNoticeSearch({ ids: ['n-late', 'n-soon'], keywords: ['마을회관'] });
    await show();
    expect(document.querySelector('.photo-notice-no')).toBeNull();
  });
});
