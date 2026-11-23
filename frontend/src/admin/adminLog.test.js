// @vitest-environment jsdom
// src/admin/adminLog.test.js — [로그] 11/21 관리자 화면 로그 (화면 코드 · 화면 이동 · API 기록)
import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { adminScreenFromUrl } from './adminScreenCode';
import { navigate } from './adminRoutes';
import { installScreenLog, _resetScreenLogForTest } from '../logging/screenLog';
import { _setSenderForTest, _resetTransportForTest, _peekQueue } from '../logging/transport';
import { setLogContext } from '../logging/logger';
import { adminApi } from './adminClient';

describe('관리자 주소 → Figma 화면 ID', () => {
  // 표: [주소, 쿼리, 기대 코드]
  const cases = [
    ['/admin/login', '', 'G4-01'],
    ['/admin', '', 'ADM-02'],
    ['/admin/market', '', 'MB-01'],
    ['/admin/market/list', '', 'G4-03'],
    ['/admin/market/visits/12', '', 'MB-01'],
    ['/admin/market/visits/12', '?view=resident', 'MB-02'],
    ['/admin/market/visits/new', '', 'MB-05'],
    ['/admin/market/visits/12/edit', '', 'MB-06'],
    ['/admin/members', '?village=3', 'ADM-04'],
    ['/admin/members/new', '', 'ADM-08'],
    ['/admin/members/7', '', 'ADM-05'],
    ['/admin/members/7', '?unlock=1', 'ADM-06'],
    ['/admin/unlock-requests', '', 'ADM-10'],
    ['/admin/accounts', '', 'ADM-13'],
    ['/admin/villages', '', 'ADM-03'],
    ['/admin/help', '?from=2026-11-01', 'VH-01'],
    ['/admin/help/55', '', 'VH-02'],
    ['/admin/없는주소', '', 'ADM-11'],
  ];
  it.each(cases)('%s%s → %s', (path, search, code) => {
    expect(adminScreenFromUrl(path, search)).toBe(code);
  });
});

describe('관리자 화면 이동·API 로그', () => {
  beforeEach(() => {
    _resetTransportForTest();
    _resetScreenLogForTest();
    _setSenderForTest(async () => {});        // 실제로 보내지 않는다 — 큐에 쌓인 줄만 본다
    setLogContext({ app: 'admin', screen: null });
    window.history.replaceState({}, '', '/admin/login');
  });
  afterEach(() => { vi.restoreAllMocks(); });

  it('navigate() 이동이 admin-route 로 잡히고 방식(button/redirect)이 남는다', () => {
    installScreenLog(() => adminScreenFromUrl(), { extraEvents: ['admin-route'] });
    navigate('/admin/market', { replace: true });         // 로그인 뒤 첫 화면 → redirect
    navigate('/admin/market/visits/3?view=resident');      // [주민별] → button
    navigate('/admin/market/visits/3', { replace: true, method: 'button' });  // 11/23 [품목별] 보기 바꾸기 — replace 라도 button
    const flat = JSON.stringify(_peekQueue());
    expect(flat).toContain('"to":"MB-01"');
    expect(flat).toContain('"method":"redirect"');
    expect(flat).toContain('"to":"MB-02"');
    expect(flat).toContain('"method":"button"');
    // 11/23: 마지막 이동(MB-02 → MB-01, replace + method button)은 redirect 가 아니라 button
    const moves = _peekQueue().filter((l) => l.type === 'screen');
    expect(moves.at(-1)).toMatchObject({ from: 'MB-02', to: 'MB-01', method: 'button' });
  });

  it('관리자 API 는 X-Request-Id 를 붙이고, 보낸 내용(비밀번호)은 로그에 안 남긴다', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ error_code: 'ADMIN_AUTH_FAILED' }), { status: 401 }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(adminApi('/api/admin/auth/sessions', { method: 'POST', body: { login_id: 'mart01', password: 'secret-1234' }, noAuth: true }))
      .rejects.toThrow();
    const headers = fetchMock.mock.calls[0][1].headers;
    expect(headers['X-Request-Id']).toMatch(/^r-/);
    const flat = JSON.stringify(_peekQueue());
    expect(flat).toContain('/api/admin/auth/sessions');
    expect(flat).toContain('"status":401');
    expect(flat).toContain('ADMIN_AUTH_FAILED');
    expect(flat).not.toContain('secret-1234');
    expect(flat).not.toContain('mart01');
  });
});
