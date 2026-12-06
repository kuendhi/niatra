import sys
import uuid
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path

from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

from app.core.database import SessionLocal  # noqa: E402
from app.main import app  # noqa: E402
from app.models.core_operations import SalesItem, SalesTransaction  # noqa: E402
from tests.verify_task_14a import (  # noqa: E402
    _cleanup_tenant,
    _create_test_tenant,
    _csrf_headers,
)


def main() -> None:
    print("== Verify TASK_16A: Dashboard Gross Profit Hari Ini & Sepanjang Masa ==")
    tag = uuid.uuid4().hex[:6]
    t_a = _create_test_tenant(f"16AA{tag}", False)
    t_b = _create_test_tenant(f"16AB{tag}", False)

    wib_now = datetime.now(timezone(timedelta(hours=7)))
    old_utc = (wib_now - timedelta(days=12)).astimezone(timezone.utc)

    try:
        c_a = TestClient(app)
        assert (
            c_a.post(
                "/api/auth/login",
                json={"identifier": t_a["owner_ident"], "password": t_a["password"]},
            ).status_code
            == 200
        )

        # 1. Seed 1 transaksi lama (12 hari lalu) langsung di DB Tenant A:
        #    Omzet DPP = 2.000.000, HPP = 1.100.000 -> Gross Profit Lama = +900.000
        with SessionLocal() as db:
            old_sale = SalesTransaction(
                tenant_id=t_a["tenant_id"],
                branch_id=t_a["branch_id"],
                client_request_id=f"old16a-{uuid.uuid4().hex[:8]}",
                invoice_number=f"INV-OLD16A-{tag}",
                sale_date=old_utc,
                customer_name="Pelanggan Lama 16A",
                subtotal_sales=Decimal("2000000.00"),
                discount_amount=Decimal("0.00"),
                dpp_amount=Decimal("2000000.00"),
                is_pkp_applied=False,
                tax_percent=Decimal("0.00"),
                tax_amount=Decimal("0.00"),
                grand_total=Decimal("2000000.00"),
                total_hpp=Decimal("1100000.00"),
                payment_method="cash",
                paid_amount=Decimal("2000000.00"),
                remaining_debt=Decimal("0.00"),
                payment_status="paid",
            )
            db.add(old_sale)
            db.flush()
            db.add(
                SalesItem(
                    sale_id=old_sale.id,
                    tenant_id=t_a["tenant_id"],
                    source_mode="direct",
                    item_name="Koi Showa Lama 16A",
                    qty=1,
                    unit_hpp=Decimal("1100000.00"),
                    unit_price=Decimal("2000000.00"),
                    subtotal_hpp=Decimal("1100000.00"),
                    subtotal_price=Decimal("2000000.00"),
                )
            )
            db.commit()

        # 2. Catat penjualan hari ini di POS Tenant A:
        #    - Item 1: Omzet 1.500.000, HPP 900.000 -> Gross = +600.000
        #    - Item 2: Tanpa HPP (0.00), Omzet 300.000, HPP 0.00 -> Gross = +300.000
        #    Total Hari Ini: Omzet 1.800.000, HPP 900.000 -> Gross Profit Hari Ini = 900.000
        #    Total Sepanjang Masa: Omzet 3.800.000, HPP 2.000.000 -> Gross Profit Sepanjang Masa = 1.800.000
        r_s1 = c_a.post(
            "/api/v1/pos/sales",
            headers=_csrf_headers(c_a),
            json={
                "client_request_id": f"pos16a-1-{uuid.uuid4().hex[:8]}",
                "customer_name": "Pembeli Hari Ini 16A",
                "payment_method": "cash",
                "paid_amount": "1500000.00",
                "items": [
                    {
                        "source_mode": "direct",
                        "item_name": "Kohaku 16A",
                        "qty": 1,
                        "unit_hpp": "900000.00",
                        "unit_price": "1500000.00",
                    }
                ],
            },
        )
        assert r_s1.status_code == 201, r_s1.text

        r_s2 = c_a.post(
            "/api/v1/pos/sales",
            headers=_csrf_headers(c_a),
            json={
                "client_request_id": f"pos16a-2-{uuid.uuid4().hex[:8]}",
                "customer_name": "Pembeli Tanpa HPP 16A",
                "payment_method": "cash",
                "paid_amount": "300000.00",
                "items": [
                    {
                        "source_mode": "direct",
                        "item_name": "Pakan Umum Tanpa HPP",
                        "qty": 1,
                        "unit_price": "300000.00",
                    }
                ],
            },
        )
        assert r_s2.status_code == 201, r_s2.text

        # 3. Tenant B mengalami Rugi Kotor hari ini & sepanjang masa (-200.000)
        #    sekaligus menguji isolasi mutlak lintas tenant
        with SessionLocal() as db:
            loss_sale = SalesTransaction(
                tenant_id=t_b["tenant_id"],
                branch_id=t_b["branch_id"],
                client_request_id=f"loss16a-{uuid.uuid4().hex[:8]}",
                invoice_number=f"INV-LOSS16A-{tag}",
                sale_date=wib_now.astimezone(timezone.utc),
                customer_name="Pembeli Rugi 16B",
                subtotal_sales=Decimal("500000.00"),
                discount_amount=Decimal("0.00"),
                dpp_amount=Decimal("500000.00"),
                is_pkp_applied=False,
                tax_percent=Decimal("0.00"),
                tax_amount=Decimal("0.00"),
                grand_total=Decimal("500000.00"),
                total_hpp=Decimal("700000.00"),
                payment_method="cash",
                paid_amount=Decimal("500000.00"),
                remaining_debt=Decimal("0.00"),
                payment_status="paid",
            )
            db.add(loss_sale)
            db.commit()

        # Verifikasi angka Tenant A (hari ini != omset, all-time akumulasi histori)
        res_a = c_a.get("/api/v1/dashboard/owner-summary")
        assert res_a.status_code == 200, res_a.text
        da = res_a.json()

        assert Decimal(da["today_transactions_total"]) == Decimal("1800000.00"), da
        assert Decimal(da["today_gross_revenue_total"]) == Decimal("1800000.00"), da
        assert Decimal(da["today_cogs_total"]) == Decimal("900000.00"), da
        assert Decimal(da["today_gross_profit"]) == Decimal("900000.00"), da
        assert Decimal(da["today_gross_profit"]) != Decimal(da["today_transactions_total"])
        assert da["today_gross_status"] == "profit", da

        assert Decimal(da["all_time_revenue_total"]) == Decimal("3800000.00"), da
        assert Decimal(da["all_time_cogs_total"]) == Decimal("2000000.00"), da
        assert Decimal(da["all_time_gross_profit"]) == Decimal("1800000.00"), da
        assert da["all_time_gross_status"] == "profit", da
        print("[PASS] 1. Gross Profit Hari Ini != Omzet (HPP dikurangkan akurat presisi Decimal).")
        print("[PASS] 2. Gross Profit Sepanjang Masa mengakumulasi riwayat lama + hari ini (HPP kosong -> 0.00).")

        # Verifikasi Tenant B (status minus / loss & terisolasi dari Tenant A)
        c_b = TestClient(app)
        assert (
            c_b.post(
                "/api/auth/login",
                json={"identifier": t_b["owner_ident"], "password": t_b["password"]},
            ).status_code
            == 200
        )
        res_b = c_b.get("/api/v1/dashboard/owner-summary")
        assert res_b.status_code == 200, res_b.text
        db_json = res_b.json()

        assert Decimal(db_json["today_gross_profit"]) == Decimal("-200000.00"), db_json
        assert db_json["today_gross_status"] == "loss", db_json
        assert Decimal(db_json["all_time_gross_profit"]) == Decimal("-200000.00"), db_json
        assert db_json["all_time_gross_status"] == "loss", db_json
        print("[PASS] 3. Status Rugi Kotor ('loss', nilai minus) & isolasi tenant_id mutlak lulus 100%.")
        print("SELURUH VERIFIKASI TASK_16A BERHASIL 100%.")
    finally:
        _cleanup_tenant(t_a["tenant_id"])
        _cleanup_tenant(t_b["tenant_id"])


if __name__ == "__main__":
    main()
