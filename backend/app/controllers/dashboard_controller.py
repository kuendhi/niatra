from typing import Optional

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.middlewares.auth_guard import require_permission
from app.models.user import User
from app.schemas.dashboard_schema import DashboardOwnerSummaryResponse
from app.services.dashboard_service import build_owner_dashboard_summary
from app.services.entitlement_service import get_effective_permissions
from app.services.pos_finance_helpers import require_user_tenant_id, resolve_tenant_branch

router = APIRouter(prefix="/api/v1/dashboard", tags=["Dashboard"])


@router.get("/owner-summary", response_model=DashboardOwnerSummaryResponse)
def get_owner_dashboard_summary(
    branch_public_id: Optional[str] = Query(default=None, max_length=36),
    current_user: User = Depends(require_permission("finance_sak", "view")),
    db: Session = Depends(get_db),
) -> DashboardOwnerSummaryResponse:
    """Ringkasan operasional harian, kas masuk, piutang, tanggungan bulanan, wadah analisa vs retur, & grafik 7 hari."""
    tenant_id = require_user_tenant_id(current_user)
    scoped_branch_id: Optional[str] = None
    if branch_public_id and branch_public_id.strip():
        branch = resolve_tenant_branch(db, tenant_id, current_user, branch_public_id.strip())
        scoped_branch_id = branch.public_id

    if current_user.role in ("owner", "superadmin"):
        can_view_cost = True
    else:
        perms, _ = get_effective_permissions(db, current_user)
        can_view_cost = bool(perms.get("finance_sak", {}).get("can_view_cost", False))

    return build_owner_dashboard_summary(
        db,
        tenant_id,
        can_view_cost=can_view_cost,
        branch_public_id=scoped_branch_id,
    )
