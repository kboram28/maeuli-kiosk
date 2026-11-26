// @vitest-environment jsdom
// 내 품앗이(E-10) 읽어 주는 말 — 실제 화면으로 순서 확인 (11/26 동동 결정: 개수만 읽고 카드 내용은 안 읽음)
import { createElement, act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// 소리 대신 읽으려던 줄만 모은다(entryGuide.test 와 같은 흉내). 끝까지 읽은 것으로 바로 끝낸다
const fake = vi.hoisted(() => ({ calls: [] }));
vi.mock('../kiosk/speech/speak', () => ({
  speak: (lines, { onLine, onToken }) => {
    onToken?.(fake.calls.length + 1);
    fake.calls.push(lines);
    lines.forEach((_, index) => onLine?.(index)); // 줄 신호 → 들어올 때 안내를 「읽음」으로
    return Promise.resolve(true);
  },
  stopSpeaking: vi.fn(),
  getPlayToken: () => 1,
  isSpeaking: () => false,
}));
vi.mock('../kiosk/ai/captions', async (importOriginal) => ({ ...(await importOriginal()), addCaption: vi.fn() }));

// 모집 4건(그중 작업일 지난 1건 = 결과 알리기) · 함께할 일 2건. 카드 글자(할 일)가 소리에 섞이는지 보려고 이름을 따로 둔다
const RECRUIT = [
  { help_request_id: 'HR1', task: '고추 따기', work_date: '2026-11-20', place: '윗밭', status: { code: 'OPEN' } },
  { help_request_id: 'HR2', task: '풀 뽑기', work_date: '2099-12-01', place: '아랫밭', status: { code: 'OPEN' } },
  { help_request_id: 'HR3', task: '의자 정리', work_date: '2099-12-02', place: '경로당', status: { code: 'OPEN' } },
  { help_request_id: 'HR4', task: '김장 돕기', work_date: '2099-12-03', place: '회관', status: { code: 'OPEN' } },
];
const TOGETHER = [
  { application_id: 'HA1', help_request_id: 'HR8', task: '배추 심기', work_date: '2099-12-05', status: { code: 'APPLIED' } },
  { application_id: 'HA2', help_request_id: 'HR9', task: '감 따기', work_date: '2099-12-06', status: { code: 'APPLIED' } },
];
const api = vi.hoisted(() => ({ recruit: [], together: [] }));
vi.mock('../api/kiosk', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    getMyHelpRequests: async () => ({ items: api.recruit }),
    getMyHelpApplications: async () => ({ items: api.together }),
    getHelpRequests: async () => ({ items: [] }),
  };
});
vi.mock('../ensureSession', () => ({ ensureSession: async () => {} }));

import HelpHomeScreen from './HelpHomeScreen';

const GUIDE = '이 화면에서는 버튼을 눌러 이용해 주세요.';
const INTRO = ['내 품앗이예요.', '내가 모집한 일과 함께할 일을 봐요.'];
let root;
let host;

async function settle() {
  for (let i = 0; i < 6; i += 1) await act(async () => { await Promise.resolve(); });
}
async function render() {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root.render(createElement(HelpHomeScreen, { mode: 'mine' })); });
  await settle();
}
const button = (label) => [...host.querySelectorAll('button, [role="button"]')].find((b) => (b.textContent || '').includes(label));
async function press(label) {
  const el = button(label);
  if (!el) throw new Error(`버튼 없음: ${label}`);
  // 왜: HelpPress 는 click 이 아니라 누름·Enter 로 동작하고 300ms 뒤 실행한다(HelpTogetherScreen.helpSearch.test 와 같은 방식)
  await act(async () => {
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    el.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', bubbles: true }));
    await new Promise((resolve) => { setTimeout(resolve, 350); });
  });
  await settle();
}
const spoken = () => fake.calls.filter((lines) => lines.length);

beforeEach(() => {
  fake.calls = [];
  window.sessionStorage.clear();
  window.history.replaceState({}, '', '/?screen=E-10');
  api.recruit = RECRUIT;
  api.together = TOGETHER;
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

describe('내 품앗이(E-10) 읽어 주는 말', () => {
  it('들어오면 화면 이름·설명 → 모집 건수·결과 알릴 일 → 버튼 안내를 한 번에', async () => {
    await render();
    expect(spoken()).toEqual([[...INTRO, '내가 모집한 일, 4건이에요.', '결과를 알릴 일이 1건 있어요.', GUIDE]]);
  });

  it('함께할 일 탭을 누르면 그 탭 건수만 (이름·버튼 안내는 다시 안 읽음)', async () => {
    await render();
    await press('내가 함께할 일');
    expect(spoken().at(-1)).toEqual(['내가 함께할 일, 2건이에요.']); // 취소 마감 안내는 대기(11/26 PM)
  });

  it('쪽을 넘기면 「2쪽 중 2쪽이에요」, 앞 쪽으로 오면 「2쪽 중 1쪽이에요」', async () => {
    await render();
    await press('다음 쪽');
    expect(spoken().at(-1)).toEqual(['2쪽 중 2쪽이에요.']);
    await press('앞 쪽');
    expect(spoken().at(-1)).toEqual(['2쪽 중 1쪽이에요.']);
  });

  it('0건이면 화면의 빈 목록 문장', async () => {
    api.recruit = [];
    api.together = [];
    await render();
    expect(spoken()[0]).toEqual([...INTRO, '아직 모집한 품앗이가 없어요.', GUIDE]);
    await press('내가 함께할 일');
    expect(spoken().at(-1)).toEqual(['아직 함께할 품앗이가 없어요.']);
  });

  it('카드 내용(할 일 이름)은 어떤 소리에도 들어가지 않는다', async () => {
    await render();
    await press('내가 함께할 일');
    await press('내가 모집한 일');
    await press('다음 쪽');
    const all = spoken().flat().join(' ');
    [...RECRUIT, ...TOGETHER].forEach((item) => expect(all).not.toContain(item.task));
  });
});
