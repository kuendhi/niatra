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
    owner_a_email = f"owner-12b-a-{tag}@niatra.local"
    owner_b_email = f"owner-12b-b-{tag}@niatra.local"
    password = "KoiNiatra#2026"
    tenant_a_id = ""
    tenant_b_id = ""
    raw_secret_key = f"AIzaSySecretKey12B_{tag}_XYZ"
    wib_today = datetime.now(timezone(timedelta(hours=7))).date()

    # 1. Verifikasi skema DB tenants & ai_daily_recaps
    inspector = inspect(engine)
    t_cols = {c["name"] for c in inspector.get_columns("tenants")}
    for col in ("ai_api_enabled", "ai_provider", "ai_model", "ai_api_key"):
        assert col in t_cols, f"Kolom tenants.{col} belum ada"
    assert "ai_daily_recaps" in inspector.get_table_names(), "Tabel ai_daily_recaps wajib tersedia"
    rec_cols = {c["name"] for c in inspector.get_columns("ai_daily_recaps")}
    for col in (
        "public_id",
        "tenant_id",
        "recap_date",
        "run_sequence",
        "snapshot_json",
        "insights_json",
        "summary_text",
        "created_at",
    ):
        assert col in rec_cols, f"Kolom ai_daily_recaps.{col} belum ada"
    print("[PASS] 1. Kolom AI vendor & tabel ai_daily_recaps terverifikasi idempoten")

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
                "farm_name": f"Niatra Farm 12B {tag}",
                "phone_wa": "081234591111",
                "city": "Blitar",
                "owner_name": "Owner Alpha 12B",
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
                "farm_name": f"Niatra Farm 12B Beta {tag}",
                "phone_wa": "081234591222",
                "city": "Kediri",
                "owner_name": "Owner Beta 12B",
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

        # 2. Status awal belum terkoneksi & generate ditolak 400
        status0 = client_a.get("/api/v1/ai-recaps/status")
        assert status0.status_code == 200, status0.text
        s0 = status0.json()
        assert s0["is_connected"] is False
        assert s0["max_daily_quota"] == 3
        assert s0["used_today"] == 0
        assert s0["remaining_quota"] == 3
        assert s0["can_generate"] is False

        fail_unconn = client_a.post(
            "/api/v1/ai-recaps/generate",
            headers=_csrf_headers(client_a),
            json={"recap_date": wib_today.isoformat()},
        )
        assert fail_unconn.status_code == 400

        # Catat transaksi penjualan hari ini sebagai fakta DB
        assert (
            client_a.post(
                "/api/v1/pos/sales",
                headers=_csrf_headers(client_a),
                json={
                    "client_request_id": str(uuid.uuid4()),
                    "customer_name": "Pembeli Fakta 12B",
                    "has_shipping": False,
                    "discount_amount": "0.00",
                    "payment_method": "cash",
                    "paid_amount": "500000.00",
                    "items": [
                        {
                            "source_mode": "direct",
                            "item_name": "Showa 12B",
                            "qty": 1,
                            "unit_hpp": "300000.00",
                            "unit_price": "500000.00",
                        }
                    ],
                },
            ).status_code
            in (200, 201)
        )

        # 3. Simpan konfigurasi AI vendor & cek masking secret
        cfg_res = client_a.put(
            "/api/v1/settings/ai-config",
            headers=_csrf_headers(client_a),
            json={
                "ai_api_enabled": True,
                "ai_provider": "gemini",
                "ai_model": "gemini-2.5-flash",
                "ai_api_key": raw_secret_key,
            },
        )
        assert cfg_res.status_code == 200, cfg_res.text
        cfg_json = cfg_res.json()
        assert cfg_json["is_connected"] is True
        assert cfg_json["has_api_key"] is True
        assert raw_secret_key not in cfg_json["api_key_masked"]
        assert cfg_json["api_key_masked"].startswith("••••")

        # Tenant B tetap belum terkoneksi (isolasi mutlak)
        b_cfg = client_b.get("/api/v1/settings/ai-config").json()
        assert b_cfg["is_connected"] is False
        assert b_cfg["has_api_key"] is False
        print("[PASS] 2. Cek koneksi AI, masking API Key & isolasi tenant lulus")

        # 4. Simulasi gagal panggilan provider AI -> aman 502 tanpa bocor key & kuota tetap utuh
        with patch(
            "app.services.ai_recap_service._call_external_llm",
            side_effect=RuntimeError(f"Auth gagal untuk key {raw_secret_key}"),
        ):
            err_res = client_a.post(
                "/api/v1/ai-recaps/generate",
                headers=_csrf_headers(client_a),
                json={"recap_date": wib_today.isoformat()},
            )
            assert err_res.status_code == 502
            assert raw_secret_key not in err_res.text

        assert client_a.get("/api/v1/ai-recaps/status").json()["used_today"] == 0

        # 5. Generate rekap ke-1, ke-2, ke-3 pada hari sama + tolak ke-4 (HTTP 429)
        created_ids = []
        with patch(
            "app.services.ai_recap_service._call_external_llm",
            return_value=json.dumps(
                {
                    "sales_insight": "Tercatat 1 transaksi senilai Rp 500.000 dengan item Showa 12B.",
                    "cashflow_insight": "Cash masuk Rp 500.000 hari ini, pengeluaran Rp 0, tanggungan bulanan Rp 0.",
                    "receivables_insight": "Belum ada piutang aktif maupun pelanggan telat jatuh tempo.",
                    "farmer_advice": "Pertahankan stok varietas Showa yang laku hari ini dan catat semua biaya pakan.",
                    "summary_text": "Operasional hari ini untung Rp 500.000 dari 1 transaksi tunai.",
                }
            ),
        ):
            for seq in (1, 2, 3):
                gen_res = client_a.post(
                    "/api/v1/ai-recaps/generate",
                    headers=_csrf_headers(client_a),
                    json={"recap_date": wib_today.isoformat()},
                )
                assert gen_res.status_code == 200, gen_res.text
                item = gen_res.json()
                assert item["run_sequence"] == seq
                assert Decimal(item["snapshot_json"]["total_transaksi_hari_ini"]) == Decimal("500000.00")
                assert item["insights_json"]["farmer_advice"].startswith("Pertahankan")
                created_ids.append(item["public_id"])

            # Percobaan ke-4 wajib ditolak 429
            fourth_res = client_a.post(
                "/api/v1/ai-recaps/generate",
                headers=_csrf_headers(client_a),
                json={"recap_date": wib_today.isoformat()},
            )
            assert fourth_res.status_code == 429
            assert "3 kali" in fourth_res.json()["detail"]

        # Cek status sesudah 3x run
        status_full = client_a.get("/api/v1/ai-recaps/status").json()
        assert status_full["used_today"] == 3
        assert status_full["remaining_quota"] == 0
        assert status_full["can_generate"] is False
        assert status_full["latest_recap"]["run_sequence"] == 3

        # 6. Baca arsip log & detail + anti-IDOR lintas tenant
        log_res = client_a.get("/api/v1/ai-recaps")
        assert log_res.status_code == 200
        assert log_res.json()["total"] == 3

        detail_res = client_a.get(f"/api/v1/ai-recaps/{created_ids[0]}")
        assert detail_res.status_code == 200
        assert detail_res.json()["run_sequence"] == 1

        # Tenant B ditolak 404 saat mencoba membaca recap milik Tenant A
        assert client_b.get(f"/api/v1/ai-recaps/{created_ids[0]}").status_code == 404
        assert client_b.get("/api/v1/ai-recaps").json()["total"] == 0

        print("[PASS] 3. Kuota maks 3x/hari, tolak ke-4, log detail & anti-IDOR lulus")
        print("=== SEMUA VERIFIKASI BACKEND TASK_12B LULUS 100% ===")
    finally:
        _cleanup_tenant(tenant_a_id)
        _cleanup_tenant(tenant_b_id)


if __name__ == "__main__":
    main()
