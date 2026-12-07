import sys
import uuid
from datetime import timedelta
from decimal import Decimal
from pathlib import Path
from typing import Dict, List

from dotenv import load_dotenv
from fastapi.testclient import TestClient
from sqlalchemy import delete, select, text

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))
load_dotenv(BACKEND_DIR / ".env")

from app.core.database import SessionLocal  # noqa: E402
from app.core.init_db import init_db  # noqa: E402
from app.main import app  # noqa: E402
from app.models.accounting import ChartOfAccount, JournalEntry, JournalLine  # noqa: E402
from app.models.audit_log import AuditLog  # noqa: E402
from app.models.branch import Branch  # noqa: E402
from app.models.core_operations import OperationalExpense  # noqa: E402
from app.models.payment_account import PaymentAccount  # noqa: E402
from app.models.pond_warehouse import PondWarehouse  # noqa: E402
from app.models.refresh_token import RefreshToken  # noqa: E402
from app.models.tenant import Tenant  # noqa: E402
from app.models.tenant_entitlement import (  # noqa: E402
    AddonPurchaseOrder,
    TenantAddon,
    TenantRole,
    TenantRolePermission,
)
from app.models.tenant_setting import TenantSetting  # noqa: E402
from app.models.user import User  # noqa: E402
from app.services.accounting_service import ensure_tenant_coa  # noqa: E402
from app.services.entitlement_service import ensure_default_roles, ensure_tenant_addons  # noqa: E402
from app.services.inventory_service import get_or_create_default_warehouse  # noqa: E402
from app.services.security_utils import hash_password, utcnow  # noqa: E402


def _login_and_csrf(client: TestClient, identifier: str, pin: str) -> Dict[str, str]:
    res = client.post("/api/v1/auth/login", json={"identifier": identifier, "pin": pin})
    assert res.status_code == 200, f"Login gagal ({identifier}): {res.status_code} {res.text}"
    csrf = client.cookies.get("XSRF-TOKEN") or ""
    assert csrf, "Cookie XSRF-TOKEN tidak ditemukan."
    return {"X-CSRF-Token": csrf}


def _cleanup_tenant(db, tid: str) -> None:
    db.execute(delete(JournalLine).where(JournalLine.tenant_id == tid))
    db.execute(delete(JournalEntry).where(JournalEntry.tenant_id == tid))
    db.execute(delete(OperationalExpense).where(OperationalExpense.tenant_id == tid))
    db.execute(delete(PaymentAccount).where(PaymentAccount.tenant_id == tid))
    db.execute(delete(AddonPurchaseOrder).where(AddonPurchaseOrder.tenant_id == tid))
    db.execute(delete(ChartOfAccount).where(ChartOfAccount.tenant_id == tid))
    db.execute(delete(AuditLog).where(AuditLog.tenant_id == tid))
    uids = db.execute(select(User.id).where(User.tenant_id == tid)).scalars().all()
    if uids:
        db.execute(delete(RefreshToken).where(RefreshToken.user_id.in_(uids)))
    db.execute(delete(TenantSetting).where(TenantSetting.tenant_id == tid))
    db.execute(delete(TenantRolePermission).where(TenantRolePermission.tenant_id == tid))
    db.execute(delete(TenantRole).where(TenantRole.tenant_id == tid))
    db.execute(delete(TenantAddon).where(TenantAddon.tenant_id == tid))
    db.execute(text("DELETE FROM inventory_movements WHERE tenant_id = :tid"), {"tid": tid})
    db.execute(delete(PondWarehouse).where(PondWarehouse.tenant_id == tid))
    db.execute(delete(User).where(User.tenant_id == tid))
    db.execute(delete(Branch).where(Branch.tenant_id == tid))
    db.execute(delete(Tenant).where(Tenant.public_id == tid))


def main() -> int:
    init_db()
    tag = uuid.uuid4().hex[:8]
    owner_a_id = f"own83a-a-{tag}@test.local"
    owner_b_id = f"own83a-b-{tag}@test.local"
    t_a_pub = f"t83aa-{tag}"
    t_b_pub = f"t83ab-{tag}"
    pin_code = "838399"

    with SessionLocal() as db:
        now = utcnow()
        t_a = Tenant(
            public_id=t_a_pub,
            name=f"Farm 83A {tag}",
            slug=f"farm-83a-a-{tag}",
            subscription_plan="BASIC",
            subscription_status="AKTIF",
            subscription_start_at=now,
            subscription_expires_at=now + timedelta(days=30),
            grace_period_days=3,
            billing_amount=Decimal("50000.00"),
            max_branches=1,
            business_mode="koi_farm",
            is_active=True,
        )
        t_b = Tenant(
            public_id=t_b_pub,
            name=f"Toko 83A {tag}",
            slug=f"toko-83a-b-{tag}",
            subscription_plan="BASIC",
            subscription_status="AKTIF",
            subscription_start_at=now,
            subscription_expires_at=now + timedelta(days=30),
            grace_period_days=3,
            billing_amount=Decimal("50000.00"),
            max_branches=1,
            business_mode="grocery_store",
            is_active=True,
        )
        db.add_all([t_a, t_b])
        db.flush()

        b_a = Branch(tenant_id=t_a_pub, name="Kolam A", is_main=True, is_active=True)
        b_b = Branch(tenant_id=t_b_pub, name="Toko B", is_main=True, is_active=True)
        db.add_all([b_a, b_b])
        db.flush()

        pin_hash = hash_password(pin_code)
        db.add_all(
            [
                User(
                    tenant_id=t_a_pub,
                    branch_id=b_a.public_id,
                    full_name="Owner A 83A",
                    identifier=owner_a_id,
                    password_hash=pin_hash,
                    pin_hash=pin_hash,
                    role="owner",
                    is_active=True,
                ),
                User(
                    tenant_id=t_b_pub,
                    branch_id=b_b.public_id,
                    full_name="Owner B 83A",
                    identifier=owner_b_id,
                    password_hash=pin_hash,
                    pin_hash=pin_hash,
                    role="owner",
                    is_active=True,
                ),
                # Outlet punya rekening sendiri, tetapi Catat Pengeluaran tidak boleh memaksa / menempelkan rekening outlet
                PaymentAccount(
                    tenant_id=t_a_pub,
                    bank_name="BCA Outlet",
                    account_number="1234567890",
                    account_holder="Farm Outlet A",
                    is_active=True,
                    sort_order=1,
                ),
            ]
        )
        db.flush()

        for tobj, bobj in ((t_a, b_a), (t_b, b_b)):
            ensure_tenant_addons(db, tobj)
            ensure_default_roles(db, tobj.public_id)
            ensure_tenant_coa(db, tobj.public_id)
            get_or_create_default_warehouse(db, tobj.public_id, bobj.public_id)
        db.commit()

    try:
        client_a = TestClient(app)
        hdr_a = _login_and_csrf(client_a, owner_a_id, pin_code)

        # 1. Tolak float nominal pengeluaran (wajib Decimal string/int valid -> HTTP 422)
        bad_float = client_a.post(
            "/api/v1/finance/expenses",
            headers=hdr_a,
            json={
                "client_request_id": str(uuid.uuid4()),
                "category_account_code": "6101",
                "title": "Tes Float Pengeluaran",
                "amount": 50000.25,
                "payment_method": "transfer",
                "payment_account_public_id": None,
            },
        )
        assert bad_float.status_code == 422, f"Float harus ditolak 422: {bad_float.text}"

        # 2. Catat pengeluaran untuk Setor Titip Ongkir (2103), Pengeluaran Umum Lainnya (6101),
        #    & Semua Pengeluaran Lain (6102, 6104) dengan 4 mode Bayar Pakai tanpa rekening/QRIS outlet
        cases = [
            {
                "category_account_code": "2103",
                "title": "Setor Titipan Ongkir Bus Herona",
                "amount": "125000.50",
                "payment_method": "transfer",
                "expected_credit_coa": "1102",
                "notes": "Resi Herona #HR-83A",
            },
            {
                "category_account_code": "6101",
                "title": "Beli Selang & Peralatan Umum",
                "amount": "45000.25",
                "payment_method": "qris",
                "expected_credit_coa": "1102",
                "notes": "Bayar QRIS toko teknik",
            },
            {
                "category_account_code": "6102",
                "title": "Pembelian Pakan Online",
                "amount": "89500.00",
                "payment_method": "payment_gateway",
                "expected_credit_coa": "1102",
                "notes": "Gateway VA marketplace",
            },
            {
                "category_account_code": "6104",
                "title": "Isi Ulang Oksigen Packing",
                "amount": "30000.00",
                "payment_method": "cash",
                "expected_credit_coa": "1101",
                "notes": None,
            },
        ]

        created_ids: List[str] = []
        for idx, case in enumerate(cases):
            res = client_a.post(
                "/api/v1/finance/expenses",
                headers=hdr_a,
                json={
                    "client_request_id": str(uuid.uuid4()),
                    "category_account_code": case["category_account_code"],
                    "title": case["title"],
                    "amount": case["amount"],
                    "payment_method": case["payment_method"],
                    "payment_account_public_id": None,
                    "notes": case["notes"],
                    "tenant_id": t_b_pub,  # coba injeksi tenant lain -> harus diabaikan & tetap ke t_a_pub
                },
            )
            assert res.status_code == 201, f"Case {idx} gagal: {res.status_code} {res.text}"
            body = res.json()
            assert body["payment_method"] == case["payment_method"]
            assert body["payment_account_id"] is None, "Pengeluaran tidak boleh mengikat rekening outlet"
            assert Decimal(str(body["amount"])) == Decimal(str(case["amount"]))
            assert body["notes"] == case["notes"]
            created_ids.append(body["public_id"])

        print("[PASS] Catat pengeluaran Setor Ongkir, Umum, & lainnya sukses untuk 4 mode tanpa rekening/QRIS outlet")

        # 3. Verifikasi DB Jurnal SAK seimbang (1101/1102 vs kategori) & AuditLog + total list
        list_res = client_a.get("/api/v1/finance/expenses", headers=hdr_a)
        assert list_res.status_code == 200, list_res.text
        list_data = list_res.json()
        assert list_data["total_count"] == 4
        assert Decimal(str(list_data["total_amount"])) == Decimal("289500.75")
        assert Decimal(str(list_data["total_shipping_settlement"])) == Decimal("125000.50")

        with SessionLocal() as db:
            for exp_pub, case in zip(created_ids, cases):
                exp_row = db.execute(
                    select(OperationalExpense).where(OperationalExpense.public_id == exp_pub)
                ).scalar_one()
                assert exp_row.tenant_id == t_a_pub
                assert exp_row.payment_account_id is None
                assert exp_row.payment_method == case["payment_method"]

                je = db.execute(
                    select(JournalEntry).where(
                        JournalEntry.tenant_id == t_a_pub,
                        JournalEntry.reference_id == exp_pub,
                    )
                ).scalar_one()
                lines = db.execute(
                    select(JournalLine).where(JournalLine.journal_entry_id == je.id)
                ).scalars().all()
                assert len(lines) == 2
                total_debit = sum(line.debit for line in lines)
                total_credit = sum(line.credit for line in lines)
                expected_amt = Decimal(str(case["amount"]))
                assert total_debit == expected_amt and total_credit == expected_amt
                credit_line = next(line for line in lines if line.credit > Decimal("0.00"))
                credit_coa = db.execute(
                    select(ChartOfAccount).where(ChartOfAccount.id == credit_line.account_id)
                ).scalar_one()
                assert credit_coa.code == case["expected_credit_coa"]

            audit_count = len(
                db.execute(
                    select(AuditLog).where(
                        AuditLog.tenant_id == t_a_pub,
                        AuditLog.action == "OPERATIONAL_EXPENSE_CREATE",
                    )
                )
                .scalars()
                .all()
            )
            assert audit_count == 4

        print("[PASS] Jurnal SAK (1101/1102), presisi Decimal(18,2), & AuditLog seimbang 100%")

        # 4. Verifikasi isolasi tenant_id mutlak
        client_b = TestClient(app)
        hdr_b = _login_and_csrf(client_b, owner_b_id, pin_code)
        b_list = client_b.get(f"/api/v1/finance/expenses?tenant_id={t_a_pub}", headers=hdr_b)
        assert b_list.status_code == 200
        assert b_list.json()["total_count"] == 0, "Tenant B tidak boleh melihat pengeluaran Tenant A!"
        print("[PASS] Isolasi tenant_id mutlak terjaga 100%")
        print("VERIFY_TASK_83A_OK")
        return 0
    finally:
        with SessionLocal() as db:
            _cleanup_tenant(db, t_a_pub)
            _cleanup_tenant(db, t_b_pub)
            db.commit()


if __name__ == "__main__":
    raise SystemExit(main())
