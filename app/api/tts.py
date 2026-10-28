# ============================================================
# [백엔드 연동 추가]
# TTS(음성 합성) 연동
#   POST /api/tts                문장을 음성(wav)으로 합성하고 재생 주소를 돌려줌
#   GET  /api/audio/{filename}   TTS 서버의 wav 파일을 프론트에 전달 (TTS 서버는 도커 내부에만 열려 있음)
# /ai/chat 도 같은 함수(synthesize)로 응답 문장을 음성으로 만들 수 있다.
# ============================================================

import asyncio
import hashlib
import json
import re
import time  # [AI 추가] 261021

import requests
from fastapi import APIRouter
from fastapi.responses import Response
from pydantic import BaseModel, Field

from app.ai.perf_log import log_tts_cache, log_tts_synth  # [AI 추가] 261027 AI-029 처리시간 계측
from app.ai.turn_log import write_turn  # [AI 추가] 261021
from app.core.app_config import get_config_int
from app.core.config import settings
from app.core.db import SessionLocal
from app.core.errors import AppError
from app.core.redis_client import redis_client
from app.core.speech_text import to_speech_text  # 숫자·기호를 읽기 좋게 바꾸는 도구 [AI 추가] 260930


router = APIRouter(tags=["tts"])

# TTS 서버가 만드는 파일 이름(uuid.wav)만 허용해서 경로 조작을 막는다.
_FILENAME_RE = re.compile(r"^[0-9a-f\-]{36}\.wav$")
_TTS_TIMEOUT_SEC = 60


class TtsIn(BaseModel):
    # [백엔드 수정] 260930 — 500자 제한 때문에 답변이 조금만 길어도(공지 목록 등)
    # 음성 합성 자체가 거부되어 소리가 아예 안 나오던 문제. 넉넉하게 올림.
    text: str = Field(min_length=1, max_length=3000)
    speed: float = Field(default=1.0, ge=0.5, le=2.0)


class TtsOut(BaseModel):
    sentence: str
    url: str          # 프론트에서 그대로 재생할 수 있는 경로 (/api/audio/...)
    duration_ms: int
    audio_format: str


def synthesize(text: str, speed: float = 1.0) -> TtsOut:
    """TTS 서버에 합성을 요청한다. 실패하면 SPEECH_SYNTHESIS_FAILED 를 던진다."""
    t0 = time.perf_counter()  # [AI 추가] 261027
    try:
        response = requests.post(
            f"{settings.tts_url}/synthesize",
            # [AI 수정] 260930 MeloTTS 가 "13,470원"·"2팩"·"2026-10-05" 를 한 자리씩 읽어서,
            # 합성 서버에는 숫자를 한글로 풀어 쓴 읽기용 문장을 보낸다. 화면 자막(sentence)은 원래 문장 그대로다.
            json={"text": to_speech_text(text), "speed": speed},
            timeout=_TTS_TIMEOUT_SEC,
        )
        response.raise_for_status()
        data = response.json()
        log_tts_synth(t0, text, data=data)  # [AI 추가] 261027
        return TtsOut(
            sentence=text,  # [AI 수정] 260930
            url=f"/api/audio/{data['url'].rsplit('/', 1)[-1]}",
            duration_ms=data["duration_ms"],
            audio_format=data["audio_format"],
        )
    except (requests.RequestException, KeyError, ValueError) as e:
        log_tts_synth(t0, text, error=e)  # [AI 추가] 261027
        # 명세: SPEECH_SYNTHESIS_FAILED 는 user_sentences 를 보내지 않는다 (프론트가 자막으로 대체)
        raise AppError("SPEECH_SYNTHESIS_FAILED", 502, "음성 합성 실패", "none")


def _cache_key(text: str, speed: float) -> str:
    digest = hashlib.sha256(f"{speed}:{text}".encode()).hexdigest()
    # [AI 수정] 260930 읽기용 문장으로 바꾸기 전에 만든 음성이 캐시에서 다시 나오지 않도록 키를 바꿈 (v2)
    return f"tts:cache:v2:{digest}"


async def get_speech(text: str, speed: float = 1.0) -> TtsOut:
    """문장 음성 합성. 같은 문장·속도는 다시 합성하지 않고 캐시에서 바로 돌려준다.

    음성 합성 서버는 문장 하나를 만드는 데도 시간이 걸리고 메모리를 크게 쓰므로(모델이 상주),
    공지·안내처럼 반복되는 문장을 매번 새로 만들지 않는 것이 시연 서버의 안정성에 중요하다.
    """
    key = _cache_key(text, speed)
    t_cache = time.perf_counter()  # [AI 추가] 261027
    cached = await redis_client.get(key)
    log_tts_cache(t_cache, bool(cached))  # [AI 추가] 261027
    if cached:
        return TtsOut(**json.loads(cached))

    out = await asyncio.to_thread(synthesize, text, speed)

    async with SessionLocal() as db:
        ttl_hours = await get_config_int(db, "tts.cache_ttl_hours")
    await redis_client.set(key, out.model_dump_json(), ex=ttl_hours * 3600)
    return out


@router.post("/tts", response_model=TtsOut, summary="문장 음성 합성")
async def create_speech(data: TtsIn):
    # [AI 추가] 261021 대화 기록 파일: 실제로 읽어 준 문장과 걸린 시간 (캐시에서 나오면 수 ms)
    # 이 API 는 세션을 받지 않아서, 어느 대화의 문장인지는 바로 앞 chat 기록과 시각으로 맞춰 본다.
    t0 = time.perf_counter()
    try:
        out = await get_speech(data.text, data.speed)
    except AppError as e:
        write_turn("tts", text=data.text, speed=data.speed,
                   ms=round((time.perf_counter() - t0) * 1000), error=e.error_code)
        raise
    write_turn("tts", text=data.text, speed=data.speed, audio_ms=out.duration_ms, url=out.url,
               ms=round((time.perf_counter() - t0) * 1000))
    return out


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
