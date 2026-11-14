// @vitest-environment jsdom
import { createElement, createRef } from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const getMyMarketRequests = vi.hoisted(() => vi.fn());
const getMarketVisits = vi.hoisted(() => vi.fn());

vi.mock('../api/kiosk', () => ({
  getMyMarketRequests: (...args) => getMyMarketRequests(...args),
  getMarketVisits: (...args) => getMarketVisits(...args),
}));

vi.mock('../kiosk/speech/announce', () => ({
  useSpokenLines: () => {},
  announce: () => {},
}));

import MyMarketDetail from './MyMarketDetail';

const MISSING_ROW = { id: 'VS-gone', referenceDate: '2026-10-01' };
const READY_ROW = { id: 'VS-401', referenceDate: '2026-11-17' };

function orphanVisit() {
  return {
    visit_id: 'VS-old',
    visit_date: null,
    mart_name: null,
    items: [{ item_id: 'MISS-1', product_name: '우유', quantity: 1, status: { code: 'REQUESTED', label: '요청 접수' } }],
    expected_total: { amount: 3000 },
  };
}

function readyVisit() {
  return {
    visit_id: 'VS-401',
    visit_date: '2026-11-17',
    mart_name: '하나로마트',
    items: [{ item_id: 'RI-1', product_name: '우유', quantity: 1, expected_unit_price: 3000, status: { code: 'REQUESTED', label: '요청 접수' } }],
    expected_total: { amount: 3000 },
  };
}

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

describe('내 신청 내역 공동구매 상세', () => {
  let host;
  let root;
  let onClose;
  let backRef;

  beforeEach(() => {
    getMyMarketRequests.mockReset();
    getMarketVisits.mockReset();
    getMarketVisits.mockResolvedValue({ visits: [] });
    onClose = vi.fn();
    backRef = createRef();
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => { root.unmount(); });
    host.remove();
  });

  async function show(row) {
    await act(async () => {
      root.render(createElement(MyMarketDetail, { row, backRef, onClose, onChanged: () => {} }));
      await Promise.resolve();
    });
  }

  it('방문 날짜·번호가 안 맞으면 불러오기 실패 카드와 닫기를 보여 준다', async () => {
    getMyMarketRequests.mockResolvedValue({ visits: [orphanVisit()] });
    await show(MISSING_ROW);
    const text = document.body.textContent;
    expect(text).toContain('내용을 불러오지 못했어요');
    expect(text).toContain('이 방문 내용은 지금 볼 수 없어요.');
    expect(button('닫기')).toBeTruthy();
    expect(backRef.current()).toBe(true);
    expect(onClose).toHaveBeenCalledTimes(1);
    onClose.mockClear();
    await press('닫기');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('서버 요청이 실패하면 같은 제목에 잠시 후 안내와 닫기를 보여 준다', async () => {
    getMyMarketRequests.mockRejectedValue(new Error('network'));
    await show(MISSING_ROW);
    const text = document.body.textContent;
    expect(text).toContain('내용을 불러오지 못했어요');
    expect(text).toContain('잠시 후 다시 확인해 주세요.');
    expect(button('닫기')).toBeTruthy();
  });

  it('날짜가 있는 방문은 제목과 물건 줄이 보이고 실패 카드는 없다', async () => {
    getMyMarketRequests.mockResolvedValue({ visits: [readyVisit()] });
    await show(READY_ROW);
    const text = document.body.textContent;
    expect(text).toContain('11월 17일');
    expect(text).toContain('방문');
    expect(text).toContain('우유');
    expect(text).not.toContain('내용을 불러오지 못했어요');
    expect(text).not.toContain('이 방문 내용은 지금 볼 수 없어요.');
  });

  it('방문을 못 찾으면 흰 상자(.my-market-detail)를 그리지 않는다', async () => {
    getMyMarketRequests.mockResolvedValue({ visits: [orphanVisit()] });
    await show(MISSING_ROW);
    expect(document.querySelector('.my-market-detail')).toBeNull();
    expect(document.body.textContent).toContain('이 방문 내용은 지금 볼 수 없어요.');
  });
});
