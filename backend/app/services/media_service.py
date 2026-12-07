import base64
import binascii
import io
import re
import uuid
from pathlib import Path
from typing import Optional, Tuple

from fastapi import HTTPException, status
from PIL import Image, ImageOps, UnidentifiedImageError

from app.core.config import get_settings

BACKEND_ROOT = Path(__file__).resolve().parent.parent.parent
UPLOADS_ROOT = get_settings().UPLOAD_ROOT
KOI_UPLOADS_DIR = UPLOADS_ROOT / "koi"
BRANDING_UPLOADS_DIR = UPLOADS_ROOT / "branding"
AVATAR_UPLOADS_DIR = UPLOADS_ROOT / "avatars"
TRANSACTION_UPLOADS_DIR = UPLOADS_ROOT / "transactions"
SIGNATURE_UPLOADS_DIR = UPLOADS_ROOT / "signatures"
KOI_UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
BRANDING_UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
AVATAR_UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
TRANSACTION_UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
SIGNATURE_UPLOADS_DIR.mkdir(parents=True, exist_ok=True)

ALLOWED_IMAGE_FORMATS = {"JPEG", "MPO", "PNG", "WEBP", "BMP", "GIF"}
MAX_RAW_UPLOAD_BYTES = 10 * 1024 * 1024  # 10 MB
MAX_AVATAR_RAW_BYTES = 5 * 1024 * 1024  # 5 MB
MAX_TRANSACTION_RAW_BYTES = 20 * 1024 * 1024  # 20 MB
MAX_QRIS_RAW_BYTES = 20 * 1024 * 1024  # 20 MB
MAX_SIGNATURE_RAW_BYTES = 5 * 1024 * 1024  # 5 MB
MAX_WEBP_BYTES = 150 * 1024  # < 150 KB
MAX_TRANSACTION_WEBP_BYTES = 199_680  # < 200.000 bytes (195 KB <= 200 KB)
MAX_QRIS_WEBP_BYTES = 200 * 1024  # <= 200 KB agar garis QR tetap tajam
MAX_DIMENSION_PX = 1080
MAX_AVATAR_DIMENSION_PX = 512
MAX_SIGNATURE_DIMENSION_PX = 720
MAX_TRANSACTION_DIMENSION_PX = 1280

INTERNAL_ATTACHMENT_REGEX = re.compile(
    r"^/(?:api/)?uploads/(?:transactions|koi|branding|signatures)/[a-zA-Z0-9-]+/[a-zA-Z0-9._-]+\.(?:webp|jpg|jpeg|png)$",
    re.IGNORECASE,
)

VIDEO_URL_REGEX = re.compile(
    r"^https://(?:(?:www|m|vt|vm)\.)?(?:youtube\.com|youtu\.be|tiktok\.com|instagram\.com)/[^\s]+$",
    re.IGNORECASE,
)


def validate_video_url(video_url: Optional[str]) -> Optional[str]:
    """Validasi link video eksternal hanya dari YouTube, TikTok, atau Instagram."""
    if video_url is None:
        return None
    cleaned = video_url.strip()
    if not cleaned:
        return None
    if not VIDEO_URL_REGEX.match(cleaned):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Link video hanya diizinkan dari youtube.com, youtu.be, tiktok.com, atau instagram.com (HTTPS).",
        )
    return cleaned


def _safe_tenant_folder(category_dir: Path, tenant_public_id: str) -> Path:
    if not re.fullmatch(r"[a-zA-Z0-9-]+", tenant_public_id):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Identitas tenant tidak valid untuk penyimpanan media.",
        )
    category_resolved = category_dir.resolve()
    target_dir = (category_resolved / tenant_public_id).resolve()
    if category_resolved not in target_dir.parents:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Lokasi penyimpanan tidak valid.",
        )
    target_dir.mkdir(parents=True, exist_ok=True)
    return target_dir


def _encode_webp_under_limit(
    img: Image.Image,
    max_dimension: int = MAX_DIMENSION_PX,
    max_webp_bytes: int = MAX_WEBP_BYTES,
    flatten_white_bg: bool = False,
) -> bytes:
    """Resize maksimal max_dimension dan kompres bertahap hingga ukuran <= max_webp_bytes."""
    working = ImageOps.exif_transpose(img)
    if working.mode in ("I;16", "I;16B", "I;16L", "I", "F"):
        extrema = working.getextrema()
        max_val = extrema[1] if isinstance(extrema, tuple) and len(extrema) == 2 else 0
        scale = (1.0 / 256.0) if isinstance(max_val, (int, float)) and max_val > 255 else 1.0
        working = working.point(lambda p: p * scale).convert("RGB")
    elif working.mode in ("RGBA", "LA") or (working.mode == "P" and "transparency" in working.info):
        working = working.convert("RGBA")
        if flatten_white_bg:
            white_canvas = Image.new("RGB", working.size, (255, 255, 255))
            white_canvas.paste(working, mask=working.split()[3])
            working = white_canvas
    elif working.mode != "RGB":
        working = working.convert("RGB")

    working.thumbnail((max_dimension, max_dimension), Image.Resampling.LANCZOS)

    for _scale_step in range(6):
        for quality in (85, 75, 65, 55, 45, 35, 25):
            buf = io.BytesIO()
            working.save(buf, format="WEBP", quality=quality, method=6)
            data = buf.getvalue()
            if len(data) <= max_webp_bytes:
                return data

        new_w = max(128, int(working.width * 0.8))
        new_h = max(128, int(working.height * 0.8))
        if new_w == working.width and new_h == working.height:
            break
        working = working.resize((new_w, new_h), Image.Resampling.LANCZOS)

    raise HTTPException(
        status_code=status.HTTP_400_BAD_REQUEST,
        detail=f"Gambar terlalu besar dan gagal dikompres di bawah {max_webp_bytes // 1024} KB.",
    )


def _save_webp_image_with_size(
    raw_bytes: bytes,
    category_dir: Path,
    tenant_public_id: str,
    url_prefix: str,
    *,
    max_raw_bytes: int = MAX_RAW_UPLOAD_BYTES,
    max_dimension: int = MAX_DIMENSION_PX,
    max_webp_bytes: int = MAX_WEBP_BYTES,
    oversize_status: int = status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
    oversize_detail: str = "Ukuran file mentah maksimal 10 MB.",
    flatten_white_bg: bool = False,
) -> Tuple[str, int]:
    """Validasi magic bytes gambar, re-encode ke WebP <= max_webp_bytes, dan simpan dengan UUID acak."""
    if not raw_bytes:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="File gambar kosong atau gagal terbaca dari perangkat. Coba pilih ulang gambar dari Galeri HP.",
        )
    if len(raw_bytes) > max_raw_bytes:
        raise HTTPException(
            status_code=oversize_status,
            detail=oversize_detail,
        )

    head = raw_bytes[:32].lstrip()
    head_lower = head.lower()
    if head_lower.startswith((b"<!doctype", b"<html", b"<svg", b"<?xml", b"%pdf")):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="File yang dipilih bukan gambar valid (HTML/SVG/PDF tidak diizinkan).",
        )

    try:
        with Image.open(io.BytesIO(raw_bytes)) as probe:
            img_format = (probe.format or "").upper()
            probe.verify()
    except (UnidentifiedImageError, OSError, SyntaxError, ValueError) as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="File bukan gambar valid (gunakan screenshot/foto JPG, PNG, atau WebP dari Galeri).",
        ) from exc

    if img_format not in ALLOWED_IMAGE_FORMATS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Format gambar '{img_format or 'tidak dikenal'}' belum didukung. Simpan sebagai JPG/PNG/WebP lalu coba lagi.",
        )

    with Image.open(io.BytesIO(raw_bytes)) as source_img:
        webp_bytes = _encode_webp_under_limit(
            source_img,
            max_dimension=max_dimension,
            max_webp_bytes=max_webp_bytes,
            flatten_white_bg=flatten_white_bg,
        )

    tenant_dir = _safe_tenant_folder(category_dir, tenant_public_id)
    filename = f"{uuid.uuid4()}.webp"
    dest_path = tenant_dir / filename
    dest_path.write_bytes(webp_bytes)

    return f"{url_prefix}/{tenant_public_id}/{filename}", len(webp_bytes)


def _save_webp_image(
    raw_bytes: bytes,
    category_dir: Path,
    tenant_public_id: str,
    url_prefix: str,
    *,
    max_raw_bytes: int = MAX_RAW_UPLOAD_BYTES,
    max_dimension: int = MAX_DIMENSION_PX,
    oversize_status: int = status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
    oversize_detail: str = "Ukuran file mentah maksimal 10 MB.",
) -> str:
    rel_path, _size = _save_webp_image_with_size(
        raw_bytes,
        category_dir,
        tenant_public_id,
        url_prefix,
        max_raw_bytes=max_raw_bytes,
        max_dimension=max_dimension,
        oversize_status=oversize_status,
        oversize_detail=oversize_detail,
    )
    return rel_path


def validate_and_save_koi_webp(raw_bytes: bytes, tenant_public_id: str) -> str:
    """Simpan foto koi terkompresi WebP < 150 KB di uploads/koi/{tenant_public_id}/."""
    return _save_webp_image(raw_bytes, KOI_UPLOADS_DIR, tenant_public_id, "uploads/koi")


def validate_and_save_branding_webp(raw_bytes: bytes, tenant_public_id: str) -> str:
    """Simpan logo farm terkompresi WebP < 150 KB di uploads/branding/{tenant_public_id}/."""
    return _save_webp_image(
        raw_bytes, BRANDING_UPLOADS_DIR, tenant_public_id, "uploads/branding"
    )


def validate_and_save_qris_webp(raw_bytes: bytes, tenant_public_id: str) -> str:
    """Simpan gambar QRIS statis terkompresi WebP tajam (<= 200 KB, maks 20 MB mentah) per tenant."""
    rel_path, _size = _save_webp_image_with_size(
        raw_bytes,
        BRANDING_UPLOADS_DIR,
        tenant_public_id,
        "uploads/branding",
        max_raw_bytes=MAX_QRIS_RAW_BYTES,
        max_dimension=MAX_DIMENSION_PX,
        max_webp_bytes=MAX_QRIS_WEBP_BYTES,
        oversize_status=status.HTTP_400_BAD_REQUEST,
        oversize_detail="Ukuran foto/screenshot QRIS maksimal 20 MB. Coba pilih file yang lebih kecil.",
        flatten_white_bg=True,
    )
    return rel_path


def save_qris_base64(data_url: str, tenant_public_id: str) -> str:
    """Validasi & simpan gambar QRIS data URI (mitigasi upload WebView Android) ke WebP <= 200 KB."""
    cleaned = (data_url or "").strip()
    match = re.match(
        r"^data:(?:image/(?:webp|jpeg|jpg|png|bmp|gif|mpo)|application/octet-stream);base64,([A-Za-z0-9+/=\s]+)$",
        cleaned,
        re.IGNORECASE,
    )
    if not match:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Format data gambar QRIS tidak valid. Gunakan JPG, PNG, atau WebP.",
        )
    b64_body = re.sub(r"\s+", "", match.group(1))
    try:
        raw_bytes = base64.b64decode(b64_body, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Data gambar QRIS rusak saat dikirim. Coba pilih ulang gambar dari Galeri.",
        ) from exc
    return validate_and_save_qris_webp(raw_bytes, tenant_public_id)


def validate_and_save_avatar_webp(raw_bytes: bytes, owner_folder: str) -> str:
    """Simpan foto profil akun terkompresi WebP (< 150 KB, maks 512x512) di uploads/avatars/{owner_folder}/."""
    return _save_webp_image(
        raw_bytes,
        AVATAR_UPLOADS_DIR,
        owner_folder,
        "uploads/avatars",
        max_raw_bytes=MAX_AVATAR_RAW_BYTES,
        max_dimension=MAX_AVATAR_DIMENSION_PX,
        oversize_status=status.HTTP_400_BAD_REQUEST,
        oversize_detail="Ukuran foto profil maksimal 5 MB.",
    )


def validate_and_save_signature_webp(raw_bytes: bytes, tenant_public_id: str) -> str:
    """Validasi magic bytes & simpan gambar tanda tangan basah ke WebP (< 150 KB) terisolasi per tenant."""
    return _save_webp_image(
        raw_bytes,
        SIGNATURE_UPLOADS_DIR,
        tenant_public_id,
        "uploads/signatures",
        max_raw_bytes=MAX_SIGNATURE_RAW_BYTES,
        max_dimension=MAX_SIGNATURE_DIMENSION_PX,
        oversize_status=status.HTTP_400_BAD_REQUEST,
        oversize_detail="Ukuran file tanda tangan maksimal 5 MB.",
    )


def save_signature_base64(data_url: str, tenant_public_id: str) -> str:
    """Validasi data URL tanda tangan basah kanvas (PNG/WebP/JPG) dan simpan aman per tenant_id."""
    cleaned = (data_url or "").strip()
    match = re.match(
        r"^data:(?:image/(?:webp|jpeg|jpg|png|bmp|gif)|application/octet-stream);base64,([A-Za-z0-9+/=\s]+)$",
        cleaned,
        re.IGNORECASE,
    )
    if not match:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Format gambar tanda tangan tidak valid. Gunakan goresan kanvas atau JPG/PNG/WebP.",
        )
    b64_body = re.sub(r"\s+", "", match.group(1))
    try:
        raw_bytes = base64.b64decode(b64_body, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Data gambar tanda tangan rusak. Silakan tanda ulang lalu simpan.",
        ) from exc
    return validate_and_save_signature_webp(raw_bytes, tenant_public_id)


def validate_and_save_transaction_webp(raw_bytes: bytes, tenant_public_id: str) -> Tuple[str, int]:
    """Simpan lampiran gambar transaksi terkompresi WebP (<= 200 KB, maks 1280px) per tenant."""
    return _save_webp_image_with_size(
        raw_bytes,
        TRANSACTION_UPLOADS_DIR,
        tenant_public_id,
        "uploads/transactions",
        max_raw_bytes=MAX_TRANSACTION_RAW_BYTES,
        max_dimension=MAX_TRANSACTION_DIMENSION_PX,
        max_webp_bytes=MAX_TRANSACTION_WEBP_BYTES,
        oversize_status=status.HTTP_400_BAD_REQUEST,
        oversize_detail="Ukuran gambar mentah maksimal 20 MB.",
    )


def save_transaction_proof_base64_with_size(
    data_url: str, tenant_public_id: str
) -> Tuple[str, int]:
    """Validasi & simpan bukti bayar data URI (WebView fallback / offline) ke WebP < 200 KB per tenant."""
    cleaned = (data_url or "").strip()
    match = re.match(
        r"^data:(?:image/(?:webp|jpeg|jpg|png|bmp|gif|mpo)|application/octet-stream);base64,([A-Za-z0-9+/=\s]+)$",
        cleaned,
        re.IGNORECASE,
    )
    if not match:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Format bukti pembayaran tidak valid. Gunakan foto/screenshot JPG, PNG, atau WebP.",
        )
    b64_body = re.sub(r"\s+", "", match.group(1))
    try:
        raw_bytes = base64.b64decode(b64_body, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Data gambar bukti pembayaran rusak.",
        ) from exc
    rel_path, size_bytes = validate_and_save_transaction_webp(raw_bytes, tenant_public_id)
    return f"/{rel_path}", size_bytes


def save_transaction_proof_base64(data_url: str, tenant_public_id: str) -> str:
    """Validasi & simpan bukti bayar data URI (mode offline sync) ke WebP < 200 KB per tenant."""
    attachment_url, _size_bytes = save_transaction_proof_base64_with_size(
        data_url, tenant_public_id
    )
    return attachment_url


def sanitize_internal_attachment_url(raw_url: Optional[str]) -> Optional[str]:
    """Validasi ketat agar attachment_url hanya merujuk path media internal aplikasi."""
    if raw_url is None:
        return None
    cleaned = raw_url.strip()
    if not cleaned:
        return None
    if "\x00" in cleaned or ".." in cleaned or "\\" in cleaned:
        raise ValueError("URL lampiran gambar tidak valid.")
    lower = cleaned.lower()
    if lower.startswith(("http://", "https://", "//", "javascript:", "data:")):
        raise ValueError("URL lampiran eksternal tidak diizinkan.")
    if not cleaned.startswith("/"):
        cleaned = f"/{cleaned}"
    if not INTERNAL_ATTACHMENT_REGEX.match(cleaned):
        raise ValueError("URL lampiran gambar harus berasal dari unggahan media internal aplikasi.")
    if cleaned.startswith("/api/uploads/"):
        cleaned = cleaned[len("/api"):]
    return cleaned


def delete_uploaded_media_file(file_path: Optional[str]) -> None:
    """Hapus file WebP fisik secara aman dari direktori uploads/{koi,branding,avatars,transactions}."""
    if not file_path or "\x00" in file_path:
        return
    cleaned = file_path.split("?", 1)[0].replace("\\", "/").strip().lstrip("/")
    if cleaned.startswith("uploads/"):
        cleaned = cleaned[len("uploads/"):]
    if not cleaned or ".." in Path(cleaned).parts:
        return

    candidate = (UPLOADS_ROOT.resolve() / cleaned).resolve()
    allowed_roots = (
        KOI_UPLOADS_DIR.resolve(),
        BRANDING_UPLOADS_DIR.resolve(),
        AVATAR_UPLOADS_DIR.resolve(),
        TRANSACTION_UPLOADS_DIR.resolve(),
        SIGNATURE_UPLOADS_DIR.resolve(),
    )
    if any(root in candidate.parents for root in allowed_roots) and candidate.is_file():
        candidate.unlink(missing_ok=True)


def delete_koi_media_file(file_path: str) -> None:
    """Wrapper kompatibilitas untuk menghapus foto koi fisik."""
    delete_uploaded_media_file(file_path)


def resolve_upload_file(filepath: str) -> Path:
    """Validasi jalur file upload anti-path-traversal dan pastikan berada di dalam UPLOADS_ROOT."""
    if not filepath or "\x00" in filepath:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="File tidak ditemukan.")

    cleaned = filepath.replace("\\", "/").strip().lstrip("/")
    if cleaned.startswith("uploads/"):
        cleaned = cleaned[len("uploads/"):]
    if not cleaned or ".." in Path(cleaned).parts:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="File tidak ditemukan.")

    uploads_root = UPLOADS_ROOT.resolve()
    target = (uploads_root / cleaned).resolve()
    if uploads_root not in target.parents or not target.is_file():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="File tidak ditemukan.")
    return target
