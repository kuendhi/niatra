from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.core.database import get_db
from app.middlewares.auth_guard import require_permission
from app.models.stock_opname import StockOpnameSession
from app.models.user import User
from app.schemas.stock_opname_schema import (
    StockOpnameCreateRequest,
    StockOpnameListResponse,
    StockOpnameSessionResponse,
    StockOpnameSourcesResponse,
)
from app.services.pos_finance_helpers import (
    client_ip,
    get_user_can_view_cost,
    require_user_tenant_id,
    resolve_tenant_branch,
)
from app.services.stock_opname_service import (
    create_stock_opname_session,
    list_stock_opname_history,
    list_stock_opname_sources,
    serialize_opname_session,
)

router = APIRouter(prefix="/api/v1/stock-opname", tags=["StockOpname"])


@router.get("/sources", response_model=StockOpnameSourcesResponse)
def get_opname_sources(
    q: Optional[str] = Query(default=None, max_length=120),
    current_user: User = Depends(require_permission("inventory", "view")),
    db: Session = Depends(get_db),
) -> StockOpnameSourcesResponse:
    """Daftar sumber stok/add-on aktif dan stok sistem terkini untuk penghitungan Stock Opname."""
    tenant_id = require_user_tenant_id(current_user)
    can_view_cost = get_user_can_view_cost(db, current_user, "inventory")
    return list_stock_opname_sources(db, tenant_id, include_cost=can_view_cost, q=q)


@router.post("", response_model=StockOpnameSessionResponse, status_code=status.HTTP_201_CREATED)
def create_opname_session(
    payload: StockOpnameCreateRequest,
    request: Request,
    current_user: User = Depends(require_permission("inventory", "create_edit")),
    db: Session = Depends(get_db),
) -> StockOpnameSessionResponse:
    """Catat sesi Stock Opname, perbarui stok sistem, dan sinkronkan penyesuaian ke Jurnal SAK."""
    tenant_id = require_user_tenant_id(current_user)
    can_view_cost = get_user_can_view_cost(db, current_user, "inventory")
    branch = resolve_tenant_branch(db, tenant_id, current_user, payload.branch_public_id)
    session = create_stock_opname_session(
        db,
        tenant_id=tenant_id,
        branch_id=branch.public_id,
        payload=payload,
        user_id=current_user.id,
        ip_address=client_ip(request),
        can_view_cost=can_view_cost,
    )
    return serialize_opname_session(session, can_view_cost=can_view_cost, include_items=True)


@router.get("", response_model=StockOpnameListResponse)
def list_opname_sessions(
    source_module: Optional[str] = Query(default=None, max_length=40),
    branch_public_id: Optional[str] = Query(default=None, max_length=36),
    q: Optional[str] = Query(default=None, max_length=120),
    discrepancy_only: bool = Query(default=False),
    today_only: bool = Query(default=False),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    limit: Optional[int] = Query(default=None, ge=1, le=200),
    current_user: User = Depends(require_permission("inventory", "view")),
    db: Session = Depends(get_db),
) -> StockOpnameListResponse:
    """Daftar riwayat sesi Stock Opname berpaginasi 20 item + ringkasan analitik fisik per tenant_id."""
    tenant_id = require_user_tenant_id(current_user)
    can_view_cost = get_user_can_view_cost(db, current_user, "inventory")
    scoped_branch_id: Optional[str] = None
    if branch_public_id and branch_public_id.strip():
        resolved_br = resolve_tenant_branch(db, tenant_id, current_user, branch_public_id.strip())
        scoped_branch_id = resolved_br.public_id

    return list_stock_opname_history(
        db,
        tenant_id,
        branch_id=scoped_branch_id,
        source_module=source_module,
        q=q,
        discrepancy_only=discrepancy_only,
        today_only=today_only,
        page=page,
        page_size=page_size,
        limit=limit,
        can_view_cost=can_view_cost,
    )


@router.get("/{public_id}", response_model=StockOpnameSessionResponse)
def get_opname_session_detail(
    public_id: str,
    current_user: User = Depends(require_permission("inventory", "view")),
    db: Session = Depends(get_db),
) -> StockOpnameSessionResponse:
    """Detail 1 sesi Stock Opname milik tenant."""
    tenant_id = require_user_tenant_id(current_user)
    can_view_cost = get_user_can_view_cost(db, current_user, "inventory")

    row = db.execute(
        select(StockOpnameSession)
        .options(selectinload(StockOpnameSession.items))
        .where(
            StockOpnameSession.tenant_id == tenant_id,
            StockOpnameSession.public_id == public_id,
        )
    ).scalar_one_or_none()
    if row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Catatan Stock Opname tidak ditemukan.",
        )
    return serialize_opname_session(row, can_view_cost=can_view_cost, include_items=True)
