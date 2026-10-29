// src/mocks/browser.js
// 개발 모드에서만 목 서버를 켠다. build 결과에는 들어가지 않는다.
import { setupWorker } from 'msw/browser';
import { handlers } from './handlers';
// 관리자 화면(/admin) 가짜 서버 — 시험 계정 dev·gov·head·mart (adminHandlers.js 맨 위 참고). 10/27
import { adminHandlers } from './adminHandlers';

export const worker = setupWorker(...handlers, ...adminHandlers);
