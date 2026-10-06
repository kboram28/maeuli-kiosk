import re
import time
from functools import lru_cache

import numpy as np
import torch
from transformers import pipeline
from transformers.pipelines.audio_utils import ffmpeg_read

MODEL_ID = "openai/whisper-large-v3-turbo"
SAMPLING_RATE = 16000  # Whisper 입력 규격


@lru_cache(maxsize=1)
def load_stt_model():
    # 모델 로드는 수 초~수십 초 걸리므로 프로세스당 한 번만 한다. 서버 시작 시 미리 호출해 둘 것.
    pipe = pipeline(
        "automatic-speech-recognition",
        model=MODEL_ID,
        torch_dtype=torch.float16 if torch.cuda.is_available() else torch.float32,
        device=0 if torch.cuda.is_available() else -1,
    )

    # 첫 추론은 내부 준비 때문에 유독 느리므로 무음 1초로 예열한다.
    pipe(np.zeros(SAMPLING_RATE, dtype=np.float32), generate_kwargs={"language": "korean", "task": "transcribe"})

    return pipe


def stt_model(voice):  # STT 모델 사용을 위해서는 이것을 사용할 것
    """음성(파일 경로 또는 업로드된 bytes)을 텍스트로 바꾸고 단계별 걸린 시간을 함께 돌려준다.

    m4a/webm/wav 등 ffmpeg가 읽을 수 있는 형식이면 모두 가능하다(ffmpeg 실행 파일 필요).
    """
    pipe = load_stt_model()

    start = time.perf_counter()

    # 디코딩 + 16kHz 모노 변환을 메모리에서 처리 (임시 wav 파일 불필요)
    if isinstance(voice, str):
        with open(voice, "rb") as f:
            voice = f.read()
    audio = ffmpeg_read(voice, SAMPLING_RATE)
    decoded = time.perf_counter()

    result = pipe(
        {"raw": audio, "sampling_rate": SAMPLING_RATE},
        chunk_length_s=30,  # 30초 넘는 녹음도 잘라서 처리
        generate_kwargs={
            "language": "korean",
            "task": "transcribe",
        },
    )

    end = time.perf_counter()

    return {
        "text": result["text"],
        "audio_sec": round(len(audio) / SAMPLING_RATE, 3),
        "decode_sec": round(decoded - start, 3),
        "infer_sec": round(end - decoded, 3),
        "elapsed_sec": round(end - start, 3),
    }
