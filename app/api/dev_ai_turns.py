# ============================================================
# [AI 추가] 261021 개발용 대화 기록 보기 (app/ai/turn_log.py 가 남긴 logs/ai_turns_*.jsonl)
#   GET /api/dev/ai-turns        브라우저에서 여는 보기 페이지 (말한 내용 → 라우팅 → 응답 → 시간, 행을 누르면 상세)
#   GET /api/dev/ai-turns/data   기록 JSON. 헤더 X-Log-Key 가 서버 .env 의 AI_TURN_LOG_KEY 와 같아야 한다.
# 서버에 접속하지 않아도 팀원 누구나 maeuli.kr 에서 test-face-live.bat 으로 시험한 기록을 볼 수 있게 만든 것.
# 사용자 발화가 담겨 있어서 AI_TURN_LOG_KEY 가 비어 있으면 이 API 는 없는 것처럼(404) 동작한다.
# ============================================================
import json
import re
import secrets
from datetime import datetime

from fastapi import APIRouter, Header, Query
from fastapi.responses import HTMLResponse

from app.ai.turn_log import KST, LOG_DIR
from app.core.config import settings
from app.core.errors import AppError

router = APIRouter(prefix="/dev", tags=["dev"])

_DATE_RE = re.compile(r"^\d{8}$")


def _check_key(key: str | None) -> None:
    if not settings.ai_turn_log_key:
        raise AppError("RESOURCE_NOT_FOUND", 404, "찾을 수 없음", "none")
    if not key or not secrets.compare_digest(key, settings.ai_turn_log_key):
        raise AppError("PERMISSION_DENIED", 403, "기록 보기 키가 맞지 않음", "none")


def _read(path, limit: int) -> list[dict]:
    if not path.exists():
        return []
    with path.open(encoding="utf-8") as f:
        lines = f.readlines()[-limit:]
    rows = []
    for line in lines:
        try:
            rows.append(json.loads(line))
        except ValueError:
            pass
    return rows


@router.get("/ai-turns/data", summary="개발용 대화 기록 (JSON)")
def ai_turns_data(
    date: str | None = Query(None, description="YYYYMMDD. 비우면 오늘(한국 시간)"),
    limit: int = Query(300, ge=1, le=3000, description="최근 몇 줄"),
    detail: bool = Query(False, description="true 면 chat 의 상세 실행 기록(_detail.jsonl)"),
    x_log_key: str | None = Header(None),
):
    _check_key(x_log_key)
    day = date or datetime.now(KST).strftime("%Y%m%d")
    if not _DATE_RE.match(day):
        raise AppError("VALIDATION_FAILED", 400, "date 는 YYYYMMDD", "none")
    name = f"ai_turns_{day}_detail.jsonl" if detail else f"ai_turns_{day}.jsonl"
    return {"date": day, "rows": _read(LOG_DIR / name, limit)}


@router.get("/ai-turns", response_class=HTMLResponse, summary="개발용 대화 기록 보기 페이지")
def ai_turns_page():
    if not settings.ai_turn_log_key:
        raise AppError("RESOURCE_NOT_FOUND", 404, "찾을 수 없음", "none")
    return _PAGE


_PAGE = """<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>대화 기록 (개발용)</title>
<style>
  body { font-family: system-ui, sans-serif; margin: 16px; font-size: 14px; }
  .bar { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin-bottom: 12px; }
  input, button { font-size: 14px; padding: 6px 10px; }
  table { border-collapse: collapse; width: 100%; }
  th, td { border-bottom: 1px solid #ddd; padding: 6px 8px; text-align: left; vertical-align: top; }
  th { background: #f5f5f5; position: sticky; top: 0; }
  td.text { white-space: pre-wrap; max-width: 420px; }
  tr.chat { cursor: pointer; }
  tr.chat:hover { background: #f0f7ff; }
  tr.err td { background: #fff1f2; }
  .kind { font-weight: 600; }
  .stt { color: #0369a1; } .chat-k { color: #15803d; } .tts { color: #7c3aed; }
  pre { white-space: pre-wrap; background: #f8f8f8; padding: 8px; margin: 0; max-height: 600px; overflow: auto; }
  .muted { color: #888; }
</style>
</head>
<body>
  <h2>대화 기록 (개발용)</h2>
  <div class="bar">
    <input id="key" type="password" placeholder="기록 보기 키">
    <input id="date" placeholder="YYYYMMDD (비우면 오늘)" size="20">
    <button id="load">불러오기</button>
    <label><input type="checkbox" id="auto"> 5초마다 새로고침</label>
    <span id="status" class="muted"></span>
  </div>
  <p class="muted">한 번의 명령은 stt(알아들은 말) → chat(라우팅·응답) → tts(읽은 문장) 순서로 쌓인다. chat 행을 누르면 노드별 상세가 열린다.
  tts 는 세션을 받지 않아서 바로 앞 chat 과 시각으로 맞춰 본다. 위가 최신.</p>
  <table>
    <thead><tr><th>시각</th><th>단계</th><th>세션</th><th>내용</th><th>라우팅</th><th>응답 / 읽은 문장</th><th>시간(ms)</th><th>오류</th></tr></thead>
    <tbody id="rows"></tbody>
  </table>
<script>
const $ = (id) => document.getElementById(id);
try { $('key').value = localStorage.getItem('aiTurnKey') || ''; } catch (e) {}
let details = null, timer = null;

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const fmtMs = (ms) => ms == null ? '' : (typeof ms === 'object'
  ? Object.entries(ms).map(([k, v]) => k + ' ' + v).join('\\n') : String(ms));

async function fetchRows(detail) {
  const q = new URLSearchParams({ limit: 1000 });
  if ($('date').value.trim()) q.set('date', $('date').value.trim());
  if (detail) q.set('detail', 'true');
  const res = await fetch('/api/dev/ai-turns/data?' + q, { headers: { 'X-Log-Key': $('key').value } });
  if (!res.ok) throw new Error(res.status === 403 ? '키가 맞지 않아요' : '불러오기 실패 ' + res.status);
  return (await res.json()).rows;
}

function render(rows) {
  $('rows').innerHTML = rows.slice().reverse().map((r) => {
    const content = r.kind === 'chat' ? r.message : r.text;
    const route = r.kind === 'chat'
      ? [r.selected_agent, r.intent, r.action, r.screen && '화면 ' + r.screen].filter(Boolean).join(' / ')
        + (r.node_path ? '\\n' + r.node_path : '') + (r.model_calls && r.model_calls !== '-' ? '\\n' + r.model_calls : '')
      : r.kind === 'stt' ? (r.audio_sec != null ? '녹음 ' + r.audio_sec + 's' : '') : (r.audio_ms != null ? '음성 ' + r.audio_ms + 'ms' : '');
    const out = r.kind === 'chat' ? (r.response || '') + (r.speech_sentences ? '\\n[읽기] ' + r.speech_sentences.join(' ') : '') : '';
    const err = [r.error, ...(r.trace_errors || [])].filter(Boolean).join('\\n');
    const kindCls = r.kind === 'chat' ? 'chat-k' : r.kind;
    return `<tr class="${r.kind === 'chat' ? 'chat' : ''} ${err ? 'err' : ''}" data-ts="${esc(r.ts)}">
      <td>${esc((r.ts || '').slice(11, 23))}</td><td class="kind ${kindCls}">${esc(r.kind)}</td>
      <td>${esc((r.session_id || '').slice(0, 8))}</td><td class="text">${esc(content)}</td>
      <td class="text">${esc(route)}</td><td class="text">${esc(out)}</td>
      <td class="text">${esc(fmtMs(r.ms))}</td><td class="text">${esc(err)}</td></tr>`;
  }).join('');
}

async function load() {
  try { localStorage.setItem('aiTurnKey', $('key').value); } catch (e) {}
  $('status').textContent = '불러오는 중…';
  try {
    render(await fetchRows(false));
    details = null;
    $('status').textContent = '마지막 갱신 ' + new Date().toLocaleTimeString();
  } catch (e) { $('status').textContent = e.message; }
}

$('rows').addEventListener('click', async (ev) => {
  const tr = ev.target.closest('tr.chat');
  if (!tr) return;
  if (tr.nextElementSibling && tr.nextElementSibling.classList.contains('detail')) { tr.nextElementSibling.remove(); return; }
  try {
    details = details || await fetchRows(true);
    const d = details.find((x) => x.ts === tr.dataset.ts);
    tr.insertAdjacentHTML('afterend', `<tr class="detail"><td colspan="8"><pre>${esc(d ? JSON.stringify(d.runs, null, 2) : '상세 기록 없음')}</pre></td></tr>`);
  } catch (e) { $('status').textContent = e.message; }
});
$('load').onclick = load;
$('auto').onchange = () => { clearInterval(timer); if ($('auto').checked) timer = setInterval(load, 5000); };
if ($('key').value) load();
</script>
</body>
</html>
"""

# ============================================================
# [AI 추가] 261021 개발용 대화 기록 보기 (app/ai/turn_log.py 가 남긴 logs/ai_turns_*.jsonl)
#   GET /api/dev/ai-turns        브라우저에서 여는 보기 페이지 (말한 내용 → 라우팅 → 응답 → 시간, 행을 누르면 상세)
#   GET /api/dev/ai-turns/data   기록 JSON
# 서버에 접속하지 않아도 팀원 누구나 maeuli.kr 에서 test-face-live.bat 으로 시험한 기록을 볼 수 있게 만든 것.
# 키 없이 열려 있으므로, 기록을 끄면(AI_TURN_LOG=false) 이 API 도 없는 것처럼(404) 동작한다.
# ============================================================
import json
import re
from datetime import datetime

from fastapi import APIRouter, Query
from fastapi.responses import HTMLResponse

from app.ai.turn_log import KST, LOG_DIR
from app.core.config import settings
from app.core.errors import AppError

router = APIRouter(prefix="/dev", tags=["dev"])

_DATE_RE = re.compile(r"^\d{8}$")


def _check_enabled() -> None:
    if not settings.ai_turn_log:
        raise AppError("RESOURCE_NOT_FOUND", 404, "찾을 수 없음", "none")


def _read(path, limit: int) -> list[dict]:
    if not path.exists():
        return []
    with path.open(encoding="utf-8") as f:
        lines = f.readlines()[-limit:]
    rows = []
    for line in lines:
        try:
            rows.append(json.loads(line))
        except ValueError:
            pass
    return rows


@router.get("/ai-turns/data", summary="개발용 대화 기록 (JSON)")
def ai_turns_data(
    date: str | None = Query(None, description="YYYYMMDD. 비우면 오늘(한국 시간)"),
    limit: int = Query(300, ge=1, le=3000, description="최근 몇 줄"),
    detail: bool = Query(False, description="true 면 chat 의 상세 실행 기록(_detail.jsonl)"),
):
    _check_enabled()
    day = date or datetime.now(KST).strftime("%Y%m%d")
    if not _DATE_RE.match(day):
        raise AppError("VALIDATION_FAILED", 400, "date 는 YYYYMMDD", "none")
    name = f"ai_turns_{day}_detail.jsonl" if detail else f"ai_turns_{day}.jsonl"
    return {"date": day, "rows": _read(LOG_DIR / name, limit)}


@router.get("/ai-turns", response_class=HTMLResponse, summary="개발용 대화 기록 보기 페이지")
def ai_turns_page():
    _check_enabled()
    return _PAGE


_PAGE = """<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>대화 기록 (개발용)</title>
<style>
  body { font-family: system-ui, sans-serif; margin: 16px; font-size: 14px; }
  .bar { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin-bottom: 12px; }
  input, button { font-size: 14px; padding: 6px 10px; }
  table { border-collapse: collapse; width: 100%; }
  th, td { border-bottom: 1px solid #ddd; padding: 6px 8px; text-align: left; vertical-align: top; }
  th { background: #f5f5f5; position: sticky; top: 0; }
  td.text { white-space: pre-wrap; max-width: 420px; }
  tr.chat { cursor: pointer; }
  tr.chat:hover { background: #f0f7ff; }
  tr.err td { background: #fff1f2; }
  .kind { font-weight: 600; }
  .stt { color: #0369a1; } .chat-k { color: #15803d; } .tts { color: #7c3aed; }
  pre { white-space: pre-wrap; background: #f8f8f8; padding: 8px; margin: 0; max-height: 600px; overflow: auto; }
  .muted { color: #888; }
</style>
</head>
<body>
  <h2>대화 기록 (개발용)</h2>
  <div class="bar">
    <input id="date" placeholder="YYYYMMDD (비우면 오늘)" size="20">
    <button id="load">불러오기</button>
    <label><input type="checkbox" id="auto"> 5초마다 새로고침</label>
    <span id="status" class="muted"></span>
  </div>
  <p class="muted">한 번의 명령은 stt(알아들은 말) → chat(라우팅·응답) → tts(읽은 문장) 순서로 쌓인다. chat 행을 누르면 노드별 상세가 열린다.
  tts 는 세션을 받지 않아서 바로 앞 chat 과 시각으로 맞춰 본다. 위가 최신.</p>
  <table>
    <thead><tr><th>시각</th><th>단계</th><th>세션</th><th>내용</th><th>라우팅</th><th>응답 / 읽은 문장</th><th>시간(ms)</th><th>오류</th></tr></thead>
    <tbody id="rows"></tbody>
  </table>
<script>
const $ = (id) => document.getElementById(id);
let details = null, timer = null;

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const fmtMs = (ms) => ms == null ? '' : (typeof ms === 'object'
  ? Object.entries(ms).map(([k, v]) => k + ' ' + v).join('\\n') : String(ms));

async function fetchRows(detail) {
  const q = new URLSearchParams({ limit: 1000 });
  if ($('date').value.trim()) q.set('date', $('date').value.trim());
  if (detail) q.set('detail', 'true');
  const res = await fetch('/api/dev/ai-turns/data?' + q);
  if (!res.ok) throw new Error('불러오기 실패 ' + res.status);
  return (await res.json()).rows;
}

function render(rows) {
  $('rows').innerHTML = rows.slice().reverse().map((r) => {
    const content = r.kind === 'chat' ? r.message : r.text;
    const route = r.kind === 'chat'
      ? [r.selected_agent, r.intent, r.action, r.screen && '화면 ' + r.screen].filter(Boolean).join(' / ')
        + (r.node_path ? '\\n' + r.node_path : '') + (r.model_calls && r.model_calls !== '-' ? '\\n' + r.model_calls : '')
      : r.kind === 'stt' ? (r.audio_sec != null ? '녹음 ' + r.audio_sec + 's' : '') : (r.audio_ms != null ? '음성 ' + r.audio_ms + 'ms' : '');
    const out = r.kind === 'chat' ? (r.response || '') + (r.speech_sentences ? '\\n[읽기] ' + r.speech_sentences.join(' ') : '') : '';
    const err = [r.error, ...(r.trace_errors || [])].filter(Boolean).join('\\n');
    const kindCls = r.kind === 'chat' ? 'chat-k' : r.kind;
    return `<tr class="${r.kind === 'chat' ? 'chat' : ''} ${err ? 'err' : ''}" data-ts="${esc(r.ts)}">
      <td>${esc((r.ts || '').slice(11, 23))}</td><td class="kind ${kindCls}">${esc(r.kind)}</td>
      <td>${esc((r.session_id || '').slice(0, 8))}</td><td class="text">${esc(content)}</td>
      <td class="text">${esc(route)}</td><td class="text">${esc(out)}</td>
      <td class="text">${esc(fmtMs(r.ms))}</td><td class="text">${esc(err)}</td></tr>`;
  }).join('');
}

async function load() {
  $('status').textContent = '불러오는 중…';
  try {
    render(await fetchRows(false));
    details = null;
    $('status').textContent = '마지막 갱신 ' + new Date().toLocaleTimeString();
  } catch (e) { $('status').textContent = e.message; }
}

$('rows').addEventListener('click', async (ev) => {
  const tr = ev.target.closest('tr.chat');
  if (!tr) return;
  if (tr.nextElementSibling && tr.nextElementSibling.classList.contains('detail')) { tr.nextElementSibling.remove(); return; }
  try {
    details = details || await fetchRows(true);
    const d = details.find((x) => x.ts === tr.dataset.ts);
    tr.insertAdjacentHTML('afterend', `<tr class="detail"><td colspan="8"><pre>${esc(d ? JSON.stringify(d.runs, null, 2) : '상세 기록 없음')}</pre></td></tr>`);
  } catch (e) { $('status').textContent = e.message; }
});
$('load').onclick = load;
$('auto').onchange = () => { clearInterval(timer); if ($('auto').checked) timer = setInterval(load, 5000); };
load();
</script>
</body>
</html>
"""
