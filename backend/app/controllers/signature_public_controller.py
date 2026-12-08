from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.middlewares.security import limiter
from app.schemas.signature_schema import PublicSignatureVerifyResponse
from app.services.signature_verification_service import decrypt_and_verify_signature_token

router = APIRouter(prefix="/api/public/signature", tags=["PublicSignature"])


@router.get("/verify", response_model=PublicSignatureVerifyResponse)
@limiter.limit("60/minute")
def verify_public_signature_qr(
    request: Request,
    token: str = Query(..., min_length=10, max_length=2048),
    db: Session = Depends(get_db),
) -> PublicSignatureVerifyResponse:
    """
    Endpoint publik untuk memindai & memverifikasi keabsahan kode QR tanda tangan terenkripsi.
    Tidak memerlukan login dan tidak membocorkan ID internal maupun rahasia server.
    """
    _ = request
    return decrypt_and_verify_signature_token(db, token)
