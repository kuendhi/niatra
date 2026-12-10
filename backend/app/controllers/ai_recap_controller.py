from datetime import date, datetime
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.middlewares.auth_guard import require_addon, require_permission
from app.models.ai_recap import AiDailyRecap
from app.models.user import User
from app.schemas.ai_recap_schema import (
    AiRecapGenerateRequest,
    AiRecapItemResponse,
    AiRecapListResponse,
    AiRecapStatusResponse,
    AiRecapType,
)
from app.services.ai_recap_service import (
    MAX_RECAPS_PER_DAY,
    generate_daily_recap,
    get_latest_recap_for_date,
    get_recap_daily_count,
    get_tenant_vendor_info,
    resolve_tenant_ai_credentials,
    serialize_ai_recap,
)
from app.services.dashboard_service import WIB_TZ
from app.services.pos_finance_helpers import (
    client_ip,
    require_user_tenant_id,
    resolve_tenant_branch_optional,
    resolve_tenant_signer,
)

router = APIRouter(prefix="/api/v1/ai-recaps", tags=["AiDailyRecap"])


def _wib_today() -> date:
    return datetime.now(WIB_TZ).date()


@router.get("/status", response_model=AiRecapStatusResponse)
def get_ai_recap_status(
    recap_date: Optional[date] = Query(default=None),
    _: User = Depends(require_addon("ai_assistant")),
    current_user: User = Depends(require_permission("finance_sak", "view")),
    db: Session = Depends(get_db),
) -> AiRecapStatusResponse:
    """Status koneksi API AI, sisa kuota harian (maks 3), & rekap terbaru per jenis."""
    tenant_id = require_user_tenant_id(current_user)
    target_day = recap_date or _wib_today()
    is_conn, provider, model, _, conn_msg = resolve_tenant_ai_credentials(db, tenant_id)
    used = get_recap_daily_count(db, tenant_id, target_day)
    remaining = max(0, MAX_RECAPS_PER_DAY - used)
    active_branch = resolve_tenant_branch_optional(db, tenant_id, current_user)
    vendor_info = get_tenant_vendor_info(db, tenant_id, branch=active_branch)
    recap_signer = resolve_tenant_signer(db, tenant_id, staff_user=current_user)

    latest = get_latest_recap_for_date(db, tenant_id, target_day)
    latest_daily = get_latest_recap_for_date(
        db, tenant_id, target_day, recap_type="daily_summary"
    )
    latest_spending = get_latest_recap_for_date(
        db, tenant_id, target_day, recap_type="spending_expansion"
    )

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
        latest_recap=serialize_ai_recap(latest, vendor_info=vendor_info, signer_info=recap_signer)
        if latest is not None
        else None,
        latest_daily_recap=serialize_ai_recap(latest_daily, vendor_info=vendor_info, signer_info=recap_signer)
        if latest_daily is not None
        else None,
        latest_spending_recap=serialize_ai_recap(latest_spending, vendor_info=vendor_info, signer_info=recap_signer)
        if latest_spending is not None
        else None,
    )


@router.post("/generate", response_model=AiRecapItemResponse)
def create_ai_recap(
    request: Request,
    payload: Optional[AiRecapGenerateRequest] = None,
    _: User = Depends(require_addon("ai_assistant")),
    current_user: User = Depends(require_permission("finance_sak", "view")),
    db: Session = Depends(get_db),
) -> AiRecapItemResponse:
    """Bangkitkan Rekapitulasi AI harian atau Analisa Belanja & Ekspansi (maksimal 3x/hari)."""
    tenant_id = require_user_tenant_id(current_user)
    target_day = payload.recap_date if payload and payload.recap_date else _wib_today()
    recap_type = payload.recap_type if payload else "daily_summary"
    recap = generate_daily_recap(
        db,
        tenant_id=tenant_id,
        user_id=current_user.id,
        target_date=target_day,
        recap_type=recap_type,
        ip_address=client_ip(request),
    )
    active_branch = resolve_tenant_branch_optional(db, tenant_id, current_user)
    vendor_info = get_tenant_vendor_info(db, tenant_id, branch=active_branch)
    recap_signer = resolve_tenant_signer(db, tenant_id, staff_user=current_user)
    return serialize_ai_recap(recap, vendor_info=vendor_info, signer_info=recap_signer)


@router.get("", response_model=AiRecapListResponse)
def list_ai_recaps(
    recap_date: Optional[date] = Query(default=None),
    recap_type: Optional[AiRecapType] = Query(default=None),
    limit: int = Query(default=30, ge=1, le=90),
    _: User = Depends(require_addon("ai_assistant")),
    current_user: User = Depends(require_permission("finance_sak", "view")),
    db: Session = Depends(get_db),
) -> AiRecapListResponse:
    """Daftar log arsip Rekapitulasi AI milik tenant aktif (bisa difilter per recap_type)."""
    tenant_id = require_user_tenant_id(current_user)
    stmt = select(AiDailyRecap).where(AiDailyRecap.tenant_id == tenant_id)
    if recap_date is not None:
        stmt = stmt.where(AiDailyRecap.recap_date == recap_date)
    if recap_type is not None:
        stmt = stmt.where(AiDailyRecap.recap_type == recap_type)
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
    active_branch = resolve_tenant_branch_optional(db, tenant_id, current_user)
    vendor_info = get_tenant_vendor_info(db, tenant_id, branch=active_branch)
    recap_signer = resolve_tenant_signer(db, tenant_id, staff_user=current_user)
    items = [serialize_ai_recap(r, vendor_info=vendor_info, signer_info=recap_signer) for r in rows]
    return AiRecapListResponse(items=items, total=len(items))


@router.get("/{public_id}", response_model=AiRecapItemResponse)
def get_ai_recap_detail(
    public_id: str,
    _: User = Depends(require_addon("ai_assistant")),
    current_user: User = Depends(require_permission("finance_sak", "view")),
    db: Session = Depends(get_db),
) -> AiRecapItemResponse:
    """Detail satu log Rekapitulasi AI lengkap dengan identitas Kop Surat A4 terisolasi tenant."""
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
    active_branch = resolve_tenant_branch_optional(db, tenant_id, current_user)
    vendor_info = get_tenant_vendor_info(db, tenant_id, branch=active_branch)
    recap_signer = resolve_tenant_signer(db, tenant_id, staff_user=current_user)
    return serialize_ai_recap(row, vendor_info=vendor_info, signer_info=recap_signer)
