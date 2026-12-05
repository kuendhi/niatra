from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.pond_warehouse import PondWarehouse


def get_or_create_default_warehouse(
    db: Session, tenant_id: str, branch_id: str
) -> PondWarehouse:
    """Ambil atau buat Gudang Default (Fallback Warehouse) untuk POS Sales-First pada cabang terkait."""
    existing_default = db.execute(
        select(PondWarehouse)
        .where(
            PondWarehouse.tenant_id == tenant_id,
            PondWarehouse.branch_id == branch_id,
            PondWarehouse.type == "GUDANG",
            PondWarehouse.is_default_warehouse.is_(True),
        )
        .order_by(PondWarehouse.id.asc())
    ).scalars().first()
    if existing_default is not None:
        return existing_default

    existing_warehouse = db.execute(
        select(PondWarehouse)
        .where(
            PondWarehouse.tenant_id == tenant_id,
            PondWarehouse.branch_id == branch_id,
            PondWarehouse.type == "GUDANG",
        )
        .order_by(PondWarehouse.id.asc())
    ).scalars().first()
    if existing_warehouse is not None:
        existing_warehouse.is_default_warehouse = True
        db.flush()
        return existing_warehouse

    fallback = PondWarehouse(
        tenant_id=tenant_id,
        branch_id=branch_id,
        name="Gudang Utama (Default)",
        type="GUDANG",
        capacity_info="Otomatis POS Sales-First",
        notes="Gudang fallback otomatis untuk pencatatan penjualan langsung.",
        status="AKTIF",
        is_default_warehouse=True,
    )
    db.add(fallback)
    db.flush()
    return fallback
