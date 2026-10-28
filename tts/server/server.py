import os
import uuid
import wave
from pathlib import Path

from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from melo.api import TTS


app = FastAPI(title="M-AI TTS Server")

AUDIO_DIR = Path("/app/audio")
AUDIO_DIR.mkdir(parents=True, exist_ok=True)

app.mount("/audio", StaticFiles(directory=AUDIO_DIR), name="audio")

# [AI 수정] 261027 CPU/GPU 비교용 — 장치를 환경변수로 고른다. 기본은 cpu, GPU 는 cuda (docker-compose.gpu.yml 에서 넘김)
tts = TTS(language="KR", device=os.getenv("TTS_DEVICE", "cpu"))

# [백엔드 수정] 첫 문장 합성은 내부 준비 과정(문장 분석 등) 때문에 유독 느리다(약 20초 이상).
# 컨테이너가 뜰 때 미리 한 번 짧게 합성해서, 첫 실제 요청이 그 지연을 겪지 않게 한다.
try:
    _warmup_path = AUDIO_DIR / "_warmup.wav"
    tts.tts_to_file("안녕하세요.", 0, str(_warmup_path), speed=1.0)
    _warmup_path.unlink(missing_ok=True)
except Exception:
    pass  # 예열은 실패해도 서버 시작을 막지 않는다. 첫 요청이 조금 느려질 뿐이다.


class SpeechRequest(BaseModel):
    text: str
    speed: float = 1.0


@app.get("/health")
def health():
    return {"status": "ok"}


@app.post("/synthesize")
def synthesize(request: SpeechRequest):
    filename = f"{uuid.uuid4()}.wav"
    audio_path = AUDIO_DIR / filename

    tts.tts_to_file(
        request.text,
        0,
        str(audio_path),
        speed=request.speed,
    )

    with wave.open(str(audio_path), "rb") as wav_file:
        frames = wav_file.getnframes()
        sample_rate = wav_file.getframerate()
        duration_ms = int(frames / sample_rate * 1000)

    return {
        "status": "success",
        "sentence": request.text,
        "url": f"/audio/{filename}",
        "duration_ms": duration_ms,
        "audio_format": "wav",
    }
