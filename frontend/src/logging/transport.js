// src/logging/transport.js
// ─────────────────────────────────────────────────────────────
// 로그를 "통"에 모았다가 한꺼번에 보낸다.
//  - 5초마다, 또는 20개가 차면 보낸다
//  - 화면을 닫거나 숨길 때(pagehide·visibilitychange) 남은 로그를 바로 보낸다
//  - 인터넷이 끊겨 실패하면 localStorage에 보관했다가 다시 연결되면 보낸다 (최대 500개)
//
// ★ api()를 거치지 않고 fetch를 직접 쓴다. api()를 거치면
//   ① 로그 보내기가 다시 API 로그로 찍혀 무한 반복되고
//   ② 401이 나면 kiosk-session-invalid가 터져 사용자 세션이 끊길 수 있다.
// ★ sendBeacon 대신 fetch(keepalive)를 쓴다. sendBeacon은 헤더(X-Kiosk-Key)를 못 붙인다.
// ─────────────────────────────────────────────────────────────
import { LOG_CONFIG, getLogHeaders } from './config';

let queue = [];          // 아직 안 보낸 로그
let timer = null;        // 5초 타이머
let sending = false;     // 보내는 중이면 겹쳐 보내지 않는다
let inflight = null;     // 지금 보내는 중인 작업 (끝나면 이어서 한 번 더 보낸다)
let sender = defaultSender; // 테스트에서 바꿔 끼울 수 있게 변수로 둔다

// ── 실제로 보내는 함수 ────────────────────────────────────────
async function defaultSender(batch, { keepalive = false } = {}) {
  if (LOG_CONFIG.sendMode === 'off') return;
  if (LOG_CONFIG.sendMode === 'console') {
    // 창구가 없을 때 임시 — 콘솔에 표로 보여준다
    console.groupCollapsed(`[log] ${batch.length}건`);
    console.table(batch.map(({ client_time, level, type, screen, ...rest }) =>
      ({ client_time, level, type, screen, ...rest })));
    console.groupEnd();
    return;
  }
  const res = await fetch(LOG_CONFIG.endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...getLogHeaders() },
    body: JSON.stringify({ logs: batch }), // 보내는 모양: { logs: [ {...}, {...} ] }
    keepalive,                             // 화면이 닫히는 중에도 끝까지 보낸다
  });
  if (!res.ok) throw Object.assign(new Error(`로그 전송 실패 HTTP ${res.status}`), { status: res.status });
}

// 같은 경고를 계속 찍지 않도록 한 번만
const warned = new Set();
function warnOnce(msg) {
  if (warned.has(msg)) return;
  warned.add(msg);
  console.warn(msg);
}

// ── 크기 제한에 맞게 쪼개기 (keepalive는 64KB 한도) ────────────
export function splitBySize(items, maxBytes = LOG_CONFIG.maxBatchBytes) {
  const chunks = [];
  let chunk = [];
  let size = 12; // {"logs":[]} 껍데기 크기
  for (const item of items) {
    const s = JSON.stringify(item).length + 1;
    if (chunk.length && size + s > maxBytes) { chunks.push(chunk); chunk = []; size = 12; }
    chunk.push(item);
    size += s;
  }
  if (chunk.length) chunks.push(chunk);
  return chunks;
}

// ── 끊겼을 때 보관함 (localStorage) ──────────────────────────
function readBacklog() {
  try { return JSON.parse(localStorage.getItem(LOG_CONFIG.backlogStorageKey) || '[]'); }
  catch { return []; }
}
function writeBacklog(items) {
  try {
    // 넘치면 오래된 것부터 버린다
    const kept = items.slice(-LOG_CONFIG.backlogMax);
    localStorage.setItem(LOG_CONFIG.backlogStorageKey, JSON.stringify(kept));
  } catch { /* 저장 공간이 꽉 찼으면 포기 — 로그 때문에 앱이 멈추면 안 된다 */ }
}
function clearBacklog() {
  try { localStorage.removeItem(LOG_CONFIG.backlogStorageKey); } catch { /* 무시 */ }
}

// ── 공개 함수 ─────────────────────────────────────────────────

/** 로그 한 줄을 통에 넣는다. 20개가 차면 바로 보낸다 */
export function enqueue(entry) {
  queue.push(entry);
  if (queue.length >= LOG_CONFIG.batchSize) flush();
}

/**
 * 통을 비우며 보낸다. 실패하면 보관함으로 옮긴다.
 * @param {{keepalive?: boolean}} opt 화면이 닫히는 중이면 keepalive: true
 */
export async function flush({ keepalive = false } = {}) {
  // 보내는 중이면 겹쳐 보내지 않고, 지금 것이 끝난 뒤 이어서 보낸다
  // (화면이 닫히는 중(keepalive)이면 기다릴 시간이 없으니 바로 보낸다)
  if (sending && !keepalive) return inflight?.then(() => flush());
  inflight = doFlush(keepalive);
  return inflight;
}

async function doFlush(keepalive) {
  // 보관함에 밀린 것 + 지금 통에 있는 것을 같이 보낸다 (시간 순서 유지)
  const backlog = readBacklog();
  const batch = [...backlog, ...queue];
  queue = [];
  if (!batch.length) return;
  clearBacklog();

  sending = true;
  const chunks = splitBySize(batch);
  try {
    for (let i = 0; i < chunks.length; i += 1) {
      try {
        await sender(chunks[i], { keepalive });
      } catch (err) {
        // 4xx(404 주소 없음·401 키 틀림·413 너무 큼)는 다시 보내도 똑같이 실패한다 → 이 묶음은 버린다.
        // 429(너무 자주 보냄)·5xx·인터넷 끊김은 잠깐 뒤 다시 보낼 가치가 있다 → 보관함으로.
        const st = err?.status;
        if (st >= 400 && st < 500 && st !== 429) {
          warnOnce(`[log] /api/logs 가 ${st} 로 거절해서 로그 ${chunks[i].length}건을 버렸어요`);
          continue;
        }
        // 이번 묶음부터 끝까지 보관함에 넣고 멈춘다 (다음 기회에 다시)
        // 그사이 다른 전송이 보관함에 넣은 게 있으면 지우지 않고 뒤에 이어 붙인다
        writeBacklog([...chunks.slice(i).flat(), ...readBacklog()]);
        return;
      }
    }
  } finally {
    sending = false;
  }
}

/** 타이머·화면 닫힘·인터넷 복구 감시를 시작한다 (앱 시작 때 한 번) */
export function startTransport() {
  if (timer) return;
  timer = setInterval(() => flush(), LOG_CONFIG.flushIntervalMs);
  // 화면을 닫거나 다른 탭으로 숨을 때 남은 로그를 보낸다
  window.addEventListener('pagehide', () => flush({ keepalive: true }));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flush({ keepalive: true });
  });
  // 인터넷이 다시 연결되면 밀린 로그를 보낸다
  window.addEventListener('online', () => flush());
}

// ── 테스트 전용 ───────────────────────────────────────────────
export function _setSenderForTest(fn) { sender = fn || defaultSender; }
export function _resetTransportForTest() {
  queue = []; sending = false; inflight = null;
  if (timer) { clearInterval(timer); timer = null; }
  clearBacklog();
}
export const _peekQueue = () => [...queue];
export const _peekBacklog = () => readBacklog();
