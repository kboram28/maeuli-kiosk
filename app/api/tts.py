# ============================================================
# [백엔드 연동 추가]
# TTS(음성 합성) 연동
#   POST /api/tts                문장을 음성(wav)으로 합성하고 재생 주소를 돌려줌
#   GET  /api/audio/{filename}   TTS 서버의 wav 파일을 프론트에 전달 (TTS 서버는 도커 내부에만 열려 있음)
# /ai/chat 도 같은 함수(synthesize)로 응답 문장을 음성으로 만들 수 있다.
# ============================================================

import re

import requests
from fastapi import APIRouter
from fastapi.responses import Response
from pydantic import BaseModel, Field

from app.core.config import settings
from app.core.errors import AppError


router = APIRouter(tags=["tts"])

# TTS 서버가 만드는 파일 이름(uuid.wav)만 허용해서 경로 조작을 막는다.
_FILENAME_RE = re.compile(r"^[0-9a-f\-]{36}\.wav$")
_TTS_TIMEOUT_SEC = 60


class TtsIn(BaseModel):
    text: str = Field(min_length=1, max_length=500)
    speed: float = Field(default=1.0, ge=0.5, le=2.0)


class TtsOut(BaseModel):
    sentence: str
    url: str          # 프론트에서 그대로 재생할 수 있는 경로 (/api/audio/...)
    duration_ms: int
    audio_format: str


def synthesize(text: str, speed: float = 1.0) -> TtsOut:
    """TTS 서버에 합성을 요청한다. 실패하면 SPEECH_SYNTHESIS_FAILED 를 던진다."""
    try:
        response = requests.post(
            f"{settings.tts_url}/synthesize",
            json={"text": text, "speed": speed},
            timeout=_TTS_TIMEOUT_SEC,
        )
        response.raise_for_status()
        data = response.json()
        return TtsOut(
            sentence=data["sentence"],
            url=f"/api/audio/{data['url'].rsplit('/', 1)[-1]}",
            duration_ms=data["duration_ms"],
            audio_format=data["audio_format"],
        )
    except (requests.RequestException, KeyError, ValueError):
        # 명세: SPEECH_SYNTHESIS_FAILED 는 user_sentences 를 보내지 않는다 (프론트가 자막으로 대체)
        raise AppError("SPEECH_SYNTHESIS_FAILED", 502, "음성 합성 실패", "none")


@router.post("/tts", response_model=TtsOut, summary="문장 음성 합성")
def create_speech(data: TtsIn):
    return synthesize(data.text, data.speed)


@router.get("/audio/{filename}", summary="합성된 음성 파일")
def get_audio(filename: str):
    if not _FILENAME_RE.match(filename):
        raise AppError("RESOURCE_NOT_FOUND", 404, "음성 파일을 찾을 수 없음", "none")
    try:
        upstream = requests.get(
            f"{settings.tts_url}/audio/{filename}", timeout=_TTS_TIMEOUT_SEC)
    except requests.RequestException:
        raise AppError("SPEECH_SYNTHESIS_FAILED", 502, "TTS 서버에 연결할 수 없음", "none")
    if upstream.status_code == 404:
        raise AppError("RESOURCE_NOT_FOUND", 404, "음성 파일을 찾을 수 없음", "none")
    upstream.raise_for_status()
    return Response(content=upstream.content, media_type="audio/wav")
