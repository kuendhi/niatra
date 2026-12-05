import base64
import hashlib
from typing import Optional

from cryptography.fernet import Fernet, InvalidToken

from app.core.config import get_settings


def _build_fernet_key() -> bytes:
    """Bangun key Fernet 32-byte URL-safe base64 dari INTEGRATION_ENCRYPTION_KEY atau fallback SECRET_KEY/JWT_SECRET_KEY."""
    settings = get_settings()
    raw_key = (settings.INTEGRATION_ENCRYPTION_KEY or "").strip()
    if raw_key:
        try:
            key_bytes = raw_key.encode("utf-8")
            Fernet(key_bytes)
            return key_bytes
        except Exception:
            digest = hashlib.sha256(raw_key.encode("utf-8")).digest()
            return base64.urlsafe_b64encode(digest)

    fallback_source = (settings.SECRET_KEY or settings.JWT_SECRET_KEY).encode("utf-8")
    digest = hashlib.sha256(fallback_source).digest()
    return base64.urlsafe_b64encode(digest)


def _get_fernet() -> Fernet:
    return Fernet(_build_fernet_key())


def encrypt_secret(plain_text: Optional[str]) -> Optional[str]:
    """Enkripsi kredensial sensitif sebelum disimpan ke MySQL."""
    if plain_text is None:
        return None
    cleaned = plain_text.strip()
    if not cleaned:
        return None
    token = _get_fernet().encrypt(cleaned.encode("utf-8"))
    return token.decode("utf-8")


def decrypt_secret(cipher_text: Optional[str]) -> Optional[str]:
    """Dekripsi kredensial terenkripsi saat dibutuhkan di sisi server."""
    if not cipher_text:
        return None
    try:
        plain = _get_fernet().decrypt(cipher_text.encode("utf-8"))
        return plain.decode("utf-8")
    except InvalidToken:
        return None


def mask_secret(value: Optional[str]) -> str:
    """Samarkan kredensial agar nilai mentah tidak pernah dikirim pada response GET."""
    if not value:
        return ""
    cleaned = value.strip()
    if not cleaned:
        return ""
    if len(cleaned) <= 4:
        return "••••••••"
    return "••••••••" + cleaned[-4:]


def mask_encrypted_secret(cipher_text: Optional[str]) -> str:
    """Dekripsi internal lalu kembalikan versi mask untuk API GET."""
    if not cipher_text:
        return ""
    decrypted = decrypt_secret(cipher_text)
    if decrypted is None:
        return "••••••••"
    return mask_secret(decrypted)


def is_masked_or_empty(value: Optional[str]) -> bool:
    """Deteksi apakah nilai dari form kosong atau masih berupa string mask."""
    if value is None:
        return True
    cleaned = value.strip()
    if not cleaned:
        return True
    return cleaned.startswith("••••")
