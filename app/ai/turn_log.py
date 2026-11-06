# [AI 추가] 261021 실제 화면에서 쓴 대화의 흐름을 파일로 남기는 기록
# 화면은 음성 인식(/api/stt) → 대화(/api/ai/chat) → 음성 합성(/api/tts) 을 따로 부르므로, 세 곳에서 한 줄씩 남긴다.
# - logs/ai_turns_YYYYMMDD.jsonl         한 줄 = 한 단계(stt·chat·tts). 무엇을 말했고, 어디로 라우팅됐고, 무엇을 답했고, 얼마나 걸렸는지
# - logs/ai_turns_YYYYMMDD_detail.jsonl  chat 단계의 상세 실행 기록(LocalTrace runs: 노드별 state 변화·Jev·GPT 입출력)
# 팀원은 /api/dev/ai-turns 에서 본다 (app/api/dev_ai_turns.py).
# 사용자 발화가 서버 디스크에 남으므로 실제 주민이 쓰는 운영 단계에서는 AI_TURN_LOG=false 로 끈다.
# 기록 실패가 대화를 막으면 안 되므로 쓰기 오류는 무시한다.
import json
from datetime import datetime, timedelta, timezone
from pathlib import Path

from app.core.config import settings
from app.core.run_info import RUN_INFO  # [AI 추가] 261106

LOG_DIR = Path(__file__).resolve().parents[2] / "logs" / "ai"  # 프로젝트 루트/logs/ai (도커에서는 /app/logs/ai = PC 의 같은 폴더) [AI 수정] 261106 담당별 폴더(ai·frontend·backend)로 나눔
KST = timezone(timedelta(hours=9))


def _append(path: Path, record: dict) -> None:
    LOG_DIR.mkdir(parents=True, exist_ok=True)
    with path.open("a", encoding="utf-8") as f:
        f.write(json.dumps(record, ensure_ascii=False, default=str) + "\n")


def write_turn(kind: str, detail: dict | None = None, **fields) -> None:
    """kind: "stt" | "chat" | "tts". detail 이 있으면 상세 파일에 같은 시각·세션으로 따로 남긴다."""
    if not settings.ai_turn_log:
        return
    now = datetime.now(KST)
    record = {"ts": now.isoformat(timespec="milliseconds"), "kind": kind, **fields,
              **{k: v for k, v in RUN_INFO.items() if v}}  # [AI 추가] 261106 시험 회차·돌린 곳·적용 버전 (app/core/run_info.py)
    day = now.strftime("%Y%m%d")
    try:
        _append(LOG_DIR / f"ai_turns_{day}.jsonl", record)
        if detail is not None:
            _append(LOG_DIR / f"ai_turns_{day}_detail.jsonl",
                    {"ts": record["ts"], "session_id": fields.get("session_id"), "message": fields.get("message"), **detail})
    except OSError:
        pass
