import sys
import uuid
from datetime import date, timedelta
from decimal import Decimal
from pathlib import Path
from typing import Dict

from dotenv import load_dotenv
from fastapi.testclient import TestClient
from sqlalchemy import delete, func, select

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))
load_dotenv(BACKEND_DIR / ".env")

from app.core.database import SessionLocal  # noqa: E402
from app.core.init_db import init_db  # noqa: E402
from app.main import app  # noqa: E402
from app.models import TaxRecord  # noqa: E402
from app.models.accounting import ChartOfAccount, JournalEntry, JournalLine  # noqa: E402
from app.models.audit_log import AuditLog  # noqa: E402
from app.models.branch import Branch  # noqa: E402
from app.models.core_operations import (  # noqa: E402
    InventoryMovement,
    OperationalExpense,
    OperationalIncome,
    ReceivablePayment,
    SalesItem,
    SalesTransaction,
)
from app.models.customer_invoice import (  # noqa: E402
    CustomerInvoice,
    CustomerInvoiceItem,
    CustomerInvoicePayment,
)
from app.models.customer_recurring import Customer, RecurringInvoice, RecurringSchedule  # noqa: E402
from app.models.koi_item import KoiItem  # noqa: E402
from app.models.master_item import MasterItem  # noqa: E402
from app.models.pond_warehouse import PondWarehouse  # noqa: E402
from app.models.refresh_token import RefreshToken  # noqa: E402
from app.models.tenant import Tenant  # noqa: E402
from app.models.tenant_entitlement import (  # noqa: E402
    TenantAddon,
    TenantRole,
    TenantRolePermission,
)
from app.models.tenant_setting import TenantSetting  # noqa: E402
from app.models.user import User  # noqa: E402
from app.services.accounting_service import JOURNAL_NUMBER_PATTERN, ensure_tenant_coa  # noqa: E402
from app.services.entitlement_service import ensure_default_roles, ensure_tenant_addons  # noqa: E402
from app.services.inventory_service import get_or_create_default_warehouse  # noqa: E402
from app.services.security_utils import hash_password, utcnow  # noqa: E402


def _csrf_headers(client: TestClient) -> Dict[str, str]:
    csrf = client.cookies.get("XSRF-TOKEN")
    return {"X-CSRF-Token": csrf} if csrf else {}


def _cleanup_tenant(tenant_pub: str) -> None:
    if not tenant_pub:
        return
    with SessionLocal() as db:
        uids = db.execute(select(User.id).where(User.tenant_id == tenant_pub)).scalars().all()
        if uids:
            db.execute(delete(RefreshToken).where(RefreshToken.user_id.in_(uids)))
        db.execute(delete(AuditLog).where(AuditLog.tenant_id == tenant_pub))
        db.execute(delete(TaxRecord).where(TaxRecord.tenant_id == tenant_pub))
        db.execute(delete(RecurringInvoice).where(RecurringInvoice.tenant_id == tenant_pub))
        db.execute(delete(RecurringSchedule).where(RecurringSchedule.tenant_id == tenant_pub))
        db.execute(delete(CustomerInvoicePayment).where(CustomerInvoicePayment.tenant_id == tenant_pub))
        db.execute(delete(CustomerInvoiceItem).where(CustomerInvoiceItem.tenant_id == tenant_pub))
        db.execute(delete(CustomerInvoice).where(CustomerInvoice.tenant_id == tenant_pub))
        db.execute(delete(ReceivablePayment).where(ReceivablePayment.tenant_id == tenant_pub))
        db.execute(delete(SalesItem).where(SalesItem.tenant_id == tenant_pub))
        db.execute(delete(SalesTransaction).where(SalesTransaction.tenant_id == tenant_pub))
        db.execute(delete(OperationalExpense).where(OperationalExpense.tenant_id == tenant_pub))
        db.execute(delete(OperationalIncome).where(OperationalIncome.tenant_id == tenant_pub))
        db.execute(delete(JournalLine).where(JournalLine.tenant_id == tenant_pub))
        db.execute(delete(JournalEntry).where(JournalEntry.tenant_id == tenant_pub))
        db.execute(delete(InventoryMovement).where(InventoryMovement.tenant_id == tenant_pub))
        db.execute(delete(MasterItem).where(MasterItem.tenant_id == tenant_pub))
        db.execute(delete(KoiItem).where(KoiItem.tenant_id == tenant_pub))
        db.execute(delete(Customer).where(Customer.tenant_id == tenant_pub))
        db.execute(delete(PondWarehouse).where(PondWarehouse.tenant_id == tenant_pub))
        db.execute(delete(TenantSetting).where(TenantSetting.tenant_id == tenant_pub))
        db.execute(delete(TenantRolePermission).where(TenantRolePermission.tenant_id == tenant_pub))
        db.execute(delete(TenantRole).where(TenantRole.tenant_id == tenant_pub))
        db.execute(delete(TenantAddon).where(TenantAddon.tenant_id == tenant_pub))
        db.execute(delete(ChartOfAccount).where(ChartOfAccount.tenant_id == tenant_pub))
        db.execute(delete(User).where(User.tenant_id == tenant_pub))
        db.execute(delete(Branch).where(Branch.tenant_id == tenant_pub))
        db.execute(delete(Tenant).where(Tenant.public_id == tenant_pub))
        db.commit()


def _create_tenant(suffix: str) -> Dict[str, str]:
    now = utcnow()
    pin_code = "471247"
    farm_name = f"Farm Uji47A {suffix}"
    with SessionLocal() as db:
        tenant = Tenant(
            name=farm_name,
            slug=f"rcn47a-{suffix.lower()}-{uuid.uuid4().hex[:6]}",
            store_slug=f"rcn47a-store-{suffix.lower()}-{uuid.uuid4().hex[:6]}",
            phone_wa="081234564747",
            city="Blitar",
            address="Jl. Rekonsiliasi No. 47A",
            subscription_plan="BASIC",
            subscription_status="AKTIF",
            subscription_start_at=now,
            subscription_expires_at=now + timedelta(days=30),
            max_branches=1,
            is_active=True,
        )
        db.add(tenant)
        db.flush()

        branch = Branch(
            tenant_id=tenant.public_id,
            name="Cabang Utama",
            address="Blitar",
            is_main=True,
            is_active=True,
        )
        db.add(branch)
        db.flush()

        roles = ensure_default_roles(db, tenant.public_id)
        seller_role = next((r for r in roles if r.name.lower() == "seller"), None)
        owner_ident = f"owner47a_{suffix.lower()}_{uuid.uuid4().hex[:5]}@niatra.test"
        seller_ident = f"seller47a_{suffix.lower()}_{uuid.uuid4().hex[:5]}@niatra.test"
        pin_hash = hash_password(pin_code)
        owner = User(
            tenant_id=tenant.public_id,
            branch_id=branch.public_id,
            full_name=f"Owner 47A {suffix}",
            identifier=owner_ident,
            email=owner_ident,
            password_hash=pin_hash,
            pin_hash=pin_hash,
            role="owner",
            is_active=True,
        )
        seller = User(
            tenant_id=tenant.public_id,
            branch_id=branch.public_id,
            full_name=f"Seller 47A {suffix}",
            identifier=seller_ident,
            email=seller_ident,
            password_hash=pin_hash,
            pin_hash=pin_hash,
            role="staff",
            custom_role_id=seller_role.id if seller_role is not None else None,
            is_active=True,
        )
        db.add_all([owner, seller])
        db.flush()

        ensure_tenant_addons(db, tenant)
        ensure_tenant_coa(db, tenant.public_id)
        get_or_create_default_warehouse(db, tenant.public_id, branch.public_id)
        db.commit()
        return {
            "tenant_id": tenant.public_id,
            "branch_id": branch.public_id,
            "owner_ident": owner_ident,
            "seller_ident": seller_ident,
            "owner_id": str(owner.id),
            "pin": pin_code,
            "farm_name": farm_name,
        }


def _seed_anomalies(tenant_pub: str, branch_id: str, owner_id: int) -> None:
    """Seed anomali identik (duplikat, orphan, unjournaled invoice/income, 3102, nomor rusak, pajak dobel)."""
    tx_day = date(2026, 12, 6)
    with SessionLocal() as db:
        coa = ensure_tenant_coa(db, tenant_pub)
        acc_3102 = coa.get("3102")
        if acc_3102 is None:
            acc_3102 = ChartOfAccount(
                tenant_id=tenant_pub,
                code="3102",
                name="Penyesuaian Persediaan (Pengadaan Langsung)",
                account_type="equity",
                normal_balance="credit",
                is_system=True,
                is_active=True,
            )
            db.add(acc_3102)
            db.flush()
            coa["3102"] = acc_3102

        cust = Customer(
            tenant_id=tenant_pub,
            branch_id=branch_id,
            name="Pelanggan Uji 47A",
            normalized_name="pelanggan uji 47a",
        )
        db.add(cust)
        db.flush()

        # 1. Invoice #1 (Rp 100.000) punya 2 jurnal (duplikat Rp 50.000!) + nomor rusak
        inv1_pub = str(uuid.uuid4())
        inv1 = CustomerInvoice(
            public_id=inv1_pub,
            tenant_id=tenant_pub,
            branch_id=branch_id,
            invoice_no="TAG-20261206-0001",
            customer_id=cust.id,
            invoice_date=tx_day,
            due_date=date(2026, 12, 16),
            billing_mode="one_time",
            total_amount=Decimal("100000.00"),
            paid_amount=Decimal("0.00"),
            remaining_amount=Decimal("100000.00"),
            status="unpaid",
            created_by=owner_id,
        )
        db.add(inv1)
        db.flush()

        for seq, amt in ((1, Decimal("100000.00")), (2, Decimal("50000.00"))):
            bad_no = "IRN.20261206.00" if seq == 1 else "JRN-20261206-9001"
            je = JournalEntry(
                tenant_id=tenant_pub,
                branch_id=branch_id,
                entry_number=bad_no,
                entry_date=tx_day,
                reference_type="customer_invoice",
                reference_id=inv1_pub,
                description=f"Tagihan TAG-20261206-0001 (#{seq})",
                total_debit=amt,
                total_credit=amt,
                created_by=owner_id,
            )
            db.add(je)
            db.flush()
            db.add_all(
                [
                    JournalLine(
                        tenant_id=tenant_pub,
                        journal_entry_id=je.id,
                        account_id=coa["1103"].id,
                        debit=amt,
                        credit=Decimal("0.00"),
                    ),
                    JournalLine(
                        tenant_id=tenant_pub,
                        journal_entry_id=je.id,
                        account_id=coa["4103"].id,
                        debit=Decimal("0.00"),
                        credit=amt,
                    ),
                ]
            )

        # 2. Orphan customer_invoice journal Rp 50.000
        orphan_je = JournalEntry(
            tenant_id=tenant_pub,
            branch_id=branch_id,
            entry_number="JRN-20261206-9002",
            entry_date=tx_day,
            reference_type="customer_invoice",
            reference_id=str(uuid.uuid4()),
            description="Jurnal Tagihan Yatim 47A",
            total_debit=Decimal("50000.00"),
            total_credit=Decimal("50000.00"),
            created_by=owner_id,
        )
        db.add(orphan_je)
        db.flush()
        db.add_all(
            [
                JournalLine(
                    tenant_id=tenant_pub,
                    journal_entry_id=orphan_je.id,
                    account_id=coa["1103"].id,
                    debit=Decimal("50000.00"),
                    credit=Decimal("0.00"),
                ),
                JournalLine(
                    tenant_id=tenant_pub,
                    journal_entry_id=orphan_je.id,
                    account_id=coa["4103"].id,
                    debit=Decimal("0.00"),
                    credit=Decimal("50000.00"),
                ),
            ]
        )

        # 3. Unjournaled CustomerInvoice (Rp 250.000) -> harus dilengkapi!
        inv2 = CustomerInvoice(
            public_id=str(uuid.uuid4()),
            tenant_id=tenant_pub,
            branch_id=branch_id,
            invoice_no="TAG-20261206-0002",
            customer_id=cust.id,
            invoice_date=tx_day,
            due_date=date(2026, 12, 16),
            billing_mode="one_time",
            total_amount=Decimal("250000.00"),
            paid_amount=Decimal("250000.00"),
            remaining_amount=Decimal("0.00"),
            last_payment_method="cash",
            status="paid",
            created_by=owner_id,
            items=[
                CustomerInvoiceItem(
                    tenant_id=tenant_pub,
                    item_type="service",
                    item_name="Karantina Ikan Koi",
                    qty=Decimal("1.00"),
                    unit="paket",
                    unit_price=Decimal("250000.00"),
                    subtotal=Decimal("250000.00"),
                )
            ],
        )
        db.add(inv2)

        # 4. Unjournaled OperationalIncome (4103, Rp 100.000) -> harus dilengkapi!
        inc = OperationalIncome(
            tenant_id=tenant_pub,
            branch_id=branch_id,
            income_date=tx_day,
            category_account_code="4103",
            title="Jasa Kurasi Kolam 47A",
            amount=Decimal("100000.00"),
            payment_method="cash",
            created_by=owner_id,
        )
        db.add(inc)

        # 5. Legacy POS journal dengan Dr 1104 / Cr 3102 (Rp 300.000) -> harus dibersihkan
        pos_je = JournalEntry(
            tenant_id=tenant_pub,
            branch_id=branch_id,
            entry_number="JRN-20261206-9003",
            entry_date=tx_day,
            reference_type="pos_sale",
            reference_id=str(uuid.uuid4()),
            description="POS Legacy 3102",
            total_debit=Decimal("800000.00"),
            total_credit=Decimal("800000.00"),
            created_by=owner_id,
        )
        db.add(pos_je)
        db.flush()
        db.add_all(
            [
                JournalLine(
                    tenant_id=tenant_pub,
                    journal_entry_id=pos_je.id,
                    account_id=coa["1101"].id,
                    debit=Decimal("500000.00"),
                    credit=Decimal("0.00"),
                ),
                JournalLine(
                    tenant_id=tenant_pub,
                    journal_entry_id=pos_je.id,
                    account_id=coa["4101"].id,
                    debit=Decimal("0.00"),
                    credit=Decimal("500000.00"),
                ),
                JournalLine(
                    tenant_id=tenant_pub,
                    journal_entry_id=pos_je.id,
                    account_id=coa["1104"].id,
                    debit=Decimal("300000.00"),
                    credit=Decimal("0.00"),
                    memo="Pengadaan otomatis Gudang Fallback (POS-47A)",
                ),
                JournalLine(
                    tenant_id=tenant_pub,
                    journal_entry_id=pos_je.id,
                    account_id=acc_3102.id,
                    debit=Decimal("0.00"),
                    credit=Decimal("300000.00"),
                    memo="Penyesuaian persediaan pengadaan langsung (POS-47A)",
                ),
            ]
        )

        # 6. Overlapping TaxRecord di bulan sama (tax_due=0)
        db.add_all(
            [
                TaxRecord(
                    tenant_id=tenant_pub,
                    branch_id=branch_id,
                    period_key="2026-12-01_2026-12-06",
                    tax_type="UMKM",
                    period_start=date(2026, 12, 1),
                    period_end=date(2026, 12, 6),
                    due_date=date(2027, 1, 15),
                    taxable_turnover=Decimal("950000.00"),
                    tax_due_amount=Decimal("0.00"),
                    is_paid=False,
                ),
                TaxRecord(
                    tenant_id=tenant_pub,
                    branch_id=branch_id,
                    period_key="2026-12-01_2026-12-07",
                    tax_type="UMKM",
                    period_start=date(2026, 12, 1),
                    period_end=date(2026, 12, 7),
                    due_date=date(2027, 1, 15),
                    taxable_turnover=Decimal("950000.00"),
                    tax_due_amount=Decimal("0.00"),
                    is_paid=False,
                ),
            ]
        )
        db.commit()


def run_test() -> None:
    print("== TASK_47A VERIFICATION: SAK JOURNAL RECONCILE ENDPOINT & IDEMPOTENCY ==")
    init_db()

    tenant_a_pub = ""
    tenant_b_pub = ""
    try:
        ta = _create_tenant("A")
        tb = _create_tenant("B")
        tenant_a_pub = ta["tenant_id"]
        tenant_b_pub = tb["tenant_id"]

        _seed_anomalies(tenant_a_pub, ta["branch_id"], int(ta["owner_id"]))
        _seed_anomalies(tenant_b_pub, tb["branch_id"], int(tb["owner_id"]))

        anon = TestClient(app)
        client_seller_a = TestClient(app)
        client_a = TestClient(app)

        # 1. Uji auth, CSRF, & RBAC
        assert anon.post("/api/v1/accounting/reconcile", json={"dry_run": True}).status_code == 403  # CSRF first

        r_log_s = client_seller_a.post(
            "/api/auth/login", json={"identifier": ta["seller_ident"], "password": ta["pin"]}
        )
        assert r_log_s.status_code == 200
        assert (
            client_seller_a.post("/api/v1/accounting/reconcile", json={"dry_run": False}).status_code
            == 403
        )
        assert (
            client_seller_a.post(
                "/api/v1/accounting/reconcile",
                json={"dry_run": False},
                headers=_csrf_headers(client_seller_a),
            ).status_code
            == 403
        )

        r_log_a = client_a.post(
            "/api/auth/login", json={"identifier": ta["owner_ident"], "password": ta["pin"]}
        )
        assert r_log_a.status_code == 200
        # Tanpa CSRF -> 403
        assert client_a.post("/api/v1/accounting/reconcile", json={"dry_run": True}).status_code == 403
        print("[PASS] 1. Auth, CSRF, & RBAC (Seller 403) terverifikasi.")

        # 2. Uji dry_run=True (harus lapor temuan tanpa mengubah DB)
        r_dry = client_a.post(
            "/api/v1/accounting/reconcile",
            json={"dry_run": True},
            headers=_csrf_headers(client_a),
        )
        assert r_dry.status_code == 200, r_dry.text
        dry_data = r_dry.json()
        assert dry_data["dry_run"] is True
        assert dry_data["removed_duplicates_count"] == 2, dry_data
        assert dry_data["fixed_or_added_count"] >= 4, dry_data
        assert dry_data["is_balanced"] is True
        assert Decimal(str(dry_data["balanced_debit"])) == Decimal(str(dry_data["balanced_credit"])) == Decimal("950000.00"), dry_data

        # Pastikan DB Tenant A belum tersentuh saat dry_run=True
        with SessionLocal() as db:
            cnt_a_before = int(
                db.execute(
                    select(func.count(JournalEntry.id)).where(JournalEntry.tenant_id == tenant_a_pub)
                ).scalar_one()
            )
            assert cnt_a_before == 4, f"dry_run tidak boleh ubah DB: {cnt_a_before}"
        print("[PASS] 2. Mode Pratinjau (dry_run=True) mendeteksi anomali tanpa mengubah DB.")

        # 3. Uji dry_run=False Run #1 (bersihkan duplikat/orphan/3102, backfill tagihan & pemasukan, rapikan nomor & pajak)
        r_apply_1 = client_a.post(
            "/api/v1/accounting/reconcile",
            json={"dry_run": False},
            headers=_csrf_headers(client_a),
        )
        assert r_apply_1.status_code == 200, r_apply_1.text
        d1 = r_apply_1.json()
        assert d1["dry_run"] is False
        assert d1["removed_duplicates_count"] == 2, d1
        assert d1["fixed_or_added_count"] >= 4, d1
        assert d1["is_balanced"] is True
        assert Decimal(str(d1["balanced_debit"])) == Decimal("950000.00"), d1
        assert Decimal(str(d1["balanced_credit"])) == Decimal("950000.00"), d1

        with SessionLocal() as db:
            entries_a = (
                db.execute(select(JournalEntry).where(JournalEntry.tenant_id == tenant_a_pub))
                .scalars()
                .all()
            )
            # Total 4 jurnal rapi: inv1 (100rb), inv2 (250rb), inc (100rb), pos (500rb) = 950rb!
            assert len(entries_a) == 4, len(entries_a)
            for je in entries_a:
                assert JOURNAL_NUMBER_PATTERN.match(je.entry_number), je.entry_number
                assert je.total_debit == je.total_credit

            cnt_3102_a = int(
                db.execute(
                    select(func.count(JournalLine.id))
                    .join(ChartOfAccount, ChartOfAccount.id == JournalLine.account_id)
                    .where(JournalLine.tenant_id == tenant_a_pub, ChartOfAccount.code == "3102")
                ).scalar_one()
                or 0
            )
            assert cnt_3102_a == 0, cnt_3102_a

            tax_a = (
                db.execute(select(TaxRecord).where(TaxRecord.tenant_id == tenant_a_pub))
                .scalars()
                .all()
            )
            assert len(tax_a) == 1 and Decimal(str(tax_a[0].tax_due_amount)) == Decimal("4750.00"), tax_a

            audit_row = db.execute(
                select(AuditLog).where(
                    AuditLog.tenant_id == tenant_a_pub,
                    AuditLog.action == "SAK_JOURNAL_RECONCILE",
                )
            ).scalar_one_or_none()
            assert audit_row is not None
        print("[PASS] 3. Eksekusi rekonsiliasi merapikan duplikat/orphan/3102, melengkapi jurnal, & mencatat AuditLog.")

        # 4. Uji Idempotency Run #2 (nol perubahan, total identik)
        r_apply_2 = client_a.post(
            "/api/v1/accounting/reconcile",
            json={"dry_run": False},
            headers=_csrf_headers(client_a),
        )
        assert r_apply_2.status_code == 200, r_apply_2.text
        d2 = r_apply_2.json()
        assert d2["removed_duplicates_count"] == 0, d2
        assert d2["fixed_or_added_count"] == 0, d2
        assert d2["is_balanced"] is True
        assert Decimal(str(d2["balanced_debit"])) == Decimal("950000.00") == Decimal(str(d2["balanced_credit"]))
        print("[PASS] 4. Uji idempotency 2x lulus (0 perubahan pada eksekusi ulang).")

        # 5. Isolasi Tenant Mutlak: Tenant B tidak boleh tersentuh sama sekali oleh aksi Tenant A
        with SessionLocal() as db:
            bad_no_b = db.execute(
                select(JournalEntry).where(
                    JournalEntry.tenant_id == tenant_b_pub,
                    JournalEntry.entry_number == "IRN.20261206.00",
                )
            ).scalar_one_or_none()
            assert bad_no_b is not None, "Jurnal Tenant B ikut berubah!"
            cnt_3102_b = int(
                db.execute(
                    select(func.count(JournalLine.id))
                    .join(ChartOfAccount, ChartOfAccount.id == JournalLine.account_id)
                    .where(JournalLine.tenant_id == tenant_b_pub, ChartOfAccount.code == "3102")
                ).scalar_one()
                or 0
            )
            assert cnt_3102_b == 1, "Akun 3102 Tenant B tidak boleh diubah oleh Tenant A!"
            tax_b_cnt = int(
                db.execute(
                    select(func.count(TaxRecord.id)).where(TaxRecord.tenant_id == tenant_b_pub)
                ).scalar_one()
                or 0
            )
            assert tax_b_cnt == 2, "TaxRecord Tenant B tidak boleh diubah oleh Tenant A!"
        print("[PASS] 5. Isolasi tenant_id mutlak (Tenant B 100% utuh).")
        print("SEMUA PENGUJIAN TASK_47A LULUS 100%.")
    finally:
        _cleanup_tenant(tenant_a_pub)
        _cleanup_tenant(tenant_b_pub)


if __name__ == "__main__":
    run_test()
