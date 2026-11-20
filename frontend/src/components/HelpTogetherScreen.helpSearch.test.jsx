// @vitest-environment jsdom
// E-06 지원 후보 목록(searched_help_ids) — 후보만·읽은 순서·제목·visible_ids·[전체 보기]·0건 (11/20)
import { createElement, act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// 처음 20건 목록: HR011 은 여기 없다(따로 조회되어야 함)
const LIST = [
  { help_request_id: 'HR020', task: '의자 정리', work_date: '2026-11-24', place: '경로당', headcount: 2, applied_count: 1 },
  { help_request_id: 'HR014', task: '풀 뽑기', work_date: '2026-11-26', place: '아랫마을 밭', headcount: 3, applied_count: 0 },
  { help_request_id: 'HR021', task: '의자 정리', work_date: '2026-11-24', place: '경로당 앞', headcount: 2, applied_count: 1 },
];
const HR011 = { help_request_id: 'HR011', task: '풀 뽑기', work_date: '2026-11-23', place: '윗마을 밭', headcount: 2, applied_count: 0 };
const getHelpRequests = vi.hoisted(() => vi.fn());
const getHelpRequest = vi.hoisted(() => vi.fn());

vi.mock('../api/kiosk', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    getHelpRequests: (...args) => getHelpRequests(...args),
    getHelpRequest: (...args) => getHelpRequest(...args),
    getHelpRequestStatus: async () => null,
  };
});
vi.mock('../ensureSession', () => ({ ensureSession: async () => {} }));
vi.mock('../kiosk/speech/announce', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, announce: vi.fn(async () => true) };
});

import HelpTogetherScreen from './HelpTogetherScreen';
import { readHelpSearch, saveHelpSearch } from '../kiosk/help/helpSearch';
import { currentScreenContext } from '../kiosk/ai/screenContext';

let root;
let host;

async function render() {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root.render(createElement(HelpTogetherScreen, { mode: 'list' })); });
  // 목록 받기·후보 조회가 끝날 때까지
  for (let i = 0; i < 5; i += 1) await act(async () => { await Promise.resolve(); });
}

const cardTasks = () => [...host.querySelectorAll('.tg-big-list > *')].map((li) => li.textContent);
const button = (label) => [...host.querySelectorAll('button')].find((b) => (b.textContent || '').includes(label));

beforeEach(() => {
  window.sessionStorage.clear();
  window.history.replaceState({}, '', '/?screen=E-06');
  getHelpRequests.mockResolvedValue({ items: LIST });
  getHelpRequest.mockImplementation(async (id) => (id === 'HR011' ? HR011 : null));
});

afterEach(async () => {
  await act(async () => root?.unmount());
  host?.remove();
});

describe('E-06 지원 후보 목록', () => {
  it('후보만, AI 가 읽어 준 순서대로 보이고(목록에 없던 HR011 은 따로 조회), 제목에 할 일과 건수', async () => {
    saveHelpSearch(['HR011', 'HR014']);
    await render();
    const cards = cardTasks();
    expect(cards).toHaveLength(2);
    expect(cards[0]).toContain('윗마을 밭');
    expect(cards[1]).toContain('아랫마을 밭');
    expect(getHelpRequest).toHaveBeenCalledWith('HR011');
    expect(host.textContent).toContain("'풀 뽑기' 모집 2건");
    expect(host.textContent).toContain('말한 일과 맞는 모집만 보여 드려요.');
  });

  it('후보 목록일 때 visible_ids 는 지금 쪽 후보 순서 그대로(page 0)', async () => {
    saveHelpSearch(['HR011', 'HR014']);
    await render();
    const ctx = currentScreenContext('E-06');
    expect(ctx.visibleIds).toEqual(['HR011', 'HR014']);
    expect(ctx.page).toBe(0);
  });

  it('일반 E-06(후보 없음)은 전체 목록이고 visible_ids 를 보내지 않는다', async () => {
    await render();
    expect(cardTasks()).toHaveLength(3);
    expect(currentScreenContext('E-06').visibleIds).toBeNull();
  });

  it('[전체 보기]를 누르면 후보를 지우고 전체 목록으로', async () => {
    saveHelpSearch(['HR011', 'HR014']);
    await render();
    // 왜: HelpPress 는 click 이 아니라 누름(pointer)·Enter 로 동작하고, 눌린 모습 300ms(PRESS_HOLD_MS) 뒤에 실행한다.
    //   .click() 만 부르면 아무 일도 일어나지 않아 후보가 그대로 남았다(LeaveDraftScreen 테스트와 같은 방식으로 누른다)
    const all = button('전체 보기');
    await act(async () => {
      all.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      all.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', bubbles: true }));
      await new Promise((resolve) => { setTimeout(resolve, 350); });
    });
    for (let i = 0; i < 3; i += 1) await act(async () => { await Promise.resolve(); });
    expect(readHelpSearch()).toBeNull();
    expect(cardTasks()).toHaveLength(3);
    expect(currentScreenContext('E-06').visibleIds).toBeNull();
  });

  it('후보 0건이면 「찾는 품앗이가 없어요」와 [전체 보기]', async () => {
    saveHelpSearch([]);
    await render();
    expect(host.textContent).toContain('찾는 품앗이가');
    expect(button('전체 보기')).toBeTruthy();
    expect(cardTasks()).toHaveLength(0);
  });
});
