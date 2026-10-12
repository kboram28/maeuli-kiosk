import io
import os
import shutil
import subprocess
import time
import wave
from functools import lru_cache
from pathlib import Path

import requests
from dotenv import load_dotenv


# 프로젝트 루트의 .env 로드 (없으면 그냥 넘어가고, 컨테이너에서는 환경 변수로 받는다)
BASE_DIR = Path(__file__).resolve().parent.parent
ENV_PATH = BASE_DIR / ".env"

load_dotenv(ENV_PATH)

SAMPLING_RATE = 16000
MAX_AUDIO_SEC = 60  # CLOVA Speech 단문 인식(short) API의 길이 제한


class ClovaSpeechShortClient:
    def __init__(self, secret: str, api_url: str = "https://clovaspeech-gw.ncloud.com/recog/v1/stt"):
        self.api_url = api_url
        self.secret = secret

    def recognize(self, voice, lang="Kor", boostings=None, timeout=60):
        """voice: 파일 경로 또는 소리 bytes"""
        headers = {
            "X-CLOVASPEECH-API-KEY": self.secret,
            "Content-Type": "application/octet-stream",
        }

        params = {
            "lang": lang,
        }

        if boostings:
            if isinstance(boostings, (list, tuple)):
                boostings = "\t".join(boostings)

            params["boostings"] = boostings

        if isinstance(voice, (str, Path)):
            with open(voice, "rb") as f:
                voice = f.read()

        response = requests.post(
            self.api_url,
            headers=headers,
            params=params,
            data=voice,
            timeout=timeout,
        )

        response.raise_for_status()

        return response.json()


def get_client():
    secret = os.getenv("NAVER_API_KEY")

    if not secret:
        raise RuntimeError(
            "NAVER_API_KEY를 찾을 수 없습니다.\n"
            f".env 파일 위치를 확인하세요: {ENV_PATH}"
        )

    return ClovaSpeechShortClient(secret=secret)


@lru_cache(maxsize=1)
def load_stt_model():
    # stt_model.py 와 같은 이름으로 맞춰 둔다. 서버 시작 시 미리 호출하면 API 키 누락을 바로 알 수 있다.
    return get_client()


def to_wav_bytes(voice: bytes) -> tuple[bytes, float]:
    """브라우저 녹음(webm/m4a 등)을 CLOVA가 받는 16kHz 모노 WAV로 메모리에서 변환한다(임시 파일 없음).

    파이프로 바로 WAV를 내보내면 ffmpeg가 헤더의 길이 값을 못 채우므로, raw PCM을 받아 wave로 감싼다.
    반환: (WAV bytes, 소리 길이 초)
    """
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        raise RuntimeError("ffmpeg를 찾을 수 없습니다. 소리 형식 변환에 필요합니다.")

    proc = subprocess.run(
        [ffmpeg, "-i", "pipe:0", "-ar", str(SAMPLING_RATE), "-ac", "1", "-f", "s16le",
         "-loglevel", "quiet", "pipe:1"],
        input=voice,
        stdout=subprocess.PIPE,
        check=True,
    )
    pcm = proc.stdout

    buf = io.BytesIO()
    with wave.open(buf, "wb") as f:
        f.setnchannels(1)
        f.setsampwidth(2)  # 16bit
        f.setframerate(SAMPLING_RATE)
        f.writeframes(pcm)

    return buf.getvalue(), len(pcm) / (SAMPLING_RATE * 2)


def stt_model(voice, boostings=None):  # stt_model.stt_model 과 같은 모양으로 바꿔 끼울 수 있다
    """음성(파일 경로 또는 업로드된 bytes)을 텍스트로 바꾸고 단계별 걸린 시간을 함께 돌려준다.

    반환 형태는 stt_model.py 와 같다: text, audio_sec, decode_sec, infer_sec, elapsed_sec
    boostings: 잘 알아들어야 하는 단어 목록(예: 마을 이름, 품앗이). CLOVA 전용 옵션.
    """
    client = load_stt_model()

    start = time.perf_counter()

    if isinstance(voice, (str, Path)):
        with open(voice, "rb") as f:
            voice = f.read()
    wav, audio_sec = to_wav_bytes(voice)
    if audio_sec > MAX_AUDIO_SEC:
        raise ValueError(f"CLOVA 단문 인식은 {MAX_AUDIO_SEC}초까지만 가능합니다 (입력 {audio_sec:.1f}초)")
    decoded = time.perf_counter()

    result = client.recognize(wav, boostings=boostings)

    end = time.perf_counter()

    return {
        "text": (result.get("text") or "").strip(),
        "audio_sec": round(audio_sec, 3),
        "decode_sec": round(decoded - start, 3),
        "infer_sec": round(end - decoded, 3),
        "elapsed_sec": round(end - start, 3),
    }
