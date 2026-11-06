// @vitest-environment jsdom
// ↑ 이 프로젝트는 테스트 기본 환경이 node 라서(window 없음), 브라우저 흉내(jsdom)를 파일마다 켠다
// src/__tests__/integration.test.js
// 실제 client.js · screenFlow.js에 로그를 붙인 상태로 동작을 확인한다.
// (화면·음성 모듈은 가짜로 바꿔 끼운다)
import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('../kioskSession', () => ({ SESSION_TOKEN_KEY: 'test-token-key' }));
vi.mock('../kiosk/market/marketConfig', () => ({ MARKET_EXTRA_ON: false }));
vi.mock('../kiosk/speech/speak', () => ({ stopSpeaking: () => {} }));

const { api, setSessionToken } = await import('../api/client');
const { goToScreen, goBack, getScreenFromUrl } = await import('../screenFlow');
const { flush, _setSenderForTest, _resetTransportForTest } = await import('../logging/transport');
const { installScreenLog } = await import('../logging/screenLog');

let sent;
beforeEach(() => {
  _resetTransportForTest();
  sent = [];
  _setSenderForTest(async (b) => { sent.push(b); });
});

describe('client.js api()', () => {
  it('X-Request-Id를 붙이고, 같은 번호로 로그를 남긴다. 토큰은 로그에 없다', async () => {
    setSessionToken('SECRET-TOKEN');
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: 1 }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    await api('/api/notices', { query: { q: '홍길동' } });
    const headers = fetchMock.mock.calls[0][1].headers;
    expect(headers['X-Request-Id']).toMatch(/^r-/);
    await flush();
    const row = sent.flat().find((r) => r.type === 'api');
    expect(row).toMatchObject({ request_id: headers['X-Request-Id'], path: '/api/notices', status: 200, level: 'INFO' });
    const text = JSON.stringify(sent);
    expect(text).not.toContain('SECRET-TOKEN');
    expect(text).not.toContain('홍길동'); // 쿼리 값 안 남김
  });

  it('500은 ERROR, SESSION_INVALID 401은 WARN + 기존 동작(이벤트) 그대로', async () => {
    const onInvalid = vi.fn();
    window.addEventListener('kiosk-session-invalid', onInvalid);
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error_code: 'INTERNAL_ERROR' }), { status: 500 })));
    await expect(api('/api/a')).rejects.toMatchObject({ code: 'INTERNAL_ERROR' });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error_code: 'SESSION_INVALID', next_action: 'none' }), { status: 401 })));
    setSessionToken('t');
    await expect(api('/api/b')).rejects.toMatchObject({ code: 'SESSION_INVALID' });
    expect(onInvalid).toHaveBeenCalledTimes(1);
    await flush();
    const rows = sent.flat().filter((r) => r.type === 'api');
    expect(rows.map((r) => [r.path, r.level, r.error_code])).toEqual([
      ['/api/a', 'ERROR', 'INTERNAL_ERROR'],
      ['/api/b', 'WARN', 'SESSION_INVALID'],
    ]);
  });

  it('인터넷 끊김 NETWORK=ERROR, 일부러 끊음 ABORTED=INFO', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    await expect(api('/api/c')).rejects.toMatchObject({ code: 'NETWORK' });
    vi.stubGlobal('fetch', vi.fn(async () => { const e = new Error('x'); e.name = 'AbortError'; throw e; }));
    await expect(api('/api/d')).rejects.toMatchObject({ code: 'ABORTED' });
    await flush();
    const rows = sent.flat().filter((r) => r.type === 'api');
    expect(rows.map((r) => [r.path, r.level])).toEqual([['/api/c', 'ERROR'], ['/api/d', 'INFO']]);
  });
});

describe('세션 시작 → 서버 session_id 로 바뀜', () => {
  it('POST /api/sessions 성공 후 로그는 서버 session_id, 토큰은 어디에도 없음', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
      session_id: 'ef3833f5-a1b3-4f88-b718-833e920dc69c', session_token: 'TOKEN-NEVER-LOG',
    }), { status: 201 })));
    const before = (await import('../logging/session')).getSessionId();
    await api('/api/sessions', { method: 'POST', body: { village_id: 1, trigger: 'touch' } });
    await flush();
    const rows = sent.flat();
    const link = rows.find((r) => r.type === 'session' && r.event === 'server_session');
    expect(link).toMatchObject({ session_id: 'ef3833f5-a1b3-4f88-b718-833e920dc69c', previous_session_id: before });
    expect(JSON.stringify(rows)).not.toContain('TOKEN-NEVER-LOG');
  });
});

describe('screenFlow.js 화면 이동', () => {
  it('버튼·AI·뒤로·처음으로가 각각 구분되고, A-01 복귀 때 세션이 바뀐다', async () => {
    window.history.replaceState({}, '', '/?screen=A-05');
    installScreenLog(getScreenFromUrl);
    goToScreen('D-00');                       // 버튼
    goToScreen('D-01', { keepAudio: true });  // AI가 연 화면
    goBack();                                 // 뒤로
    goToScreen('S-19');                       // Figma 이름으로 열어도 코드(D-01)로 기록
    goToScreen('A-01', { reset: true });      // 처음으로
    await flush();
    const moves = sent.flat().filter((r) => r.type === 'screen');
    expect(moves.map((r) => [r.from, r.to, r.method])).toEqual([
      [null, 'A-05', 'init'],
      ['A-05', 'D-00', 'button'],
      ['D-00', 'D-01', 'ai'],
      ['D-01', 'D-00', 'back'],
      ['D-00', 'D-01', 'button'],
      ['D-01', 'A-01', 'reset'],
    ]);
    const renew = sent.flat().find((r) => r.type === 'session' && r.event === 'renew');
    expect(renew.session_id).not.toBe(moves[0].session_id);
  });
});
