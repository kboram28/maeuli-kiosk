import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { marketCancelCandidatesFromChat, marketCancelFromChat, marketCancelFromResponse, normalizeCancelItemIds } from './marketCancel';

vi.hoisted(() => {
  const store = new Map();
  const target = new EventTarget();
  const win = {
    location: { href: 'http://kiosk.test/?screen=A-05', search: '?screen=A-05', pathname: '/', hash: '' },
    sessionStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
      clear: () => store.clear(),
    },
    history: {
      pushState: (_s, _t, url) => { const u = new URL(url, 'http://kiosk.test'); Object.assign(win.location, { href: u.href, search: u.search }); },
      replaceState: (_s, _t, url) => { const u = new URL(url, 'http://kiosk.test'); Object.assign(win.location, { href: u.href, search: u.search }); },
    },
    dispatchEvent: (e) => target.dispatchEvent(e),
    addEventListener: (...a) => target.addEventListener(...a),
    removeEventListener: (...a) => target.removeEventListener(...a),
  };
  globalThis.window = win;
  if (typeof globalThis.PopStateEvent === 'undefined') globalThis.PopStateEvent = class extends Event {};
});

vi.mock('../speech/speak', () => ({ stopSpeaking: () => {}, speak: () => {} }));
vi.mock('../session/endSession', () => ({ endSession: async () => {} }));

describe('주문 취소 확인 문구', () => {
  it('읽어 준 문장에서 방문일, 품목, 총 예상금액을 뽑고 ID는 비운다', () => {
    expect(marketCancelFromResponse([
      '10월 15일 방문 - 계란 1판',
      '(약 8,500원)',
      '이 주문을 정말 취소할까요?',
    ].join('\n'))).toEqual({
      visit: '10월 15일 방문',
      item: '계란 1판',
      amountLabel: '총 예상금액 8,500원',
      itemIds: [],
      visitId: '',
      visitDate: '',
      productName: '',
      expectedAmount: null,
      source: 'sentence',
    });
  });

  it('구조화 응답의 item_ids·visit_id·visit_date·품목명·금액을 모두 보존한다', () => {
    expect(marketCancelFromChat({
      response: '10월 15일 방문 - 계란 1판\n(약 8,500원)\n이 주문을 정말 취소할까요?',
      market_cancel: {
        item_ids: ['it-1', 'it-2'],
        visit_id: 'vs-10',
        visit_date: '2026-10-15',
        product_name: '계란',
        item: '계란 15구',
        expected_amount: 7250,
      },
    })).toEqual({
      itemIds: ['it-1', 'it-2'],
      visitId: 'vs-10',
      visitDate: '2026-10-15',
      productName: '계란',
      visit: '10월 15일 방문',
      item: '계란 15구',
      amountLabel: '총 예상금액 7,250원',
      expectedAmount: 7250,
      source: 'structured',
    });
  });

  it('snake_case와 camelCase를 같은 결과로 정규화한다', () => {
    expect(marketCancelFromChat({
      marketCancel: {
        itemIds: ['a'],
        visitId: 'v1',
        visitDate: '2026-11-02',
        productName: '신라면',
        expectedAmount: 4500,
      },
    })).toEqual({
      itemIds: ['a'],
      visitId: 'v1',
      visitDate: '2026-11-02',
      productName: '신라면',
      visit: '11월 2일 방문',
      item: '신라면',
      amountLabel: '총 예상금액 4,500원',
      expectedAmount: 4500,
      source: 'structured',
    });
  });

  it('null·빈 문자열·중복 ID를 제거한다', () => {
    expect(normalizeCancelItemIds(['a', null, '', 'a', 'b', undefined])).toEqual(['a', 'b']);
    expect(marketCancelFromChat({
      market_cancel: {
        item_ids: ['x', null, 'x', ''],
        visit_id: 'v',
        visit_date: '2026-11-02',
        product_name: '신라면',
      },
    }).itemIds).toEqual(['x']);
  });

  it('문장 fallback은 표시 문구만 만들고 취소 가능한 ID를 만들지 않는다', () => {
    const parsed = marketCancelFromChat({
      response: '11월 2일 방문 - 신라면\n(약 4,500원)\n이 주문을 정말 취소할까요?',
    });
    expect(parsed.source).toBe('sentence');
    expect(parsed.itemIds).toEqual([]);
    expect(parsed.visitId).toBe('');
    expect(parsed.visitDate).toBe('');
    expect(parsed.item).toBe('신라면');
  });
});

describe('공동구매 취소 후보 목록', () => {
  const shin = (no, day, amount) => ({
    no,
    item_ids: [`it-${no}`],
    visit_id: `vs-${no}`,
    visit_date: day,
    product_name: '신라면',
    quantity: 1,
    unit: '묶음',
    expected_amount: amount,
  });

  it('후보 2개는 말한 번호를 유지하고 방문일 글자가 서로 다르다', () => {
    const rows = marketCancelCandidatesFromChat({
      market_cancel_candidates: [shin(2, '2026-11-05', 4500), shin(1, '2026-11-02', 4500)],
    });
    expect(rows.map((row) => row.no)).toEqual([1, 2]);
    expect(rows[0].visitLabel).toBe('11월 2일 (월) 방문');
    expect(rows[1].visitLabel).toBe('11월 5일 (목) 방문');
    expect(rows[0].itemLabel).toBe('신라면 1묶음');
    expect(rows[0].amountLabel).toBe('4,500원');
    expect(rows[0].visitDate).toBe('2026-11-02');
  });

  it('번호가 없는 줄은 버리고, 금액이 없으면 빈 글자다', () => {
    const rows = marketCancelCandidatesFromChat({
      market_cancel_candidates: [
        { product_name: '빠진줄', visit_date: '2026-11-02' },
        shin(2, '2026-11-05', null),
        shin(1, '2026-11-02', null),
      ],
    });
    expect(rows.map((row) => row.no)).toEqual([1, 2]);
    expect(rows[0].amountLabel).toBe('');
    expect(rows[1].amountLabel).toBe('');
  });

  it('후보가 없거나 배열이 아니면 빈 목록이다', () => {
    expect(marketCancelCandidatesFromChat({})).toEqual([]);
    expect(marketCancelCandidatesFromChat({ market_cancel_candidates: null })).toEqual([]);
    expect(marketCancelCandidatesFromChat({ marketCancelCandidates: { no: 1 } })).toEqual([]);
  });

  it('camelCase 후보도 같은 모양으로 읽는다', () => {
    const rows = marketCancelCandidatesFromChat({
      marketCancelCandidates: [{
        no: 1,
        itemIds: ['a', 'a', ''],
        visitId: 'v1',
        visitDate: '2026-11-02',
        productName: '신라면',
        quantity: 1,
        unit: '묶음',
        expectedAmount: 4500,
      }],
    });
    expect(rows[0].itemIds).toEqual(['a']);
    expect(rows[0].visitId).toBe('v1');
    expect(rows[0].itemLabel).toBe('신라면 1묶음');
  });
});

describe('취소 후보 팝업 열기·닫기', () => {
  let handleAiResponse;
  const currentScreen = () => new URLSearchParams(window.location.search).get('screen');
  const heard = [];
  const remember = (event) => heard.push(event.type);

  beforeAll(async () => {
    ({ handleAiResponse } = await import('./handleAiResponse'));
  });

  beforeEach(() => {
    heard.length = 0;
    window.sessionStorage.clear();
    window.sessionStorage.setItem('kiosk-member-name', '김마을');
    window.history.replaceState({}, '', '/?screen=D-06');
    window.addEventListener('kiosk-market-cancel-pick', remember);
    window.addEventListener('kiosk-market-cancel-pick-close', remember);
    window.addEventListener('kiosk-market-cancel', remember);
  });

  afterEach(() => {
    window.removeEventListener('kiosk-market-cancel-pick', remember);
    window.removeEventListener('kiosk-market-cancel-pick-close', remember);
    window.removeEventListener('kiosk-market-cancel', remember);
  });

  const candidates = {
    action: 'market_cancel_selection',
    screen: 'D-06',
    market_cancel_candidates: [
      { no: 1, item_ids: ['a'], visit_id: 'v1', visit_date: '2026-11-02', product_name: '신라면', quantity: 1, unit: '묶음', expected_amount: 4500 },
      { no: 2, item_ids: ['b'], visit_id: 'v2', visit_date: '2026-11-05', product_name: '신라면', quantity: 1, unit: '묶음', expected_amount: 4500 },
    ],
  };

  it('후보가 있으면 번호 목록을 열고 신청내역에 둔다', async () => {
    expect(await handleAiResponse(candidates, { fromAi: true })).toBe('D-06');
    expect(currentScreen()).toBe('D-06');
    expect(heard).toContain('kiosk-market-cancel-pick');
    const saved = JSON.parse(window.sessionStorage.getItem('kiosk-ai-handoff'));
    expect(saved.load).toBe('marketCancelPick');
    expect(saved.candidates).toHaveLength(2);
  });

  it('다른 화면 이동이 오면 후보 목록을 닫는다', async () => {
    await handleAiResponse(candidates, { fromAi: true });
    heard.length = 0;
    await handleAiResponse({ action: 'OPEN_MARKET_HISTORY', screen: 'D-06' }, { fromAi: true });
    expect(heard).toContain('kiosk-market-cancel-pick-close');
  });

  it('취소 확인이 오면 후보 목록을 닫고 확인 팝업을 연다', async () => {
    await handleAiResponse(candidates, { fromAi: true });
    heard.length = 0;
    await handleAiResponse({
      action: 'market_cancel_confirm',
      screen: 'D-06',
      market_cancel: {
        item_ids: ['a'],
        visit_id: 'v1',
        visit_date: '2026-11-02',
        product_name: '신라면',
        expected_amount: 4500,
      },
    }, { fromAi: true });
    expect(heard).toContain('kiosk-market-cancel-pick-close');
    expect(heard).toContain('kiosk-market-cancel');
  });
});
