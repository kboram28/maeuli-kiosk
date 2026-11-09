"""로그 역할·API 자동 표시(app/core/log_context.py)."""
import io
import logging
import os
from datetime import datetime, timedelta, timezone

import pytest

from app.core import log_context
from app.core.log_context import BackendFileHandler, LogContextFilter, _AllLogTee, _PrintContextStream, _ROOT, reset_api, set_api


def _record(rel_path, name="app.test", args=None, **extra):
    record = logging.LogRecord(name, logging.INFO, os.path.join(str(_ROOT), rel_path), 1, "msg", args, None)
    record.__dict__.update(extra)
    LogContextFilter().filter(record)
    return record


@pytest.mark.parametrize("rel_path, role", [
    ("app/ai/nodes/market.py", "AI"),
    ("app/api/ai.py", "AI"),
    ("app/api/tts.py", "AI"),
    ("app/core/session_reaper.py", "BE"),
    ("app/api/auth.py", "BE"),
    ("scripts/collect_yeongam_benefits.py", "BE"),
    (".venv/lib/uvicorn/server.py", "SYS"),
])
def test_role_comes_from_file(rel_path, role):
    assert _record(rel_path).role == role


@pytest.mark.parametrize("method, path, role", [
    ("POST", "/api/ai/chat", "AI"),
    ("POST", "/api/stt", "AI"),
    ("GET", "/api/audio/a.wav", "AI"),
    ("PUT", "/api/me/category-values", "BE"),
])
def test_request_layer_role_comes_from_api(method, path, role):
    token = set_api(method, path)
    try:
        record = _record("app/core/access_log.py")
    finally:
        reset_api(token)
    assert (record.role, record.api) == (role, f"{method} {path}")


def test_outside_request_has_no_api_and_extra_wins():
    assert _record("app/core/session_reaper.py").api == "-"
    record = _record("app/core/errors.py", api="POST /api/ai/chat")
    assert (record.role, record.api) == ("AI", "POST /api/ai/chat")


def test_access_log_uses_its_own_path_without_query():
    record = _record(".venv/lib/uvicorn/h11_impl.py", name="uvicorn.access",
                     args=("1.2.3.4:5", "GET", "/api/audio/a.wav?token=secret", "1.1", 200))
    assert (record.role, record.api) == ("AI", "GET /api/audio/a.wav")


def test_print_lines_get_role_api_and_location():
    stream = _PrintContextStream(io.StringIO())
    token = set_api("POST", "/api/ai/chat")
    try:
        print("first\nsecond", file=stream)
    finally:
        reset_api(token)
    lines = stream.getvalue().splitlines()
    assert len(lines) == 2
    for line, text in zip(lines, ("first", "second")):
        assert line.startswith("[SYS][api=POST /api/ai/chat][test_log_context.py:")   # tests/ 는 app·scripts 밖이라 SYS
        assert line.endswith(text)


def _backend_handler(formatter="%(role)s %(message)s"):
    handler = BackendFileHandler()
    handler.setFormatter(logging.Formatter(formatter))
    return handler


def _saved_lines(tmp_path):
    return [line for f in sorted(tmp_path.glob("backend_*.log")) for line in f.read_text(encoding="utf-8").splitlines()]


def test_only_backend_logs_are_saved(tmp_path, monkeypatch):
    monkeypatch.setattr(log_context._BACKEND_FILE, "_folder", tmp_path)
    handler = _backend_handler()
    handler.emit(_record("app/core/session_reaper.py"))
    handler.emit(_record("app/ai/nodes/market.py"))
    handler.emit(_record(".venv/lib/uvicorn/server.py"))
    assert _saved_lines(tmp_path) == ["BE msg"]


def test_backend_file_changes_with_kst_date(tmp_path, monkeypatch):
    class FixedNow(datetime):
        current = datetime(2026, 11, 6, 14, 59, tzinfo=timezone.utc)   # KST 11/06 23:59

        @classmethod
        def now(cls, tz=None):
            return cls.current.astimezone(tz)

    monkeypatch.setattr(log_context, "datetime", FixedNow)
    monkeypatch.setattr(log_context._BACKEND_FILE, "_folder", tmp_path)
    log_context._BACKEND_FILE.append("before\n")
    FixedNow.current += timedelta(minutes=1)   # KST 11/07 00:00
    log_context._BACKEND_FILE.append("after\n")
    assert (tmp_path / "backend_20261106.log").read_text(encoding="utf-8") == "before\n"
    assert (tmp_path / "backend_20261107.log").read_text(encoding="utf-8") == "after\n"


def test_print_saves_whole_backend_line_once(tmp_path, monkeypatch):
    monkeypatch.setattr(log_context._BACKEND_FILE, "_folder", tmp_path)
    monkeypatch.setattr(log_context, "_role", lambda filename, api: "BE")
    stream = _PrintContextStream(io.StringIO(), log_context._BACKEND_FILE)
    print("[welfare_refresh] collect_failed", file=stream)
    lines = _saved_lines(tmp_path)
    assert len(lines) == 1
    assert "[BE][api=-][test_log_context.py:" in lines[0]
    assert lines[0].endswith("[welfare_refresh] collect_failed")


def test_print_of_other_roles_is_not_saved(tmp_path, monkeypatch):
    monkeypatch.setattr(log_context._BACKEND_FILE, "_folder", tmp_path)
    monkeypatch.setattr(log_context, "_role", lambda filename, api: "AI")
    print("[user message]", file=_PrintContextStream(io.StringIO(), log_context._BACKEND_FILE))
    assert _saved_lines(tmp_path) == []


def test_file_failure_does_not_break_logging(monkeypatch):
    def fail(_text):
        raise OSError("disk full")

    monkeypatch.setattr(log_context._BACKEND_FILE, "append", fail)
    monkeypatch.setattr(logging, "raiseExceptions", False)
    _backend_handler().emit(_record("app/core/session_reaper.py"))   # 예외가 밖으로 나오지 않는다
    print("msg", file=_PrintContextStream(io.StringIO(), log_context._BACKEND_FILE))


def _all_lines(tmp_path):
    return [line for f in sorted(tmp_path.glob("all_*.log")) for line in f.read_text(encoding="utf-8").splitlines()]


def test_all_log_saves_every_role_as_whole_lines(tmp_path, monkeypatch):
    monkeypatch.setattr(log_context._ALL_FILE, "_folder", tmp_path)
    underlying = io.StringIO()
    tee = _AllLogTee(underlying, log_context._ALL_FILE)
    tee.write("(t) [AI][api=-] first")
    assert _all_lines(tmp_path) == []   # 줄이 끝나기 전에는 저장하지 않는다
    tee.write("\n")
    tee.write("(t) [SYS][api=-] second\n")
    tee.write("(t) [BE][api=-] third\nTraceback line\n")
    assert _all_lines(tmp_path) == ["(t) [AI][api=-] first", "(t) [SYS][api=-] second",
                                    "(t) [BE][api=-] third", "Traceback line"]
    assert underlying.getvalue().splitlines() == _all_lines(tmp_path)   # docker 로그와 똑같다


def test_all_log_file_failure_keeps_docker_log(monkeypatch):
    def fail(_text):
        raise OSError("disk full")

    monkeypatch.setattr(log_context._ALL_FILE, "append", fail)
    underlying = io.StringIO()
    _AllLogTee(underlying, log_context._ALL_FILE).write("line\n")
    assert underlying.getvalue() == "line\n"
