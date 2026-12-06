from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.database import TenantScopedRepository, get_db
from app.middlewares.auth_guard import require_tenant_user
from app.models.branch import Branch
from app.models.tenant import Tenant
from app.models.user import User
from app.schemas.branch_schema import BranchCreateRequest, BranchResponse, BranchUpdateRequest
from app.services.audit_service import log_audit
from app.services.entitlement_service import get_active_addons_summary
from app.services.inventory_service import get_or_create_default_warehouse

router = APIRouter(prefix="/api/branches", tags=["Branches"])


def _client_ip(request: Request) -> Optional[str]:
    forwarded = request.headers.get("X-Forwarded-For")
    if forwarded:
        return forwarded.split(",")[0].strip()[:45]
    return request.client.host[:45] if request.client else None


@router.get("", response_model=List[BranchResponse])
def list_branches(
    current_user: User = Depends(require_tenant_user("owner", "branch_admin", "staff")),
    db: Session = Depends(get_db),
) -> List[BranchResponse]:
    repo = TenantScopedRepository(db, Branch, current_user.tenant_id)
    stmt = repo.base_query().order_by(Branch.is_main.desc(), Branch.created_at.asc())
    rows = db.execute(stmt).scalars().all()
    return [BranchResponse.model_validate(row) for row in rows]


@router.post("", response_model=BranchResponse, status_code=status.HTTP_201_CREATED)
def create_branch(
    payload: BranchCreateRequest,
    request: Request,
    current_user: User = Depends(require_tenant_user("owner")),
    db: Session = Depends(get_db),
) -> BranchResponse:
    tenant = db.execute(
        select(Tenant).where(Tenant.public_id == current_user.tenant_id)
    ).scalar_one_or_none()
    if tenant is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Tenant tidak ditemukan.")

    branch_count = db.execute(
        select(func.count(Branch.id)).where(Branch.tenant_id == current_user.tenant_id)
    ).scalar_one()
    active_addons, effective_max_branches, _ = get_active_addons_summary(db, tenant)
    current_count = int(branch_count or 0)
    if current_count >= 1 and "multi_branch" not in active_addons:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Penambahan cabang ke-2 dst. memerlukan Add-On Multi-Cabang aktif.",
        )
    if current_count >= effective_max_branches:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Kuota maksimal cabang ({effective_max_branches}) sudah penuh. Aktifkan/perbesar Add-On Multi-Cabang.",
        )

    branch = Branch(
        tenant_id=current_user.tenant_id,
        name=payload.name.strip(),
        address=payload.address.strip() if payload.address else None,
        phone=payload.phone.strip() if payload.phone else None,
        is_main=False,
        is_active=True,
    )
    db.add(branch)
    db.flush()
    get_or_create_default_warehouse(db, current_user.tenant_id, branch.public_id)

    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=current_user.tenant_id,
        action="BRANCH_CREATE",
        entity_type="branch",
        entity_public_id=branch.public_id,
        after_data={"name": branch.name, "phone": branch.phone},
        ip_address=_client_ip(request),
    )
    db.commit()
    db.refresh(branch)
    return BranchResponse.model_validate(branch)


@router.patch("/{public_id}", response_model=BranchResponse)
def update_branch(
    public_id: str,
    payload: BranchUpdateRequest,
    request: Request,
    current_user: User = Depends(require_tenant_user("owner")),
    db: Session = Depends(get_db),
) -> BranchResponse:
    repo = TenantScopedRepository(db, Branch, current_user.tenant_id)
    branch = repo.get_by_public_id(public_id)
    if branch is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Cabang tidak ditemukan.")

    before_data = {
        "name": branch.name,
        "address": branch.address,
        "phone": branch.phone,
        "is_active": branch.is_active,
        "biometric_login_enabled": branch.biometric_login_enabled,
    }

    if payload.name is not None:
        branch.name = payload.name.strip()
    if payload.address is not None:
        branch.address = payload.address.strip() or None
    if payload.phone is not None:
        branch.phone = payload.phone.strip() or None
    if "biometric_login_enabled" in payload.model_fields_set:
        branch.biometric_login_enabled = payload.biometric_login_enabled
    if payload.is_active is not None:
        if branch.is_main and not payload.is_active:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Cabang utama tidak boleh dinonaktifkan.",
            )
        branch.is_active = payload.is_active

    after_data = {
        "name": branch.name,
        "address": branch.address,
        "phone": branch.phone,
        "is_active": branch.is_active,
    }
    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=current_user.tenant_id,
        action="BRANCH_UPDATE",
        entity_type="branch",
        entity_public_id=branch.public_id,
        before_data=before_data,
        after_data=after_data,
        ip_address=_client_ip(request),
    )
    db.commit()
    db.refresh(branch)
    return BranchResponse.model_validate(branch)


@router.delete("/{public_id}")
def delete_branch(
    public_id: str,
    request: Request,
    current_user: User = Depends(require_tenant_user("owner")),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    repo = TenantScopedRepository(db, Branch, current_user.tenant_id)
    branch = repo.get_by_public_id(public_id)
    if branch is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Cabang tidak ditemukan.")

    if branch.is_main:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cabang utama tidak dapat dihapus.",
        )

    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=current_user.tenant_id,
        action="BRANCH_DELETE",
        entity_type="branch",
        entity_public_id=branch.public_id,
        before_data={"name": branch.name},
        ip_address=_client_ip(request),
    )
    db.delete(branch)
    db.commit()
    return {"status": "ok"}
