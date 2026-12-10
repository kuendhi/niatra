from typing import Optional

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy.orm import Session

from app.controllers.invoice_controller import _require_invoice_permission
from app.core.database import get_db
from app.middlewares.auth_guard import require_addon
from app.middlewares.security import limiter
from app.models.user import User
from app.schemas.ai_quick_receipt_voice_schema import (
    VoiceQuickReceiptAgentRequest,
    VoiceQuickReceiptAgentResponse,
    VoiceQuickReceiptStatusResponse,
)
from app.services.ai_quick_receipt_voice_service import (
    get_voice_quick_receipt_status,
    process_voice_quick_receipt_turn,
)

router = APIRouter(
    prefix="/api/v1/wizard/voice-quick-receipt",
    tags=["AiVoiceQuickReceipt"],
)


@router.get("/status", response_model=VoiceQuickReceiptStatusResponse)
def read_voice_quick_receipt_status(
    branch_public_id: Optional[str] = Query(default=None, max_length=36),
    _: User = Depends(require_addon("ai_assistant")),
    current_user: User = Depends(_require_invoice_permission("create_edit")),
    db: Session = Depends(get_db),
) -> VoiceQuickReceiptStatusResponse:
    """Cek status koneksi API AI Pengaturan outlet/vendor aktif tanpa membocorkan API key."""
    return get_voice_quick_receipt_status(
        db,
        current_user=current_user,
        branch_public_id=branch_public_id,
    )


@router.post("/turn", response_model=VoiceQuickReceiptAgentResponse)
@limiter.limit("30/minute")
def submit_voice_quick_receipt_turn(
    payload: VoiceQuickReceiptAgentRequest,
    request: Request,
    _: User = Depends(require_addon("ai_assistant")),
    current_user: User = Depends(_require_invoice_permission("create_edit")),
    db: Session = Depends(get_db),
) -> VoiceQuickReceiptAgentResponse:
    """Proses perintah suara Wizard Buat Kuitansi Cepat (default Walk-in, match customer DB >= 80% & auto-save)."""
    return process_voice_quick_receipt_turn(
        db,
        payload=payload,
        request=request,
        current_user=current_user,
    )
