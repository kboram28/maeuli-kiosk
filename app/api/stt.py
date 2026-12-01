# ============================================================
# [백엔드 연동 추가]
# STT(음성 인식, whisper-large-v3-turbo) 연동 [AI 수정] 261016
#   POST /api/stt   녹음한 소리 파일을 받아 텍스트로 바꿔 돌려줌
# 프론트는 이 텍스트를 그대로 /api/ai/chat 의 message 로 보내면 된다(별도 엔드포인트,
# TTS가 /api/tts 로 분리된 것과 같은 구조).
# ============================================================

import time  # [AI 추가] 261019
import uuid
import requests
from fastapi import APIRouter, Depends, File, UploadFile
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai.perf_log import log_stt  # [AI 추가] 261027 AI-029 처리시간 계측
from app.ai.turn_log import write_turn  # [AI 추가] 261021
from app.core.config import settings
from app.core.db import get_session
from app.core.errors import AppError
from app.core.kiosk import require_valid_session  # [백엔드 추가] 261020
from app.models import SttTranscript  # [백엔드 추가] 261020

router = APIRouter(tags=["stt"])

_STT_TIMEOUT_SEC = 30
# 브라우저에서 녹음한 소리 파일이 너무 크면(고장·무한 녹음 등) 서버가 오래 붙잡지 않도록 막는다.
_MAX_AUDIO_BYTES = 25 * 1024 * 1024  # 25MB
# [백엔드 수정] 261023 — 명세 1.6은 0.6이지만 팀 결정으로 0.5로 조정(전체 재확인 기준).
_LOW_CONFIDENCE_THRESHOLD = 0.5
# [백엔드 추가] 261201 — PM 확정(BE-053/BE-G5-02): stt_transcript.text 에 더 이상 실제 인식 문장을 담지 않는다.
_STT_TEXT_NOT_STORED = "[원문 미저장]"

SOURCE = "app/api/stt.py"  # [AI 추가] 261105

class SttOut(BaseModel):
    text: str
    language: str | None = None
    duration_sec: float | None = None
    # [백엔드 추가] 261023 — STT 서버(server_clova.py)가 주는 인식 신뢰도를 그대로 내려준다.
    # [백엔드 수정] 261111 — Front 지적: "아직 안 줌" 옛 주석 정리(261102부터 실제로 줌).
    confidence: float | None = None
    # [AI 추가] 261102 신뢰도가 기준보다 낮으면 true. 화면이 "제가 이렇게 들었어요" 확인창으로 받는다
    low_confidence: bool = False
    # [AI 추가] 261102 이 인식 결과의 stt_transcript id. 확인·다시 말하기 결과를 같은 인식에 연결할 때 쓴다
    stt_transcript_id: str | None = None


@router.post("/stt", response_model=SttOut, summary="녹음한 소리를 글자로 바꿈")
async def create_transcript(audio: UploadFile = File(...),
                            state: dict = Depends(require_valid_session),
                            db: AsyncSession = Depends(get_session)):
    content = await audio.read()
    if not content:
        raise AppError("VALIDATION_FAILED", 400, "소리 파일이 비어 있음", "reprompt",
                       ["녹음이 비어 있어요. 다시 말씀해 주세요."])
    if len(content) > _MAX_AUDIO_BYTES:
        raise AppError("VALIDATION_FAILED", 400, "소리 파일이 너무 큼", "reprompt",
                       ["녹음이 너무 길어요. 짧게 말씀해 주세요."])
    
    # docker compose logs -f api stt | findstr /C:"stt timing" 으로 시간 측정
    t0 = time.perf_counter()  # [AI 추가] 261019 STT 왕복 시간(모델 시간 + 백엔드↔STT 서버 전송) 측정

    try:
        response = requests.post(
            f"{settings.stt_url}/transcribe",
            files={"audio": (audio.filename or "audio.wav", content, audio.content_type or "audio/wav")},
            timeout=_STT_TIMEOUT_SEC,
        )
        response.raise_for_status()
        data = response.json()
    except (requests.RequestException, ValueError) as e:
        write_turn("stt", session_id=state["session_id"], audio_bytes=len(content),
                   ms=round((time.perf_counter() - t0) * 1000), error=repr(e))  # [AI 추가] 261021
        log_stt(t0, audio_bytes=len(content), error=e)  # [AI 추가] 261027
        # 명세 패턴: 음성 인식 실패는 화면이 다시 말해 달라고 안내하면 된다 (SPEECH_SYNTHESIS_FAILED 와 대칭)
        raise AppError("SPEECH_RECOGNITION_FAILED", 502, "음성 인식 실패", "reprompt",
                       ["잘 못 들었어요. 다시 한번 말씀해 주세요."])

    print(f"(stt.py) : [stt timing] backend -> stt server = {time.perf_counter() - t0:.2f}s", flush=True)  # [AI 추가] 261019 STT 왕복 시간(모델 시간 + 백엔드↔STT 서버 전송) 측정

    stt_ms = round((time.perf_counter() - t0) * 1000)  # [AI 추가] 261021
    text = (data.get("text") or "").strip()
    log_stt(t0, audio_bytes=len(content), data=data)  # [AI 추가] 261027
    if not text:
        write_turn("stt", session_id=state["session_id"], audio_bytes=len(content), ms=stt_ms,
                   error="인식된 말이 없음")  # [AI 추가] 261021
        raise AppError("SPEECH_RECOGNITION_FAILED", 422, "인식된 말이 없음", "reprompt",
                       ["잘 못 들었어요. 다시 한번 말씀해 주세요."])

    language = data.get("language")
    duration_sec = data.get("duration_sec")
    # [백엔드 추가] 261023 — STT 서버(server_clova.py)가 CLOVA 응답에서 꺼내 주는 신뢰도(0~1).
    confidence = data.get("confidence")
    # [AI 추가] 261021 음성 인식이 알아들은 말을 docker 로그에서 바로 확인
    # [백엔드 수정] 261126 PM 확정: 운영(AI_TURN_LOG=false)에서는 발화 원문이 로그에 남지 않도록 플래그로 제어
    if settings.ai_turn_log:
        print(
            f"[stt text] ({SOURCE})",
            {
                "session_id": state["session_id"],
                "text": text,
                "duration_sec": duration_sec,
                "confidence": confidence,
            },
            flush=True,
        )
    # [AI 수정] 261102 신뢰도가 낮아도 글자가 있으면 422 로 버리지 않고 확인이 필요하다고 표시해 돌려준다.
    # 예전(명세 1.6, 팀 결정 261023)에는 여기서 422 로 다시 말해 달라고 했지만, 신뢰도만으로는 맞는 문장과 틀린 문장을 가를 수 없어(맞게 적힌 문장이 0.1 대로 거절, 틀린 문장이 0.5 이상으로 통과) 화면의 확인창에서 사용자가 판단하게 한다.
    # 빈 음성은 위에서 그대로 422 로 다시 말해 달라고 한다. 확인 전에는 AI 를 부르지 않으므로 후기 접수·저장도 일어나지 않는다.
    # [백엔드 수정] 261111 — Front 지적: 글자는 있는데 조각마다 confidence가 전부 null이면
    # confidence가 None이 되어 "신뢰도 낮음"이 아니라 그냥 통과했다(정보 없음을 고신뢰로 오인).
    # 정보가 없는 경우도 확인창을 거치게 한다(안전한 쪽으로).
    low_confidence = confidence is None or confidence < _LOW_CONFIDENCE_THRESHOLD
    stt_transcript_id = uuid.uuid4()  # [AI 추가] 261102 기록 파일과 DB 행을 같은 id 로 잇는다

    # [AI 추가] 261021 대화 기록 파일: 알아들은 말과 걸린 시간 (이 text 가 다음 chat 의 message 로 간다). DB 저장이 실패해도 남도록 먼저 쓴다
    write_turn("stt", session_id=state["session_id"], text=text, language=language,
               audio_sec=duration_sec, audio_bytes=len(content), ms=stt_ms, confidence=confidence,
               low_confidence=low_confidence, stt_transcript_id=str(stt_transcript_id))  # [AI 수정] 261102

    # [백엔드 추가] 261020 — STT 결과 저장("음성과 얼굴 연동하기" 중 저장 부분)
    # 신뢰도가 낮은 경우도 기준값을 나중에 조정할 때 참고할 수 있게 먼저 저장해 둔다.
    # [백엔드 수정] 261201 — PM 확정(BE-053/BE-G5-02, 261201): 새 발화 원문은 서버 출력뿐 아니라
    # DB에도 더 이상 남기지 않는다. 처리 시각(created_at)·신뢰도·세션 연결(기록 연결)은 그대로 두고
    # text 칸에만 실제 인식 문장 대신 고정 표시를 넣는다(컬럼 제거 시 마이그레이션이 필요해 칼럼은 유지).
    # 복원: 바로 아래 text=_STT_TEXT_NOT_STORED 를 text=text 로 되돌리면 261201 이전과 동일(원본 3bd1d6e 기준).
    db.add(SttTranscript(stt_transcript_id=stt_transcript_id, session_id=uuid.UUID(state["session_id"]),  # [AI 수정] 261102
                         text=_STT_TEXT_NOT_STORED, language=language, duration_sec=duration_sec, confidence=confidence))
    await db.commit()

    return SttOut(text=text, language=language, duration_sec=duration_sec, confidence=confidence,
                  low_confidence=low_confidence, stt_transcript_id=str(stt_transcript_id))  # [AI 수정] 261102
