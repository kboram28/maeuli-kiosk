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


class SttOut(BaseModel):
    text: str
    language: str | None = None
    duration_sec: float | None = None
    # [백엔드 추가] 261023 — STT 서버가 confidence를 주면(아직 안 줌) 그대로 내려준다.
    confidence: float | None = None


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
        # 명세 패턴: 음성 인식 실패는 화면이 다시 말해 달라고 안내하면 된다 (SPEECH_SYNTHESIS_FAILED 와 대칭)
        raise AppError("SPEECH_RECOGNITION_FAILED", 502, "음성 인식 실패", "reprompt",
                       ["잘 못 들었어요. 다시 한번 말씀해 주세요."])

    print(f"[stt timing] backend -> stt server = {time.perf_counter() - t0:.2f}s", flush=True)  # [AI 추가] 261019 STT 왕복 시간(모델 시간 + 백엔드↔STT 서버 전송) 측정

    stt_ms = round((time.perf_counter() - t0) * 1000)  # [AI 추가] 261021
    text = (data.get("text") or "").strip()
    if not text:
        write_turn("stt", session_id=state["session_id"], audio_bytes=len(content), ms=stt_ms,
                   error="인식된 말이 없음")  # [AI 추가] 261021
        raise AppError("SPEECH_RECOGNITION_FAILED", 422, "인식된 말이 없음", "reprompt",
                       ["잘 못 들었어요. 다시 한번 말씀해 주세요."])

    language = data.get("language")
    duration_sec = data.get("duration_sec")
    # [백엔드 추가] 261023 — STT 서버가 응답에 confidence(0~1)를 넣어 주면 받아서 같이 저장한다.
    # 지금은 server_clova.py가 CLOVA 응답에서 이 값을 안 꺼내서 항상 None (모델 쪽 할 일).
    confidence = data.get("confidence")
    # [AI 추가] 261021 음성 인식이 알아들은 말을 docker 로그에서 바로 확인
    print(
        "[stt text]",
        {
            "session_id": state["session_id"],
            "text": text,
            "duration_sec": duration_sec,
            "confidence": confidence,
        },
        flush=True,
    )
    # [AI 추가] 261021 대화 기록 파일: 알아들은 말과 걸린 시간 (이 text 가 다음 chat 의 message 로 간다). DB 저장이 실패해도 남도록 먼저 쓴다
    write_turn("stt", session_id=state["session_id"], text=text, language=language,
               audio_sec=duration_sec, audio_bytes=len(content), ms=stt_ms, confidence=confidence)

    # [백엔드 추가] 261020 — STT 결과 저장("음성과 얼굴 연동하기" 중 저장 부분)
    db.add(SttTranscript(stt_transcript_id=uuid.uuid4(), session_id=uuid.UUID(state["session_id"]),
                         text=text, language=language, duration_sec=duration_sec, confidence=confidence))
    await db.commit()

    return SttOut(text=text, language=language, duration_sec=duration_sec, confidence=confidence)
