from typing import Optional

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.middlewares.auth_guard import require_addon, require_permission
from app.middlewares.security import limiter
from app.models.user import User
from app.schemas.ai_income_voice_schema import (
    VoiceIncomeAgentRequest,
    VoiceIncomeAgentResponse,
    VoiceIncomeStatusResponse,
)
from app.services.ai_income_voice_service import (
    get_voice_income_status,
    process_voice_income_turn,
)

router = APIRouter(prefix="/api/v1/wizard/voice-income", tags=["AiVoiceIncome"])


@router.get("/status", response_model=VoiceIncomeStatusResponse)
def read_voice_income_status(
    branch_public_id: Optional[str] = Query(default=None, max_length=36),
    _: User = Depends(require_addon("ai_assistant")),
    current_user: User = Depends(require_permission("finance_sak", "create_edit")),
    db: Session = Depends(get_db),
) -> VoiceIncomeStatusResponse:
    """Cek status koneksi API AI Pengaturan outlet/vendor aktif tanpa membocorkan API key."""
    return get_voice_income_status(
        db,
        current_user=current_user,
        branch_public_id=branch_public_id,
    )


@router.post("/turn", response_model=VoiceIncomeAgentResponse)
@limiter.limit("30/minute")
def submit_voice_income_turn(
    payload: VoiceIncomeAgentRequest,
    request: Request,
    _: User = Depends(require_addon("ai_assistant")),
    current_user: User = Depends(require_permission("finance_sak", "create_edit")),
    db: Session = Depends(get_db),
) -> VoiceIncomeAgentResponse:
    """Proses perintah suara Pemasukan Hari Ini (Walk-in default, match customer DB, & auto-save SAK)."""
    return process_voice_income_turn(
        db,
        payload=payload,
        request=request,
        current_user=current_user,
    )
