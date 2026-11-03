// src/admin/helpApi.test.js — 품앗이 단건 조회는 help_request_id 만 주소에 넣는지
// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getHelpRequest, listHelpRequests } from './adminApi';

afterEach(() => { vi.unstubAllGlobals(); });

/** fetch 가 받은 주소의 조회 조건만 꺼낸다. */
function queryOf(fetchMock) {
  return new URL(String(fetchMock.mock.calls.at(-1)[0])).searchParams;
}

describe('품앗이 단건 조회', () => {
  it('주소에는 help_request_id 만 있고 cursor 는 없다', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({ items: [{ help_request_id: 'hr-1' }] }),
    }));
    vi.stubGlobal('fetch', fetchMock);
    const row = await getHelpRequest('hr-1');
    expect(row).toMatchObject({ help_request_id: 'hr-1' });
    const query = queryOf(fetchMock);
    expect([...query.keys()]).toEqual(['help_request_id']);
    expect(query.get('help_request_id')).toBe('hr-1');
  });

  it('없거나 다른 마을이면 null', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ items: [] }) })));
    expect(await getHelpRequest('없는-모집')).toBeNull();
  });

  it('목록 조회도 빈 조건은 주소에 넣지 않는다', async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, json: async () => ({ items: [], next_cursor: null }) }));
    vi.stubGlobal('fetch', fetchMock);
    await listHelpRequests({ from: '', status: 'FULL', cursor: undefined, limit: 20 });
    const query = queryOf(fetchMock);
    expect(query.get('status')).toBe('FULL');
    expect(query.get('limit')).toBe('20');
    expect(query.has('from')).toBe(false);
    expect(query.has('cursor')).toBe(false);
  });
});
