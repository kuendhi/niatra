import io
import re
import uuid
from pathlib import Path
from typing import Optional

from fastapi import HTTPException, status
from PIL import Image, ImageOps, UnidentifiedImageError

from app.core.config import get_settings

BACKEND_ROOT = Path(__file__).resolve().parent.parent.parent
UPLOADS_ROOT = get_settings().UPLOAD_ROOT
KOI_UPLOADS_DIR = UPLOADS_ROOT / "koi"
BRANDING_UPLOADS_DIR = UPLOADS_ROOT / "branding"
AVATAR_UPLOADS_DIR = UPLOADS_ROOT / "avatars"
KOI_UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
BRANDING_UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
AVATAR_UPLOADS_DIR.mkdir(parents=True, exist_ok=True)

ALLOWED_IMAGE_FORMATS = {"JPEG", "PNG", "WEBP"}
MAX_RAW_UPLOAD_BYTES = 10 * 1024 * 1024  # 10 MB
MAX_AVATAR_RAW_BYTES = 5 * 1024 * 1024  # 5 MB
MAX_WEBP_BYTES = 150 * 1024  # < 150 KB
MAX_DIMENSION_PX = 1080
MAX_AVATAR_DIMENSION_PX = 512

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
) -> bytes:
    """Resize maksimal max_dimension dan kompres bertahap hingga ukuran < 150 KB."""
    working = ImageOps.exif_transpose(img)
    if working.mode in ("RGBA", "LA") or (working.mode == "P" and "transparency" in working.info):
        working = working.convert("RGBA")
    elif working.mode != "RGB":
        working = working.convert("RGB")

    working.thumbnail((max_dimension, max_dimension), Image.Resampling.LANCZOS)

    for _scale_step in range(4):
        for quality in (85, 75, 65, 55, 45, 35, 25):
            buf = io.BytesIO()
            working.save(buf, format="WEBP", quality=quality, method=6)
            data = buf.getvalue()
            if len(data) < MAX_WEBP_BYTES:
                return data

        new_w = max(128, int(working.width * 0.8))
        new_h = max(128, int(working.height * 0.8))
        if new_w == working.width and new_h == working.height:
            break
        working = working.resize((new_w, new_h), Image.Resampling.LANCZOS)

    raise HTTPException(
        status_code=status.HTTP_400_BAD_REQUEST,
        detail="Gambar terlalu besar dan gagal dikompres di bawah 150 KB.",
    )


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
    """Validasi magic bytes gambar, re-encode ke WebP < 150 KB, dan simpan dengan UUID acak."""
    if not raw_bytes:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="File gambar kosong.",
        )
    if len(raw_bytes) > max_raw_bytes:
        raise HTTPException(
            status_code=oversize_status,
            detail=oversize_detail,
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
        webp_bytes = _encode_webp_under_limit(source_img, max_dimension=max_dimension)

    tenant_dir = _safe_tenant_folder(category_dir, tenant_public_id)
    filename = f"{uuid.uuid4()}.webp"
    dest_path = tenant_dir / filename
    dest_path.write_bytes(webp_bytes)

    return f"{url_prefix}/{tenant_public_id}/{filename}"


def validate_and_save_koi_webp(raw_bytes: bytes, tenant_public_id: str) -> str:
    """Simpan foto koi terkompresi WebP < 150 KB di uploads/koi/{tenant_public_id}/."""
    return _save_webp_image(raw_bytes, KOI_UPLOADS_DIR, tenant_public_id, "uploads/koi")


def validate_and_save_branding_webp(raw_bytes: bytes, tenant_public_id: str) -> str:
    """Simpan logo farm atau QRIS terkompresi WebP < 150 KB di uploads/branding/{tenant_public_id}/."""
    return _save_webp_image(
        raw_bytes, BRANDING_UPLOADS_DIR, tenant_public_id, "uploads/branding"
    )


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


def delete_uploaded_media_file(file_path: Optional[str]) -> None:
    """Hapus file WebP fisik secara aman dari direktori uploads/{koi,branding,avatars}."""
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
