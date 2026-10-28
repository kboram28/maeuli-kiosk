# [AI 추가] 261027 AI-029 처리시간 계측: 브라우저가 발화 하나의 시각 기록을 보낸다 (계산은 app/ai/perf_log.log_browser)
#   POST /api/dev/perf   PERF_LOG=true 일 때만 기록한다. 시각 값만 받고 문장 원문은 받지 않는다.
from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from app.ai.perf_log import clean_trace_id, log_browser
from app.core.config import settings
from app.core.kiosk import require_valid_session

router = APIRouter(prefix="/dev", tags=["dev"])

MARKS = ("rec_end", "stt_req_start", "stt_res", "chat_req_start", "chat_res", "screen_logic", "screen_dom",
         "screen_paint", "tts_req_start", "tts_api_res", "tts_audio_ready", "tts_play_start")
STATUSES = ("ok", "skipped", "not_measured", "failed", "cancelled", "timeout")
INFO_KEYS = ("source", "record_reason", "audio_bytes", "action", "screen_expected", "screen_final",
             "navigated", "audio_on", "tts_sentences", "error_stage", "error_code")


class PerfIn(BaseModel):
    trace_id: str = Field(max_length=64)
    marks: dict[str, float | None] = Field(default_factory=dict)
    status: dict[str, str] = Field(default_factory=dict)   # stt · chat · screen · tts
    reason: dict[str, str] = Field(default_factory=dict)
    info: dict[str, str | int | float | bool | None] = Field(default_factory=dict)


@router.post("/perf", status_code=204, summary="(계측) 브라우저 처리시간 기록")
async def post_perf(data: PerfIn, state: dict = Depends(require_valid_session)):
    trace_id = clean_trace_id(data.trace_id)
    if not settings.perf_log or not trace_id:
        return None
    log_browser(
        trace_id, session_id=state["session_id"],
        marks={k: v for k, v in data.marks.items() if k in MARKS and isinstance(v, (int, float))},
        status={k: v for k, v in data.status.items() if v in STATUSES},
        reason={k: str(v)[:80] for k, v in data.reason.items()},
        info={k: (v[:40] if isinstance(v, str) else v) for k, v in data.info.items() if k in INFO_KEYS},
    )
    return None
