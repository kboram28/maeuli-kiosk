# ============================================================
# [백엔드 추가] 261019 — 생체정보(얼굴 특징값) 저장 암호화
#   member.face_embedding은 pgvector 컬럼(평문)이었으나, DB가 뚫려도 얼굴 데이터가
#   그대로 노출되지 않도록 앱에서 암호화해서 저장한다(개인정보보호법상 생체정보는
#   암호화 저장 대상). 암호화하면 DB가 더 이상 cosine_distance를 계산할 수 없으므로,
#   얼굴 로그인 비교는 이 모듈의 cosine_distance()로 앱(Python)에서 직접 계산한다.
#   마을 단위라 회원 수가 적어(인덱스도 원래 없었음) 성능에 영향 없다.
# ============================================================
import math
import struct

from cryptography.fernet import Fernet

from app.core.config import settings

_fernet = Fernet(settings.face_embedding_enc_key.encode())


def encrypt_embedding(embedding: list[float]) -> bytes:
    raw = struct.pack(f"{len(embedding)}f", *embedding)
    return _fernet.encrypt(raw)


def decrypt_embedding(token: bytes) -> list[float]:
    raw = _fernet.decrypt(bytes(token))
    count = len(raw) // 4
    return list(struct.unpack(f"{count}f", raw))


def encrypt_text(value: str) -> bytes:
    """[백엔드 추가] 261019 — member.name(이름) 암호화 저장에 사용."""
    return _fernet.encrypt(value.encode("utf-8"))


def decrypt_text(token: bytes) -> str:
    return _fernet.decrypt(bytes(token)).decode("utf-8")


def cosine_distance(a: list[float], b: list[float]) -> float:
    """pgvector의 <=> (cosine distance, 1 - cosine similarity)와 같은 정의."""
    dot = sum(x * y for x, y in zip(a, b))
    norm_a = math.sqrt(sum(x * x for x in a))
    norm_b = math.sqrt(sum(y * y for y in b))
    if norm_a == 0 or norm_b == 0:
        return 1.0
    return 1 - dot / (norm_a * norm_b)
