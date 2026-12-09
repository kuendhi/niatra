from typing import Callable, Dict, Optional

from fastapi import APIRouter, Body, Depends, HTTPException, Query, Request, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.middlewares.auth_guard import get_current_user
from app.models.user import User
from app.schemas.proposal_schema import (
    ProposalAiGeneratePayload,
    ProposalAiNarrativeResponse,
    ProposalListResponse,
    ProposalResponse,
    ProposalSavePayload,
)
from app.services.entitlement_service import get_effective_permissions, is_addon_enabled
from app.services.pos_finance_helpers import client_ip, require_user_tenant_id
from app.services.proposal_service import (
    create_proposal,
    delete_proposal,
    generate_proposal_ai_narrative,
    get_proposal_detail,
    list_proposals,
    update_proposal,
)

router = APIRouter(prefix="/api/v1/proposals", tags=["Proposals"])


def _require_proposal_permission(action: str) -> Callable[..., User]:
    """Izinkan akses Add-On Proposal bagi user berhak pada modul pos, finance_sak, atau proposal."""
    action_key = f"can_{action}" if not action.startswith("can_") else action

    def checker(
        current_user: User = Depends(get_current_user),
        db: Session = Depends(get_db),
    ) -> User:
        if current_user.role == "superadmin":
            return current_user
        if current_user.tenant_id:
            addon_ok, addon_msg = is_addon_enabled(db, current_user.tenant_id, "proposal")
            if not addon_ok:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail=addon_msg,
                )
        if current_user.role == "owner":
            return current_user
        perms, _ = get_effective_permissions(db, current_user)
        has_access = (
            bool(perms.get("pos", {}).get(action_key, False))
            or bool(perms.get("finance_sak", {}).get(action_key, False))
            or bool(perms.get("proposal", {}).get(action_key, False))
        )
        if not has_access:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Peran Anda tidak memiliki izin mengelola Proposal / Penawaran.",
            )
        return current_user

    return checker


@router.get("", response_model=ProposalListResponse)
def list_proposals_endpoint(
    branch_id: Optional[str] = Query(default=None, max_length=36),
    q: Optional[str] = Query(default=None, max_length=100),
    status_filter: Optional[str] = Query(default=None, alias="status", max_length=20),
    page: int = Query(default=1, ge=1),
    per_page: int = Query(default=10, ge=1, le=50),
    current_user: User = Depends(_require_proposal_permission("view")),
    db: Session = Depends(get_db),
) -> ProposalListResponse:
    tenant_id = require_user_tenant_id(current_user)
    return list_proposals(
        db,
        tenant_id=tenant_id,
        current_user=current_user,
        branch_id=branch_id,
        q=q,
        status_filter=status_filter,
        page=page,
        per_page=per_page,
    )


@router.post("/generate-narrative", response_model=ProposalAiNarrativeResponse)
def generate_proposal_narrative_endpoint(
    payload: ProposalAiGeneratePayload = Body(...),
    current_user: User = Depends(_require_proposal_permission("create_edit")),
    db: Session = Depends(get_db),
) -> ProposalAiNarrativeResponse:
    tenant_id = require_user_tenant_id(current_user)
    return generate_proposal_ai_narrative(
        db,
        tenant_id=tenant_id,
        current_user=current_user,
        payload=payload,
    )


@router.post("", response_model=ProposalResponse, status_code=status.HTTP_201_CREATED)
def create_proposal_endpoint(
    request: Request,
    payload: ProposalSavePayload = Body(...),
    current_user: User = Depends(_require_proposal_permission("create_edit")),
    db: Session = Depends(get_db),
) -> ProposalResponse:
    tenant_id = require_user_tenant_id(current_user)
    return create_proposal(
        db,
        tenant_id=tenant_id,
        current_user=current_user,
        payload=payload,
        ip_address=client_ip(request),
    )


@router.get("/{public_id}", response_model=ProposalResponse)
def get_proposal_endpoint(
    public_id: str,
    current_user: User = Depends(_require_proposal_permission("view")),
    db: Session = Depends(get_db),
) -> ProposalResponse:
    tenant_id = require_user_tenant_id(current_user)
    return get_proposal_detail(
        db,
        tenant_id=tenant_id,
        public_id=public_id,
    )


@router.put("/{public_id}", response_model=ProposalResponse)
@router.patch("/{public_id}", response_model=ProposalResponse)
def update_proposal_endpoint(
    public_id: str,
    request: Request,
    payload: ProposalSavePayload = Body(...),
    current_user: User = Depends(_require_proposal_permission("create_edit")),
    db: Session = Depends(get_db),
) -> ProposalResponse:
    tenant_id = require_user_tenant_id(current_user)
    return update_proposal(
        db,
        tenant_id=tenant_id,
        current_user=current_user,
        public_id=public_id,
        payload=payload,
        ip_address=client_ip(request),
    )


@router.delete("/{public_id}", response_model=Dict[str, str])
def delete_proposal_endpoint(
    public_id: str,
    request: Request,
    current_user: User = Depends(_require_proposal_permission("delete")),
    db: Session = Depends(get_db),
) -> Dict[str, str]:
    tenant_id = require_user_tenant_id(current_user)
    delete_proposal(
        db,
        tenant_id=tenant_id,
        current_user=current_user,
        public_id=public_id,
        ip_address=client_ip(request),
    )
    return {"message": "Proposal berhasil dihapus."}
