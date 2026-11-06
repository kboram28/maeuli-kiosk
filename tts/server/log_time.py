# 파일 위치: tts/server/log_time.py
# [AI 추가] 261105 docker 로그 한 줄마다 앞에 시각(KST, 밀리초)을 붙인다.
# 로그가 두 길로 나간다: ① print() 로 찍는 줄([stt timing]·[ai answer] 등) → sys.stdout, 경고·traceback → sys.stderr
#                        ② uvicorn 로거(INFO: …, 요청 기록) → 핸들러가 잡아 둔 stdout/stderr
# 둘 다 같은 방식으로 줄 첫머리에 "(2026-11-05 16:44:07.123) " 를 붙인다.
# 같은 내용이 app/core/log_time.py(api) · stt/server/log_time.py(stt) · tts/server/log_time.py(tts) 셋에 있다
# (컨테이너마다 이미지에 들어가는 폴더가 달라서). 고치면 셋 다 고치고, 다른 점은 SOURCE 한 줄뿐이다.
import logging
import sys
import threading
from datetime import datetime, timedelta, timezone

KST = timezone(timedelta(hours=9))
SOURCE = "tts/server/log_time.py"  # 시작할 때 docker 로그에 어느 파일이 적용됐는지 찍는다


def _stamp() -> str:
    return datetime.now(KST).strftime("%Y-%m-%d %H:%M:%S.%f")[:-3]


class TimestampedStream:
    """줄이 시작될 때만 시각을 붙이는 출력 래퍼. 나머지 속성(encoding·fileno 등)은 원래 스트림을 그대로 쓴다."""

    def __init__(self, stream):
        self._stream = stream
        self._line_start = True
        self._lock = threading.Lock()

    def write(self, text):
        if not text:
            return 0
        with self._lock:
            out = []
            for part in text.splitlines(keepends=True):
                if self._line_start:
                    out.append(f"({_stamp()}) ")  # 타임스탬프 찍는 곳
                out.append(part)
                self._line_start = part.endswith("\n")
            self._stream.write("".join(out))
        return len(text)

    def flush(self):
        self._stream.flush()

    def __getattr__(self, name):
        return getattr(self._stream, name)


def _wrap(stream):
    return stream if isinstance(stream, TimestampedStream) else TimestampedStream(stream)


def install_log_time() -> None:
    """한 번만 부른다. print() 와 이미 만들어진 uvicorn 로그 핸들러 모두에 시각을 붙인다."""
    sys.stdout = _wrap(sys.stdout)
    sys.stderr = _wrap(sys.stderr)  # 핸들러 없는 로거(lastResort)·경고·traceback
    for name in ("", "uvicorn", "uvicorn.error", "uvicorn.access"):
        for handler in logging.getLogger(name).handlers:
            if isinstance(handler, logging.StreamHandler) and not isinstance(handler, logging.FileHandler):
                handler.setStream(_wrap(handler.stream))
    print(f"[log_time] 로그 시각 표시 적용: {SOURCE}", flush=True)
