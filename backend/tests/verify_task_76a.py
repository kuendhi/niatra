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
from app.models.pond_warehouse import PondWarehouse  # noqa: E402
from app.models.refresh_token import RefreshToken  # noqa: E402
from app.models.tenant import Tenant  # noqa: E402
from app.models.tenant_entitlement import (  # noqa: E402
    RentalPricingRule,
    TenantAddon,
    TenantBillingPayment,
    TenantRole,
    TenantRolePermission,
    VendorRentalContract,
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
    db.execute(delete(TenantBillingPayment).where(TenantBillingPayment.tenant_id == tid))
    db.execute(delete(VendorRentalContract).where(VendorRentalContract.tenant_id == tid))
    db.execute(delete(RentalPricingRule).where(RentalPricingRule.tenant_id == tid))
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
    owner_a_id = f"own76a-a-{tag}@test.local"
    owner_b_id = f"own76a-b-{tag}@test.local"
    t_a_pub = f"t76aa-{tag}"
    t_b_pub = f"t76ab-{tag}"
    pin_code = "767699"

    with SessionLocal() as db:
        now = utcnow()
        today = now.date()
        t_a = Tenant(
            public_id=t_a_pub,
            name=f"Vendor 76A A {tag}",
            slug=f"vendor-76a-a-{tag}",
            subscription_plan="PRO",
            subscription_status="AKTIF",
            subscription_start_at=now - timedelta(days=5),
            subscription_expires_at=now + timedelta(days=60),
            max_branches=2,
            business_mode="koi_farm",
            is_active=True,
        )
        t_b = Tenant(
            public_id=t_b_pub,
            name=f"Vendor 76A B {tag}",
            slug=f"vendor-76a-b-{tag}",
            subscription_plan="BASIC",
            subscription_status="AKTIF",
            subscription_start_at=now - timedelta(days=5),
            subscription_expires_at=now + timedelta(days=60),
            max_branches=1,
            business_mode="toko_kelontong",
            is_active=True,
        )
        db.add_all([t_a, t_b])
        db.flush()

        coa_by_tenant: Dict[str, Dict[str, ChartOfAccount]] = {}
        for t_obj in (t_a, t_b):
            ensure_tenant_addons(db, t_obj)
            ensure_default_roles(db, t_obj.public_id)
            coa_by_tenant[t_obj.public_id] = ensure_tenant_coa(db, t_obj.public_id)

        br_a = Branch(tenant_id=t_a_pub, name="Pusat A 76A", is_main=True, is_active=True)
        br_b = Branch(tenant_id=t_b_pub, name="Pusat B 76A", is_main=True, is_active=True)
        db.add_all([br_a, br_b])
        db.flush()
        get_or_create_default_warehouse(db, t_a_pub, br_a.public_id)
        get_or_create_default_warehouse(db, t_b_pub, br_b.public_id)
        br_a_pub = br_a.public_id

        pin_hash = hash_password(pin_code)
        u_a = User(
            tenant_id=t_a_pub,
            branch_id=br_a.public_id,
            identifier=owner_a_id,
            email=owner_a_id,
            full_name=f"Owner 76A A {tag}",
            role="owner",
            password_hash=pin_hash,
            pin_hash=pin_hash,
            is_active=True,
        )
        u_b = User(
            tenant_id=t_b_pub,
            branch_id=br_b.public_id,
            identifier=owner_b_id,
            email=owner_b_id,
            full_name=f"Owner 76A B {tag}",
            role="owner",
            password_hash=pin_hash,
            pin_hash=pin_hash,
            is_active=True,
        )
        db.add_all([u_a, u_b])
        db.flush()

        # Seed 65 mutasi kas seimbang untuk Tenant A (40 Kas Masuk @ Rp 10.000, 25 Kas Keluar @ Rp 4.000)
        coa_a = coa_by_tenant[t_a_pub]
        acc_1101_a = coa_a["1101"]
        acc_1102_a = coa_a["1102"]
        rev_acc_a = next(c for c in coa_a.values() if c.account_type == "revenue")
        exp_acc_a = next(c for c in coa_a.values() if c.account_type == "expense")

        for idx in range(1, 66):
            is_in = idx <= 40
            cash_acc = acc_1102_a if idx % 3 == 0 else acc_1101_a
            amt = Decimal("10000.00") if is_in else Decimal("4000.00")
            entry = JournalEntry(
                tenant_id=t_a_pub,
                branch_id=br_a.public_id,
                entry_number=f"JRN76A-{idx:03d}",
                entry_date=today - timedelta(days=(65 - idx) % 15),
                reference_type="operational_income" if is_in else "operational_expense",
                description=f"Mutasi76A-{idx:03d} Uji Arus Kas",
                total_debit=amt,
                total_credit=amt,
                created_by=u_a.id,
            )
            db.add(entry)
            db.flush()
            if is_in:
                db.add_all(
                    [
                        JournalLine(
                            tenant_id=t_a_pub,
                            journal_entry_id=entry.id,
                            account_id=cash_acc.id,
                            debit=amt,
                            credit=Decimal("0.00"),
                            memo=f"Masuk #{idx:03d}",
                        ),
                        JournalLine(
                            tenant_id=t_a_pub,
                            journal_entry_id=entry.id,
                            account_id=rev_acc_a.id,
                            debit=Decimal("0.00"),
                            credit=amt,
                            memo=f"Pendapatan #{idx:03d}",
                        ),
                    ]
                )
            else:
                db.add_all(
                    [
                        JournalLine(
                            tenant_id=t_a_pub,
                            journal_entry_id=entry.id,
                            account_id=exp_acc_a.id,
                            debit=amt,
                            credit=Decimal("0.00"),
                            memo=f"Biaya #{idx:03d}",
                        ),
                        JournalLine(
                            tenant_id=t_a_pub,
                            journal_entry_id=entry.id,
                            account_id=cash_acc.id,
                            debit=Decimal("0.00"),
                            credit=amt,
                            memo=f"Keluar #{idx:03d}",
                        ),
                    ]
                )

        # Seed 3 mutasi kas untuk Tenant B (@ Rp 50.000 masuk) untuk uji isolasi tenant_id
        coa_b = coa_by_tenant[t_b_pub]
        acc_1101_b = coa_b["1101"]
        rev_acc_b = next(c for c in coa_b.values() if c.account_type == "revenue")
        for idx in range(1, 4):
            amt_b = Decimal("50000.00")
            entry_b = JournalEntry(
                tenant_id=t_b_pub,
                branch_id=br_b.public_id,
                entry_number=f"JRN76B-{idx:03d}",
                entry_date=today,
                reference_type="operational_income",
                description=f"Transaksi Rahasia Tenant B #{idx:03d}",
                total_debit=amt_b,
                total_credit=amt_b,
                created_by=u_b.id,
            )
            db.add(entry_b)
            db.flush()
            db.add_all(
                [
                    JournalLine(
                        tenant_id=t_b_pub,
                        journal_entry_id=entry_b.id,
                        account_id=acc_1101_b.id,
                        debit=amt_b,
                        credit=Decimal("0.00"),
                        memo=f"Kas B #{idx:03d}",
                    ),
                    JournalLine(
                        tenant_id=t_b_pub,
                        journal_entry_id=entry_b.id,
                        account_id=rev_acc_b.id,
                        debit=Decimal("0.00"),
                        credit=amt_b,
                        memo=f"Rev B #{idx:03d}",
                    ),
                ]
            )

        db.commit()

    try:
        with TestClient(app) as anon_client, TestClient(app) as client_a, TestClient(app) as client_b:
            # 1. Auth guard wajib menolak 401 tanpa sesi
            unauth = anon_client.get("/api/v1/reports/cash-flow?all_time=true")
            assert unauth.status_code == 401, f"Harusnya 401 tanpa login, dapat {unauth.status_code}"

            _login_and_csrf(client_a, owner_a_id, pin_code)
            _login_and_csrf(client_b, owner_b_id, pin_code)

            # 2. Default pagination page=1, page_size=30 untuk 65 mutasi -> 3 halaman
            p1_res = client_a.get("/api/v1/reports/cash-flow?all_time=true")
            assert p1_res.status_code == 200, p1_res.text
            p1 = p1_res.json()
            assert p1["movements_total"] == 65, p1["movements_total"]
            assert p1["movements_page"] == 1, p1["movements_page"]
            assert p1["movements_page_size"] == 30, p1["movements_page_size"]
            assert p1["movements_total_pages"] == 3, p1["movements_total_pages"]
            assert len(p1["movements"]) == 30, f"Halaman 1 wajib 30 baris, dapat {len(p1['movements'])}"
            assert Decimal(str(p1["total_cash_in"])) == Decimal("400000.00"), p1["total_cash_in"]
            assert Decimal(str(p1["total_cash_out"])) == Decimal("100000.00"), p1["total_cash_out"]
            assert Decimal(str(p1["net_cash_flow"])) == Decimal("300000.00"), p1["net_cash_flow"]
            assert Decimal(str(p1["closing_balance"])) == Decimal("300000.00"), p1["closing_balance"]

            # 3. Halaman 2 & 3 lengkap tanpa duplikasi & total tetap akurat
            p2 = client_a.get("/api/v1/reports/cash-flow?all_time=true&page=2&page_size=30").json()
            assert p2["movements_page"] == 2
            assert len(p2["movements"]) == 30
            assert Decimal(str(p2["closing_balance"])) == Decimal("300000.00")

            p3 = client_a.get("/api/v1/reports/cash-flow?all_time=true&page=3&page_size=30").json()
            assert p3["movements_page"] == 3
            assert len(p3["movements"]) == 5
            assert Decimal(str(p3["closing_balance"])) == Decimal("300000.00")

            all_nums: List[str] = (
                [m["entry_number"] for m in p1["movements"]]
                + [m["entry_number"] for m in p2["movements"]]
                + [m["entry_number"] for m in p3["movements"]]
            )
            assert len(all_nums) == 65 and len(set(all_nums)) == 65, (
                f"Gabungan halaman 1..3 harus tepat 65 unik, dapat {len(all_nums)} ({len(set(all_nums))} unik)"
            )

            # 4. Halaman di luar batas (page=99) ter-clamp rapi ke halaman terakhir (3)
            p_clamped = client_a.get("/api/v1/reports/cash-flow?all_time=true&page=99&page_size=30").json()
            assert p_clamped["movements_page"] == 3
            assert len(p_clamped["movements"]) == 5

            # 5. Filter flow_type=in (40 item -> hal 1=30, hal 2=10) & pencarian q
            in_p1 = client_a.get("/api/v1/reports/cash-flow?all_time=true&flow_type=in&page=1&page_size=30").json()
            assert in_p1["movements_total"] == 40
            assert in_p1["movements_total_pages"] == 2
            assert len(in_p1["movements"]) == 30
            in_p2 = client_a.get("/api/v1/reports/cash-flow?all_time=true&flow_type=in&page=2&page_size=30").json()
            assert len(in_p2["movements"]) == 10

            # 5b. Pencarian q mencocokkan deskripsi item tertentu secara presisi
            q_resp = client_a.get("/api/v1/reports/cash-flow", params={"all_time": "true", "q": "Mutasi76A-045"})
            assert q_resp.status_code == 200, f"Status q_resp={q_resp.status_code}: {q_resp.text}"
            q_res = q_resp.json()
            assert q_res["movements_total"] == 1, f"q_res={q_res}"
            assert q_res["movements_total_pages"] == 1
            assert len(q_res["movements"]) == 1
            assert "Mutasi76A-045" in q_res["movements"][0]["description"]

            # 6. Zero-regression PDF ekspor Arus Kas tetap full PDF tanpa rusak
            pdf_res = client_a.get("/api/v1/finance/cashflow/export-pdf?all_time=true")
            assert pdf_res.status_code == 200, pdf_res.text
            assert pdf_res.content[:4] == b"%PDF", "Export PDF Arus Kas wajib menghasilkan %PDF"

            # 7. Isolasi tenant_id mutlak
            b_cf = client_b.get("/api/v1/reports/cash-flow?all_time=true").json()
            assert b_cf["movements_total"] == 3, b_cf
            assert Decimal(str(b_cf["closing_balance"])) == Decimal("150000.00"), b_cf
            assert all("Mutasi76A-" not in m["description"] for m in b_cf["movements"])

            idor_res = client_b.get(f"/api/v1/reports/cash-flow?all_time=true&branch_public_id={br_a_pub}")
            assert idor_res.status_code in (403, 404), (
                f"Akses branch lintas tenant wajib ditolak 403/404, dapat {idor_res.status_code}"
            )

        print("VERIFY_TASK_76A_OK")
        return 0
    finally:
        with SessionLocal() as db:
            _cleanup_tenant(db, t_a_pub)
            _cleanup_tenant(db, t_b_pub)
            db.commit()


if __name__ == "__main__":
    raise SystemExit(main())
