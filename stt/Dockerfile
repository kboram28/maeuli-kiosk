FROM python:3.11-slim

WORKDIR /app

RUN apt-get update && apt-get install -y \
    ffmpeg \
    && rm -rf /var/lib/apt/lists/*

RUN pip install --no-cache-dir --upgrade pip

RUN pip install --no-cache-dir \
    faster-whisper==1.0.3 \
    requests \
    fastapi \
    uvicorn \
    python-multipart

# 컨테이너 빌드 시점에 whisper-small(CPU, int8) 모델을 미리 받아 둔다.
# (처음 요청 때 다운로드하면 시연 중 첫 인식이 아주 오래 걸림)
RUN python -c "from faster_whisper import WhisperModel; WhisperModel('small', device='cpu', compute_type='int8')"

COPY server /app/server

EXPOSE 8002

CMD ["uvicorn", "server.server:app", "--host", "0.0.0.0", "--port", "8002"]
