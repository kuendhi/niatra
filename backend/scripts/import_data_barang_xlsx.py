import argparse
import os
import sys
from pathlib import Path
from typing import List, Optional

BASE_DIR = Path(__file__).resolve().parent.parent
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))
os.chdir(BASE_DIR)

from sqlalchemy import select  # noqa: E402

from app.core.database import SessionLocal, engine  # noqa: E402
from app.models.branch import Branch  # noqa: E402
from app.models.master_item import MasterItem  # noqa: E402
from app.models.tenant import Tenant  # noqa: E402
from app.services.master_item_import_service import import_master_items_from_xlsx  # noqa: E402


def _resolve_target_tenants(
    db,
    *,
    tenant_id: Optional[str],
    tenant_slug: Optional[str],
    all_tenants: bool,
) -> List[Tenant]:
    if all_tenants:
        rows = (
            db.execute(
                select(Tenant).where(Tenant.is_active.is_(True)).order_by(Tenant.id.asc())
            )
            .scalars()
            .all()
        )
        return list(rows)

    if tenant_id:
        row = db.execute(
            select(Tenant).where(Tenant.public_id == tenant_id.strip())
        ).scalar_one_or_none()
        return [row] if row is not None else []

    if tenant_slug:
        row = db.execute(
            select(Tenant).where(Tenant.slug == tenant_slug.strip())
        ).scalar_one_or_none()
        return [row] if row is not None else []

    rows = (
        db.execute(
            select(Tenant).where(Tenant.is_active.is_(True)).order_by(Tenant.id.asc())
        )
        .scalars()
        .all()
    )
    if len(rows) == 1:
        return list(rows)
    if len(rows) > 1:
        raise SystemExit(
            "Ditemukan lebih dari 1 tenant aktif. Tentukan --tenant-id, --tenant-slug, atau --all-tenants."
        )
    return []


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Impor massal Master Barang Utama dari file Excel (.xlsx) secara streaming & idempoten."
    )
    parser.add_argument(
        "--file",
        required=True,
        help="Path absolut/relatif menuju file .xlsx (mis. data barang.xlsx).",
    )
    parser.add_argument(
        "--tenant-id",
        default=None,
        help="public_id tenant tujuan (wajib jika terdapat >1 tenant dan tidak memakai --all-tenants).",
    )
    parser.add_argument(
        "--tenant-slug",
        default=None,
        help="slug tenant tujuan sebagai alternatif --tenant-id.",
    )
    parser.add_argument(
        "--branch-id",
        default=None,
        help="public_id cabang opsional untuk mengaitkan item master.",
    )
    parser.add_argument(
        "--all-tenants",
        action="store_true",
        help="Impor ke seluruh tenant aktif.",
    )
    parser.add_argument(
        "--batch-size",
        type=int,
        default=1000,
        help="Ukuran batch commit per transaksi (100-2000, default 1000).",
    )
    parser.add_argument(
        "--category",
        default="Umum",
        help="Kategori default bila file Excel tidak memiliki kolom Kategori.",
    )
    parser.add_argument(
        "--unit",
        default="pcs",
        help="Satuan default bila file Excel tidak memiliki kolom Satuan.",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Simulasi pembacaan & validasi tanpa menulis ke database.",
    )
    args = parser.parse_args()

    xlsx_path = Path(args.file)
    if not xlsx_path.exists() or not xlsx_path.is_file():
        print(f"ERROR: File tidak ditemukan: {xlsx_path}")
        return 1

    MasterItem.__table__.create(bind=engine, checkfirst=True)

    with SessionLocal() as db:
        targets = _resolve_target_tenants(
            db,
            tenant_id=args.tenant_id,
            tenant_slug=args.tenant_slug,
            all_tenants=args.all_tenants,
        )
        if not targets:
            print("ERROR: Tenant target tidak ditemukan.")
            return 1

        for tenant in targets:
            branch_pub = args.branch_id
            if not branch_pub:
                main_branch = (
                    db.execute(
                        select(Branch)
                        .where(Branch.tenant_id == tenant.public_id)
                        .order_by(Branch.is_main.desc(), Branch.id.asc())
                    )
                    .scalars()
                    .first()
                )
                branch_pub = main_branch.public_id if main_branch is not None else None

            res = import_master_items_from_xlsx(
                db,
                source=xlsx_path,
                tenant_id=tenant.public_id,
                branch_id=branch_pub,
                batch_size=args.batch_size,
                dry_run=bool(args.dry_run),
                default_category=args.category,
                default_unit=args.unit,
                source_tag="excel_import",
            )
            print(
                f"[{tenant.name} | {tenant.public_id}] {res['message']} "
                f"| Waktu: {res['elapsed_seconds']}s | Sampel: {res['sample_items'][:5]}"
            )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
