FROM python:3.9-slim

WORKDIR /app

COPY . /app

RUN apt-get update && apt-get install -y \
    build-essential \
    libsndfile1 \
    && rm -rf /var/lib/apt/lists/*

# pip 도구 업데이트
RUN python -m pip install --upgrade pip "setuptools<81" wheel

# CPU 전용 PyTorch 설치
RUN pip install \
    torch==2.8.0+cpu \
    torchaudio==2.8.0+cpu \
    --index-url https://download.pytorch.org/whl/cpu

# MeloTTS requirements에서 torch / torchaudio를 제외하고 설치
RUN grep -vE '^(torch|torchaudio)$' requirements.txt > requirements-cpu.txt \
    && pip install -r requirements-cpu.txt

# MeloTTS 설치
RUN pip install --no-deps -e .

# UniDic 설치
RUN python -m unidic download

# MeloTTS 모델 다운로드
RUN python melo/init_downloads.py

CMD ["python", "./melo/app.py", "--host", "0.0.0.0", "--port", "8888"]