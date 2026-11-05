import json
import os
import tempfile
import uuid
import time
from pathlib import Path

import grpc
import nest_pb2
import nest_pb2_grpc

# [AI 추가] 261105 docker 로그 줄마다 시각(KST) — server/log_time.py (app/core/log_time.py 와 같은 파일)
try:
    from server.log_time import install_log_time
except ImportError:  # server/ 안에서 바로 실행할 때
    from log_time import install_log_time
install_log_time()

from fastapi import FastAPI, File, HTTPException, UploadFile

import subprocess  # 업로드 파일 → raw PCM 변환(ffmpeg)
import threading  # [AI 추가] 261020 CLOVA 가 오디오를 끝까지 처리했는지 응답 쪽에서 요청 쪽으로 알림

from starlette.concurrency import run_in_threadpool  # gRPC 호출(블로킹)을 이벤트 루프 밖에서 실행


CLIENT_SECRET = os.environ.get("CLOVA_SPEECH_SECRET", "NAVER_API_KEY")  # 해당 API 키는 코드에서 받지 않고 docker-compose 의 environment(.env 의 CLOVA_SPEECH_SECRET)로 받는다.

app = FastAPI(title="M-AI STT Server (CLOVA Speech)")

CLOVA_HOST = "clovaspeech-gw.ncloud.com:50051"
CLOVA_TIMEOUT_SEC = 25  # 백엔드(app/api/stt.py)의 30초 타임아웃보다 짧게
UPLOAD_DIR = Path("/app/uploads")  # server.py 와 같음
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)

def generate_requests(audio_path):
    # 초기 설정 요청: 음성 인식 설정
    yield nest_pb2.NestRequest(
        type=nest_pb2.RequestType.CONFIG,
        config=nest_pb2.NestConfig(
            config=json.dumps({  # [AI 수정] 261025 도메인 부스팅, 키워드 부스팅 추가
                "transcription": {"language": "ko"}, 
                "useDomainBoostings": True,
                "keywordBoosting": {
                    "boostingIDs": [
                        "keyword_boosing_m-ai", 
                    ]
                }
            })
        )
    )

    # 스트리밍: 오디오 파일을 열고 32,000 바이트씩 읽음
    with open(audio_path, "rb") as audio_file:
        while True:
            chunk = audio_file.read(32000)  # 오디오 파일의 청크를 읽음
            if not chunk:  # 데이터가 더 이상 없으면
                break  # 루프 종료
            yield nest_pb2.NestRequest(
                type=nest_pb2.RequestType.DATA,
                data=nest_pb2.NestData(
                    chunk=chunk,
                    extra_contents=json.dumps({"seqId": 0, "epFlag": False})
                )
            )

# server.py 가 WhisperModel을 시작할 때 한 번 올리듯, 여기서는 CLOVA 서버로 가는 gRPC 채널·stub을 시작할 때 한 번 만들고 모든 요청이 재사용한다.
channel = grpc.secure_channel(CLOVA_HOST, grpc.ssl_channel_credentials())
model = nest_pb2_grpc.NestServiceStub(channel)

METADATA = (("authorization", f"Bearer {CLIENT_SECRET}"),)
PAD_SEC = 1

# 예열: 컨테이너가 뜰 때 TLS 연결을 미리 맺어 둔다(server.py 의 무음 예열과 같은 이유).
try:
    grpc.channel_ready_future(channel).result(timeout=5)  # timeout=5 : 채널이 준비될 때까지 5초 대기
except Exception:
    pass  # 예열 실패는 서버 시작을 막지 않는다. 첫 요청이 조금 느려질 뿐이다.


def _to_pcm(src_path: Path, dst_path: Path) -> None:
    # CLOVA 스트리밍은 16kHz·1채널·16bit raw PCM(헤더 없음)만 받는다.
    # 브라우저 녹음(webm/ogg/wav 등)을 ffmpeg 로 맞춰 준다.
    subprocess.run(
        ["ffmpeg", "-y", "-loglevel", "error", "-i", str(src_path),
         "-ac", "1", "-ar", "16000", "-f", "s16le", "-acodec", "pcm_s16le",
         "-af", f"apad=pad_dur={PAD_SEC}",  # [AI 추가] 261020 끝에 무음을 붙임(아래 model_recognize 참고) -> 끝에 붙인 무음(PAD_SEC) 덕분에 끊기는 곳은 항상 무음
         str(dst_path)],
        check=True,
    )

# [AI 추가] 261020 
def _requests_with_end(pcm_path: Path, caught_up: threading.Event):
    yield from generate_requests(str(pcm_path))
    caught_up.wait(CLOVA_TIMEOUT_SEC)
    yield nest_pb2.NestRequest(
        type=nest_pb2.RequestType.DATA,
        data=nest_pb2.NestData(chunk=b"", extra_contents=json.dumps({"seqId": 0, "epFlag": True})),  
        # 응답의 endTimestamp가 오디오 끝에 닿을 때까지 기다렸다가 epFlag=True 를 보낸다.
        # CLOVA 는 오디오를 실시간 속도로 0.4초씩 처리하고, epFlag=True 를 받으면 그때까지 처리한 데서 끊는다.
    )

def model_recognize(pcm_path: Path) -> tuple[str, float | None]:  # [AI 수정] 261023
    audio_ms = pcm_path.stat().st_size / 32  # 16000Hz × 2byte × 1ch = 32byte/ms
    caught_up = threading.Event()
    responses = model.recognize(_requests_with_end(pcm_path, caught_up), metadata=METADATA, timeout=CLOVA_TIMEOUT_SEC)
    texts = []
    confidences = []  # [AI 추가] 261023 조각마다 오는 transcription.confidence
    for response in responses:
        contents = json.loads(response.contents)
        if "config" in contents.get("responseType", []):  # [AI 추가] 261102 부스팅 설정이 적용됐는지 확인용
            print("[stt config]", json.dumps(contents.get("config"), ensure_ascii=False), flush=True)
        if "transcription" in contents.get("responseType", []):
            transcription = contents.get("transcription") or {}
            text = transcription.get("text", "")  # [AI 추가] 261023
            texts.append(text)
            c = transcription.get("confidence")  # [AI 추가] 261023 숫자가 아니면(null 등) 건너뛴다 → text 인식까지 실패시키지 않게
            print(  # [AI 추가] 261102 어느 조각이 신뢰도를 끌어내리는지 확인용
                f"[stt piece] #{len(texts)} text={text!r} conf={c}"
                f" start={transcription.get('startTimestamp')} end={transcription.get('endTimestamp')}",
                flush=True,
            )
            if isinstance(c, (int, float)) and text.strip():
                confidences.append(float(c))
            if transcription.get("endTimestamp", 0) >= audio_ms - PAD_SEC * 1000:  # 원래 녹음 끝까지 처리됨
                caught_up.set()

    # [AI 추가] 261023 낮으면 전체 재확인하는 용도라 가장 낮은 조각 기준(한 조각만 틀려도 재확인). 0.0~1.0 으로 맞춘다.
    confidence = min(max(min(confidences), 0.0), 1.0) if confidences else None

    # 조각마다 띄어쓰기가 이미 들어 있다("지", " 뭐가", " 있는지 ", "좀 들", "어보자 ") → 그대로 이어 붙인다.
    full_text = "".join(texts).strip()
    print(f"[stt sentence] text={full_text!r} pieces={len(texts)} min_conf={confidence}", flush=True)  # [AI 추가] 261102 위 조각 로그와 함께 본다
    return full_text, confidence


@app.get("/health")
def health():
    return {"status": "ok", "model": "clova-speech-streaming"}

@app.post("/transcribe")
async def transcribe(audio: UploadFile = File(...)):
    suffix = Path(audio.filename or "audio.wav").suffix or ".wav"
    temp_path = UPLOAD_DIR / f"{uuid.uuid4()}{suffix}"
    pcm_path = temp_path.with_suffix(".pcm")
    try:
        content = await audio.read()
        temp_path.write_bytes(content)
        t_convert = time.perf_counter()  # [AI 추가] 261027 AI-029 계측: webm → PCM 변환 시간
        await run_in_threadpool(_to_pcm, temp_path, pcm_path)
        convert_ms = (time.perf_counter() - t_convert) * 1000  # [AI 추가] 261027
        print(f"[stt timing] convert = {convert_ms / 1000:.2f}s", flush=True)  # [AI 추가] 261103 webm → PCM 변환 시간을 콘솔에서도 바로 보려고

        # docker compose logs -f api stt | findstr /C:"stt timing" 으로 시간 측정
        t0 = time.perf_counter()
        text, confidence = await run_in_threadpool(model_recognize, pcm_path)  # [AI 수정] 261023
        recognize_ms = (time.perf_counter() - t0) * 1000  # [AI 추가] 261027 CLOVA 스트리밍 인식 왕복
        duration = pcm_path.stat().st_size / 32000 - PAD_SEC  # 16000Hz × 2byte × 1ch, 붙인 무음 제외
        print(f"[stt timing] model = {time.perf_counter() - t0:.2f}s audio={duration:.1f}s conf={confidence}", flush=True)  # [AI 수정] 261023 기준값 정할 때 conf 분포 확인용
        
        return {
            "status": "success",
            "text": text,
            "confidence": confidence,  # [AI 추가] 261023
            "language": "ko",
            "duration_sec": duration,
            # [AI 추가] 261027 AI-029 계측 (백엔드 app/api/stt.py 가 perf 로그로 남긴다)
            "timing": {"convert_ms": round(convert_ms, 1), "recognize_ms": round(recognize_ms, 1)},
        }
    except grpc.RpcError as e:
        raise HTTPException(status_code=502, detail=f"클로바 모델 인식 실패: {e.code()} {e.details()}")
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"음성 반다쓰기 실패: {e}")
    finally:
        temp_path.unlink(missing_ok=True)
        pcm_path.unlink(missing_ok=True)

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
    return {"status": "ok", "model": "NAVER_CLOVA_SPEECH_STREAMING"}

@app.post("/transcribe")
async def transcribe(audio: UploadFile = File(...)):
    suffix = Path(audio.filename or "audio.wav").suffix or ".wav"
    temp_path = UPLOAD_DIR / f"{uuid.uuid4()}{suffix}"
    try:
        content = await audio.read()
        temp_path.write_bytes(content)
        
        # docker compose logs -f api stt | findstr /C:"stt timing" 으로 시간 측정
        t0 = time.perf_counter()  # 순수 STT 모델의 인식 시간 측정
        
        segments, info = model.transcribe(str(temp_path), language="ko", beam_size=1, vad_filter=True)  # 수정해볼 것: beam_size, 추가해볼 것: vad_filter=True (무음 구간 건너뛰기)
        text = "".join(segment.text for segment in segments).strip()

        print(f"[stt timing] model = {time.perf_counter() - t0:.2f}s audio={info.duration:.1f}s", flush=True)  # 순수 STT 모델의 인식 시간 측정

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
