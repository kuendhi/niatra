from datetime import date, datetime
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.middlewares.auth_guard import require_permission
from app.models.ai_recap import AiDailyRecap
from app.models.user import User
from app.schemas.ai_recap_schema import (
    AiRecapGenerateRequest,
    AiRecapItemResponse,
    AiRecapListResponse,
    AiRecapStatusResponse,
)
from app.services.ai_recap_service import (
    MAX_RECAPS_PER_DAY,
    generate_daily_recap,
    get_latest_recap_for_date,
    get_recap_daily_count,
    resolve_tenant_ai_credentials,
    serialize_ai_recap,
)
from app.services.dashboard_service import WIB_TZ
from app.services.pos_finance_helpers import client_ip, require_user_tenant_id

router = APIRouter(prefix="/api/v1/ai-recaps", tags=["AiDailyRecap"])


def _wib_today() -> date:
    return datetime.now(WIB_TZ).date()


@router.get("/status", response_model=AiRecapStatusResponse)
def get_ai_recap_status(
    recap_date: Optional[date] = Query(default=None),
    current_user: User = Depends(require_permission("finance_sak", "view")),
    db: Session = Depends(get_db),
) -> AiRecapStatusResponse:
    """Status koneksi API AI, sisa kuota harian (maks 3), & rekap terbaru hari target."""
    tenant_id = require_user_tenant_id(current_user)
    target_day = recap_date or _wib_today()
    is_conn, provider, model, _, conn_msg = resolve_tenant_ai_credentials(db, tenant_id)
    used = get_recap_daily_count(db, tenant_id, target_day)
    remaining = max(0, MAX_RECAPS_PER_DAY - used)
    latest = get_latest_recap_for_date(db, tenant_id, target_day)

    return AiRecapStatusResponse(
        recap_date=target_day,
        is_connected=is_conn,
        connection_message=conn_msg,
        ai_provider=provider,
        ai_model=model,
        max_daily_quota=MAX_RECAPS_PER_DAY,
        used_today=used,
        remaining_quota=remaining,
        can_generate=bool(is_conn and remaining > 0),
        latest_recap=serialize_ai_recap(latest) if latest is not None else None,
    )


@router.post("/generate", response_model=AiRecapItemResponse)
def create_ai_recap(
    request: Request,
    payload: Optional[AiRecapGenerateRequest] = None,
    current_user: User = Depends(require_permission("finance_sak", "view")),
    db: Session = Depends(get_db),
) -> AiRecapItemResponse:
    """Bangkitkan Rekapitulasi AI harian terstruktur (maksimal 3 kali/hari per tenant)."""
    tenant_id = require_user_tenant_id(current_user)
    target_day = payload.recap_date if payload and payload.recap_date else _wib_today()
    recap = generate_daily_recap(
        db,
        tenant_id=tenant_id,
        user_id=current_user.id,
        target_date=target_day,
        ip_address=client_ip(request),
    )
    return serialize_ai_recap(recap)


@router.get("", response_model=AiRecapListResponse)
def list_ai_recaps(
    recap_date: Optional[date] = Query(default=None),
    limit: int = Query(default=30, ge=1, le=90),
    current_user: User = Depends(require_permission("finance_sak", "view")),
    db: Session = Depends(get_db),
) -> AiRecapListResponse:
    """Daftar log arsip Rekapitulasi AI milik tenant aktif (urut terbaru)."""
    tenant_id = require_user_tenant_id(current_user)
    stmt = select(AiDailyRecap).where(AiDailyRecap.tenant_id == tenant_id)
    if recap_date is not None:
        stmt = stmt.where(AiDailyRecap.recap_date == recap_date)
    rows = (
        db.execute(
            stmt.order_by(
                AiDailyRecap.recap_date.desc(),
                AiDailyRecap.run_sequence.desc(),
                AiDailyRecap.id.desc(),
            ).limit(limit)
        )
        .scalars()
        .all()
    )
    items = [serialize_ai_recap(r) for r in rows]
    return AiRecapListResponse(items=items, total=len(items))


@router.get("/{public_id}", response_model=AiRecapItemResponse)
def get_ai_recap_detail(
    public_id: str,
    current_user: User = Depends(require_permission("finance_sak", "view")),
    db: Session = Depends(get_db),
) -> AiRecapItemResponse:
    """Detail satu log Rekapitulasi AI terisolasi tenant_id."""
    tenant_id = require_user_tenant_id(current_user)
    row = db.execute(
        select(AiDailyRecap).where(
            AiDailyRecap.tenant_id == tenant_id,
            AiDailyRecap.public_id == public_id,
        )
    ).scalar_one_or_none()
    if row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Log Rekapitulasi AI tidak ditemukan pada farm Anda.",
        )
    return serialize_ai_recap(row)
