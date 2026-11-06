// @vitest-environment jsdom
// ↑ 이 프로젝트는 테스트 기본 환경이 node 라서(window 없음), 브라우저 흉내(jsdom)를 파일마다 켠다
// src/logging/__tests__/logging.test.js
// 로그 부품 단위 테스트 — npm test 로 실행
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { formatKST } from '../time';
import { maskDeep } from '../mask';
import {
  enqueue, flush, splitBySize, _setSenderForTest, _resetTransportForTest, _peekQueue, _peekBacklog,
} from '../transport';
import { log, setLogContext } from '../logger';
import { beginApiLog, levelForStatus } from '../apiLog';
import { recordScreen, markNavigation, _resetScreenLogForTest } from '../screenLog';
import { handlePointerUp, handleKioskAction, _resetClickLogForTest } from '../clickLog';
import { getSessionId, _resetSessionForTest } from '../session';
import { LOG_CONFIG } from '../config';

// 보낸 묶음을 모아 두는 가짜 전송기
let sent;
beforeEach(() => {
  _resetTransportForTest();
  _resetScreenLogForTest();
  _resetClickLogForTest();
  _resetSessionForTest();
  sessionStorage.clear();
  localStorage.clear();
  sent = [];
  _setSenderForTest(async (batch) => { sent.push(batch); });
  setLogContext({ app: 'kiosk', screen: null });
});

describe('시간 (KST)', () => {
  it('기기 시간대와 상관없이 KST, 밀리초까지', () => {
    // UTC 06:17:32.481 → KST 15:17:32.481
    expect(formatKST(new Date(Date.UTC(2026, 10, 6, 6, 17, 32, 481)))).toBe('2026-11-06 15:17:32.481');
  });
  it('자정을 넘기면 날짜도 KST 기준으로 바뀐다', () => {
    // UTC 11/06 15:00 → KST 11/07 00:00
    expect(formatKST(new Date(Date.UTC(2026, 10, 6, 15, 0, 0, 5)))).toBe('2026-11-07 00:00:00.005');
  });
  it('로그 줄의 client_time 모양', () => {
    const e = log('INFO', 'session', {});
    expect(e.client_time).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{3}$/);
  });
  it('모든 줄 맨 앞에 role: "FE"', () => {
    const e = log('ERROR', 'error', { message: 'x' });
    expect(Object.keys(e)[0]).toBe('role');
    expect(e.role).toBe('FE');
  });
});

describe('개인정보 제외 (가리지 않고 뺀다)', () => {
  it('토큰·PIN·생년월일·전화·이름·발화 항목은 아예 빠진다', () => {
    const out = maskDeep({
      session_token: 'abc', Authorization: 'Bearer x', pin: '1234', birth_date: '19500101',
      phone: '010-1234-5678', name: '홍길동', 'X-Kiosk-Key': 'k',
      text: '배추 두 포기 주세요', transcript: '...', heard_text: '...',
      screen_name: '홈 메뉴', target: 'D-01_담기_버튼', session_id: 'ef3833f5',
    });
    expect(out).toEqual({ screen_name: '홈 메뉴', target: 'D-01_담기_버튼', session_id: 'ef3833f5' });
  });
  it('문장 안에 섞인 토큰·전화번호는 [제외]로', () => {
    expect(maskDeep('Bearer eyJ.abc 와 01012345678')).toBe('[제외] 와 [제외]');
  });
  it('긴 문자열은 자른다', () => {
    expect(maskDeep('a'.repeat(5000)).length).toBeLessThan(LOG_CONFIG.maxStringLength + 10);
  });
  it('원본은 바꾸지 않는다', () => {
    const src = { token: 't' };
    maskDeep(src);
    expect(src.token).toBe('t');
  });
});

describe('모으는 통 + 보내기', () => {
  it('20개가 차면 바로 보낸다', async () => {
    for (let i = 0; i < 20; i += 1) enqueue({ i });
    await Promise.resolve();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toHaveLength(20);
    expect(_peekQueue()).toHaveLength(0);
  });
  it('보내기 실패하면 보관함에, 다음 번에 보관함부터 순서대로 보낸다', async () => {
    _setSenderForTest(async () => { throw new Error('끊김'); });
    enqueue({ n: 1 }); enqueue({ n: 2 });
    await flush();
    expect(_peekBacklog().map((x) => x.n)).toEqual([1, 2]);

    _setSenderForTest(async (b) => { sent.push(b); });
    enqueue({ n: 3 });
    await flush();
    expect(sent.flat().map((x) => x.n)).toEqual([1, 2, 3]);
    expect(_peekBacklog()).toEqual([]);
  });
  it('보관함은 500개까지만 (오래된 것부터 버림)', async () => {
    _setSenderForTest(async () => { throw new Error('끊김'); });
    for (let i = 0; i < 600; i += 1) { enqueue({ n: i }); }
    await flush();
    const b = _peekBacklog();
    expect(b).toHaveLength(LOG_CONFIG.backlogMax);
    expect(b[b.length - 1].n).toBe(599);
  });
  it('4xx(주소 없음 404 등)는 보관하지 않고 버린다, 429·5xx는 보관', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    _setSenderForTest(async () => { throw Object.assign(new Error('x'), { status: 404 }); });
    enqueue({ n: 1 });
    await flush();
    expect(_peekBacklog()).toEqual([]);
    _setSenderForTest(async () => { throw Object.assign(new Error('x'), { status: 503 }); });
    enqueue({ n: 2 });
    await flush();
    expect(_peekBacklog().map((x) => x.n)).toEqual([2]);
    warn.mockRestore();
  });
  it('60KB 넘으면 쪼갠다 (keepalive 한도)', () => {
    const items = Array.from({ length: 30 }, () => ({ s: 'x'.repeat(5000) }));
    const chunks = splitBySize(items);
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) expect(JSON.stringify({ logs: c }).length).toBeLessThanOrEqual(LOG_CONFIG.maxBatchBytes);
    expect(chunks.flat()).toHaveLength(30);
  });
});

describe('API 기록', () => {
  it('등급 기준', () => {
    expect(levelForStatus(200)).toBe('INFO');
    expect(levelForStatus(404)).toBe('WARN');
    expect(levelForStatus(500)).toBe('ERROR');
    expect(levelForStatus(0, 'NETWORK')).toBe('ERROR');
    expect(levelForStatus(0, 'ABORTED')).toBe('INFO');
  });
  it('요청 ID·경로(쿼리 제외)·걸린 시간을 남긴다', async () => {
    const a = beginApiLog({ method: 'post', path: '/api/market?phone=01012345678' });
    expect(a.requestId).toMatch(/^r-[0-9a-f]{12}$/);
    a.end(201);
    a.end(201); // 두 번 불러도 한 줄
    await flush();
    const rows = sent.flat();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ type: 'api', level: 'INFO', method: 'POST', path: '/api/market', status: 201, request_id: a.requestId });
    expect(typeof rows[0].duration_ms).toBe('number');
  });
  it('X-Trace-Id가 있으면 trace_id로 같이 남긴다', async () => {
    beginApiLog({ method: 'POST', path: '/api/ai/turn', traceId: 't-123' }).end(200);
    await flush();
    expect(sent.flat()[0]).toMatchObject({ trace_id: 't-123', path: '/api/ai/turn' });
  });
  it('/api/logs 는 기록하지 않는다 (무한 반복 방지)', async () => {
    const a = beginApiLog({ method: 'POST', path: '/api/logs' });
    a.end(204);
    await flush();
    expect(sent.flat()).toHaveLength(0);
  });
  it('실패는 code·next_action만, details·sentences는 남기지 않는다', async () => {
    beginApiLog({ path: '/api/x' }).fail({ status: 409, code: 'CONFLICT', nextAction: 'reload', details: { name: '홍' }, sentences: ['a'] });
    await flush();
    const r = sent.flat()[0];
    expect(r).toMatchObject({ level: 'WARN', error_code: 'CONFLICT', next_action: 'reload', status: 409 });
    expect(r.details).toBeUndefined();
    expect(r.sentences).toBeUndefined();
  });
});

describe('화면 이동 + 세션', () => {
  it('출발→도착·이동 방식·체류 시간·화면 이름', async () => {
    recordScreen('A-05', 'init');
    markNavigation('button');
    recordScreen('D-00', 'button');
    await flush();
    const rows = sent.flat().filter((r) => r.type === 'screen');
    expect(rows[1]).toMatchObject({ from: 'A-05', from_name: '홈 메뉴', to: 'D-00', to_name: '공동구매 첫 화면', method: 'button' });
    expect(typeof rows[1].dwell_ms).toBe('number');
  });
  it('같은 화면이면 기록하지 않는다', async () => {
    recordScreen('A-05', 'init');
    recordScreen('A-05', 'button');
    await flush();
    expect(sent.flat().filter((r) => r.type === 'screen')).toHaveLength(1);
  });
  it('대기 화면(A-01)으로 돌아오면 세션 ID가 바뀐다. 이동 기록은 이전 세션에 남는다', async () => {
    recordScreen('A-05', 'init');
    const before = getSessionId();
    recordScreen('A-01', 'reset');
    const after = getSessionId();
    expect(after).not.toBe(before);
    await flush();
    const rows = sent.flat();
    const move = rows.find((r) => r.type === 'screen' && r.to === 'A-01');
    expect(move.session_id).toBe(before);
    const renew = rows.find((r) => r.type === 'session' && r.event === 'renew');
    expect(renew).toMatchObject({ session_id: after, previous_session_id: before });
  });
  it('이후 로그에는 지금 화면이 붙는다', () => {
    recordScreen('D-01', 'init');
    expect(log('INFO', 'click', {}).screen).toBe('D-01');
  });
});

describe('클릭', () => {
  const press = (el, pointerType = 'touch') => handlePointerUp({ target: el, pointerType });

  it('이름표 붙은 것만, 안쪽을 눌러도 가장 가까운 이름표로', async () => {
    document.body.innerHTML = '<button data-log="D-01_담기_버튼"><span id="in">담기</span></button><div id="plain">x</div>';
    press(document.getElementById('in'));
    press(document.getElementById('plain'));
    await flush();
    const rows = sent.flat();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ type: 'click', target: 'D-01_담기_버튼', input: 'touch' });
    expect(JSON.stringify(rows[0])).not.toContain('담기"'); // 버튼 글자는 안 남김(이름표만)
  });
  it('0.4초 안에 같은 것을 또 누르면 한 번으로', async () => {
    document.body.innerHTML = '<button data-log="A_B_C">x</button>';
    const b = document.querySelector('button');
    press(b); press(b);
    await flush();
    expect(sent.flat()).toHaveLength(1);
  });
  it('kiosk-action 이벤트는 "화면코드_버튼이름"으로', async () => {
    setLogContext({ screen: 'A-05' });
    handleKioskAction({ detail: { label: '공동구매' } });
    handleKioskAction({ detail: { foo: 1 } }); // 모양이 다르면 무시
    await flush();
    expect(sent.flat()).toEqual([expect.objectContaining({ target: 'A-05_공동구매', source: 'kiosk-action' })]);
  });
});

describe('안전장치', () => {
  it('로그 중 오류가 나도 앱으로 던지지 않는다', () => {
    const bad = {}; Object.defineProperty(bad, 'x', { get() { throw new Error('boom'); }, enumerable: true });
    expect(() => log('INFO', 'click', bad)).not.toThrow();
  });
});

// vi 사용 표시 (린트용)
void vi;
