from typing import Optional

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.middlewares.auth_guard import require_permission
from app.models.user import User
from app.schemas.dashboard_schema import DashboardOwnerSummaryResponse
from app.services.dashboard_service import build_owner_dashboard_summary
from app.services.pos_finance_helpers import require_user_tenant_id, resolve_tenant_branch

router = APIRouter(prefix="/api/v1/dashboard", tags=["Dashboard"])


@router.get("/owner-summary", response_model=DashboardOwnerSummaryResponse)
def get_owner_dashboard_summary(
    branch_public_id: Optional[str] = Query(default=None, max_length=36),
    current_user: User = Depends(require_permission("finance_sak", "view")),
    db: Session = Depends(get_db),
) -> DashboardOwnerSummaryResponse:
    """Ringkasan operasional harian, kas masuk, piutang, tanggungan bulanan & grafik 7 hari."""
    tenant_id = require_user_tenant_id(current_user)
    scoped_branch_id: Optional[str] = None
    if branch_public_id and branch_public_id.strip():
        branch = resolve_tenant_branch(db, tenant_id, current_user, branch_public_id.strip())
        scoped_branch_id = branch.public_id

    return build_owner_dashboard_summary(
        db,
        tenant_id,
        branch_public_id=scoped_branch_id,
    )
