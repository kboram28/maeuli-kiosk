# [AI 추가] 261027 AI-029 처리시간 계측. PERF_LOG=true 일 때만 동작한다 (기본 꺼짐).
# 발화 하나(trace_id)의 단계별 시간을 logs/ai/perf_YYYYMMDD.jsonl 에 남기고, 브라우저 기록이 도착하면 docker 로그에 한 줄 요약을 찍는다.
# trace_id 는 프론트가 발화마다 만들어 X-Trace-Id 헤더로 보낸다 (프론트 계측은 scripts/perf_frontend.patch). 헤더가 없는 요청은 남기지 않는다.
# 표는 scripts/perf_table.py 로 만든다.
#
# status: ok(측정함) · skipped(이번 실행엔 그 처리가 없음) · not_measured(잴 수 없음) · failed · cancelled · timeout
# 값이 없으면 elapsed_ms 는 0 이 아니라 null 이고, skipped·not_measured 는 reason 에 근거를 남긴다.
# 시간은 각 프로세스 안의 단조 시계(perf_counter·performance.now)로 잰 구간 길이다. 다른 프로세스의 시계 값끼리는 빼지 않는다.
# 발화·응답 원문, 토큰·키, 음성 원본은 남기지 않는다.
import asyncio
import json
import logging
import os
import re
import time
from contextvars import ContextVar
from datetime import datetime

import requests

from app.ai.turn_log import KST, LOG_DIR, _append
from app.core.config import settings

logger = logging.getLogger("uvicorn.error")  # app/api/ai.py 의 timing_logger 와 같은 로거

TRACE_HEADER = "X-Trace-Id"
TRACE_PART_HEADER = "X-Trace-Part"  # 같은 발화 안에서 어느 요청인지 (stt · chat · tts:0 · tts:1 …)
_TRACE_RE = re.compile(r"^[0-9A-Za-z\-]{8,64}$")
_PART_RE = re.compile(r"^[a-z_]{1,16}(:\d{1,3})?$")

# 장비·배포 구분 (예: local-rtx3050). 다른 장비의 결과를 GPU 효과로 단정하지 않으려고 남긴다.
PERF_ENV = os.getenv("PERF_ENV", "unknown")

CLOVA = "external_api(CLOVA, 제공자 내부 장치 모름)"
JEV = "external_api(TypeSafe Jev, 제공자 내부 장치 모름)"
OPENAI = "external_api(OpenAI, 제공자 내부 장치 모름)"

# 미들웨어가 요청마다 채운다
current_trace_id: ContextVar[str | None] = ContextVar("current_trace_id", default=None)
current_trace_part: ContextVar[str | None] = ContextVar("current_trace_part", default=None)
current_db_timing: ContextVar[dict | None] = ContextVar("current_db_timing", default=None)  # 이 요청의 DB 쿼리 시간
current_backend_calls: ContextVar[list | None] = ContextVar("current_backend_calls", default=None)  # AI → 백엔드 호출


def clean_trace_id(value: str | None) -> str | None:
    return value if value and _TRACE_RE.match(value) else None


def clean_trace_part(value: str | None) -> str | None:
    return value if value and _PART_RE.match(value) else None


def _log_path():
    return LOG_DIR / f"perf_{datetime.now(KST).strftime('%Y%m%d')}.jsonl"


def perf_event(stage: str, *, status: str, where: str, elapsed_ms: float | None = None, device: str | None = None,
               trace_id: str | None = None, **extra) -> None:
    """단계 하나를 파일에 남긴다. 꺼져 있거나 trace_id 가 없으면 아무것도 하지 않는다."""
    trace_id = trace_id or current_trace_id.get()
    if not trace_id or not settings.perf_log:
        return
    record = {
        "ts": datetime.now(KST).isoformat(timespec="milliseconds"),
        "event": "perf",
        "trace_id": trace_id,
        "stage": stage,
        "elapsed_ms": round(elapsed_ms, 1) if isinstance(elapsed_ms, (int, float)) else None,
        "status": status,
        "execution_location": where,
        "device": device,
        "env": PERF_ENV,
        "part": current_trace_part.get(),
        **{k: v for k, v in extra.items() if v is not None},
    }
    try:
        _append(_log_path(), record)
    except OSError:
        pass


def _since(t0: float) -> float:
    return (time.perf_counter() - t0) * 1000


# ── 요청 단위: 서버 처리시간 · DB 시간 · AI → 백엔드 호출 ──

async def perf_middleware(request, call_next):
    """X-Trace-Id 가 붙은 요청만, 이 서버가 받아서 응답할 때까지의 시간과 그 안의 DB 시간을 남긴다."""
    trace_id = clean_trace_id(request.headers.get(TRACE_HEADER)) if settings.perf_log else None
    if not trace_id:
        return await call_next(request)
    db = {"ms": 0.0, "queries": 0, "errors": 0}
    tokens = [
        (current_trace_id, current_trace_id.set(trace_id)),
        (current_trace_part, current_trace_part.set(clean_trace_part(request.headers.get(TRACE_PART_HEADER)))),
        (current_db_timing, current_db_timing.set(db)),
        (current_backend_calls, current_backend_calls.set([])),
    ]
    t0 = time.perf_counter()
    status, status_code = "failed", None
    try:
        response = await call_next(request)
        status_code = response.status_code
        status = "ok" if status_code < 500 else "failed"  # 4xx 는 정상 처리된 오류 응답. 성공 여부는 status_code 로 본다
        return response
    except asyncio.CancelledError:
        status = "cancelled"
        raise
    finally:
        perf_event("http_server", status=status, elapsed_ms=_since(t0), where="api-server", device="cpu",
                   method=request.method, path=request.url.path, status_code=status_code,
                   db_ms=round(db["ms"], 1), db_queries=db["queries"], db_errors=db["errors"] or None)
        for var, token in reversed(tokens):
            var.reset(token)


def trace_headers() -> dict:
    """AI → 백엔드 호출에 같은 trace_id 를 넘긴다 (app/ai/services/backend_client.auth_headers)."""
    trace_id = current_trace_id.get()
    return {TRACE_HEADER: trace_id} if trace_id else {}


def _on_response(response, *args, **kwargs):
    # elapsed 는 요청 전송 ~ 응답 헤더 수신 (본문 다운로드 제외. 이 API 들의 본문은 작다)
    calls = current_backend_calls.get()
    if calls is not None and response.request.headers.get(TRACE_HEADER):
        calls.append({"method": response.request.method, "path": requests.utils.urlparse(response.url).path,
                      "status_code": response.status_code, "ms": round(response.elapsed.total_seconds() * 1000, 1)})
    return response


def install_requests_hook() -> None:
    # 서비스 코드(app/ai/services/*)는 requests.get/post 를 직접 부른다. 호출 33곳을 고치지 않으려고
    # requests 세션의 기본 응답 훅에 하나를 더한다. trace 헤더가 붙은 요청(= auth_headers 를 쓴 호출)만 모은다.
    if getattr(requests.sessions, "_perf_hook_installed", False):
        return
    original = requests.sessions.default_hooks

    def default_hooks():
        hooks = original()
        hooks["response"].append(_on_response)
        return hooks

    requests.sessions.default_hooks = default_hooks
    requests.sessions._perf_hook_installed = True


def install_perf(sync_engine) -> None:
    """app/main.py 가 한 번 부른다: DB 쿼리 시간 이벤트 + AI → 백엔드 호출 훅."""
    from sqlalchemy import event

    @event.listens_for(sync_engine, "before_cursor_execute")
    def _before(conn, cursor, statement, parameters, context, executemany):
        if current_db_timing.get() is not None:
            conn.info.setdefault("_perf_t0", []).append(time.perf_counter())

    @event.listens_for(sync_engine, "after_cursor_execute")
    def _after(conn, cursor, statement, parameters, context, executemany):
        db, starts = current_db_timing.get(), conn.info.get("_perf_t0")
        if db is not None and starts:
            db["ms"] += _since(starts.pop())
            db["queries"] += 1

    @event.listens_for(sync_engine, "handle_error")
    def _error(context):  # 실패한 쿼리는 after 가 오지 않으므로 시작 시각만 버린다
        starts = context.connection.info.get("_perf_t0") if context.connection is not None else None
        if starts:
            starts.pop()
        db = current_db_timing.get()
        if db is not None:
            db["errors"] += 1

    install_requests_hook()


# ── STT · TTS (app/api/stt.py, app/api/tts.py) ──

def log_stt(t0: float, *, audio_bytes: int, data: dict | None = None, error: Exception | None = None) -> None:
    """백엔드 → STT 서버 왕복과, STT 서버가 잰 변환(ffmpeg)·CLOVA 인식 시간."""
    if error is not None:
        perf_event("stt_backend_roundtrip", status="failed", elapsed_ms=_since(t0), where="api-server→stt-server",
                   audio_bytes=audio_bytes, error=type(error).__name__)
        return
    timing = data.get("timing") or {}
    perf_event("stt_backend_roundtrip", status="ok", elapsed_ms=_since(t0), where="api-server→stt-server",
               audio_sec=data.get("duration_sec"), audio_bytes=audio_bytes, confidence=data.get("confidence"),
               text_len=len((data.get("text") or "").strip()))
    old = None if timing else "STT 서버가 timing 을 주지 않음 (이전 이미지)"
    perf_event("stt_convert", status="not_measured" if old else "ok", elapsed_ms=timing.get("convert_ms"),
               where="stt-server", device="cpu", reason=old)
    perf_event("stt_recognize", status="not_measured" if old else "ok", elapsed_ms=timing.get("recognize_ms"),
               where="stt-server→CLOVA", device=CLOVA, reason=old)


def log_tts_cache(t0: float, hit: bool) -> None:
    perf_event("tts_cache", status="ok", elapsed_ms=_since(t0), where="api-server→redis", cache_hit=hit)
    if hit:
        perf_event("tts_synth_model", status="skipped", where="tts-server", reason="캐시 적중 — 합성하지 않음")


def log_tts_synth(t0: float, text: str, *, data: dict | None = None, error: Exception | None = None) -> None:
    """백엔드 → TTS 서버 왕복과, TTS 서버가 잰 순수 합성 시간·실제 모델 장치."""
    if error is not None:
        perf_event("tts_synth_roundtrip", status="failed", elapsed_ms=_since(t0), where="api-server→tts-server",
                   error=type(error).__name__)
        return
    timing = data.get("timing") or {}
    device = timing.get("model_device")
    perf_event("tts_synth_roundtrip", status="ok", elapsed_ms=_since(t0), where="api-server→tts-server",
               device=device, text_len=len(text), audio_ms=data.get("duration_ms"))
    perf_event("tts_synth_model", status="ok" if "synth_ms" in timing else "not_measured",
               elapsed_ms=timing.get("synth_ms"), where="tts-server", device=device, model="MeloTTS KR",
               cuda_available=timing.get("cuda_available"), gpu_name=timing.get("gpu_name"),
               torch=timing.get("torch"), dtype=timing.get("dtype"), request_index=timing.get("request_index"),
               reason=None if "synth_ms" in timing else "TTS 서버가 timing 을 주지 않음 (이전 이미지)")


# ── /ai/chat (app/api/ai.py): LocalTrace 실행 기록에서 구간을 꺼낸다 ──
# LocalTrace 의 start_ms·ms 는 같은 시계라 구간끼리 합칠 수 있다. 노드 안의 Jev·GPT 는 노드 시간에 이미 들어 있어
# 따로 더하지 않고, 겹치는 구간은 합집합으로 센다.
#   라우팅     = supervisor 노드(상위 Jev) + 고른 기능의 첫 노드(하위 Jev)
#   값 추출    = 기능별 추출 노드. 품앗이 모집은 pumasi_request(규칙·GPT 추출) + check_request(값 검증)
#   LLM(추출)  = 추출 노드 안의 GPT 호출 / LLM(그 밖) = 나머지 GPT 호출
EXTRACTION_NODES = {"pumasi": ("pumasi_request", "check_request")}  # 그 밖의 기능은 정의하지 않았다
EXTRACTION_SKIP_ACTIONS = {  # 추출 노드가 돌았지만 추출 전에 끝난 경우
    "PUMASI_REQUEST_MEMBER_ONLY": "비회원 — 추출 전에 본인 확인 안내로 끝남",
    "PUMASI_REQUEST_STOPPED": "모집 그만두기 — 추출 없음",
    "pumasi_request_confirm": "최종 확인 답 — 추출 없음",
}
_PLAIN_FIELDS = ("work_date", "headcount", "apply_deadline_at")  # 그 밖의 추출값은 글자 수만 남긴다


def _union_ms(runs: list[dict]) -> float | None:
    spans = sorted((r["start_ms"], r["start_ms"] + r["ms"]) for r in runs if isinstance(r.get("ms"), (int, float)))
    if not spans:
        return None
    total, (cur_s, cur_e) = 0, spans[0]
    for s, e in spans[1:]:
        if s <= cur_e:
            cur_e = max(cur_e, e)
        else:
            total += cur_e - cur_s
            cur_s, cur_e = s, e
    return total + cur_e - cur_s


def summarize_request_state(state: dict | None) -> dict | None:
    if not state:
        return None
    out = {}
    for key, value in state.items():
        if value in (None, "", [], {}):
            continue
        if key in _PLAIN_FIELDS:
            out[key] = value
        elif key == "time_slot" and isinstance(value, dict):
            out[key] = value.get("code")
        else:
            out[key] = f"<{len(str(value))}자>"
    return out


def log_chat_stages(runs: list[dict], *, selected_agent: str | None, graph_ms: float, graph_failed: bool) -> None:
    def nodes(*names):
        return [r for r in runs if r.get("kind") == "node" and r.get("name") in names]

    ok = "failed" if graph_failed else "ok"

    top, sub = nodes("supervisor")[:1], (nodes(selected_agent)[:1] if selected_agent else [])
    perf_event("routing", status=ok if top else "not_measured", elapsed_ms=_union_ms(top + sub),
               where="api-server→TypeSafe(Jev)", device=JEV, top_ms=_union_ms(top), sub_ms=_union_ms(sub),
               sub_node=sub[0]["name"] if sub else None, reason=None if top else "supervisor 노드 기록 없음")
    for r in runs:
        if r.get("kind") == "jev":
            perf_event("routing_jev", status="failed" if r.get("error") else "ok", elapsed_ms=r.get("ms"),
                       where="api-server→TypeSafe(Jev)", device=JEV, node=r.get("node"),
                       choices={tag: {"choice": v.get("choice"), "confidence": v.get("confidence")}
                                for tag, v in (r.get("output") or {}).items()})

    names = EXTRACTION_NODES.get(selected_agent or "")
    gpt = [r for r in runs if r.get("kind") == "gpt"]
    extract_gpt = [r for r in gpt if names and r.get("node") in names]
    if names is None:
        perf_event("extraction", status="not_measured", where="api-server", device="cpu",
                   reason=f"{selected_agent} 기능은 추출 구간을 정의하지 않음 (EXTRACTION_NODES)")
    else:
        extract = nodes(*names)
        early = next((EXTRACTION_SKIP_ACTIONS[a] for r in extract
                      if (a := (r.get("output") or {}).get("action")) in EXTRACTION_SKIP_ACTIONS), None)
        if not extract or (early and not extract_gpt):
            perf_event("extraction", status="skipped", where="api-server", device="cpu",
                       reason=early or f"추출 노드({', '.join(names)}) 미실행 — 다른 분기")
        else:
            perf_event("extraction", status=ok, elapsed_ms=_union_ms(extract), where="api-server", device="cpu",
                       nodes=[f"{r['name']}({r.get('ms')}ms)" for r in extract])
            perf_event("extraction_llm",
                       status=("failed" if any(r.get("error") for r in extract_gpt) else "ok") if extract_gpt else "skipped",
                       elapsed_ms=_union_ms(extract_gpt), where="api-server→OpenAI", device=OPENAI,
                       calls=len(extract_gpt), model=extract_gpt[0].get("model") if extract_gpt else None,
                       input_tokens=sum(r.get("input_tokens") or 0 for r in extract_gpt) or None,
                       output_tokens=sum(r.get("output_tokens") or 0 for r in extract_gpt) or None,
                       reason=None if extract_gpt else "GPT 미호출 — 규칙(Python 파서)으로 처리")
    other = [r for r in gpt if r not in extract_gpt]
    perf_event("llm_other", status="ok" if other else "skipped", elapsed_ms=_union_ms(other),
               where="api-server→OpenAI", device=OPENAI, calls=len(other),
               reason=None if other else "추출 밖 GPT 호출 없음 (안내 문장은 코드 템플릿)")

    calls = current_backend_calls.get() or []
    if calls:  # 그래프 안에서 차례로 실행된다. 백엔드 안의 DB 시간은 그 서버의 http_server.db_ms (다시 더하지 않는다)
        perf_event("backend_api", status="ok" if all(c["status_code"] < 500 for c in calls) else "failed",
                   elapsed_ms=sum(c["ms"] for c in calls), where="api-server→backend-api", calls=calls)
    else:
        perf_event("backend_api", status="skipped", where="api-server→backend-api", use_mock=settings.use_mock,
                   reason="이번 그래프 실행에서 AI → 백엔드 HTTP 호출 없음"
                          + (" (USE_MOCK=true: 업무 조회·저장이 mock 데이터로 처리됨)" if settings.use_mock else ""))

    perf_event("graph", status=ok, elapsed_ms=graph_ms, where="api-server", device="cpu",
               node_path=" > ".join(f"{r['name']}({r.get('ms', '?')}ms)" for r in runs if r.get("kind") == "node"))


def log_chat_turn(summary: dict | None, *, selected_agent, intent, action, screen, should_end,
                  response_text: str, speech, error: str | None, graph_ms: float, total_ms: float) -> None:
    """/ai/chat 한 턴: 그래프 구간 + 분기·추출값 요약 (문장 원문은 남기지 않는다)."""
    if not settings.perf_log or not current_trace_id.get():
        return
    # 사용자에게 알리는 백엔드 오류(BackendUserError)는 정상 응답이다
    graph_failed = bool(error) and not error.startswith(("BackendUserError", "TTS"))
    runs = summary["runs"] if summary else []
    if summary:
        log_chat_stages(runs, selected_agent=selected_agent, graph_ms=graph_ms, graph_failed=graph_failed)
    else:
        perf_event("graph", status="not_measured", elapsed_ms=graph_ms, where="api-server", device="cpu",
                   reason="LocalTrace 꺼짐")
    request_out = next((r.get("output") for r in reversed(runs)
                        if r.get("kind") == "node" and "pumasi_request_state" in (r.get("output") or {})), None) or {}
    perf_event("chat_result", status="failed" if graph_failed else "ok", elapsed_ms=total_ms,
               where="api-server", device="cpu",
               selected_agent=selected_agent, intent=intent, action=action, screen=screen, should_end=should_end,
               route_confidence=summary["route_confidence"] if summary else None,
               extracted=summarize_request_state(request_out.get("pumasi_request_state")),
               missing_fields=request_out.get("pumasi_missing_fields"),
               response_len=len(response_text), speech_sentences=len(speech) if speech else None,
               error=error.split(":", 1)[0] if error else None)


# ── 브라우저 기록 (app/api/dev_perf.py) ──
# 시각은 같은 탭의 performance.now() 이고 녹음이 끝난 시각(rec_end)이 0 이다.
#   STT  = /api/stt 요청 시작 → 인식 글자 수신
#   화면 = /api/ai/chat 응답 수신 → 목표 화면 반영(<main class="screen-…">) 뒤 두 번째 requestAnimationFrame
#   TTS  = AI 답 첫 문장 /api/tts 요청 시작 → <audio> playing
#   전체 = 녹음 종료 → 화면 완료와 TTS 준비(canplay) 중 늦은 시각 (단계 합이 아니라 같은 실행의 두 시각 차이)

def _span(marks: dict, start: str, end: str) -> float | None:
    a, b = marks.get(start), marks.get(end)
    return b - a if isinstance(a, (int, float)) and isinstance(b, (int, float)) and b >= a else None


def log_browser(trace_id: str, *, session_id: str, marks: dict, status: dict, reason: dict, info: dict) -> None:
    def stage(name, start, end, key, **extra):
        elapsed = _span(marks, start, end)
        st = status.get(key) or "ok"
        if st == "ok" and elapsed is None:
            st = "not_measured"
        perf_event(name, trace_id=trace_id, status=st, elapsed_ms=elapsed, where="browser",
                   reason=reason.get(key) or (None if elapsed is not None else f"{start}→{end} 시각 없음"), **extra)

    stage("browser_stt", "stt_req_start", "stt_res", "stt")
    stage("browser_chat", "chat_req_start", "chat_res", "chat")
    stage("screen", "chat_res", "screen_paint", "screen", dom_ms=_span(marks, "chat_res", "screen_dom"),
          navigated=info.get("navigated"), screen_final=info.get("screen_final"))
    stage("tts", "tts_req_start", "tts_play_start", "tts", api_ms=_span(marks, "tts_req_start", "tts_api_res"),
          prepare_ms=_span(marks, "tts_api_res", "tts_audio_ready"),
          play_start_ms=_span(marks, "tts_audio_ready", "tts_play_start"), audio_on=info.get("audio_on"))

    # 전체: 화면·TTS 중 이번에 없었던(skipped) 쪽은 기다리지 않는다
    ends = [marks.get(m) for k, m in (("screen", "screen_paint"), ("tts", "tts_audio_ready")) if status.get(k) != "skipped"]
    failed = next((k for k in ("stt", "chat", "screen", "tts") if status.get(k) in ("failed", "cancelled", "timeout")), None)
    if failed:
        perf_event("total", trace_id=trace_id, status=status[failed], where="browser", reason=f"{failed} {status[failed]}")
    elif ends and all(isinstance(e, (int, float)) for e in ends):
        perf_event("total", trace_id=trace_id, status="ok", elapsed_ms=max(ends) - marks.get("rec_end", 0),
                   where="browser", to_play_ms=_span(marks, "rec_end", "tts_play_start"))
    else:
        perf_event("total", trace_id=trace_id, status="not_measured", where="browser", reason="종료 시각 없음")

    perf_event("browser_result", trace_id=trace_id, status="ok", where="browser", session_id=session_id,
               marks={k: round(v, 1) for k, v in marks.items()}, statuses=status or None, reasons=reason or None, **info)
    _print_summary(trace_id)


_COLUMNS = (("STT", "browser_stt"), ("라우팅", "routing"), ("추출", "extraction"), ("API·DB", "backend_api"),
            ("화면", "screen"), ("TTS", "tts"), ("전체", "total"))
_LABELS = {"skipped": "미호출", "not_measured": "미계측", "failed": "실패", "cancelled": "취소", "timeout": "시간초과"}


def _print_summary(trace_id: str) -> None:
    """docker 로그에는 발화당 이 한 줄만 찍는다. 단계별 기록은 파일에 있다."""
    try:
        lines = _log_path().read_text(encoding="utf-8").splitlines()
    except OSError:
        return
    rec = {}
    for line in lines:
        if trace_id in line:
            r = json.loads(line)
            rec.setdefault(r["stage"], r)  # 같은 stage 는 첫 기록 (tts:0)
    cells = []
    for label, stage in _COLUMNS:
        r = rec.get(stage)
        if r is None:
            cells.append(f"{label} -")
        elif r["status"] == "ok" and r.get("elapsed_ms") is not None:
            cells.append(f"{label} {r['elapsed_ms'] / 1000:.2f}")
        else:
            cells.append(f"{label} {_LABELS.get(r['status'], r['status'])}")
    synth = rec.get("tts_synth_model") or {}
    device = synth.get("device") or ("캐시" if synth.get("status") == "skipped" else "?")
    chat = rec.get("chat_result") or {}
    bad = [k for k, v in ((rec.get("browser_result") or {}).get("statuses") or {}).items() if v not in ("ok", "skipped")]
    if chat.get("status") == "failed":
        bad.append("chat")
    result = "성공" if not bad and chat else f"실패({','.join(bad) or 'chat 기록 없음'})"
    logger.info("[perf] %s %s | %s | TTS 장치 %s | %s", trace_id[:8], result, " | ".join(cells), device, chat.get("action"))
