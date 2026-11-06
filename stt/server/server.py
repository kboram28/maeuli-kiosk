import os
import tempfile
import uuid
from pathlib import Path
import time  # [AI 추가] 261019

# [AI 추가] 261105 docker 로그 줄마다 시각(KST) — server/log_time.py (app/core/log_time.py 와 같은 파일)
try:
    from server.log_time import install_log_time
except ImportError:  # server/ 안에서 바로 실행할 때
    from log_time import install_log_time
install_log_time()

from fastapi import FastAPI, File, HTTPException, UploadFile
from faster_whisper import WhisperModel

app = FastAPI(title="M-AI STT Server")

MODEL_SIZE = os.environ.get("WHISPER_MODEL_SIZE", "large-v3-turbo")  # [AI 수정] 261016 small → large-v3-turbo
UPLOAD_DIR = Path("/app/uploads")
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)

# CPU 전용(장비에 GPU가 없다는 전제, TTS 서버와 같음). int8 양자화로 CPU에서도 속도를 확보한다.
model = WhisperModel(MODEL_SIZE, device="cpu", compute_type="int8")

# [백엔드 추가] 첫 인식은 모델 내부 준비 때문에 유독 느리다. 컨테이너가 뜰 때 미리 한 번 돌려서
# 첫 실제 요청이 그 지연을 겪지 않게 한다(TTS 서버의 예열과 같은 이유).
try:
    _warmup_path = UPLOAD_DIR / "_warmup.wav"
    import wave

    with wave.open(str(_warmup_path), "wb") as f:
        f.setnchannels(1)
        f.setsampwidth(2)
        f.setframerate(16000)
        f.writeframes(b"\x00\x00" * 1600)  # 무음 0.1초
    list(model.transcribe(str(_warmup_path), language="ko")[0])
    _warmup_path.unlink(missing_ok=True)
except Exception:
    pass  # 예열 실패는 서버 시작을 막지 않는다. 첫 요청이 조금 느려질 뿐이다.


@app.get("/health")
def health():
    return {"status": "ok", "model": MODEL_SIZE}


@app.post("/transcribe")
async def transcribe(audio: UploadFile = File(...)):
    suffix = Path(audio.filename or "audio.wav").suffix or ".wav"
    temp_path = UPLOAD_DIR / f"{uuid.uuid4()}{suffix}"
    try:
        content = await audio.read()
        temp_path.write_bytes(content)
        
        # docker compose logs -f api stt | findstr /C:"stt timing" 으로 시간 측정
        t0 = time.perf_counter()  # [AI 추가] 261019 순수 STT 모델의 인식 시간 측정
        
        segments, info = model.transcribe(str(temp_path), language="ko", beam_size=1, vad_filter=True)  # 수정해볼 것: beam_size, 추가해볼 것: vad_filter=True (무음 구간 건너뛰기)
        text = "".join(segment.text for segment in segments).strip()

        print(f"[stt timing] model = {time.perf_counter() - t0:.2f}s audio={info.duration:.1f}s", flush=True)  # [AI 추가] 261019 순수 STT 모델의 인식 시간 측정

        return {
            "status": "success",
            "text": text,
            "language": info.language,
            "duration_sec": info.duration,
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"transcribe failed: {e}")
    finally:
        temp_path.unlink(missing_ok=True)
