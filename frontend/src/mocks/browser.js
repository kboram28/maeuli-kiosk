// src/mocks/browser.js
// 개발 모드에서만 목 서버를 켠다. build 결과에는 들어가지 않는다.
import { setupWorker } from 'msw/browser';
import { handlers } from './handlers';

export const worker = setupWorker(...handlers);
