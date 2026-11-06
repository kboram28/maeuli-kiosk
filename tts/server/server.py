import os
import time  # [AI 추가] 261027
import uuid
import wave
from pathlib import Path

# [AI 추가] 261105 docker 로그 줄마다 시각(KST) — server/log_time.py (app/core/log_time.py 와 같은 파일)
try:
    from server.log_time import install_log_time
except ImportError:  # server/ 안에서 바로 실행할 때
    from log_time import install_log_time
install_log_time()

from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

import torch  # [AI 추가] 261027 계측용 장치 정보
from melo.api import TTS


app = FastAPI(title="M-AI TTS Server")

SOURCE = "tts/server.py"  # [AI 추가] 261105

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


# [AI 추가] 261027 AI-029 처리시간 계측: 모델이 실제로 올라간 장치와 순수 합성 시간을 응답 timing 에 싣는다 (app/ai/perf_log.py)
_param = next(tts.model.parameters())
DEVICE_INFO = {
    "model_device": str(_param.device),  # 이 요청을 처리한 모델의 장치 (cuda_available 은 쓸 수 있는지만 뜻한다)
    "cuda_available": torch.cuda.is_available(),
    "gpu_name": torch.cuda.get_device_name(0) if torch.cuda.is_available() else None,
    "torch": torch.__version__,
    "dtype": str(_param.dtype),
}
_request_count = 0  # 1 은 예열 뒤 첫 실제 요청


@app.post("/synthesize")
def synthesize(request: SpeechRequest):
    global _request_count
    filename = f"{uuid.uuid4()}.wav"
    audio_path = AUDIO_DIR / filename

    _request_count += 1  # [AI 추가] 261027
    t0 = time.perf_counter()  # [AI 추가] 261027
    tts.tts_to_file(
        request.text,
        0,
        str(audio_path),
        speed=request.speed,
    )
    synth_ms = (time.perf_counter() - t0) * 1000  # [AI 추가] 261027

    with wave.open(str(audio_path), "rb") as wav_file:
        frames = wav_file.getnframes()
        sample_rate = wav_file.getframerate()
        duration_ms = int(frames / sample_rate * 1000)

    # [AI 추가] 261105 순수 합성 시간·장치를 tts 컨테이너 docker 로그에도
    print(f"[tts timing] ({SOURCE}) synth={synth_ms / 1000:.2f}s device={DEVICE_INFO['model_device']} "
          f"audio={duration_ms / 1000:.2f}s len={len(request.text)} speed={request.speed} req#{_request_count}", flush=True)

    return {
        "status": "success",
        "sentence": request.text,
        "url": f"/audio/{filename}",
        "duration_ms": duration_ms,
        "audio_format": "wav",
        "timing": {"synth_ms": round(synth_ms, 1), "request_index": _request_count, **DEVICE_INFO},  # [AI 추가] 261027
    }
