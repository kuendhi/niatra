import sys
import uuid
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path
from typing import Dict

from dotenv import load_dotenv
from sqlalchemy import delete, inspect, select

BASE_DIR = Path(__file__).resolve().parents[1]
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))

load_dotenv(BASE_DIR / ".env")

from app.core.database import SessionLocal, engine  # noqa: E402
from app.core.init_db import init_db  # noqa: E402
from app.models import (  # noqa: E402
    Branch,
    ChartOfAccount,
    InventoryMovement,
    JournalEntry,
    JournalLine,
    OperationalExpense,
    PondWarehouse,
    ReceivablePayment,
    SalesItem,
    SalesTransaction,
    Tenant,
)
from app.services.accounting_service import (  # noqa: E402
    STANDARD_SAK_COA,
    create_balanced_journal,
    ensure_tenant_coa,
    post_operational_expense_journal,
    post_pos_sale_journal,
    post_receivable_payment_journal,
)
from app.services.inventory_service import get_or_create_default_warehouse  # noqa: E402

EXPECTED_TABLES = {
    "chart_of_accounts",
    "journal_entries",
    "journal_lines",
    "inventory_movements",
    "sales_transactions",
    "sales_items",
    "receivable_payments",
    "operational_expenses",
}


def main() -> None:
    # 1. Jalankan init_db 2x untuk pastikan migrasi & seeder 100% idempoten
    init_db()
    init_db()

    inspector = inspect(engine)
    existing_tables = set(inspector.get_table_names())
    missing = EXPECTED_TABLES - existing_tables
    assert not missing, f"Tabel TASK_05A belum terbentuk: {sorted(missing)}"

    test_slug = f"uji-05a-{uuid.uuid4().hex[:8]}"
    test_tenant_public_id: str = ""

    with SessionLocal() as db:
        try:
            now = datetime.now(timezone.utc)
            tenant = Tenant(
                name="Farm Uji TASK 05A",
                slug=test_slug,
                store_slug=test_slug,
                phone_wa="081200000501",
                store_whatsapp="081200000501",
                city="Blitar",
                store_city="Blitar",
                subscription_plan="CORE",
                subscription_status="AKTIF",
                subscription_start_at=now,
                subscription_expires_at=now + timedelta(days=30),
                max_branches=1,
                is_active=True,
            )
            db.add(tenant)
            db.flush()
            test_tenant_public_id = tenant.public_id

            branch = Branch(
                tenant_id=tenant.public_id,
                name="Cabang Uji 05A",
                is_main=True,
                is_active=True,
            )
            db.add(branch)
            db.flush()

            # 2. Verifikasi seeder 15 akun COA SAK idempoten
            coa_1 = ensure_tenant_coa(db, tenant.public_id)
            coa_2 = ensure_tenant_coa(db, tenant.public_id)
            assert len(coa_1) == 15, f"COA harus 15 akun, dapat {len(coa_1)}"
            assert set(coa_2.keys()) == {row[0] for row in STANDARD_SAK_COA}

            # 3. Simulasi POS Sales-First (Direct + PKP ON + Titipan Ongkir + Packing + DP/Tempo)
            subtotal_sales = Decimal("1000000.00")
            discount_amount = Decimal("50000.00")
            packing_fee = Decimal("50000.00")
            shipping_fee = Decimal("150000.00")
            dpp_amount = Decimal("1000000.00")  # (1.000.000 - 50.000) + 50.000 packing, tanpa ongkir
            tax_percent = Decimal("11.00")
            tax_amount = Decimal("110000.00")
            grand_total = Decimal("1260000.00")
            paid_amount = Decimal("600000.00")
            remaining_debt = Decimal("660000.00")

            sale = SalesTransaction(
                tenant_id=tenant.public_id,
                branch_id=branch.public_id,
                client_request_id=str(uuid.uuid4()),
                invoice_number=f"INV-{date.today().strftime('%Y%m%d')}-0001",
                sale_date=now,
                customer_name="Pak Budi Koi",
                customer_whatsapp="081299998888",
                shipping_provider="Bus Herona Express",
                shipping_fee=shipping_fee,
                packing_name="Box Styrofoam Jumbo + O2",
                packing_fee=packing_fee,
                subtotal_sales=subtotal_sales,
                discount_amount=discount_amount,
                dpp_amount=dpp_amount,
                is_pkp_applied=True,
                tax_percent=tax_percent,
                tax_amount=tax_amount,
                grand_total=grand_total,
                total_hpp=Decimal("600000.00"),
                payment_method="tempo",
                paid_amount=paid_amount,
                remaining_debt=remaining_debt,
                due_date=date.today() + timedelta(days=7),
                payment_status="partial",
            )
            db.add(sale)
            db.flush()

            sale_item = SalesItem(
                tenant_id=tenant.public_id,
                sale_id=sale.id,
                source_mode="direct",
                item_name="Kohaku Doitsu 40cm",
                qty=2,
                unit_hpp=Decimal("300000.00"),
                unit_price=Decimal("500000.00"),
                subtotal_hpp=Decimal("600000.00"),
                subtotal_price=Decimal("1000000.00"),
            )
            db.add(sale_item)
            db.flush()

            sale_journal = post_pos_sale_journal(
                db,
                sale=sale,
                items=[sale_item],
                dp_payment_channel="cash",
            )
            assert isinstance(sale_journal.total_debit, Decimal)
            assert isinstance(sale_journal.total_credit, Decimal)
            assert sale_journal.total_debit == sale_journal.total_credit
            assert sale_journal.total_debit == Decimal("2460000.00")

            lines = (
                db.execute(
                    select(JournalLine, ChartOfAccount.code)
                    .join(ChartOfAccount, ChartOfAccount.id == JournalLine.account_id)
                    .where(JournalLine.journal_entry_id == sale_journal.id)
                )
                .all()
            )
            by_code: Dict[str, Dict[str, Decimal]] = {}
            for line_obj, code in lines:
                assert isinstance(line_obj.debit, Decimal)
                assert isinstance(line_obj.credit, Decimal)
                bucket = by_code.setdefault(
                    code, {"debit": Decimal("0.00"), "credit": Decimal("0.00")}
                )
                bucket["debit"] += line_obj.debit
                bucket["credit"] += line_obj.credit

            assert by_code["1101"]["debit"] == Decimal("600000.00")
            assert by_code["1103"]["debit"] == Decimal("660000.00")
            assert by_code["4101"]["credit"] == Decimal("950000.00")
            assert by_code["4102"]["credit"] == Decimal("50000.00")
            assert by_code["2103"]["credit"] == Decimal("150000.00")
            assert by_code["2102"]["credit"] == Decimal("110000.00")
            assert by_code["1104"]["debit"] == Decimal("600000.00")
            assert by_code["3102"]["credit"] == Decimal("600000.00")
            assert by_code["5101"]["debit"] == Decimal("600000.00")
            assert by_code["1104"]["credit"] == Decimal("600000.00")

            default_wh = get_or_create_default_warehouse(db, tenant.public_id, branch.public_id)
            movements = (
                db.execute(
                    select(InventoryMovement).where(
                        InventoryMovement.tenant_id == tenant.public_id,
                        InventoryMovement.reference_id == sale.public_id,
                    )
                )
                .scalars()
                .all()
            )
            movement_types = sorted([m.movement_type for m in movements])
            assert movement_types == ["auto_in", "sale_out"], movement_types
            for mov in movements:
                assert mov.warehouse_id == default_wh.id
                assert mov.total_cost == Decimal("600000.00")

            # 4. Simulasi Pelunasan Piutang
            payment = ReceivablePayment(
                tenant_id=tenant.public_id,
                branch_id=branch.public_id,
                sale_id=sale.id,
                client_request_id=str(uuid.uuid4()),
                payment_date=now,
                amount=Decimal("660000.00"),
                payment_method="transfer",
                notes="Pelunasan sisa via BCA",
            )
            db.add(payment)
            db.flush()

            pay_journal = post_receivable_payment_journal(
                db, payment=payment, invoice_number=sale.invoice_number
            )
            assert pay_journal.total_debit == pay_journal.total_credit == Decimal("660000.00")

            # 5. Simulasi Beban Operasional & Setor Titipan Ongkir
            op_exp = OperationalExpense(
                tenant_id=tenant.public_id,
                branch_id=branch.public_id,
                client_request_id=str(uuid.uuid4()),
                expense_date=date.today(),
                category_account_code="6102",
                title="Beli Pelet Koi Sugiyama",
                amount=Decimal("250000.00"),
                payment_method="cash",
            )
            ship_exp = OperationalExpense(
                tenant_id=tenant.public_id,
                branch_id=branch.public_id,
                client_request_id=str(uuid.uuid4()),
                expense_date=date.today(),
                category_account_code="2103",
                title="Setor Ongkir Herona Express",
                amount=Decimal("150000.00"),
                payment_method="transfer",
            )
            db.add_all([op_exp, ship_exp])
            db.flush()

            op_journal = post_operational_expense_journal(db, expense=op_exp)
            ship_journal = post_operational_expense_journal(db, expense=ship_exp)
            assert op_journal.reference_type == "operational_expense"
            assert op_journal.total_debit == op_journal.total_credit == Decimal("250000.00")
            assert ship_journal.reference_type == "shipping_settlement"
            assert ship_journal.total_debit == ship_journal.total_credit == Decimal("150000.00")

            # 6. Uji penolakan jurnal tidak seimbang & penolakan float
            raised_unbalanced = False
            try:
                create_balanced_journal(
                    db,
                    tenant_id=tenant.public_id,
                    branch_id=branch.public_id,
                    entry_date=date.today(),
                    reference_type="manual_stock",
                    reference_id=None,
                    description="Uji tidak seimbang",
                    lines=[
                        {"account_code": "1101", "debit": Decimal("100000.00"), "credit": Decimal("0.00")},
                        {"account_code": "3101", "debit": Decimal("0.00"), "credit": Decimal("90000.00")},
                    ],
                )
            except ValueError:
                raised_unbalanced = True
            assert raised_unbalanced, "create_balanced_journal harus melempar ValueError saat Debit != Kredit"

            raised_float = False
            try:
                create_balanced_journal(
                    db,
                    tenant_id=tenant.public_id,
                    branch_id=branch.public_id,
                    entry_date=date.today(),
                    reference_type="manual_stock",
                    reference_id=None,
                    description="Uji tolak float",
                    lines=[
                        {"account_code": "1101", "debit": 1000.5, "credit": Decimal("0.00")},
                        {"account_code": "3101", "debit": Decimal("0.00"), "credit": 1000.5},
                    ],
                )
            except TypeError:
                raised_float = True
            assert raised_float, "to_decimal/create_balanced_journal wajib menolak tipe float"

            db.commit()
            print("ALL TASK_05A CHECKS PASSED")
        finally:
            if test_tenant_public_id:
                db.rollback()
                db.execute(
                    delete(InventoryMovement).where(
                        InventoryMovement.tenant_id == test_tenant_public_id
                    )
                )
                db.execute(
                    delete(ReceivablePayment).where(
                        ReceivablePayment.tenant_id == test_tenant_public_id
                    )
                )
                db.execute(
                    delete(OperationalExpense).where(
                        OperationalExpense.tenant_id == test_tenant_public_id
                    )
                )
                db.execute(
                    delete(SalesItem).where(SalesItem.tenant_id == test_tenant_public_id)
                )
                db.execute(
                    delete(SalesTransaction).where(
                        SalesTransaction.tenant_id == test_tenant_public_id
                    )
                )
                db.execute(
                    delete(JournalLine).where(JournalLine.tenant_id == test_tenant_public_id)
                )
                db.execute(
                    delete(JournalEntry).where(JournalEntry.tenant_id == test_tenant_public_id)
                )
                db.execute(
                    delete(ChartOfAccount).where(
                        ChartOfAccount.tenant_id == test_tenant_public_id
                    )
                )
                db.execute(
                    delete(PondWarehouse).where(
                        PondWarehouse.tenant_id == test_tenant_public_id
                    )
                )
                db.execute(delete(Branch).where(Branch.tenant_id == test_tenant_public_id))
                db.execute(delete(Tenant).where(Tenant.public_id == test_tenant_public_id))
                db.commit()


if __name__ == "__main__":
    main()
