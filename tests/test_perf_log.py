"""AI-029 처리시간 계측 (app/ai/perf_log.py, app/api/dev_perf.py). [AI 추가] 261027

컨테이너 안에서 실행한다 (AI → 백엔드 호출 테스트는 떠 있는 서버 http://localhost:8000 을 쓴다):
  docker compose exec api python -m pytest tests/test_perf_log.py
"""
import asyncio
import json
import logging

import pytest
import requests

from app.ai import graph, perf_log
from app.ai.local_trace import LocalTrace
from app.ai.nodes import pumasi as pm
from app.ai.services.backend_client import auth_headers, current_session_token
from app.api import dev_perf
from tests.test_pumasi_fast_path import AI_T_006, AI_T_006_INFO, MEMBER, kiosk  # noqa: F401 (fixture)

BASE = "http://localhost:8000"


@pytest.fixture
def records(monkeypatch, tmp_path):
    """계측을 켜고 기록 파일을 임시 폴더로 돌린다. 반환값은 지금까지 남은 기록을 읽는 함수."""
    monkeypatch.setattr(perf_log.settings, "perf_log", True)
    monkeypatch.setattr(perf_log, "LOG_DIR", tmp_path)

    def read():
        path = perf_log._log_path()
        return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines()] if path.exists() else []
    return read


@pytest.fixture
def trace():
    token = perf_log.current_trace_id.set("trace-test-0001")
    yield "trace-test-0001"
    perf_log.current_trace_id.reset(token)


def by_stage(rows):
    return {r["stage"]: r for r in rows}


def test_union_ms_counts_overlap_once():
    runs = [{"start_ms": 0, "ms": 100}, {"start_ms": 50, "ms": 100}, {"start_ms": 300, "ms": 10}, {"start_ms": 5}]
    assert perf_log._union_ms(runs) == 160
    assert perf_log._union_ms([]) is None


def test_nothing_written_when_off_or_no_trace(records, monkeypatch, trace):
    monkeypatch.setattr(perf_log.settings, "perf_log", False)
    perf_log.perf_event("routing", status="ok", elapsed_ms=1, where="x")
    monkeypatch.setattr(perf_log.settings, "perf_log", True)
    perf_log.current_trace_id.set(None)
    perf_log.perf_event("routing", status="ok", elapsed_ms=1, where="x")
    assert records() == []


def test_trace_id_and_part_format():
    assert perf_log.clean_trace_id("3f2a9b1c-0000-4000-8000-000000000000")
    assert perf_log.clean_trace_id("bad id!") is None
    assert perf_log.clean_trace_part("tts:0") == "tts:0"
    assert perf_log.clean_trace_part("tts:0; drop") is None


def run_ai_t_006(kiosk):
    """실제 LangGraph 를 LocalTrace 와 함께 돌린다 (Jev·GPT 는 테스트 대역)."""
    kiosk.request_info.results = [pm.PumasiRequestInfo(**AI_T_006_INFO)]
    kiosk.jev.answers = {"route": "PUMASI_REQUEST"}
    local = LocalTrace()
    out = graph.app.invoke(
        {"input_mode": "TEXT", "user_message": AI_T_006, "member_id": MEMBER, "session_token": "token", "response": ""},
        config={"configurable": {"thread_id": kiosk.thread}, "callbacks": [local]},
    )
    return out, local.summary()


def log_turn(summary, **kw):
    perf_log.log_chat_turn(summary, **{"selected_agent": "pumasi", "intent": None, "action": "PUMASI_REQUEST_COLLECTING",
                                       "screen": None, "should_end": False, "response_text": "필요한 도구가 있나요?",
                                       "speech": None, "error": None, "graph_ms": 12.0, "total_ms": 13.0, **kw})


def test_chat_turn_for_ai_t_006(kiosk, records, trace):
    out, summary = run_ai_t_006(kiosk)
    assert out["action"] == "PUMASI_REQUEST_COLLECTING"
    # 대역 GPT 는 콜백을 부르지 않으므로, 실제 추출 GPT 한 번을 pumasi_request 노드 안에 넣어 둔다
    node = next(r for r in summary["runs"] if r["name"] == "pumasi_request")
    summary["runs"].append({"kind": "gpt", "name": "PumasiRequestInfo", "node": "pumasi_request", "model": "gpt-test",
                            "start_ms": node["start_ms"], "ms": 0, "input_tokens": 10, "output_tokens": 5})
    log_turn(summary)
    s = by_stage(records())
    assert s["routing"]["status"] == "ok" and s["routing"]["sub_node"] == "pumasi"
    assert [n.split("(")[0] for n in s["extraction"]["nodes"]] == ["pumasi_request", "check_request"]
    assert s["extraction_llm"]["status"] == "ok" and s["extraction_llm"]["calls"] == 1
    # 업무 API 를 부르지 않는 분기: 0 이 아니라 미호출(skipped) + 근거
    assert s["backend_api"]["status"] == "skipped" and s["backend_api"]["elapsed_ms"] is None
    assert s["llm_other"]["status"] == "skipped"
    # 추출값은 LocalTrace 의 노드 출력에서 꺼낸다 (개인정보가 될 수 있는 값은 글자 수만)
    extracted = s["chat_result"]["extracted"]
    assert extracted["work_date"] == "2099-10-30" and extracted["headcount"] == 2 and extracted["place"] == "<6자>"


def test_extraction_skipped_without_gpt_and_failed_graph(records, trace):
    runs = [{"kind": "node", "name": "supervisor", "start_ms": 0, "ms": 5},
            {"kind": "node", "name": "pumasi", "start_ms": 5, "ms": 5},
            {"kind": "node", "name": "pumasi_request", "start_ms": 10, "ms": 1}]
    log_turn({"runs": runs, "route_confidence": []}, error="RequestException: boom")
    s = by_stage(records())
    assert s["extraction_llm"]["status"] == "skipped" and "GPT 미호출" in s["extraction_llm"]["reason"]
    assert s["routing"]["status"] == "failed" and s["routing"]["elapsed_ms"] == 10
    assert s["chat_result"]["status"] == "failed" and s["chat_result"]["error"] == "RequestException"


def test_backend_user_error_is_not_a_failure(records, trace):
    log_turn({"runs": [{"kind": "node", "name": "supervisor", "start_ms": 0, "ms": 1}], "route_confidence": []},
             error="BackendUserError: 마감됐어요")
    assert by_stage(records())["chat_result"]["status"] == "ok"


def test_extraction_skipped_when_member_only(records, trace):
    runs = [{"kind": "node", "name": "supervisor", "start_ms": 0, "ms": 5},
            {"kind": "node", "name": "pumasi_request", "start_ms": 10, "ms": 1,
             "output": {"action": "PUMASI_REQUEST_MEMBER_ONLY"}}]
    log_turn({"runs": runs, "route_confidence": []})
    s = by_stage(records())
    assert s["extraction"]["status"] == "skipped" and "비회원" in s["extraction"]["reason"]
    assert "extraction_llm" not in s


def test_extraction_not_defined_for_other_agent(records, trace):
    log_turn({"runs": [{"kind": "node", "name": "supervisor", "start_ms": 0, "ms": 1}], "route_confidence": []},
             selected_agent="market")
    assert by_stage(records())["extraction"]["status"] == "not_measured"


def test_no_sensitive_values_in_records(kiosk, records, trace):
    out, summary = run_ai_t_006(kiosk)
    current_session_token.set("secret-session-token")
    try:
        log_turn(summary)
    finally:
        current_session_token.set(None)
    text = json.dumps(records(), ensure_ascii=False)
    assert AI_T_006 not in text and "마을회관 앞" not in text and "쌀 포대" not in text
    assert "필요한 도구가 있나요" not in text
    assert "secret-session-token" not in text and "Bearer" not in text


def test_backend_calls_collected_only_for_traced_requests():
    perf_log.install_requests_hook()
    calls = []
    token = perf_log.current_backend_calls.set(calls)
    try:
        requests.get(f"{BASE}/api/health", headers=auth_headers(), timeout=5)  # trace 없음 → 헤더 없음
        trace_token = perf_log.current_trace_id.set("trace-hook-0001")
        assert auth_headers()[perf_log.TRACE_HEADER] == "trace-hook-0001"
        requests.get(f"{BASE}/api/health", headers=auth_headers(), timeout=5)
        requests.get(f"{BASE}/api/health", timeout=5)  # auth_headers 를 안 쓴 호출(STT·TTS 서버 등) → 안 모음
        perf_log.current_trace_id.reset(trace_token)
    finally:
        perf_log.current_backend_calls.reset(token)
    assert len(calls) == 1
    assert calls[0]["path"] == "/api/health" and calls[0]["status_code"] == 200 and calls[0]["ms"] > 0


def test_server_middleware_logs_server_and_db_time(records):
    from fastapi.testclient import TestClient
    from app.main import app

    with TestClient(app) as client:  # 끝나면 lifespan 이 DB 연결을 닫는다
        client.get("/api/health", headers={"X-Trace-Id": "trace-mw-0001", "X-Trace-Part": "chat"})
        client.get("/api/health", headers={"X-Trace-Id": "bad id!"})  # 형식이 틀린 trace_id 는 기록하지 않는다
        client.get("/api/health")
    rows = records()
    assert len(rows) == 1
    r = rows[0]
    assert r["trace_id"] == "trace-mw-0001" and r["stage"] == "http_server" and r["part"] == "chat"
    assert r["status_code"] == 200 and r["db_queries"] >= 1 and r["db_ms"] <= r["elapsed_ms"]


def post_perf(**body):
    return asyncio.run(dev_perf.post_perf(dev_perf.PerfIn(trace_id="trace-browser-0001", **body),
                                          state={"session_id": "s-1"}))


FULL_MARKS = {"rec_end": 0, "stt_req_start": 2, "stt_res": 1502, "chat_req_start": 1503, "chat_res": 3503,
              "screen_logic": 3510, "screen_dom": 3540, "screen_paint": 3580, "tts_req_start": 3511,
              "tts_api_res": 4300, "tts_audio_ready": 4350, "tts_play_start": 4360}


def test_browser_total_is_later_of_screen_and_tts(records, caplog):
    with caplog.at_level(logging.INFO, logger="uvicorn.error"):
        post_perf(marks=FULL_MARKS, status={"screen": "ok", "tts": "ok"}, info={"navigated": True})
    s = by_stage(records())
    assert s["browser_stt"]["elapsed_ms"] == 1500
    assert s["screen"]["elapsed_ms"] == 77 and s["screen"]["dom_ms"] == 37
    assert s["tts"]["elapsed_ms"] == 849 and s["tts"]["api_ms"] == 789
    assert s["total"]["elapsed_ms"] == 4350 and s["total"]["to_play_ms"] == 4360
    # docker 로그에는 한 줄 요약만
    summary = [r.getMessage() for r in caplog.records if "[perf]" in r.getMessage()]
    assert len(summary) == 1 and "전체 4.35" in summary[0] and "STT 1.50" in summary[0]


def test_browser_total_without_screen_change(records):
    marks = {k: v for k, v in FULL_MARKS.items() if not k.startswith("screen")}
    post_perf(marks=marks, status={"screen": "skipped", "tts": "ok"}, reason={"screen": "no_navigation"})
    s = by_stage(records())
    assert s["screen"]["status"] == "skipped"
    assert s["total"]["status"] == "ok" and s["total"]["elapsed_ms"] == 4350  # 화면 이동이 없으면 TTS 준비까지


def test_browser_failure_is_not_zero(records):
    post_perf(marks={"rec_end": 0, "stt_req_start": 1, "stt_res": 900, "chat_req_start": 901},
              status={"stt": "ok", "chat": "failed", "screen": "skipped", "tts": "skipped"},
              reason={"chat": "NETWORK"}, info={"error_stage": "chat", "unknown_key": "x"})
    s = by_stage(records())
    assert s["browser_chat"]["status"] == "failed" and s["browser_chat"]["elapsed_ms"] is None
    assert s["total"]["status"] == "failed" and s["total"]["elapsed_ms"] is None
    assert "unknown_key" not in s["browser_result"]


def test_browser_missing_marks_are_not_measured(records):
    post_perf(marks={"rec_end": 0, "chat_res": 10, "bogus": 5}, status={"screen": "ok"})
    s = by_stage(records())
    assert s["screen"]["status"] == "not_measured"
    assert s["total"]["status"] == "not_measured"
    assert "bogus" not in s["browser_result"]["marks"]
