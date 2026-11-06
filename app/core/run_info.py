# [AI 추가] 261106 시험 기록용: 시험 회차(run_id) · 돌린 곳(env) · 적용 버전(version)
# 시작할 때 docker 로그에 [run] 한 줄을 찍고, logs/ai_turns_*.jsonl 의 모든 기록(app/ai/turn_log.py)에 같은 값을 붙인다.
# 값은 .env 의 TEST_RUN_ID · TEST_ENV · APP_VERSION (app/core/config.py 설명 참고).
import logging
from pathlib import Path

from app.core.config import settings

logger = logging.getLogger("uvicorn.error")

_ROOT = Path(__file__).resolve().parents[2]  # 프로젝트 루트 (도커에서는 /app)


def _git_version() -> str | None:
    """컨테이너에는 git 명령이 없어서 .git 파일을 직접 읽는다: '커밋 7자리 (브랜치)'.
    커밋하지 않은 수정이 있는지는 알 수 없다."""
    git = _ROOT / ".git"
    try:
        head = (git / "HEAD").read_text(encoding="utf-8").strip()
        if not head.startswith("ref: "):
            return head[:7]  # 브랜치가 아닌 커밋에 있음
        ref = head[5:]
        branch = ref.removeprefix("refs/heads/")
        ref_file = git / ref
        if ref_file.exists():
            return f"{ref_file.read_text(encoding='utf-8').strip()[:7]} ({branch})"
        for line in (git / "packed-refs").read_text(encoding="utf-8").splitlines():
            if line.endswith(" " + ref):
                return f"{line.split()[0][:7]} ({branch})"
    except OSError:
        pass
    return None


RUN_INFO = {
    "run_id": settings.test_run_id or None,
    "env": settings.test_env or None,
    "version": settings.app_version or _git_version(),
}


def log_run_info() -> None:
    """app/main.py 가 시작할 때 한 번 부른다."""
    logger.info("[run] run_id=%s env=%s version=%s",
                RUN_INFO["run_id"] or "-", RUN_INFO["env"] or "-", RUN_INFO["version"] or "-")
