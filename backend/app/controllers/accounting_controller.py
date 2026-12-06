from typing import Optional

from fastapi import APIRouter, Body, Depends, Query, Request
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.middlewares.auth_guard import require_permission
from app.middlewares.security import limiter
from app.models.user import User
from app.schemas.finance_schema import SakJournalReconcileRequest, SakJournalReconcileResponse
from app.services.accounting_service import reconcile_tenant_sak_journals
from app.services.audit_service import log_audit
from app.services.pos_finance_helpers import client_ip, require_user_tenant_id

router = APIRouter(prefix="/api/v1/accounting", tags=["Accounting"])


@router.post("/reconcile", response_model=SakJournalReconcileResponse)
@limiter.limit("10/minute")
def reconcile_accounting_journals_endpoint(
    request: Request,
    dry_run: Optional[bool] = Query(default=None),
    payload: Optional[SakJournalReconcileRequest] = Body(default=None),
    current_user: User = Depends(require_permission("finance_sak", "create_edit")),
    db: Session = Depends(get_db),
) -> SakJournalReconcileResponse:
    """
    Sinkronisasi & rekonsiliasi jurnal SAK idempoten milik `tenant_id` aktif (tanpa SSH).
    Terproteksi JWT + CSRF + RBAC `finance_sak.create_edit` + Audit Log.
    """
    tenant_id = require_user_tenant_id(current_user)
    is_dry_run = (
        dry_run
        if dry_run is not None
        else (payload.dry_run if payload is not None else False)
    )
    result = reconcile_tenant_sak_journals(
        db,
        tenant_id,
        dry_run=is_dry_run,
        actor_user_id=current_user.id,
    )
    if not is_dry_run:
        log_audit(
            db,
            user_id=current_user.id,
            tenant_id=tenant_id,
            action="SAK_JOURNAL_RECONCILE",
            entity_type="journal_reconciliation",
            entity_public_id=tenant_id,
            after_data={
                "checked_count": result["checked_count"],
                "fixed_or_added_count": result["fixed_or_added_count"],
                "removed_duplicates_count": result["removed_duplicates_count"],
                "balanced_debit": str(result["balanced_debit"]),
                "balanced_credit": str(result["balanced_credit"]),
                "is_balanced": result["is_balanced"],
                "details": result["details"],
            },
            ip_address=client_ip(request),
        )
        db.commit()
    return SakJournalReconcileResponse(**result)
