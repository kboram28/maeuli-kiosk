// src/logging/logger.js
// ─────────────────────────────────────────────────────────────
// 로그 한 줄을 만드는 공통 함수. 팀원 모두 "이 함수만" 써서 로그를 남긴다.
// 사용하는 쪽은 type(종류)과 내용만 넘기면, 공통 항목은 자동으로 채워진다.
//
//   logger.info('click', { target: 'D-01_담기_버튼' })
//
// 자동으로 붙는 공통 항목 (키 이름은 BE와 같은 snake_case)
//   role         항상 "FE" — BE 로그의 [BE]·[AI]·[SYS] 와 같은 역할 표시. "FE"로 검색하면 프론트 로그만 나온다
//   client_time  기기 시각 KST "2026-11-06 15:17:32.481"  (server_time은 BE가 받을 때 붙인다)
//   level        INFO / WARN / ERROR
//   session_id   익명 세션 번호
//   app          kiosk / admin / operator
//   app_version  커밋 번호
//   screen       지금 화면 코드 (A-05 등)
// ─────────────────────────────────────────────────────────────
import { LOG_CONFIG } from './config';
import { nowKST } from './time';
import { getSessionId } from './session';
import { maskDeep } from './mask';
import { enqueue } from './transport';

// 지금 어느 앱·화면인지 기억해 둔다 (에러·클릭 로그에 같이 남기려고)
const context = { app: 'kiosk', screen: null };
export const setLogContext = (patch) => Object.assign(context, patch);
export const getLogContext = () => ({ ...context });

/**
 * 로그 한 줄 남기기
 * @param {'INFO'|'WARN'|'ERROR'} level
 * @param {'session'|'screen'|'click'|'api'|'error'} type 로그 종류
 * @param {object} data 종류별 내용
 */
export function log(level, type, data = {}) {
  try {
    const entry = maskDeep({
      role: 'FE',                // 역할 표시 (맨 앞에 둬서 파일을 열면 바로 보이게)
      client_time: nowKST(),
      level,
      type,
      session_id: getSessionId(),
      app: context.app,
      app_version: LOG_CONFIG.appVersion,
      screen: context.screen,
      ...data,
    });
    if (LOG_CONFIG.echoToConsole) console.debug('[log]', entry);
    enqueue(entry);
    return entry;
  } catch {
    // ★ 로그를 남기다 오류가 나도 앱은 절대 멈추면 안 된다
    return null;
  }
}

export const logger = {
  info: (type, data) => log('INFO', type, data),
  warn: (type, data) => log('WARN', type, data),
  error: (type, data) => log('ERROR', type, data),
};
