// src/logging/mask.js
// ─────────────────────────────────────────────────────────────
// 개인정보 제외 필터 — 로그가 통에 들어가기 직전의 "마지막 검문소".
// 각 수집 장치가 조심하더라도, 실수로 들어간 값까지 여기서 한 번 더 거른다.
// ★ 11/06 결정: *** 로 가리지 않고 항목 자체를 "뺀다" (BE 요청 7번)
//   - 키 이름이 민감하면 → 그 항목을 로그에서 지운다
//   - 문장 안에 섞인 토큰·전화번호 → [제외] 로 바꾼다 (문장은 통째로 지울 수 없어서)
// ─────────────────────────────────────────────────────────────
import { LOG_CONFIG } from './config';

const REMOVED = '[제외]'; // 문장 안에 섞인 값만 이걸로 바꾼다

// 항목 이름(키)에 이 단어가 들어가면 그 항목을 뺀다 (대소문자·_·- 무시)
//  - 비밀값: 토큰·키·비밀번호·PIN
//  - 개인정보: 생년월일·전화·연락처·얼굴·음성
//  - ★ 어르신 발화(말한 내용): text·transcript·utterance·speech·stt (BE 요청 7번)
const SECRET_KEY_PATTERN =
  /token|authorization|password|passwd|secret|apikey|kioskkey|cookie|^pin$|pincode|birth|phone|mobile|contact|faceembedding|embedding|audio|^text$|transcript|utterance|speech|^stt|heard|sentence/;

// 이름처럼 "정확히 이 키"일 때만 가리는 것 (screen_name 같은 건 가리면 안 되므로 따로 둔다)
const EXACT_SECRET_KEYS = new Set(['name', 'membername', 'username', 'realname', 'address']);

// 값 안에 섞여 들어온 민감한 모양 (에러 메시지 등)
const VALUE_PATTERNS = [
  [/Bearer\s+[A-Za-z0-9._~+/=-]+/g, REMOVED],          // 토큰
  [/01[016789]-?\d{3,4}-?\d{4}/g, REMOVED],            // 휴대폰 번호
];

const normKey = (k) => String(k).toLowerCase().replace(/[_\-\s]/g, '');

function isSecretKey(key) {
  const k = normKey(key);
  return EXACT_SECRET_KEYS.has(k) || SECRET_KEY_PATTERN.test(k);
}

function maskString(str) {
  let out = str;
  for (const [re, rep] of VALUE_PATTERNS) out = out.replace(re, rep);
  // 너무 긴 문자열(스택 등)은 자른다
  const max = LOG_CONFIG.maxStringLength;
  return out.length > max ? out.slice(0, max) + '…(잘림)' : out;
}

/**
 * 객체·배열을 깊이 돌면서 민감한 항목을 뺀 "복사본"을 돌려준다 (원본은 건드리지 않음)
 * @param {*} value
 * @param {number} depth 너무 깊은 객체는 더 들어가지 않는다 (무한 반복 방지)
 */
export function maskDeep(value, depth = 0) {
  if (depth > 6) return '[너무 깊음]';
  if (typeof value === 'string') return maskString(value);
  if (Array.isArray(value)) return value.slice(0, 50).map((v) => maskDeep(v, depth + 1));
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (isSecretKey(k)) continue;          // ★ 민감한 항목은 아예 넣지 않는다
      out[k] = maskDeep(v, depth + 1);
    }
    return out;
  }
  return value; // 숫자·불리언·null은 그대로
}
