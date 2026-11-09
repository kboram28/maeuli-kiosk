// src/mocks/logHandlers.js
// ─────────────────────────────────────────────────────────────
// [로그] MSW 가짜 창구 — 백엔드 /api/logs 가 준비되기 전, 또는 VITE_USE_MOCK=true 일 때.
// 받은 로그를 브라우저 콘솔에 표로 보여 주고 204(내용 없음)로 답한다.
// ※ MSW는 브라우저 안에서 도는 가짜 서버라 파일(logs/front/)에는 저장하지 못한다.
//
// 연결 방법: 기존 handlers 배열에 펼쳐 넣는다
//   import { logHandlers } from './logHandlers';
//   export const handlers = [ ...logHandlers, ...기존핸들러 ];
// ─────────────────────────────────────────────────────────────
import { http, HttpResponse } from 'msw';

export const logHandlers = [
  http.post('/api/logs', async ({ request }) => {
    const body = await request.json().catch(() => null);
    const logs = Array.isArray(body?.logs) ? body.logs : [];
    console.groupCollapsed(`[MSW] /api/logs ${logs.length}건 받음`);
    console.table(logs.map(({ client_time, level, type, screen, ...rest }) => ({
      client_time, level, type, screen, 내용: JSON.stringify(rest),
    })));
    console.groupEnd();
    return new HttpResponse(null, { status: 204 });
  }),
];
