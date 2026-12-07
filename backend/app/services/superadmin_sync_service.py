import logging
from typing import Optional

from sqlalchemy import delete, func, or_, select
from sqlalchemy.orm import Session

from app.core.database import SessionLocal
from app.models.audit_log import AuditLog
from app.models.refresh_token import RefreshToken
from app.models.user import User

logger = logging.getLogger("niatra.superadmin_sync")

# Hash Argon2id resmi PIN 6 angka superadmin (tanpa menyimpan PIN plain-text di kode, log, atau DB).
SUPERADMIN_OFFICIAL_PIN_HASH = (
    "$argon2id$v=19$m=65536,t=3,p=4$MwAzfQmARMMTUsNOioH2vA$"
    "8mW7fYjLdxTRWx5dEStrsRagx7WssNcxgXqQ9iZi55c"
)
OFFICIAL_SUPERADMIN_IDENTIFIER = "superadmin@nuha.go.id"
LEGACY_SUPERADMIN_IDENTIFIER = "superadmin@niatra.local"
SUPERADMIN_SYNC_AUDIT_ACTION = "superadmin_sync_task56b"


def is_superadmin_sync_needed(db: Session) -> bool:
    """Cek cepat apakah DB existing masih perlu disinkronkan ke superadmin@nuha.go.id + PIN resmi."""
    official_sa = db.execute(
        select(User).where(func.lower(User.identifier) == OFFICIAL_SUPERADMIN_IDENTIFIER)
    ).scalar_one_or_none()
    if (
        official_sa is None
        or not official_sa.is_active
        or official_sa.role != "superadmin"
        or not official_sa.pin_hash
    ):
        return True

    has_marker = (
        db.execute(
            select(AuditLog.id).where(
                AuditLog.action == SUPERADMIN_SYNC_AUDIT_ACTION,
                AuditLog.user_id == official_sa.id,
            )
        )
        .scalars()
        .first()
        is not None
    )
    if not has_marker:
        return True

    has_legacy = (
        db.execute(
            select(User.id).where(
                or_(
                    func.lower(User.identifier) == LEGACY_SUPERADMIN_IDENTIFIER,
                    func.lower(User.email) == LEGACY_SUPERADMIN_IDENTIFIER,
                )
            )
        )
        .scalars()
        .first()
        is not None
    )
    return has_legacy


def ensure_superadmin_synced(
    db: Session,
    *,
    create_if_missing: bool = True,
) -> bool:
    """
    Selaraskan akun superadmin secara idempoten ke superadmin@nuha.go.id & hash PIN resmi.
    Aman dipanggil pada DB baru maupun DB produksi existing tanpa SSH.
    Mengembalikan True jika ada perubahan DB yang dilakukan.
    """
    changed = False

    official_sa: Optional[User] = db.execute(
        select(User).where(func.lower(User.identifier) == OFFICIAL_SUPERADMIN_IDENTIFIER)
    ).scalar_one_or_none()

    legacy_rows = (
        db.execute(
            select(User)
            .where(
                or_(
                    func.lower(User.identifier) == LEGACY_SUPERADMIN_IDENTIFIER,
                    func.lower(User.email) == LEGACY_SUPERADMIN_IDENTIFIER,
                )
            )
            .order_by(User.id.asc())
        )
        .scalars()
        .all()
    )

    if official_sa is None and legacy_rows:
        primary_legacy = legacy_rows[0]
        before_ident = primary_legacy.identifier
        primary_legacy.identifier = OFFICIAL_SUPERADMIN_IDENTIFIER
        primary_legacy.email = OFFICIAL_SUPERADMIN_IDENTIFIER
        primary_legacy.role = "superadmin"
        primary_legacy.is_active = True
        primary_legacy.pin_hash = SUPERADMIN_OFFICIAL_PIN_HASH
        primary_legacy.password_hash = SUPERADMIN_OFFICIAL_PIN_HASH
        db.flush()
        db.add(
            AuditLog(
                tenant_id=None,
                user_id=primary_legacy.id,
                action=SUPERADMIN_SYNC_AUDIT_ACTION,
                entity_type="user",
                entity_public_id=primary_legacy.public_id,
                before_data={"identifier": before_ident},
                after_data={
                    "task": "TASK_56B",
                    "identifier": OFFICIAL_SUPERADMIN_IDENTIFIER,
                    "pin_updated": True,
                },
            )
        )
        official_sa = primary_legacy
        legacy_rows = legacy_rows[1:]
        changed = True

    if official_sa is None:
        other_sa = (
            db.execute(
                select(User)
                .where(
                    User.role == "superadmin",
                    func.lower(User.identifier) != OFFICIAL_SUPERADMIN_IDENTIFIER,
                    ~User.identifier.ilike("super38a_%"),
                    ~User.identifier.ilike("%@niatra.test"),
                )
                .order_by(User.id.asc())
            )
            .scalars()
            .first()
        )
        if other_sa is not None:
            before_ident = other_sa.identifier
            other_sa.identifier = OFFICIAL_SUPERADMIN_IDENTIFIER
            other_sa.email = OFFICIAL_SUPERADMIN_IDENTIFIER
            other_sa.is_active = True
            other_sa.pin_hash = SUPERADMIN_OFFICIAL_PIN_HASH
            other_sa.password_hash = SUPERADMIN_OFFICIAL_PIN_HASH
            db.flush()
            db.add(
                AuditLog(
                    tenant_id=None,
                    user_id=other_sa.id,
                    action=SUPERADMIN_SYNC_AUDIT_ACTION,
                    entity_type="user",
                    entity_public_id=other_sa.public_id,
                    before_data={"identifier": before_ident},
                    after_data={
                        "task": "TASK_56B",
                        "identifier": OFFICIAL_SUPERADMIN_IDENTIFIER,
                        "pin_updated": True,
                    },
                )
            )
            official_sa = other_sa
            changed = True

    if official_sa is None and create_if_missing:
        official_sa = User(
            tenant_id=None,
            branch_id=None,
            full_name="Super Admin Niatra",
            identifier=OFFICIAL_SUPERADMIN_IDENTIFIER,
            email=OFFICIAL_SUPERADMIN_IDENTIFIER,
            password_hash=SUPERADMIN_OFFICIAL_PIN_HASH,
            pin_hash=SUPERADMIN_OFFICIAL_PIN_HASH,
            role="superadmin",
            is_active=True,
        )
        db.add(official_sa)
        db.flush()
        db.add(
            AuditLog(
                tenant_id=None,
                user_id=official_sa.id,
                action=SUPERADMIN_SYNC_AUDIT_ACTION,
                entity_type="user",
                entity_public_id=official_sa.public_id,
                after_data={
                    "task": "TASK_56B",
                    "identifier": OFFICIAL_SUPERADMIN_IDENTIFIER,
                    "created": True,
                    "pin_updated": True,
                },
            )
        )
        changed = True

    if official_sa is not None:
        if official_sa.identifier != OFFICIAL_SUPERADMIN_IDENTIFIER:
            official_sa.identifier = OFFICIAL_SUPERADMIN_IDENTIFIER
            changed = True
        if (official_sa.email or "").strip().lower() != OFFICIAL_SUPERADMIN_IDENTIFIER:
            official_sa.email = OFFICIAL_SUPERADMIN_IDENTIFIER
            changed = True
        if official_sa.role != "superadmin":
            official_sa.role = "superadmin"
            changed = True
        if not official_sa.is_active:
            official_sa.is_active = True
            changed = True

        already_marked = (
            db.execute(
                select(AuditLog.id).where(
                    AuditLog.action == SUPERADMIN_SYNC_AUDIT_ACTION,
                    AuditLog.user_id == official_sa.id,
                )
            )
            .scalars()
            .first()
            is not None
        )
        if not already_marked or not official_sa.pin_hash:
            official_sa.pin_hash = SUPERADMIN_OFFICIAL_PIN_HASH
            official_sa.password_hash = SUPERADMIN_OFFICIAL_PIN_HASH
            db.flush()
            db.add(
                AuditLog(
                    tenant_id=None,
                    user_id=official_sa.id,
                    action=SUPERADMIN_SYNC_AUDIT_ACTION,
                    entity_type="user",
                    entity_public_id=official_sa.public_id,
                    after_data={
                        "task": "TASK_56B",
                        "identifier": OFFICIAL_SUPERADMIN_IDENTIFIER,
                        "pin_updated": True,
                    },
                )
            )
            changed = True

        # Pastikan record legacy superadmin@niatra.local tidak aktif sebagai superadmin ganda
        for dup_row in legacy_rows:
            if dup_row.id == official_sa.id:
                continue
            db.execute(delete(RefreshToken).where(RefreshToken.user_id == dup_row.id))
            dup_row.is_active = False
            dup_row.role = "staff"
            dup_row.identifier = f"migrated-legacy-sa-{dup_row.id}@invalid.local"
            dup_row.email = None
            db.flush()
            changed = True

    return changed


def sync_superadmin_on_startup() -> bool:
    """Jalankan sinkronisasi superadmin di sesi DB terisolasi agar kebal terhadap rollback migrasi lain."""
    try:
        with SessionLocal() as db:
            changed = ensure_superadmin_synced(db, create_if_missing=True)
            db.commit()
            return changed
    except Exception as exc:
        logger.warning(
            "[Niatra Superadmin Sync] Sinkronisasi startup dilewati sementara: %s",
            exc,
        )
        return False
