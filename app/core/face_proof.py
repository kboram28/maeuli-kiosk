"""얼굴 임베딩 서명 확인. [백엔드 추가] 261222 — 보안 점검 B.

왜: 얼굴 로그인은 브라우저가 보낸 임베딩(512개 숫자)을 그대로 믿었다. 사진 속임 방지(라이브니스)는 키오스크 PC의
카메라 프로그램(face/camera_server.py)에서만 하므로, 단말 키(프론트 번들에 공개됨)만 있으면 누구나 남의 사진으로
계산한 임베딩을 서버에 바로 보내 그 사람으로 로그인할 수 있었다.

어떻게: 카메라 프로그램이 결과마다 서명(proof)을 붙이고, 브라우저는 그대로 넘기기만 한다. 서버는
  - 서명이 맞는지 (FACE_CAMERA_SECRET 으로 HMAC-SHA256. 이 키는 서버와 키오스크 PC 에만 있다)
  - 서명 시각이 가까운지 (±MAX_SKEW_SEC)
  - 같은 서명을 두 번 쓰지 않았는지 (nonce 1회용, Redis)
  - 촬영 모드가 맞는지 (로그인용 결과로 등록하거나 그 반대를 막는다)
를 확인한다. 서명 형식은 face/camera_server.py 의 face_proof() 와 똑같아야 한다.

설정: FACE_CAMERA_SECRET(서버 .env 와 카메라 프로그램 환경변수에 같은 값). FACE_PROOF_REQUIRED=false 면 검사를 건너뛴다
(카메라 없이 가짜 카메라(VITE_CAMERA_MOCK)로 화면만 시험하는 로컬 전용. 운영에서는 끄지 않는다).
"""
import hashlib
import hmac
import time

from app.core.config import settings
from app.core.redis_client import redis_client

PROOF_VERSION = "v1"
MAX_SKEW_SEC = 300       # 키오스크 PC 와 서버 시계가 조금 달라도 통과하도록 앞뒤 5분
NONCE_TTL_SEC = 2 * MAX_SKEW_SEC + 60


def embedding_digest(embedding: list[float]) -> str:
    """소수 6자리로 고정해 해시한다 (JSON 을 거치며 표기가 달라져도 같은 값이 나오게)."""
    text = ",".join(f"{float(x):.6f}" for x in embedding)
    return hashlib.sha256(text.encode()).hexdigest()


def proof_message(mode: str, ts: int, nonce: str, embedding: list[float]) -> str:
    return f"{PROOF_VERSION}|{mode}|{ts}|{nonce}|{embedding_digest(embedding)}"


def sign(secret: str, mode: str, ts: int, nonce: str, embedding: list[float]) -> str:
    return hmac.new(secret.encode(), proof_message(mode, ts, nonce, embedding).encode(),
                    hashlib.sha256).hexdigest()


async def check_face_proof(proof, mode: str, embedding: list[float]) -> str | None:
    """통과하면 None, 아니면 실패 이유(로그용 짧은 영문)를 돌려준다. proof 는 FaceProofIn 또는 None."""
    if not settings.face_proof_required:
        return None
    secret = settings.face_camera_secret
    if len(secret) < 32:  # 비었거나 CHANGE_ME 같은 짧은 값은 키가 없는 것과 같다
        return "server_secret_missing"
    if proof is None:
        return "proof_missing"
    if abs(int(time.time()) - proof.ts) > MAX_SKEW_SEC:
        return "proof_expired"
    expected = sign(secret, mode, proof.ts, proof.nonce, embedding)
    if not hmac.compare_digest(expected, proof.sig):
        return "proof_bad_signature"
    # 서명이 맞을 때만 1회용 번호를 소모한다 (가짜 서명으로 남의 번호를 미리 써 버리지 못하게)
    if not await redis_client.set(f"face_proof_nonce:{proof.nonce}", "1", nx=True, ex=NONCE_TTL_SEC):
        return "proof_replayed"
    return None
