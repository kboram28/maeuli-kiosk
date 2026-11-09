# [백엔드 추가] 261106 docker 로그의 모든 줄에 역할과 API 를 자동으로 붙인다. 로그를 찍을 때 따로 적지 않아도 된다.
#   INFO:     [BE][api=PUT /api/me/category-values][access_log.py:55] [http] ...
#   WARNING:  [BE][api=-][welfare_refresher.py:44] [welfare_refresh] failed step=collect ...   ← 요청 밖(백그라운드·시작)은 api=-
# 역할: AI = 모델 담당 코드·AI 음성 API / BE = 그 밖의 앱 코드·scripts / SYS = uvicorn 등 외부 라이브러리
# 로그가 두 길로 나가서(app/core/log_time.py 참고) 둘 다 처리한다:
#   ① logger → LogContextFilter (app/logging_config.json 에서 핸들러에 연결)
#   ② print  → install_print_context 가 씌우는 출력 래퍼
# 경로의 쿼리 문자열은 개인 정보가 섞일 수 있어 남기지 않는다.
# 날짜(KST)별 파일에도 저장한다 (시험 서버는 logs-test/, 시연은 logs-demo/ 아래):
#   logs/all/all_YYYYMMDD.log          docker 로그에 나가는 모든 줄 (역할 구분 없음)
#   logs/backend/backend_YYYYMMDD.log  BE 로그만. 다른 담당의 기록은 각 담당이 따로 남긴다
# uvicorn 이 로그 설정을 읽을 때 이 파일을 가져오므로 app 의 다른 모듈을 import 하지 않는다.
import logging
import sys
import threading
from contextvars import ContextVar, Token
from datetime import datetime, timedelta, timezone
from functools import lru_cache
from pathlib import Path

_ROOT = Path(__file__).resolve().parents[2]  # 프로젝트 루트 (도커에서는 /app)
KST = timezone(timedelta(hours=9))

_AI_FILES = ("app/ai/", "app/api/ai.py", "app/api/stt.py", "app/api/tts.py")
_AI_APIS = ("/api/ai/", "/api/stt", "/api/tts", "/api/audio/")
# 모든 요청이 지나가는 파일이라 파일 위치 대신 요청한 API 로 역할을 정한다
_REQUEST_LAYER_FILES = ("app/core/access_log.py", "app/core/errors.py")

_api: ContextVar[str | None] = ContextVar("log_api", default=None)


def set_api(method: str, path: str) -> Token:
    """요청이 시작될 때 부른다 (app/core/access_log.py)."""
    return _api.set(f"{method} {path}")


def reset_api(token: Token) -> None:
    _api.reset(token)


@lru_cache(maxsize=512)
def _relative(filename: str) -> str:
    try:
        return Path(filename).resolve().relative_to(_ROOT).as_posix()
    except (ValueError, OSError):
        return ""  # 프로젝트 밖(외부 라이브러리)


def _role_for_api(api: str) -> str:
    path = api.split(" ", 1)[-1]
    return "AI" if path.startswith(_AI_APIS) else "BE"


def _role(filename: str, api: str | None) -> str:
    rel = _relative(filename)
    if rel in _REQUEST_LAYER_FILES and api:
        return _role_for_api(api)
    if rel.startswith(_AI_FILES):
        return "AI"
    # 가상환경이 프로젝트 안에 있어도 외부 라이브러리로 본다
    return "BE" if rel.startswith(("app/", "scripts/")) else "SYS"


class LogContextFilter(logging.Filter):
    """로그 줄에 role·api 값을 채운다. 요청 밖에서 찍는 줄은 extra={"api": ...} 로 직접 넘길 수 있다."""

    def filter(self, record: logging.LogRecord) -> bool:
        if hasattr(record, "role"):  # 한 줄이 핸들러 여러 개(docker 로그·파일)를 지나가도 한 번만 정한다
            return True
        api = getattr(record, "api", None) or _api.get()
        if record.name == "uvicorn.access" and record.args and len(record.args) == 5:
            _, method, full_path, _, _ = record.args  # uvicorn 요청 기록: 응답이 끝난 뒤라 경로를 여기서 읽는다
            api = f"{method} {str(full_path).split('?', 1)[0]}"
            record.role = _role_for_api(api)
        else:
            record.role = _role(record.pathname, api)
        record.api = api or "-"
        return True


class _DailyFile:
    """logs/backend/backend_YYYYMMDD.log 처럼 날짜(KST)별 파일에 줄을 덧붙인다. 파일을 못 쓰면 OSError 를 그대로 올린다."""

    def __init__(self, folder: str, prefix: str):
        self._folder = _ROOT / folder
        self._prefix = prefix
        self._lock = threading.Lock()

    def append(self, text: str) -> None:
        self._folder.mkdir(parents=True, exist_ok=True)
        path = self._folder / f"{self._prefix}_{datetime.now(KST).strftime('%Y%m%d')}.log"
        with self._lock, path.open("a", encoding="utf-8") as f:
            f.write(text)


_BACKEND_FILE = _DailyFile("logs/backend", "backend")
_ALL_FILE = _DailyFile("logs/all", "all")


class KstFormatter(logging.Formatter):
    """파일에 남기는 로그의 시각을 docker 로그와 같은 한국 시간으로 찍는다."""

    def formatTime(self, record, datefmt=None):
        return datetime.fromtimestamp(record.created, KST).strftime("%Y-%m-%d %H:%M:%S.%f")[:-3]


class BackendFileHandler(logging.Handler):
    """BE 로그만 날짜별 파일에 저장한다 (app/logging_config.json). uvicorn 요청 기록은 [http] 줄과 겹쳐 연결하지 않는다."""

    def emit(self, record: logging.LogRecord) -> None:
        if record.role != "BE":
            return
        try:
            _BACKEND_FILE.append(self.format(record) + "\n")
        except Exception:
            self.handleError(record)  # 파일을 못 써도 서버와 docker 로그는 그대로 동작한다


class _PrintContextStream:
    """print() 로 찍는 줄 앞에 역할·API·파일:줄번호를 붙인다. 나머지 속성은 원래 스트림을 그대로 쓴다.
    backend_file 을 주면 BE 줄은 그 파일에도 저장한다."""

    def __init__(self, stream, backend_file: _DailyFile | None = None):
        self._stream = stream
        self._backend_file = backend_file
        self._pending = threading.local()  # print 는 내용과 줄바꿈을 따로 쓰므로 줄이 끝날 때까지 스레드별로 모은다
        self._line_start = True
        self._lock = threading.Lock()

    def _save_backend(self, role: str, prefix: str, text: str) -> None:
        if self._backend_file is None or (role != "BE" and not getattr(self._pending, "text", "")):
            return
        pending = getattr(self._pending, "text", "") or f"({datetime.now(KST).strftime('%Y-%m-%d %H:%M:%S.%f')[:-3]}) {prefix}"
        pending += text
        if not pending.endswith("\n"):
            self._pending.text = pending
            return
        self._pending.text = ""
        try:
            self._backend_file.append(pending)
        except OSError:
            pass  # 파일을 못 써도 서버와 docker 로그는 그대로 동작한다

    def write(self, text):
        if not text:
            return 0
        caller = sys._getframe(1)  # print 는 파이썬 프레임이 없어서 바로 위가 print 를 부른 코드다
        filename, lineno = caller.f_code.co_filename, caller.f_lineno
        api = _api.get()
        role = _role(filename, api)
        prefix = f"[{role}][api={api or '-'}][{Path(filename).name}:{lineno}] "
        self._save_backend(role, prefix, text)
        with self._lock:
            out = []
            for part in text.splitlines(keepends=True):
                if self._line_start and part.strip():
                    out.append(prefix)
                out.append(part)
                self._line_start = part.endswith("\n")
            self._stream.write("".join(out))
        return len(text)

    def flush(self):
        self._stream.flush()

    def __getattr__(self, name):
        return getattr(self._stream, name)


class _AllLogTee:
    """docker 로그로 나가는 내용을 줄 단위로 전체 로그 파일에도 저장한다. 나머지 속성은 원래 스트림을 그대로 쓴다."""

    def __init__(self, stream, all_file: _DailyFile):
        self._stream = stream
        self._all_file = all_file
        self._pending = threading.local()  # print 는 내용과 줄바꿈을 따로 쓰므로 줄이 끝날 때까지 스레드별로 모은다

    def write(self, text):
        written = self._stream.write(text)
        pending = getattr(self._pending, "text", "") + text
        if pending.endswith("\n"):
            pending, line = "", pending
            try:
                self._all_file.append(line)
            except OSError:
                pass  # 파일을 못 써도 서버와 docker 로그는 그대로 동작한다
        self._pending.text = pending
        return written

    def flush(self):
        self._stream.flush()

    def __getattr__(self, name):
        return getattr(self._stream, name)


def _install_all_log_file() -> None:
    """시각을 붙이는 출력 래퍼(app/core/log_time.py) 바로 아래에 끼워, 시각까지 붙은 줄을 docker 로그와 똑같이 저장한다."""
    from app.core.log_time import TimestampedStream

    streams = [sys.stdout, sys.stderr]
    for name in ("", "uvicorn", "uvicorn.error", "uvicorn.access"):
        streams += [getattr(handler, "stream", None) for handler in logging.getLogger(name).handlers]
    done = set()
    for stream in streams:
        if isinstance(stream, TimestampedStream) and id(stream) not in done:
            done.add(id(stream))
            stream._stream = _AllLogTee(stream._stream, _ALL_FILE)


def install_print_context() -> None:
    """install_log_time() 다음에 한 번만 부른다 (시각 → 역할 순서로 찍히게)."""
    _install_all_log_file()
    sys.stdout = _PrintContextStream(sys.stdout, _BACKEND_FILE)
    sys.stderr = _PrintContextStream(sys.stderr, _BACKEND_FILE)
