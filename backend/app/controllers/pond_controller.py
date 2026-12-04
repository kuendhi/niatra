from typing import Literal, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy.orm import Session

from app.core.database import TenantScopedRepository, get_db
from app.middlewares.auth_guard import require_tenant_user
from app.models.branch import Branch
from app.models.pond_warehouse import PondWarehouse
from app.models.user import User
from app.schemas.pond_schema import (
    PondWarehouseCreateRequest,
    PondWarehouseResponse,
    PondWarehouseUpdateRequest,
)
from app.services.audit_service import log_audit

router = APIRouter(prefix="/api/ponds-warehouses", tags=["PondsWarehouses"])


def _client_ip(request: Request) -> Optional[str]:
    forwarded = request.headers.get("X-Forwarded-For")
    if forwarded:
        return forwarded.split(",")[0].strip()[:45]
    return request.client.host[:45] if request.client else None


@router.get("", response_model=list[PondWarehouseResponse])
def list_ponds_warehouses(
    branch_id: Optional[str] = Query(default=None),
    type: Optional[Literal["KOLAM", "GUDANG"]] = Query(default=None),
    current_user: User = Depends(require_tenant_user("owner", "branch_admin", "staff")),
    db: Session = Depends(get_db),
) -> list[PondWarehouseResponse]:
    repo = TenantScopedRepository(db, PondWarehouse, current_user.tenant_id)
    stmt = repo.base_query()
    if branch_id:
        stmt = stmt.where(PondWarehouse.branch_id == branch_id)
    if type:
        stmt = stmt.where(PondWarehouse.type == type)
    stmt = stmt.order_by(PondWarehouse.created_at.desc())
    rows = db.execute(stmt).scalars().all()
    return [PondWarehouseResponse.model_validate(row) for row in rows]


@router.post("", response_model=PondWarehouseResponse, status_code=status.HTTP_201_CREATED)
def create_pond_warehouse(
    payload: PondWarehouseCreateRequest,
    request: Request,
    current_user: User = Depends(require_tenant_user("owner", "branch_admin")),
    db: Session = Depends(get_db),
) -> PondWarehouseResponse:
    branch_repo = TenantScopedRepository(db, Branch, current_user.tenant_id)
    branch = branch_repo.get_by_public_id(payload.branch_id)
    if branch is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Cabang tidak ditemukan pada farm Anda.",
        )

    item = PondWarehouse(
        tenant_id=current_user.tenant_id,
        branch_id=branch.public_id,
        name=payload.name.strip(),
        type=payload.type,
        capacity_info=payload.capacity_info.strip() if payload.capacity_info else None,
        notes=payload.notes.strip() if payload.notes else None,
        status=payload.status,
    )
    db.add(item)
    db.flush()

    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=current_user.tenant_id,
        action="POND_WAREHOUSE_CREATE",
        entity_type="pond_warehouse",
        entity_public_id=item.public_id,
        after_data={
            "name": item.name,
            "type": item.type,
            "branch_id": item.branch_id,
            "status": item.status,
        },
        ip_address=_client_ip(request),
    )
    db.commit()
    db.refresh(item)
    return PondWarehouseResponse.model_validate(item)


@router.patch("/{public_id}", response_model=PondWarehouseResponse)
def update_pond_warehouse(
    public_id: str,
    payload: PondWarehouseUpdateRequest,
    request: Request,
    current_user: User = Depends(require_tenant_user("owner", "branch_admin")),
    db: Session = Depends(get_db),
) -> PondWarehouseResponse:
    repo = TenantScopedRepository(db, PondWarehouse, current_user.tenant_id)
    item = repo.get_by_public_id(public_id)
    if item is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Kolam/gudang tidak ditemukan.",
        )

    before_data = {
        "branch_id": item.branch_id,
        "name": item.name,
        "type": item.type,
        "capacity_info": item.capacity_info,
        "notes": item.notes,
        "status": item.status,
    }

    if payload.branch_id is not None:
        branch_repo = TenantScopedRepository(db, Branch, current_user.tenant_id)
        branch = branch_repo.get_by_public_id(payload.branch_id)
        if branch is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Cabang tidak ditemukan pada farm Anda.",
            )
        item.branch_id = branch.public_id
    if payload.name is not None:
        item.name = payload.name.strip()
    if payload.type is not None:
        item.type = payload.type
    if payload.capacity_info is not None:
        item.capacity_info = payload.capacity_info.strip() or None
    if payload.notes is not None:
        item.notes = payload.notes.strip() or None
    if payload.status is not None:
        item.status = payload.status

    after_data = {
        "branch_id": item.branch_id,
        "name": item.name,
        "type": item.type,
        "capacity_info": item.capacity_info,
        "notes": item.notes,
        "status": item.status,
    }
    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=current_user.tenant_id,
        action="POND_WAREHOUSE_UPDATE",
        entity_type="pond_warehouse",
        entity_public_id=item.public_id,
        before_data=before_data,
        after_data=after_data,
        ip_address=_client_ip(request),
    )
    db.commit()
    db.refresh(item)
    return PondWarehouseResponse.model_validate(item)


@router.delete("/{public_id}")
def delete_pond_warehouse(
    public_id: str,
    request: Request,
    current_user: User = Depends(require_tenant_user("owner", "branch_admin")),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    repo = TenantScopedRepository(db, PondWarehouse, current_user.tenant_id)
    item = repo.get_by_public_id(public_id)
    if item is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Kolam/gudang tidak ditemukan.",
        )

    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=current_user.tenant_id,
        action="POND_WAREHOUSE_DELETE",
        entity_type="pond_warehouse",
        entity_public_id=item.public_id,
        before_data={"name": item.name, "type": item.type},
        ip_address=_client_ip(request),
    )
    db.delete(item)
    db.commit()
    return {"status": "ok"}
