FROM python:3.9-slim

WORKDIR /app

RUN apt-get update && apt-get install -y \
    build-essential \
    libsndfile1 \
    && rm -rf /var/lib/apt/lists/*

RUN python -m pip install --upgrade pip "setuptools<81" wheel

# [AI 수정] 261027 CPU/GPU 비교용 — torch 종류를 빌드 인자로 고른다. 기본은 cpu, GPU 는 cu126 (docker-compose.gpu.yml 에서 넘김)
ARG TORCH_INDEX=cpu
RUN pip install \
    torch==2.8.0 \
    torchaudio==2.8.0 \
    --index-url https://download.pytorch.org/whl/${TORCH_INDEX}

COPY MeloTTS /app/MeloTTS
COPY download_kr.py /app/download_kr.py

WORKDIR /app/MeloTTS

RUN grep -vE '^(torch|torchaudio)$' requirements.txt > requirements-cpu.txt \
    && pip install -r requirements-cpu.txt

RUN pip install --no-deps -e .

RUN python -m unidic download

RUN python /app/download_kr.py

RUN python -c "from transformers import AutoModelForMaskedLM, AutoTokenizer; AutoTokenizer.from_pretrained('kykim/bert-kor-base'); AutoModelForMaskedLM.from_pretrained('kykim/bert-kor-base')"

COPY server /app/server

WORKDIR /app

RUN pip install fastapi uvicorn

EXPOSE 8001

CMD ["uvicorn", "server.server:app", "--host", "0.0.0.0", "--port", "8001"]