from typing import Optional

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.middlewares.auth_guard import require_addon, require_permission
from app.middlewares.security import limiter
from app.models.user import User
from app.schemas.ai_expense_voice_schema import (
    VoiceExpenseAgentRequest,
    VoiceExpenseAgentResponse,
    VoiceExpenseStatusResponse,
)
from app.services.ai_expense_voice_service import (
    get_voice_expense_status,
    process_voice_expense_turn,
)

router = APIRouter(prefix="/api/v1/wizard/voice-expense", tags=["AiVoiceExpense"])


@router.get("/status", response_model=VoiceExpenseStatusResponse)
def read_voice_expense_status(
    branch_public_id: Optional[str] = Query(default=None, max_length=36),
    _: User = Depends(require_addon("ai_assistant")),
    current_user: User = Depends(require_permission("finance_sak", "create_edit")),
    db: Session = Depends(get_db),
) -> VoiceExpenseStatusResponse:
    """Cek status koneksi API AI Pengaturan outlet/vendor aktif tanpa membocorkan API key."""
    return get_voice_expense_status(
        db,
        current_user=current_user,
        branch_public_id=branch_public_id,
    )


@router.post("/turn", response_model=VoiceExpenseAgentResponse)
@limiter.limit("30/minute")
def submit_voice_expense_turn(
    payload: VoiceExpenseAgentRequest,
    request: Request,
    _: User = Depends(require_addon("ai_assistant")),
    current_user: User = Depends(require_permission("finance_sak", "create_edit")),
    db: Session = Depends(get_db),
) -> VoiceExpenseAgentResponse:
    """Proses perintah suara Catatan Pengeluaran (pencocokan penerima/vendor DB & auto-save SAK)."""
    return process_voice_expense_turn(
        db,
        payload=payload,
        request=request,
        current_user=current_user,
    )
