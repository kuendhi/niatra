from typing import Optional

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.middlewares.auth_guard import require_addon, require_permission
from app.middlewares.security import limiter
from app.models.user import User
from app.schemas.ai_sale_voice_schema import (
    VoiceSaleAgentRequest,
    VoiceSaleAgentResponse,
    VoiceSaleStatusResponse,
)
from app.services.ai_sale_voice_service import (
    get_voice_sale_status,
    process_voice_sale_turn,
)

router = APIRouter(prefix="/api/v1/wizard/voice-sale", tags=["AiVoiceSale"])


@router.get("/status", response_model=VoiceSaleStatusResponse)
def read_voice_sale_status(
    branch_public_id: Optional[str] = Query(default=None, max_length=36),
    _: User = Depends(require_addon("ai_assistant")),
    current_user: User = Depends(require_permission("pos", "create_edit")),
    db: Session = Depends(get_db),
) -> VoiceSaleStatusResponse:
    """Cek status koneksi API AI Pengaturan outlet/vendor aktif tanpa membocorkan API key."""
    return get_voice_sale_status(
        db,
        current_user=current_user,
        branch_public_id=branch_public_id,
    )


@router.post("/turn", response_model=VoiceSaleAgentResponse)
@limiter.limit("30/minute")
def submit_voice_sale_turn(
    payload: VoiceSaleAgentRequest,
    request: Request,
    _: User = Depends(require_addon("ai_assistant")),
    current_user: User = Depends(require_permission("pos", "create_edit")),
    db: Session = Depends(get_db),
) -> VoiceSaleAgentResponse:
    """Proses perintah suara Penjualan Hari Ini (hanya 5 data wajib & auto-save bila lengkap)."""
    return process_voice_sale_turn(
        db,
        payload=payload,
        request=request,
        current_user=current_user,
    )
