import io
import re
import uuid
from pathlib import Path
from typing import Optional

from fastapi import HTTPException, status
from PIL import Image, ImageOps, UnidentifiedImageError

BACKEND_ROOT = Path(__file__).resolve().parent.parent.parent
UPLOADS_ROOT = BACKEND_ROOT / "uploads"
KOI_UPLOADS_DIR = UPLOADS_ROOT / "koi"

ALLOWED_IMAGE_FORMATS = {"JPEG", "PNG", "WEBP"}
MAX_RAW_UPLOAD_BYTES = 10 * 1024 * 1024  # 10 MB
MAX_WEBP_BYTES = 150 * 1024  # < 150 KB
MAX_DIMENSION_PX = 1080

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


def _safe_tenant_folder(tenant_public_id: str) -> Path:
    if not re.fullmatch(r"[a-zA-Z0-9-]+", tenant_public_id):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Identitas tenant tidak valid untuk penyimpanan media.",
        )
    target_dir = (KOI_UPLOADS_DIR / tenant_public_id).resolve()
    if KOI_UPLOADS_DIR.resolve() not in target_dir.parents:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Lokasi penyimpanan tidak valid.",
        )
    target_dir.mkdir(parents=True, exist_ok=True)
    return target_dir


def _encode_webp_under_limit(img: Image.Image) -> bytes:
    """Resize maksimal 1080px dan kompres bertahap hingga ukuran < 150 KB."""
    working = ImageOps.exif_transpose(img)
    if working.mode in ("RGBA", "LA") or (working.mode == "P" and "transparency" in working.info):
        working = working.convert("RGBA")
    elif working.mode != "RGB":
        working = working.convert("RGB")

    working.thumbnail((MAX_DIMENSION_PX, MAX_DIMENSION_PX), Image.Resampling.LANCZOS)

    for _scale_step in range(4):
        for quality in (85, 75, 65, 55, 45, 35, 25):
            buf = io.BytesIO()
            working.save(buf, format="WEBP", quality=quality, method=6)
            data = buf.getvalue()
            if len(data) < MAX_WEBP_BYTES:
                return data

        new_w = max(320, int(working.width * 0.8))
        new_h = max(320, int(working.height * 0.8))
        if new_w == working.width and new_h == working.height:
            break
        working = working.resize((new_w, new_h), Image.Resampling.LANCZOS)

    raise HTTPException(
        status_code=status.HTTP_400_BAD_REQUEST,
        detail="Gambar terlalu besar dan gagal dikompres di bawah 150 KB.",
    )


def validate_and_save_koi_webp(raw_bytes: bytes, tenant_public_id: str) -> str:
    """Validasi magic bytes gambar, re-encode ke WebP < 150 KB, dan simpan dengan UUID acak."""
    if not raw_bytes:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="File gambar kosong.",
        )
    if len(raw_bytes) > MAX_RAW_UPLOAD_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="Ukuran file mentah maksimal 10 MB.",
        )

    try:
        with Image.open(io.BytesIO(raw_bytes)) as probe:
            img_format = (probe.format or "").upper()
            probe.verify()
    except (UnidentifiedImageError, OSError, SyntaxError) as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="File bukan gambar valid (hanya JPEG, PNG, atau WebP).",
        ) from exc

    if img_format not in ALLOWED_IMAGE_FORMATS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Format gambar ditolak. Gunakan JPEG, PNG, atau WebP.",
        )

    with Image.open(io.BytesIO(raw_bytes)) as source_img:
        webp_bytes = _encode_webp_under_limit(source_img)

    tenant_dir = _safe_tenant_folder(tenant_public_id)
    filename = f"{uuid.uuid4()}.webp"
    dest_path = tenant_dir / filename
    dest_path.write_bytes(webp_bytes)

    return f"uploads/koi/{tenant_public_id}/{filename}"


def delete_koi_media_file(file_path: str) -> None:
    """Hapus file WebP fisik secara aman dari direktori uploads/koi."""
    if not file_path:
        return
    candidate = (BACKEND_ROOT / file_path).resolve()
    koi_root = KOI_UPLOADS_DIR.resolve()
    if koi_root in candidate.parents and candidate.is_file():
        candidate.unlink(missing_ok=True)
