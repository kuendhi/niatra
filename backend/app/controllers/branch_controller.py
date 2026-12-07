from typing import Dict, List, Optional

from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.database import TenantScopedRepository, get_db
from app.middlewares.auth_guard import require_tenant_user
from app.models.branch import Branch
from app.models.tenant import Tenant
from app.models.user import User
from app.schemas.branch_schema import BranchCreateRequest, BranchResponse, BranchUpdateRequest
from app.services.audit_service import log_audit
from app.services.business_mode_service import (
    resolve_effective_business_mode,
    validate_optional_branch_business_mode,
)
from app.services.entitlement_service import get_active_addons_summary
from app.services.inventory_service import get_or_create_default_warehouse
from app.services.media_service import delete_uploaded_media_file, validate_and_save_branding_webp

router = APIRouter(prefix="/api/branches", tags=["Branches"])


def _client_ip(request: Request) -> Optional[str]:
    forwarded = request.headers.get("X-Forwarded-For")
    if forwarded:
        return forwarded.split(",")[0].strip()[:45]
    return request.client.host[:45] if request.client else None


def _to_branch_response(
    branch: Branch, tenant_business_mode: Optional[str] = None
) -> BranchResponse:
    raw_logo = (getattr(branch, "logo_path", None) or "").strip()
    raw_mode = validate_optional_branch_business_mode(getattr(branch, "business_mode", None))
    return BranchResponse(
        public_id=branch.public_id,
        name=branch.name,
        address=branch.address,
        phone=branch.phone,
        logo_url=f"/{raw_logo.lstrip('/')}" if raw_logo else None,
        business_mode=raw_mode,
        effective_business_mode=resolve_effective_business_mode(
            tenant_business_mode, raw_mode
        ),
        is_main=branch.is_main,
        is_active=branch.is_active,
        biometric_login_enabled=branch.biometric_login_enabled,
        created_at=branch.created_at,
        updated_at=branch.updated_at,
    )


def _to_branch_response_with_db(db: Session, branch: Branch) -> BranchResponse:
    tenant_mode = db.execute(
        select(Tenant.business_mode).where(Tenant.public_id == branch.tenant_id)
    ).scalar_one_or_none()
    return _to_branch_response(branch, tenant_mode)


@router.get("", response_model=List[BranchResponse])
def list_branches(
    current_user: User = Depends(require_tenant_user("owner", "branch_admin", "staff")),
    db: Session = Depends(get_db),
) -> List[BranchResponse]:
    tenant_mode = db.execute(
        select(Tenant.business_mode).where(Tenant.public_id == current_user.tenant_id)
    ).scalar_one_or_none()
    repo = TenantScopedRepository(db, Branch, current_user.tenant_id)
    stmt = repo.base_query().order_by(Branch.is_main.desc(), Branch.created_at.asc())
    rows = db.execute(stmt).scalars().all()
    return [_to_branch_response(row, tenant_mode) for row in rows]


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
    return _to_branch_response_with_db(db, branch)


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
    return _to_branch_response_with_db(db, branch)


@router.post("/{public_id}/logo", response_model=BranchResponse)
async def upload_branch_logo(
    public_id: str,
    request: Request,
    file: UploadFile = File(...),
    current_user: User = Depends(require_tenant_user("owner")),
    db: Session = Depends(get_db),
) -> BranchResponse:
    """Unggah atau ganti logo khusus outlet/cabang aktif (terisolasi tenant_id)."""
    repo = TenantScopedRepository(db, Branch, current_user.tenant_id)
    branch = repo.get_by_public_id(public_id)
    if branch is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Cabang tidak ditemukan.")

    raw_bytes = await file.read()
    new_path = validate_and_save_branding_webp(raw_bytes, current_user.tenant_id)
    old_path = getattr(branch, "logo_path", None)
    branch.logo_path = new_path

    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=current_user.tenant_id,
        action="BRANCH_LOGO_UPLOAD",
        entity_type="branch",
        entity_public_id=branch.public_id,
        before_data={"logo_path": old_path},
        after_data={"logo_path": new_path},
        ip_address=_client_ip(request),
    )
    db.commit()
    db.refresh(branch)
    if old_path and old_path != new_path:
        delete_uploaded_media_file(old_path)
    return _to_branch_response_with_db(db, branch)


@router.delete("/{public_id}/logo", response_model=BranchResponse)
def reset_branch_logo(
    public_id: str,
    request: Request,
    current_user: User = Depends(require_tenant_user("owner")),
    db: Session = Depends(get_db),
) -> BranchResponse:
    """Hapus logo khusus outlet agar otomatis memakai logo vendor/farm utama."""
    repo = TenantScopedRepository(db, Branch, current_user.tenant_id)
    branch = repo.get_by_public_id(public_id)
    if branch is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Cabang tidak ditemukan.")

    old_path = getattr(branch, "logo_path", None)
    branch.logo_path = None
    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=current_user.tenant_id,
        action="BRANCH_LOGO_RESET",
        entity_type="branch",
        entity_public_id=branch.public_id,
        before_data={"logo_path": old_path},
        after_data={"logo_path": None},
        ip_address=_client_ip(request),
    )
    db.commit()
    db.refresh(branch)
    if old_path:
        delete_uploaded_media_file(old_path)
    return _to_branch_response_with_db(db, branch)


@router.delete("/{public_id}")
def delete_branch(
    public_id: str,
    request: Request,
    current_user: User = Depends(require_tenant_user("owner")),
    db: Session = Depends(get_db),
) -> Dict[str, str]:
    repo = TenantScopedRepository(db, Branch, current_user.tenant_id)
    branch = repo.get_by_public_id(public_id)
    if branch is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Cabang tidak ditemukan.")

    if branch.is_main:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cabang utama tidak dapat dihapus.",
        )

    old_logo = getattr(branch, "logo_path", None)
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
    if old_logo:
        delete_uploaded_media_file(old_logo)
    return {"status": "ok"}
