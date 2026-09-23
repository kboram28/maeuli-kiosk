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

tts = TTS(language="KR", device="cpu")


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
