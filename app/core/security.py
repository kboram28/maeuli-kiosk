import bcrypt
import hashlib

# bcrypt는 72바이트까지만 처리합니다. PIN·비밀번호는 훨씬 짧지만
# 단말 키처럼 긴 값이 들어올 수 있어 잘라서 넘깁니다.
_MAX_BYTES = 72


def _to_bytes(raw: str) -> bytes:
    return raw.encode("utf-8")[:_MAX_BYTES]


def hash_secret(raw: str) -> str:
    return bcrypt.hashpw(_to_bytes(raw), bcrypt.gensalt()).decode("utf-8")


def verify_secret(raw: str, hashed: str) -> bool:
    try:
        return bcrypt.checkpw(_to_bytes(raw), hashed.encode("utf-8"))
    except ValueError:
        return False


def hash_device_key(raw: str) -> str:
    """단말 키(X-Kiosk-Key)용. 매 요청 DB에서 바로 찾아야 해서 고정 해시를 씁니다."""
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()