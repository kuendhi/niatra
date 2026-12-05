import io
import os
import sys
import uuid
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path
from typing import Optional

from dotenv import load_dotenv
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy import delete, inspect, select

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))
load_dotenv(BACKEND_DIR / ".env")

from app.core.database import SessionLocal, engine  # noqa: E402
from app.main import app  # noqa: E402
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


def _make_sample_png_bytes() -> bytes:
    img = Image.new("RGB", (640, 480), color=(10, 110, 189))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def main() -> None:
    inspector = inspect(engine)
    sales_cols = {c["name"] for c in inspector.get_columns("sales_transactions")}
    required_cols = {
        "has_shipping",
        "shipping_payer",
        "packing_payer",
        "estimated_shipping_days",
        "shipping_date",
        "estimated_arrival_date",
        "shipping_receipt_url",
    }
    missing = required_cols - sales_cols
    assert not missing, f"Kolom TASK_11B belum lengkap di sales_transactions: {missing}"
    print("[PASS] 1. 7 kolom pengiriman TASK_11B terverifikasi di sales_transactions")

    sa_identifier = os.environ["SUPERADMIN_IDENTIFIER"]
    sa_password = os.environ["SUPERADMIN_PASSWORD"]
    tag = uuid.uuid4().hex[:8]
    owner_a_email = f"owner-11b-a-{tag}@niatra.local"
    owner_b_email = f"owner-11b-b-{tag}@niatra.local"
    password = "KoiNiatra#2026"
    tenant_a_id = ""
    tenant_b_id = ""
    uploaded_rel_path: Optional[Path] = None

    try:
        sa = TestClient(app)
        res = sa.post("/api/auth/login", json={"identifier": sa_identifier, "password": sa_password})
        assert res.status_code == 200, f"Login SA gagal: {res.text}"

        res_a = sa.post(
            "/api/superadmin/tenants",
            headers=_csrf_headers(sa),
            json={
                "farm_name": f"Kolam 11B Alpha {tag}",
                "phone_wa": "081211001102",
                "city": "Blitar",
                "owner_name": "Owner Alpha 11B",
                "owner_identifier": owner_a_email,
                "owner_password": password,
                "duration_days": 30,
                "max_branches": 1,
            },
        )
        assert res_a.status_code == 201, f"Create tenant A gagal: {res_a.text}"
        tenant_a_id = res_a.json()["public_id"]

        res_b = sa.post(
            "/api/superadmin/tenants",
            headers=_csrf_headers(sa),
            json={
                "farm_name": f"Kolam 11B Beta {tag}",
                "phone_wa": "081222002203",
                "city": "Kediri",
                "owner_name": "Owner Beta 11B",
                "owner_identifier": owner_b_email,
                "owner_password": password,
                "duration_days": 30,
                "max_branches": 1,
            },
        )
        assert res_b.status_code == 201, f"Create tenant B gagal: {res_b.text}"
        tenant_b_id = res_b.json()["public_id"]

        client_a = TestClient(app)
        assert (
            client_a.post(
                "/api/auth/login",
                json={"identifier": owner_a_email, "password": password},
            ).status_code
            == 200
        )

        # 2. Test has_shipping=False menihilkan biaya & tanggal pengiriman
        no_ship_res = client_a.post(
            "/api/v1/pos/sales",
            headers=_csrf_headers(client_a),
            json={
                "client_request_id": str(uuid.uuid4()),
                "customer_name": "Pembeli Ambil Langsung",
                "has_shipping": False,
                "shipping_provider": "ShouldBeCleared",
                "shipping_fee": "50000.00",
                "packing_fee": "15000.00",
                "estimated_shipping_days": 3,
                "discount_amount": "0.00",
                "payment_method": "cash",
                "paid_amount": "200000.00",
                "items": [
                    {
                        "source_mode": "direct",
                        "item_name": "Kohaku Direct 30cm",
                        "qty": 1,
                        "unit_hpp": "100000.00",
                        "unit_price": "200000.00",
                    }
                ],
            },
        )
        assert no_ship_res.status_code == 201, f"No-ship sale gagal: {no_ship_res.text}"
        no_ship_data = no_ship_res.json()
        assert no_ship_data["has_shipping"] is False
        assert Decimal(no_ship_data["shipping_fee"]) == Decimal("0.00")
        assert Decimal(no_ship_data["packing_fee"]) == Decimal("0.00")
        assert Decimal(no_ship_data["grand_total"]) == Decimal("200000.00")
        assert no_ship_data["shipping_provider"] is None
        assert no_ship_data["shipping_date"] is None
        assert no_ship_data["estimated_arrival_date"] is None
        print("[PASS] 2. Mode has_shipping=False menihilkan ongkir/packing/tanggal pengiriman")

        # 3. Test has_shipping=True + Penanggung Pembeli + auto-WIB tanggal & estimasi sampai
        wib_today = datetime.now(timezone(timedelta(hours=7))).date()
        expected_arrival = wib_today + timedelta(days=3)
        buyer_ship_res = client_a.post(
            "/api/v1/pos/sales",
            headers=_csrf_headers(client_a),
            json={
                "client_request_id": str(uuid.uuid4()),
                "customer_name": "Budi Kirim Pembeli",
                "customer_whatsapp": "08123456789",
                "shipping_address": "Stasiun Gubeng Surabaya",
                "has_shipping": True,
                "shipping_provider": "KIB Kereta",
                "shipping_fee": "75000.00",
                "shipping_payer": "buyer",
                "packing_name": "Box Sterofoam Besar",
                "packing_fee": "25000.00",
                "packing_payer": "buyer",
                "estimated_shipping_days": 3,
                "discount_amount": "0.00",
                "payment_method": "transfer",
                "paid_amount": "600000.00",
                "items": [
                    {
                        "source_mode": "direct",
                        "item_name": "Showa 45cm",
                        "qty": 1,
                        "unit_hpp": "300000.00",
                        "unit_price": "500000.00",
                    }
                ],
            },
        )
        assert buyer_ship_res.status_code == 201, f"Buyer-ship sale gagal: {buyer_ship_res.text}"
        buyer_ship = buyer_ship_res.json()
        assert buyer_ship["has_shipping"] is True
        assert buyer_ship["shipping_payer"] == "buyer"
        assert buyer_ship["packing_payer"] == "buyer"
        assert Decimal(buyer_ship["dpp_amount"]) == Decimal("525000.00")
        assert Decimal(buyer_ship["grand_total"]) == Decimal("600000.00")
        assert buyer_ship["shipping_date"] == wib_today.isoformat()
        assert buyer_ship["estimated_arrival_date"] == expected_arrival.isoformat()
        print("[PASS] 3. Penanggung pembeli masuk total tagihan & estimasi tanggal sampai dihitung otomatis")

        # 4. Upload resi <= 200 KB + Test Penanggung Vendor (SAK balanced 6104/6105)
        upload_res = client_a.post(
            "/api/v1/media/transaction-image",
            headers=_csrf_headers(client_a),
            files={"file": ("resi-tes.png", _make_sample_png_bytes(), "image/png")},
        )
        assert upload_res.status_code in (200, 201), f"Upload resi gagal: {upload_res.text}"
        upload_json = upload_res.json()
        resi_url = upload_json["attachment_url"]
        assert upload_json["size_bytes"] <= 204800, f"Ukuran resi > 200 KB: {upload_json['size_bytes']}"
        # Track file lokal supaya dibersihkan saat teardown
        if resi_url.startswith("/api/v1/media/files/"):
            rel = resi_url.replace("/api/v1/media/files/", "").lstrip("/")
            uploaded_rel_path = BACKEND_DIR / "uploads" / rel
        elif resi_url.startswith("/uploads/"):
            rel = resi_url.replace("/uploads/", "").lstrip("/")
            uploaded_rel_path = BACKEND_DIR / "uploads" / rel

        ship_date_custom = date(2026, 12, 6)
        vendor_ship_res = client_a.post(
            "/api/v1/pos/sales",
            headers=_csrf_headers(client_a),
            json={
                "client_request_id": str(uuid.uuid4()),
                "customer_name": "Sultan Free Ongkir",
                "shipping_address": "Jl. Braga Bandung",
                "has_shipping": True,
                "shipping_provider": "Travel Kalibaru",
                "shipping_fee": "40000.00",
                "shipping_payer": "vendor",
                "packing_name": "Double Plastik + Es",
                "packing_fee": "15000.00",
                "packing_payer": "vendor",
                "shipping_date": ship_date_custom.isoformat(),
                "estimated_arrival_date": "2026-12-08",
                "estimated_shipping_days": 2,
                "shipping_receipt_url": resi_url,
                "discount_amount": "0.00",
                "payment_method": "cash",
                "paid_amount": "400000.00",
                "items": [
                    {
                        "source_mode": "direct",
                        "item_name": "Sanke Doitsu 40cm",
                        "qty": 1,
                        "unit_hpp": "200000.00",
                        "unit_price": "400000.00",
                    }
                ],
            },
        )
        assert vendor_ship_res.status_code == 201, f"Vendor-ship sale gagal: {vendor_ship_res.text}"
        vendor_ship = vendor_ship_res.json()
        assert Decimal(vendor_ship["grand_total"]) == Decimal("400000.00"), (
            f"Ongkir/packing vendor tidak boleh menambah tagihan pembeli: {vendor_ship['grand_total']}"
        )
        assert Decimal(vendor_ship["shipping_fee"]) == Decimal("40000.00")
        assert Decimal(vendor_ship["packing_fee"]) == Decimal("15000.00")
        assert vendor_ship["shipping_payer"] == "vendor"
        assert vendor_ship["packing_payer"] == "vendor"
        assert vendor_ship["shipping_receipt_url"] == resi_url

        # Verifikasi jurnal SAK seimbang & memiliki beban 6104 & 6105
        with SessionLocal() as db:
            jrn = db.execute(
                select(JournalEntry).where(
                    JournalEntry.tenant_id == tenant_a_id,
                    JournalEntry.reference_id == vendor_ship["public_id"],
                )
            ).scalar_one_or_none()
            assert jrn is not None, "Jurnal POS penanggung vendor tidak terbuat."
            assert jrn.total_debit == jrn.total_credit, (
                f"Jurnal tidak seimbang: {jrn.total_debit} vs {jrn.total_credit}"
            )
            lines = (
                db.execute(
                    select(JournalLine, ChartOfAccount.code)
                    .join(ChartOfAccount, JournalLine.account_id == ChartOfAccount.id)
                    .where(JournalLine.journal_entry_id == jrn.id)
                )
                .all()
            )
            code_debits = {}
            for line_row, code in lines:
                code_debits[code] = code_debits.get(code, Decimal("0.00")) + Decimal(line_row.debit)
            assert code_debits.get("6105") == Decimal("40000.00"), f"Beban 6105 salah: {code_debits}"
            assert code_debits.get("6104") == Decimal("15000.00"), f"Beban 6104 salah: {code_debits}"
        print("[PASS] 4. Penanggung vendor tidak menambah tagihan pembeli, jurnal SAK 6104/6105 seimbang & resi <=200KB tersimpan")

        # 5. Test campuran: ongkir vendor + packing buyer
        mixed_res = client_a.post(
            "/api/v1/pos/sales",
            headers=_csrf_headers(client_a),
            json={
                "client_request_id": str(uuid.uuid4()),
                "customer_name": "Campuran Ongkir",
                "has_shipping": True,
                "shipping_provider": "KIB",
                "shipping_fee": "30000.00",
                "shipping_payer": "vendor",
                "packing_name": "Kardus Box",
                "packing_fee": "10000.00",
                "packing_payer": "buyer",
                "payment_method": "cash",
                "paid_amount": "310000.00",
                "items": [
                    {
                        "source_mode": "direct",
                        "item_name": "Ogon Platinum",
                        "qty": 1,
                        "unit_hpp": "150000.00",
                        "unit_price": "300000.00",
                    }
                ],
            },
        )
        assert mixed_res.status_code == 201, f"Mixed payer gagal: {mixed_res.text}"
        mixed = mixed_res.json()
        assert Decimal(mixed["dpp_amount"]) == Decimal("310000.00")
        assert Decimal(mixed["grand_total"]) == Decimal("310000.00")
        print("[PASS] 5. Mode campuran ongkir vendor + packing pembeli dihitung tepat")

        # 6. Test validasi tanggal terbalik -> HTTP 422
        bad_date_res = client_a.post(
            "/api/v1/pos/sales",
            headers=_csrf_headers(client_a),
            json={
                "client_request_id": str(uuid.uuid4()),
                "customer_name": "Tanggal Salah",
                "has_shipping": True,
                "shipping_date": "2026-12-10",
                "estimated_arrival_date": "2026-12-08",
                "payment_method": "cash",
                "paid_amount": "150000.00",
                "items": [
                    {
                        "source_mode": "direct",
                        "item_name": "Asagi 25cm",
                        "qty": 1,
                        "unit_hpp": "70000.00",
                        "unit_price": "150000.00",
                    }
                ],
            },
        )
        assert bad_date_res.status_code == 422, f"Tanggal terbalik seharusnya 422: {bad_date_res.status_code} {bad_date_res.text}"
        print("[PASS] 6. Tanggal sampai lebih awal dari tanggal kirim ditolak HTTP 422")

        # 7. Isolasi Tenant: Tenant B tidak boleh bisa GET detail nota Tenant A
        client_b = TestClient(app)
        assert (
            client_b.post(
                "/api/auth/login",
                json={"identifier": owner_b_email, "password": password},
            ).status_code
            == 200
        )
        cross_res = client_b.get(f"/api/v1/pos/sales/{vendor_ship['public_id']}")
        assert cross_res.status_code == 404, f"Kebocoran IDOR antar tenant! Status: {cross_res.status_code}"
        print("[PASS] 7. Isolasi tenant nota & resi pengiriman terkunci 404")

        print("=== SEMUA VERIFIKASI BACKEND TASK_11B LULUS 100% ===")
    finally:
        if uploaded_rel_path is not None and uploaded_rel_path.exists():
            try:
                uploaded_rel_path.unlink()
            except OSError:
                pass
        _cleanup_tenant(tenant_a_id)
        _cleanup_tenant(tenant_b_id)


if __name__ == "__main__":
    main()
