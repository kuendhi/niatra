from datetime import datetime
from typing import Any
from sqlalchemy.orm import Session

from app.models.audit_log import AuditLog


def _json_safe(value: Any) -> Any:
    if isinstance(value, datetime):
        return value.isoformat()
    if isinstance(value, dict):
        return {str(k): _json_safe(v) for k, v in value.items()}
    if isinstance(value, list):
        return [_json_safe(item) for item in value]
    return value


def log_audit(
    db: Session,
    *,
    user_id: int,
    tenant_id: str | None,
    action: str,
    entity_type: str,
    entity_public_id: str | None = None,
    before_data: dict[str, Any] | None = None,
    after_data: dict[str, Any] | None = None,
    ip_address: str | None = None,
) -> AuditLog:
    """Catat perubahan penting ke tabel audit_logs yang immutable."""
    entry = AuditLog(
        tenant_id=tenant_id,
        user_id=user_id,
        action=action,
        entity_type=entity_type,
        entity_public_id=entity_public_id,
        before_data=_json_safe(before_data) if before_data is not None else None,
        after_data=_json_safe(after_data) if after_data is not None else None,
        ip_address=ip_address,
    )
    db.add(entry)
    return entry
