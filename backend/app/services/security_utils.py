import hashlib
import re
import secrets
from datetime import date, datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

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


WIB_TZ = timezone(timedelta(hours=7))


def wib_today(now_utc: Optional[datetime] = None) -> date:
    """Tanggal hari ini dalam zona WIB (Asia/Jakarta) untuk default tanggal bisnis."""
    current = ensure_utc(now_utc) or utcnow()
    return current.astimezone(WIB_TZ).date()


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
    payload: Dict[str, Any] = {
        "sub": user_public_id,
        "role": role,
        "tenant_id": tenant_id,
        "branch_id": branch_id,
        "type": "access",
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(minutes=settings.JWT_ACCESS_MINUTES)).timestamp()),
    }
    return jwt.encode(payload, settings.JWT_SECRET_KEY, algorithm="HS256")


def decode_access_token(token: str) -> Dict[str, Any]:
    """Decode dan validasi JWT Access Token."""
    return jwt.decode(token, settings.JWT_SECRET_KEY, algorithms=["HS256"])


def normalize_phone_id(raw_phone: Optional[str]) -> Optional[str]:
    """Normalisasi No. HP/WA Indonesia (spasi/strip/+62/62 -> format 08...)."""
    if raw_phone is None:
        return None
    stripped = re.sub(r"[\s\-\.\(\)]+", "", raw_phone.strip())
    if not stripped:
        return None
    if stripped.startswith("+62"):
        stripped = "0" + stripped[3:]
    elif stripped.startswith("62") and len(stripped) >= 10:
        stripped = "0" + stripped[2:]
    return stripped


def phone_lookup_variants(raw_phone: str) -> List[str]:
    """Hasilkan variasi No. HP/WA untuk pencarian login & cek keunikan (08..., 62..., +62..., raw)."""
    variants: List[str] = []
    trimmed = raw_phone.strip()
    if trimmed:
        variants.append(trimmed)
    norm = normalize_phone_id(trimmed)
    if norm:
        if norm not in variants:
            variants.append(norm)
        if norm.startswith("0") and len(norm) >= 9 and norm.isdigit():
            intl = "62" + norm[1:]
            plus_intl = "+" + intl
            for v in (intl, plus_intl):
                if v not in variants:
                    variants.append(v)
    return variants


def slugify_name(text: str) -> str:
    """Buat slug URL-safe dari nama farm."""
    cleaned = re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")
    return cleaned or "farm-koi"


PIN_6_REGEX = re.compile(r"^\d{6}$")


def is_valid_pin_6(raw_pin: Optional[str]) -> bool:
    """Pastikan PIN tepat terdiri dari 6 digit angka."""
    if raw_pin is None:
        return False
    return bool(PIN_6_REGEX.match(raw_pin.strip()))


def normalize_pin_6(raw_pin: Optional[str]) -> Optional[str]:
    """Kembalikan PIN 6 digit yang bersih atau None jika tidak valid."""
    if raw_pin is None:
        return None
    cleaned = raw_pin.strip()
    return cleaned if PIN_6_REGEX.match(cleaned) else None
