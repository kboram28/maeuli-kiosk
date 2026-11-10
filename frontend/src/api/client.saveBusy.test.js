// @vitest-environment jsdom
// 왜(무응답 규칙 11/10): 저장 요청만 무응답 멈춤을 켜고, 끝나면 끈다.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const markSaving = vi.hoisted(() => vi.fn());

vi.mock('../kiosk/events', () => ({ markSaving }));
vi.mock('../logging', () => ({
  beginApiLog: () => ({ requestId: 'r-test', fail() {}, end() {} }),
  linkServerSession: () => {},
}));

import { api } from './client';

function okResponse() {
  return { ok: true, status: 200, json: async () => ({ ok: 1 }) };
}

beforeEach(() => {
  markSaving.mockClear();
  vi.stubGlobal('fetch', vi.fn(async () => okResponse()));
});

describe('api 저장 중 무응답 멈춤', () => {
  it('POST 가 나가는 동안만 markSaving 을 켜고, 끝나면 끈다', async () => {
    await api('/api/market/requests', { method: 'POST', body: { cart_id: 'c1' } });
    expect(markSaving.mock.calls).toEqual([[true], [false]]);
  });

  it('실패해도 끝나면 markSaving 을 끈다', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('down'); }));
    await expect(api('/api/market/requests', { method: 'POST', body: {} })).rejects.toBeTruthy();
    expect(markSaving.mock.calls).toEqual([[true], [false]]);
  });

  it('동시에 두 건이면 마지막이 끝날 때만 끈다', async () => {
    let releaseFirst;
    let releaseSecond;
    let n = 0;
    vi.stubGlobal('fetch', vi.fn(() => new Promise((resolve) => {
      n += 1;
      if (n === 1) releaseFirst = resolve;
      else releaseSecond = resolve;
    })));
    const first = api('/api/a', { method: 'POST', body: {} });
    const second = api('/api/b', { method: 'PATCH', body: {} });
    expect(markSaving.mock.calls).toEqual([[true]]);
    releaseFirst(okResponse());
    await first;
    expect(markSaving.mock.calls).toEqual([[true]]);
    releaseSecond(okResponse());
    await second;
    expect(markSaving.mock.calls).toEqual([[true], [false]]);
  });

  it('GET 과 /api/logs 는 저장 멈춤을 보내지 않는다', async () => {
    await api('/api/notices');
    await api('/api/logs', { method: 'POST', body: { events: [] } });
    await api('/api/ai/chat', { method: 'POST', body: { message: '안녕' } });
    await api('/api/stt', { method: 'POST', body: {} });
    expect(markSaving).not.toHaveBeenCalled();
  });
});
