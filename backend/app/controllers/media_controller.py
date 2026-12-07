from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.middlewares.auth_guard import get_current_user
from app.models.user import User
from app.services.audit_service import log_audit
from app.services.entitlement_service import get_effective_permissions
from app.services.media_service import (
    MAX_TRANSACTION_RAW_BYTES,
    save_transaction_proof_base64_with_size,
    validate_and_save_transaction_webp,
)
from app.services.pos_finance_helpers import client_ip, require_user_tenant_id

router = APIRouter(prefix="/api/v1/media", tags=["MediaUpload"])


class TransactionImageUploadResponse(BaseModel):
    attachment_url: str
    size_bytes: int


class TransactionImageBase64Request(BaseModel):
    image_data_url: str = Field(..., min_length=32, max_length=2_000_000)


def _assert_media_upload_permission(db: Session, current_user: User) -> str:
    tenant_id = require_user_tenant_id(current_user)
    if current_user.role == "owner":
        return tenant_id
    perms, _ = get_effective_permissions(db, current_user)
    can_pos = bool(perms.get("pos", {}).get("can_create_edit"))
    can_fin = bool(perms.get("finance_sak", {}).get("can_create_edit"))
    can_tax = bool(perms.get("tax_report", {}).get("can_create_edit"))
    can_inv = bool(perms.get("invoices", {}).get("can_create_edit"))
    if not (can_pos or can_fin or can_tax or can_inv):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Anda tidak memiliki izin mengunggah lampiran transaksi.",
        )
    return tenant_id


@router.post("/transaction-image", response_model=TransactionImageUploadResponse)
async def upload_transaction_image(
    request: Request,
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> TransactionImageUploadResponse:
    """Unggah gambar bukti/item transaksi (maks 20 MB mentah), kompres WebP < 200 KB per tenant."""
    tenant_id = _assert_media_upload_permission(db, current_user)

    raw_bytes = await file.read(MAX_TRANSACTION_RAW_BYTES + 1)
    if len(raw_bytes) > MAX_TRANSACTION_RAW_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="Ukuran gambar mentah maksimal 20 MB.",
        )
    rel_path, size_bytes = validate_and_save_transaction_webp(raw_bytes, tenant_id)
    attachment_url = f"/{rel_path}"

    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=tenant_id,
        action="TRANSACTION_IMAGE_UPLOAD",
        entity_type="media",
        entity_public_id=None,
        after_data={
            "attachment_url": attachment_url,
            "size_bytes": size_bytes,
        },
        ip_address=client_ip(request),
    )
    db.commit()

    return TransactionImageUploadResponse(
        attachment_url=attachment_url,
        size_bytes=size_bytes,
    )


@router.post("/transaction-image/fallback", response_model=TransactionImageUploadResponse)
def upload_transaction_image_fallback(
    request: Request,
    payload: TransactionImageBase64Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> TransactionImageUploadResponse:
    """Endpoint cadangan JSON/Base64 tervalidasi saat Android WebView gagal mengirim multipart."""
    tenant_id = _assert_media_upload_permission(db, current_user)
    attachment_url, size_bytes = save_transaction_proof_base64_with_size(
        payload.image_data_url, tenant_id
    )

    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=tenant_id,
        action="TRANSACTION_IMAGE_UPLOAD",
        entity_type="media",
        entity_public_id=None,
        after_data={
            "attachment_url": attachment_url,
            "size_bytes": size_bytes,
        },
        ip_address=client_ip(request),
    )
    db.commit()

    return TransactionImageUploadResponse(
        attachment_url=attachment_url,
        size_bytes=size_bytes,
    )
