import hashlib
import re
import secrets
from datetime import datetime, timedelta, timezone
from typing import Any, Optional

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError

from app.core.config import get_settings

settings = get_settings()
_password_hasher = PasswordHasher()


def ensure_utc(dt: Optional[datetime]) -> Optional[datetime]:
    """Normalisasi datetime dari MariaDB/MySQL menjadi aware UTC."""
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def hash_password(password: str) -> str:
    """Hash sandi dengan Argon2id."""
    return _password_hasher.hash(password)


def verify_password(password_hash: str, plain_password: str) -> bool:
    """Verifikasi sandi terhadap hash Argon2id."""
    try:
        return _password_hasher.verify(password_hash, plain_password)
    except VerifyMismatchError:
        return False


def hash_token(raw_token: str) -> str:
    """Hash token mentah menggunakan SHA-256 hex (64 karakter)."""
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def generate_opaque_token() -> str:
    return secrets.token_urlsafe(48)


def create_access_token(
    *,
    user_public_id: str,
    role: str,
    tenant_id: Optional[str],
    branch_id: Optional[str],
) -> str:
    """Buat JWT Access Token berumur pendek (default 15 menit)."""
    now = utcnow()
    payload: dict[str, Any] = {
        "sub": user_public_id,
        "role": role,
        "tenant_id": tenant_id,
        "branch_id": branch_id,
        "type": "access",
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(minutes=settings.JWT_ACCESS_MINUTES)).timestamp()),
    }
    return jwt.encode(payload, settings.JWT_SECRET_KEY, algorithm="HS256")


def decode_access_token(token: str) -> dict[str, Any]:
    """Decode dan validasi JWT Access Token."""
    return jwt.decode(token, settings.JWT_SECRET_KEY, algorithms=["HS256"])


def slugify_name(text: str) -> str:
    """Buat slug URL-safe dari nama farm."""
    cleaned = re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")
    return cleaned or "farm-koi"
