import argparse
import hashlib
import os
import sys
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path
from typing import Dict, List, Optional, Tuple

BASE_DIR = Path(__file__).resolve().parent.parent
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))
os.chdir(BASE_DIR)

from dotenv import load_dotenv  # noqa: E402
from sqlalchemy import case, select  # noqa: E402
from sqlalchemy.orm import Session  # noqa: E402

load_dotenv(BASE_DIR / ".env")

from app.core.database import SessionLocal  # noqa: E402
from app.core.init_db import init_db  # noqa: E402
from app.models.customer_invoice import CustomerInvoice  # noqa: E402
from app.models.customer_recurring import Customer  # noqa: E402
from app.models.tenant import Tenant  # noqa: E402
from app.models.user import User  # noqa: E402
from app.schemas.invoice_schema import CustomerInvoiceCreate, CustomerInvoiceItemInput  # noqa: E402
from app.services.customer_service import normalize_customer_name  # noqa: E402
from app.services.invoice_service import create_customer_invoice  # noqa: E402

WIB_TZ = timezone(timedelta(hours=7))

MONTHLY_150K_MEMBERS: Tuple[str, ...] = (
    "PAK MUHAROM",
    "PAK MUKLAS",
    "SITA",
    "SUNARDI",
    "YENI",
)

WIFI_5MB_100K_MEMBERS: Tuple[str, ...] = (
    "AAN SEMUT",
    "AGUS GURU",
    "ANGGA",
    "BAWEL",
    "BOJO TULUS",
    "CHARIRI",
    "CHIMPLINK",
    "DEDY",
    "DEN ACONG",
    "ERICK",
    "FATKHUR",
    "GANUR",
    "HERI ROSYIDAH",
    "IQBAL BU ZUL",
    "JAKA",
    "JIHAN MBAK LIS",
    "MAK YAH",
    "MAS JOHAN",
    "MAS PUR MBAK SRI",
    "MASJID UBAIDILLAH",
    "MBAH BUR",
    "MBAK ANA",
    "MBAK ATUN",
    "MBAK ENDAH",
    "MBAK MALIK",
    "MBAK PUR LOR",
    "MBAK WIWIK",
    "MTS DAKUR",
    "PAK HABIB",
    "PAK MUKLIS",
    "PAK MUNIB",
    "PAK OPEK",
    "PAK PURBO",
    "PAK SUPRIH",
    "PAK THUR",
    "PERTASHOP",
    "PUPUT",
    "RAMA",
    "RATNA",
    "RATNA KULON",
    "RENI",
    "REZA",
    "SITI WARENG",
    "SRI MBALI",
    "WARENG",
)


def _build_seed_rows() -> List[Dict[str, object]]:
    """Bangun 50 entri tagihan bulanan resmi memakai Decimal(18,2)."""
    rows: List[Dict[str, object]] = []
    for member_name in MONTHLY_150K_MEMBERS:
        rows.append(
            {
                "customer_name": member_name,
                "item_name": "Tagihan Bulanan",
                "item_notes": "Tagihan bulanan anggota tetap",
                "unit_price": Decimal("150000.00"),
                "invoice_notes": "Tagihan bulanan rutin anggota (TASK_34A)",
            }
        )
    for member_name in WIFI_5MB_100K_MEMBERS:
        rows.append(
            {
                "customer_name": member_name,
                "item_name": "Wifi 5Mb",
                "item_notes": "Paket layanan internet Wifi 5Mb bulanan",
                "unit_price": Decimal("100000.00"),
                "invoice_notes": "Tagihan bulanan paket Wifi 5Mb (TASK_34A)",
            }
        )
    return rows


def _resolve_target_tenant(db: Session, tenant_id: Optional[str]) -> Tenant:
    if tenant_id and tenant_id.strip():
        row = db.execute(
            select(Tenant).where(Tenant.public_id == tenant_id.strip())
        ).scalar_one_or_none()
        if row is None:
            raise SystemExit(f"Tenant dengan ID '{tenant_id}' tidak ditemukan.")
        return row

    primary = db.execute(
        select(Tenant)
        .where(Tenant.is_active.is_(True))
        .order_by(Tenant.id.asc())
        .limit(1)
    ).scalar_one_or_none()
    if primary is None:
        raise SystemExit("Tidak ada tenant aktif di database. Buat tenant terlebih dahulu.")
    return primary


def _resolve_acting_user(db: Session, tenant_id: str) -> User:
    user = db.execute(
        select(User)
        .where(User.tenant_id == tenant_id, User.is_active.is_(True))
        .order_by(case((User.role == "owner", 0), else_=1), User.id.asc())
        .limit(1)
    ).scalar_one_or_none()
    if user is None:
        user = db.execute(
            select(User).where(User.is_active.is_(True)).order_by(User.id.asc()).limit(1)
        ).scalar_one_or_none()
    if user is None:
        raise SystemExit(f"Tidak ditemukan user aktif untuk tenant '{tenant_id}'.")
    return user


def _deterministic_client_req_id(
    tenant_id: str,
    invoice_date: date,
    norm_name: str,
    amount: Decimal,
) -> str:
    raw = f"task34a|{tenant_id}|{invoice_date.isoformat()}|{norm_name}|{amount:.2f}"
    digest = hashlib.sha256(raw.encode("utf-8")).hexdigest()
    return f"t34a-{digest[:36]}"


def _invoice_already_exists(
    db: Session,
    *,
    tenant_id: str,
    norm_name: str,
    invoice_date: date,
    amount: Decimal,
    client_req_id: str,
) -> bool:
    by_req = db.execute(
        select(CustomerInvoice.id).where(
            CustomerInvoice.tenant_id == tenant_id,
            CustomerInvoice.client_request_id == client_req_id,
        )
    ).scalar_one_or_none()
    if by_req is not None:
        return True

    by_natural_key = db.execute(
        select(CustomerInvoice.id)
        .join(Customer, Customer.id == CustomerInvoice.customer_id)
        .where(
            CustomerInvoice.tenant_id == tenant_id,
            Customer.tenant_id == tenant_id,
            Customer.normalized_name == norm_name,
            CustomerInvoice.invoice_date == invoice_date,
            CustomerInvoice.total_amount == amount,
        )
        .limit(1)
    ).scalar_one_or_none()
    return by_natural_key is not None


def seed_monthly_invoices(
    *,
    tenant_id: Optional[str] = None,
    target_date: Optional[date] = None,
    due_days: int = 10,
    dry_run: bool = False,
) -> Dict[str, object]:
    """Jalankan seeding 50 tagihan bulanan memakai create_customer_invoice() secara idempoten."""
    init_db()
    issue_date = target_date or datetime.now(WIB_TZ).date()
    due_date = issue_date + timedelta(days=max(0, int(due_days)))
    rows = _build_seed_rows()

    inserted_count = 0
    skipped_count = 0
    inserted_total = Decimal("0.00")
    grand_expected = Decimal("0.00")

    with SessionLocal() as db:
        tenant = _resolve_target_tenant(db, tenant_id)
        acting_user = _resolve_acting_user(db, tenant.public_id)

        for entry in rows:
            cust_name = str(entry["customer_name"])
            item_name = str(entry["item_name"])
            item_notes = str(entry["item_notes"])
            unit_price = Decimal(str(entry["unit_price"])).quantize(Decimal("0.01"))
            inv_notes = str(entry["invoice_notes"])
            norm_name = normalize_customer_name(cust_name)
            det_req_id = _deterministic_client_req_id(
                tenant.public_id, issue_date, norm_name, unit_price
            )
            grand_expected += unit_price

            if _invoice_already_exists(
                db,
                tenant_id=tenant.public_id,
                norm_name=norm_name,
                invoice_date=issue_date,
                amount=unit_price,
                client_req_id=det_req_id,
            ):
                skipped_count += 1
                continue

            if dry_run:
                inserted_count += 1
                inserted_total += unit_price
                continue

            payload = CustomerInvoiceCreate(
                customer_name=cust_name,
                invoice_date=issue_date,
                due_date=due_date,
                billing_mode="recurring",
                recurring_frequency="monthly",
                is_recurring_active=True,
                initial_paid_amount=Decimal("0.00"),
                payment_method="transfer",
                notes=inv_notes,
                client_request_id=det_req_id,
                items=[
                    CustomerInvoiceItemInput(
                        item_name=item_name,
                        item_notes=item_notes,
                        item_type="service",
                        qty=Decimal("1.00"),
                        unit="bulan",
                        unit_price=unit_price,
                        unit_cost=Decimal("0.00"),
                    )
                ],
            )
            create_customer_invoice(
                db,
                tenant_id=tenant.public_id,
                current_user=acting_user,
                payload=payload,
                ip_address="127.0.0.1",
            )
            inserted_count += 1
            inserted_total += unit_price

        return {
            "tenant_id": tenant.public_id,
            "tenant_name": tenant.name,
            "acting_user": acting_user.identifier,
            "invoice_date": issue_date.isoformat(),
            "due_date": due_date.isoformat(),
            "total_rows": len(rows),
            "inserted_count": inserted_count,
            "skipped_count": skipped_count,
            "inserted_total": str(inserted_total.quantize(Decimal("0.01"))),
            "expected_grand_total": str(grand_expected.quantize(Decimal("0.01"))),
            "dry_run": dry_run,
        }


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Input langsung 50 tagihan bulanan (5x Rp 150.000 & 45x Wifi 5Mb Rp 100.000) secara idempoten."
    )
    parser.add_argument("--tenant-id", default=None, help="public_id tenant target (opsional)")
    parser.add_argument(
        "--invoice-date",
        default=None,
        help="Tanggal tagihan YYYY-MM-DD (default tanggal hari ini WIB)",
    )
    parser.add_argument(
        "--due-days",
        type=int,
        default=10,
        help="Jarak hari jatuh tempo dari tanggal tagihan (default 10 hari)",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Simulasi tanpa menulis perubahan ke database",
    )
    args = parser.parse_args()

    parsed_date: Optional[date] = None
    if args.invoice_date:
        parsed_date = date.fromisoformat(args.invoice_date.strip())

    summary = seed_monthly_invoices(
        tenant_id=args.tenant_id,
        target_date=parsed_date,
        due_days=args.due_days,
        dry_run=bool(args.dry_run),
    )
    mode_label = "[DRY-RUN]" if summary["dry_run"] else "[SELESAI]"
    print(
        f"{mode_label} Tenant: {summary['tenant_name']} ({summary['tenant_id']}) | "
        f"Tanggal: {summary['invoice_date']} | Total daftar: {summary['total_rows']} | "
        f"Masuk baru: {summary['inserted_count']} | Dilewati (sudah ada): {summary['skipped_count']} | "
        f"Nominal masuk: Rp {summary['inserted_total']} | Target Total 50 Tagihan: Rp {summary['expected_grand_total']}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
