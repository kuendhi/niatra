import json
import os
import sys
import uuid
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path
from unittest.mock import patch

from dotenv import load_dotenv
from fastapi.testclient import TestClient
from sqlalchemy import delete, inspect, select

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))
load_dotenv(BACKEND_DIR / ".env")

from app.core.database import SessionLocal, engine  # noqa: E402
from app.main import app  # noqa: E402
from app.models.accounting import ChartOfAccount, JournalEntry, JournalLine  # noqa: E402
from app.models.ai_recap import AiDailyRecap  # noqa: E402
from app.models.audit_log import AuditLog  # noqa: E402
from app.models.branch import Branch  # noqa: E402
from app.models.core_operations import (  # noqa: E402
    InventoryMovement,
    OperationalExpense,
    OperationalIncome,
    ReceivablePayment,
    SalesItem,
    SalesTransaction,
    TaxRecord,
)
from app.models.customer_recurring import (  # noqa: E402
    Customer,
    RecurringInvoice,
    RecurringSchedule,
)
from app.models.payment_account import PaymentAccount  # noqa: E402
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


def _csrf_headers(client: TestClient) -> dict:
    csrf = client.cookies.get("XSRF-TOKEN")
    return {"X-CSRF-Token": csrf} if csrf else {}


def _cleanup_tenant(tenant_public_id: str) -> None:
    if not tenant_public_id:
        return
    with SessionLocal() as db:
        uids = (
            db.execute(select(User.id).where(User.tenant_id == tenant_public_id))
            .scalars()
            .all()
        )
        if uids:
            db.execute(delete(RefreshToken).where(RefreshToken.user_id.in_(uids)))
        db.execute(delete(AuditLog).where(AuditLog.tenant_id == tenant_public_id))
        db.execute(delete(AiDailyRecap).where(AiDailyRecap.tenant_id == tenant_public_id))
        db.execute(delete(TaxRecord).where(TaxRecord.tenant_id == tenant_public_id))
        db.execute(
            delete(InventoryMovement).where(InventoryMovement.tenant_id == tenant_public_id)
        )
        db.execute(
            delete(ReceivablePayment).where(ReceivablePayment.tenant_id == tenant_public_id)
        )
        db.execute(
            delete(RecurringInvoice).where(RecurringInvoice.tenant_id == tenant_public_id)
        )
        db.execute(
            delete(RecurringSchedule).where(RecurringSchedule.tenant_id == tenant_public_id)
        )
        db.execute(
            delete(OperationalExpense).where(OperationalExpense.tenant_id == tenant_public_id)
        )
        db.execute(
            delete(OperationalIncome).where(OperationalIncome.tenant_id == tenant_public_id)
        )
        db.execute(delete(SalesItem).where(SalesItem.tenant_id == tenant_public_id))
        db.execute(
            delete(SalesTransaction).where(SalesTransaction.tenant_id == tenant_public_id)
        )
        db.execute(delete(Customer).where(Customer.tenant_id == tenant_public_id))
        db.execute(delete(JournalLine).where(JournalLine.tenant_id == tenant_public_id))
        db.execute(delete(JournalEntry).where(JournalEntry.tenant_id == tenant_public_id))
        db.execute(delete(PaymentAccount).where(PaymentAccount.tenant_id == tenant_public_id))
        db.execute(delete(ChartOfAccount).where(ChartOfAccount.tenant_id == tenant_public_id))
        db.execute(delete(TenantSetting).where(TenantSetting.tenant_id == tenant_public_id))
        db.execute(delete(PondWarehouse).where(PondWarehouse.tenant_id == tenant_public_id))
        db.execute(
            delete(TenantRolePermission).where(
                TenantRolePermission.tenant_id == tenant_public_id
            )
        )
        db.execute(delete(TenantRole).where(TenantRole.tenant_id == tenant_public_id))
        db.execute(delete(TenantAddon).where(TenantAddon.tenant_id == tenant_public_id))
        db.execute(delete(User).where(User.tenant_id == tenant_public_id))
        db.execute(delete(Branch).where(Branch.tenant_id == tenant_public_id))
        db.execute(delete(Tenant).where(Tenant.public_id == tenant_public_id))
        db.commit()


def main() -> None:
    sa_identifier = os.environ["SUPERADMIN_IDENTIFIER"]
    sa_password = os.environ["SUPERADMIN_PASSWORD"]
    tag = uuid.uuid4().hex[:8]
    owner_a_email = f"owner-12d-a-{tag}@niatra.local"
    owner_b_email = f"owner-12d-b-{tag}@niatra.local"
    password = "KoiNiatra#2026"
    tenant_a_id = ""
    tenant_b_id = ""
    wib_today = datetime.now(timezone(timedelta(hours=7))).date()

    # 1. Verifikasi kolom recap_type & spending_meta_json
    inspector = inspect(engine)
    cols = {c["name"] for c in inspector.get_columns("ai_daily_recaps")}
    assert "recap_type" in cols and "spending_meta_json" in cols
    print("[PASS] 1. Kolom recap_type & spending_meta_json pada ai_daily_recaps terverifikasi")

    try:
        sa = TestClient(app)
        assert (
            sa.post(
                "/api/auth/login",
                json={"identifier": sa_identifier, "password": sa_password},
            ).status_code
            == 200
        )

        res_a = sa.post(
            "/api/superadmin/tenants",
            headers=_csrf_headers(sa),
            json={
                "farm_name": f"Niatra Farm 12D {tag}",
                "phone_wa": "081234593111",
                "city": "Blitar",
                "owner_name": "Owner Alpha 12D",
                "owner_identifier": owner_a_email,
                "owner_password": password,
                "duration_days": 30,
                "max_branches": 1,
            },
        )
        assert res_a.status_code == 201
        tenant_a_id = res_a.json()["public_id"]

        res_b = sa.post(
            "/api/superadmin/tenants",
            headers=_csrf_headers(sa),
            json={
                "farm_name": f"Niatra Farm 12D Beta {tag}",
                "phone_wa": "081234593222",
                "city": "Kediri",
                "owner_name": "Owner Beta 12D",
                "owner_identifier": owner_b_email,
                "owner_password": password,
                "duration_days": 30,
                "max_branches": 1,
            },
        )
        assert res_b.status_code == 201
        tenant_b_id = res_b.json()["public_id"]

        client_a = TestClient(app)
        assert (
            client_a.post(
                "/api/auth/login",
                json={"identifier": owner_a_email, "password": password},
            ).status_code
            == 200
        )
        client_b = TestClient(app)
        assert (
            client_b.post(
                "/api/auth/login",
                json={"identifier": owner_b_email, "password": password},
            ).status_code
            == 200
        )

        # Aktifkan API AI Vendor A
        assert (
            client_a.put(
                "/api/v1/settings/ai-config",
                headers=_csrf_headers(client_a),
                json={
                    "ai_api_enabled": True,
                    "ai_provider": "gemini",
                    "ai_model": "gemini-2.5-flash",
                    "ai_api_key": f"AIza12DKey_{tag}",
                },
            ).status_code
            == 200
        )

        # Catat penjualan cash Rp 10.000.000 (HPP 5jt -> kas +10jt) & pengeluaran tetap Rp 2.000.000/bln
        assert (
            client_a.post(
                "/api/v1/pos/sales",
                headers=_csrf_headers(client_a),
                json={
                    "client_request_id": str(uuid.uuid4()),
                    "customer_name": "Pembeli Cash 12D",
                    "has_shipping": False,
                    "discount_amount": "0.00",
                    "payment_method": "cash",
                    "paid_amount": "10000000.00",
                    "items": [
                        {
                            "source_mode": "direct",
                            "item_name": "Kohaku Kontes 12D",
                            "qty": 2,
                            "unit_hpp": "2500000.00",
                            "unit_price": "5000000.00",
                        }
                    ],
                },
            ).status_code
            in (200, 201)
        )

        assert (
            client_a.post(
                "/api/v1/finance/recurring",
                headers=_csrf_headers(client_a),
                json={
                    "schedule_type": "expense",
                    "counterparty_name": "Tim Kolam 12D",
                    "title": "Biaya Tetap Kolam",
                    "category_account_code": "6103",
                    "amount": "2000000.00",
                    "billing_cycle": "monthly",
                    "billing_day": 5,
                    "due_days": 5,
                    "start_date": wib_today.isoformat(),
                },
            ).status_code
            == 201
        )

        # 2. Generate terpisah: #1 daily_summary, #2 spending_expansion, #3 spending_expansion, tolak #4
        daily_mock_json = json.dumps(
            {
                "sales_insight": "Terjual 2 unit Kohaku Kontes 12D senilai Rp 10.000.000.",
                "cashflow_insight": "Cash masuk Rp 10.000.000 vs tanggungan tetap Rp 2.000.000/bulan.",
                "receivables_insight": "Tidak ada piutang menunggak saat ini.",
                "farmer_advice": "Sisihkan Rp 2.000.000 untuk tagihan bulanan sebelum belanja stok baru.",
                "summary_text": "Rekap harian: omzet tunai Rp 10.000.000 dalam kondisi sehat.",
            }
        )
        spending_mock_json = json.dumps(
            {
                "max_safe_spend_reason": "Kas Rp 10.000.000 dikurangi cadangan tanggungan + buffer 20% = batas aman Rp 6.000.000.",
                "spend_decision_stance": "Bisa belanja stok cepat laku karena kas surplus dan bebas tunggakan.",
                "safe_shopping_strategy": "Belanja bertahap maksimal Rp 6.000.000 pada varietas cepat laku dengan margin sehat.",
                "expansion_analysis": "Likuiditas mendukung restok bertahap; kumpulkan konsistensi omzet sebelum ekspansi kolam baru.",
                "sales_insight": "Omzet 30 hari Rp 10.000.000 dari item unggulan.",
                "cashflow_insight": "Kas likuid Rp 10.000.000, tanggungan tetap Rp 2.000.000.",
                "receivables_insight": "Piutang aktif Rp 0.",
                "farmer_advice": "Pertahankan porsi kas cadangan Rp 4.000.000 agar laporan keuangan tetap kuat.",
                "summary_text": "Batas belanja aman Rp 6.000.000 dengan strategi belanja bertahap.",
            }
        )

        with patch("app.services.ai_recap_service._call_external_llm", return_value=daily_mock_json):
            r1 = client_a.post(
                "/api/v1/ai-recaps/generate",
                headers=_csrf_headers(client_a),
                json={"recap_date": wib_today.isoformat(), "recap_type": "daily_summary"},
            )
            assert r1.status_code == 200, r1.text
            d1 = r1.json()
            assert d1["recap_type"] == "daily_summary"
            assert d1["run_sequence"] == 1
            assert d1["spending_meta"] is None
            assert d1["vendor_info"]["name"] == f"Niatra Farm 12D {tag}"

        with patch("app.services.ai_recap_service._call_external_llm", return_value=spending_mock_json):
            r2 = client_a.post(
                "/api/v1/ai-recaps/generate",
                headers=_csrf_headers(client_a),
                json={"recap_date": wib_today.isoformat(), "recap_type": "spending_expansion"},
            )
            assert r2.status_code == 200, r2.text
            d2 = r2.json()
            assert d2["recap_type"] == "spending_expansion"
            assert d2["run_sequence"] == 2
            meta2 = d2["spending_meta"]
            assert meta2 is not None
            assert Decimal(meta2["cash_bank_balance"]) == Decimal("10000000.00")
            assert Decimal(meta2["monthly_fixed_obligations"]) == Decimal("2000000.00")
            assert Decimal(meta2["safe_reserve_required"]) == Decimal("4000000.00")
            assert Decimal(meta2["max_safe_spend_amount"]) == Decimal("6000000.00")
            assert meta2["stance_code"] == "CAN_SPEND_PRIORITY"
            assert "Bertahap" in meta2["safe_shopping_strategy"] or "bertahap" in meta2["safe_shopping_strategy"]

            r3 = client_a.post(
                "/api/v1/ai-recaps/generate",
                headers=_csrf_headers(client_a),
                json={"recap_date": wib_today.isoformat(), "recap_type": "spending_expansion"},
            )
            assert r3.status_code == 200, r3.text
            assert r3.json()["run_sequence"] == 3

            # Percobaan ke-4 wajib ditolak 429 (kuota gabungan 3x/hari)
            r4 = client_a.post(
                "/api/v1/ai-recaps/generate",
                headers=_csrf_headers(client_a),
                json={"recap_date": wib_today.isoformat(), "recap_type": "daily_summary"},
            )
            assert r4.status_code == 429
        print("[PASS] 2. Analisa belanja aman Decimal (6jt dari 10jt kas - 4jt cadangan) & kuota 3x/hari lulus")

        # 3. Cek pengelompokan log per recap_type & status
        st = client_a.get("/api/v1/ai-recaps/status").json()
        assert st["used_today"] == 3
        assert st["remaining_quota"] == 0
        assert st["latest_daily_recap"]["recap_type"] == "daily_summary"
        assert st["latest_spending_recap"]["recap_type"] == "spending_expansion"

        daily_logs = client_a.get("/api/v1/ai-recaps?recap_type=daily_summary").json()
        spending_logs = client_a.get("/api/v1/ai-recaps?recap_type=spending_expansion").json()
        all_logs = client_a.get("/api/v1/ai-recaps").json()
        assert daily_logs["total"] == 1
        assert spending_logs["total"] == 2
        assert all_logs["total"] == 3

        # Isolasi Tenant B
        assert client_b.get("/api/v1/ai-recaps").json()["total"] == 0
        assert client_b.get(f"/api/v1/ai-recaps/{d2['public_id']}").status_code == 404
        print("[PASS] 3. Pengelompokan log, vendor_info kop A4 & isolasi tenant lulus")
        print("=== SEMUA VERIFIKASI BACKEND TASK_12D LULUS 100% ===")
    finally:
        _cleanup_tenant(tenant_a_id)
        _cleanup_tenant(tenant_b_id)


if __name__ == "__main__":
    main()
