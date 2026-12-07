import base64
import io
import re
import sys
import uuid
import zlib
from datetime import date, timedelta
from decimal import Decimal
from pathlib import Path
from typing import Dict, List

from dotenv import load_dotenv
from fastapi.testclient import TestClient
from PIL import Image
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
from app.models.core_operations import (  # noqa: E402
    ReceivablePayment,
    SalesItem,
    SalesTransaction,
)
from app.models.customer_invoice import (  # noqa: E402
    CustomerInvoice,
    CustomerInvoiceItem,
    CustomerInvoicePayment,
)
from app.models.customer_recurring import Customer  # noqa: E402
from app.models.pond_warehouse import PondWarehouse  # noqa: E402
from app.models.price_estimate import PriceEstimate, PriceEstimateItem  # noqa: E402
from app.models.refresh_token import RefreshToken  # noqa: E402
from app.models.stock_opname import StockOpnameItem, StockOpnameSession  # noqa: E402
from app.models.tenant import Tenant  # noqa: E402
from app.models.tenant_entitlement import (  # noqa: E402
    TenantAddon,
    TenantRole,
    TenantRolePermission,
)
from app.models.tenant_setting import TenantSetting  # noqa: E402
from app.models.user import User  # noqa: E402
from app.services.accounting_service import ensure_tenant_coa  # noqa: E402
from app.services.entitlement_service import ensure_default_roles, ensure_tenant_addons  # noqa: E402
from app.services.inventory_service import get_or_create_default_warehouse  # noqa: E402
from app.services.media_service import delete_uploaded_media_file  # noqa: E402
from app.services.security_utils import ensure_utc, hash_password, utcnow  # noqa: E402


def _make_sig_data_url(rgb: tuple) -> str:
    img = Image.new("RGBA", (180, 64), (255, 255, 255, 0))
    for x in range(16, 160):
        img.putpixel((x, 30), (*rgb, 255))
        img.putpixel((x, 31), (*rgb, 255))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return f"data:image/png;base64,{base64.b64encode(buf.getvalue()).decode('ascii')}"


def _extract_pdf_streams(pdf_bytes: bytes) -> bytes:
    chunks: List[bytes] = [pdf_bytes]
    for raw_stream in re.findall(rb"stream\r?\n(.*?)\r?\nendstream", pdf_bytes, flags=re.S):
        try:
            chunks.append(zlib.decompress(raw_stream))
        except Exception:
            chunks.append(raw_stream)
    return b"\n".join(chunks)


def _login_and_csrf(client: TestClient, identifier: str, pin: str) -> Dict[str, str]:
    res = client.post("/api/v1/auth/login", json={"identifier": identifier, "pin": pin})
    assert res.status_code == 200, f"Login gagal ({identifier}): {res.status_code} {res.text}"
    csrf = client.cookies.get("XSRF-TOKEN") or ""
    assert csrf, "Cookie XSRF-TOKEN tidak ditemukan."
    return {"X-CSRF-Token": csrf}


def _cleanup_tenant(db, tid: str) -> None:
    je_ids = [
        r[0]
        for r in db.execute(
            select(JournalEntry.id).where(JournalEntry.tenant_id == tid)
        ).all()
    ]
    if je_ids:
        db.execute(delete(JournalLine).where(JournalLine.journal_entry_id.in_(je_ids)))
    db.execute(delete(JournalEntry).where(JournalEntry.tenant_id == tid))

    op_ids = db.execute(
        select(StockOpnameSession.id).where(StockOpnameSession.tenant_id == tid)
    ).scalars().all()
    if op_ids:
        db.execute(delete(StockOpnameItem).where(StockOpnameItem.session_id.in_(op_ids)))
    db.execute(delete(StockOpnameSession).where(StockOpnameSession.tenant_id == tid))

    est_ids = db.execute(
        select(PriceEstimate.id).where(PriceEstimate.tenant_id == tid)
    ).scalars().all()
    if est_ids:
        db.execute(delete(PriceEstimateItem).where(PriceEstimateItem.estimate_id.in_(est_ids)))
    db.execute(delete(PriceEstimate).where(PriceEstimate.tenant_id == tid))

    inv_ids = db.execute(
        select(CustomerInvoice.id).where(CustomerInvoice.tenant_id == tid)
    ).scalars().all()
    if inv_ids:
        db.execute(delete(CustomerInvoicePayment).where(CustomerInvoicePayment.invoice_id.in_(inv_ids)))
        db.execute(delete(CustomerInvoiceItem).where(CustomerInvoiceItem.invoice_id.in_(inv_ids)))
    db.execute(delete(CustomerInvoice).where(CustomerInvoice.tenant_id == tid))

    sale_ids = db.execute(
        select(SalesTransaction.id).where(SalesTransaction.tenant_id == tid)
    ).scalars().all()
    if sale_ids:
        db.execute(delete(ReceivablePayment).where(ReceivablePayment.sale_id.in_(sale_ids)))
        db.execute(delete(SalesItem).where(SalesItem.sale_id.in_(sale_ids)))
    db.execute(delete(SalesTransaction).where(SalesTransaction.tenant_id == tid))

    db.execute(delete(Customer).where(Customer.tenant_id == tid))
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
    sa_id = f"sa69a-{tag}@test.local"
    owner_koi_id = f"own69a-koi-{tag}@test.local"
    owner_toko_id = f"own69a-toko-{tag}@test.local"
    t_koi_pub = f"t69koi-{tag}"
    t_toko_pub = f"t69tok-{tag}"
    pin_code = "696969"
    sentinel_exp = utcnow() + timedelta(days=120)
    uploaded_paths: List[str] = []

    with SessionLocal() as db:
        now = utcnow()
        t_koi = Tenant(
            public_id=t_koi_pub,
            name=f"Farm Koi 69A {tag}",
            slug=f"farm-koi-69a-{tag}",
            farm_address="Jl. Koi Nusantara No. 69",
            store_city="Blitar",
            phone_wa="081269000111",
            subscription_plan="TANI_BUDIDAYA",
            subscription_status="AKTIF",
            subscription_start_at=now - timedelta(days=1),
            subscription_expires_at=now + timedelta(days=30),
            max_branches=5,
            business_mode="koi_farm",
        )
        t_toko = Tenant(
            public_id=t_toko_pub,
            name=f"Toko Sumber 69A {tag}",
            slug=f"toko-sumber-69a-{tag}",
            farm_address="Jl. Sembako No. 12",
            store_city="Kediri",
            phone_wa="081269000222",
            subscription_plan="BASIC",
            subscription_status="AKTIF",
            subscription_start_at=now - timedelta(days=1),
            subscription_expires_at=now + timedelta(days=30),
            max_branches=1,
            business_mode="grocery_store",
        )
        db.add_all([t_koi, t_toko])
        db.flush()

        for t_obj in (t_koi, t_toko):
            ensure_tenant_addons(db, t_obj)
            ensure_default_roles(db, t_obj.public_id)
            ensure_tenant_coa(db, t_obj.public_id)

        # Berikan sentinel expires_at pada pond_management tenant koi untuk memastikan history tidak hilang saat mode berubah
        koi_pond_row = db.execute(
            select(TenantAddon).where(
                TenantAddon.tenant_id == t_koi_pub,
                TenantAddon.addon_code == "pond_management",
            )
        ).scalar_one()
        koi_pond_row.is_enabled = True
        koi_pond_row.expires_at = sentinel_exp

        br_koi = Branch(tenant_id=t_koi_pub, name="Cabang Koi Utama", is_main=True, is_active=True)
        br_toko = Branch(tenant_id=t_toko_pub, name="Toko Utama", is_main=True, is_active=True)
        db.add_all([br_koi, br_toko])
        db.flush()
        get_or_create_default_warehouse(db, t_koi_pub, br_koi.public_id)
        get_or_create_default_warehouse(db, t_toko_pub, br_toko.public_id)

        u_sa = User(
            tenant_id=None,
            branch_id=None,
            full_name=f"SuperAdmin 69A {tag}",
            identifier=sa_id,
            email=sa_id,
            password_hash=hash_password(pin_code),
            pin_hash=hash_password(pin_code),
            role="superadmin",
            is_active=True,
        )
        u_koi = User(
            tenant_id=t_koi_pub,
            branch_id=br_koi.public_id,
            full_name=f"Owner Koi {tag}",
            identifier=owner_koi_id,
            email=owner_koi_id,
            password_hash=hash_password(pin_code),
            pin_hash=hash_password(pin_code),
            role="owner",
            is_active=True,
        )
        u_toko = User(
            tenant_id=t_toko_pub,
            branch_id=br_toko.public_id,
            full_name=f"Owner Toko {tag}",
            identifier=owner_toko_id,
            email=owner_toko_id,
            password_hash=hash_password(pin_code),
            pin_hash=hash_password(pin_code),
            role="owner",
            is_active=True,
        )
        db.add_all([u_sa, u_koi, u_toko])
        db.commit()

    try:
        with (
            TestClient(app) as client_sa,
            TestClient(app) as client_koi,
            TestClient(app) as client_toko,
        ):
            hdr_sa = _login_and_csrf(client_sa, sa_id, pin_code)
            hdr_koi = _login_and_csrf(client_koi, owner_koi_id, pin_code)
            hdr_toko = _login_and_csrf(client_toko, owner_toko_id, pin_code)

            # 1. Verifikasi mode awal koi_farm: pond_management & pond_cultivation aktif, land_orchard nonaktif
            addons_koi = client_koi.get("/api/v1/settings/addons")
            assert addons_koi.status_code == 200, addons_koi.text
            koi_sum = addons_koi.json()
            assert koi_sum["business_mode"] == "koi_farm"
            pond_koi_item = next(a for a in koi_sum["addons"] if a["addon_code"] == "pond_management")
            assert pond_koi_item["is_effectively_active"] is True
            assert pond_koi_item["is_relevant_for_mode"] is True

            # Cek Decimal(18,2) pada catalog/plans (bukan float error/NaN)
            for plan in koi_sum.get("available_plans", []):
                Decimal(str(plan["monthly_price"]))
                Decimal(str(plan["yearly_price"]))

            reg_koi = client_koi.get("/api/v1/addons/registry")
            assert reg_koi.status_code == 200
            assert "pond_cultivation" in reg_koi.json()["active_modules"]
            assert "land_orchard" not in reg_koi.json()["active_modules"]

            # 2. Switch t_koi -> grocery_store via Superadmin: pond_management nonaktif otomatis, expires_at tetap terjaga
            sw_toko = client_sa.put(
                f"/api/superadmin/tenants/{t_koi_pub}/business-mode",
                json={"business_mode": "grocery_store"},
                headers=hdr_sa,
            )
            assert sw_toko.status_code == 200, sw_toko.text
            assert sw_toko.json()["business_mode"] == "grocery_store"

            addons_after_toko = client_sa.get(f"/api/v1/settings/addons?tenant_id={t_koi_pub}").json()
            assert addons_after_toko["business_mode"] == "grocery_store"
            pond_after_toko = next(
                a for a in addons_after_toko["addons"] if a["addon_code"] == "pond_management"
            )
            assert pond_after_toko["is_enabled"] is False
            assert pond_after_toko["is_effectively_active"] is False
            assert pond_after_toko["is_relevant_for_mode"] is False
            assert pond_after_toko["expires_at"] is not None, "expires_at riwayat add-on wajib terjaga!"

            reg_after_toko = client_koi.get("/api/v1/addons/registry").json()
            assert "pond_cultivation" not in reg_after_toko["active_modules"]
            assert "land_orchard" not in reg_after_toko["active_modules"]

            me_after_toko = client_koi.get("/api/v1/auth/me").json()
            assert "pond_management" not in me_after_toko["active_addons"]

            # 3. Coba paksa aktifkan pond_management & apply paket TANI_BUDIDAYA pada grocery_store -> tetap nonaktif otomatis
            force_put = client_sa.put(
                f"/api/v1/superadmin/tenants/{t_koi_pub}/addons",
                json={
                    "addons": [
                        {"addon_code": "core_erp", "is_enabled": True},
                        {"addon_code": "pond_management", "is_enabled": True},
                        {"addon_code": "public_marketplace", "is_enabled": True},
                    ]
                },
                headers=hdr_sa,
            )
            assert force_put.status_code == 200, force_put.text
            forced_pond = next(
                a for a in force_put.json()["addons"] if a["addon_code"] == "pond_management"
            )
            assert forced_pond["is_enabled"] is False
            assert forced_pond["is_effectively_active"] is False

            pkg_toko = client_sa.post(
                f"/api/superadmin/tenants/{t_koi_pub}/apply-package",
                json={"plan_code": "TANI_BUDIDAYA"},
                headers=hdr_sa,
            )
            assert pkg_toko.status_code == 200, pkg_toko.text
            pkg_pond = next(
                a for a in pkg_toko.json()["addons"] if a["addon_code"] == "pond_management"
            )
            assert pkg_pond["is_effectively_active"] is False

            # 4. Switch -> palawija_farm: pond_cultivation tetap nonaktif, land_orchard aktif di registry
            sw_pal = client_sa.put(
                f"/api/superadmin/tenants/{t_koi_pub}/business-mode",
                json={"business_mode": "palawija_farm"},
                headers=hdr_sa,
            )
            assert sw_pal.status_code == 200
            reg_pal = client_koi.get("/api/v1/addons/registry").json()
            assert "land_orchard" in reg_pal["active_modules"]
            assert "pond_cultivation" not in reg_pal["active_modules"]

            # 5. Switch -> nila_farm: pond_management otomatis aktif kembali & expires_at tetap sama
            sw_nila = client_sa.put(
                f"/api/superadmin/tenants/{t_koi_pub}/business-mode",
                json={"business_mode": "nila_farm"},
                headers=hdr_sa,
            )
            assert sw_nila.status_code == 200
            addons_nila = client_koi.get("/api/v1/settings/addons").json()
            pond_nila = next(
                a for a in addons_nila["addons"] if a["addon_code"] == "pond_management"
            )
            assert pond_nila["is_enabled"] is True
            assert pond_nila["is_effectively_active"] is True
            assert pond_nila["is_relevant_for_mode"] is True

            with SessionLocal() as db:
                row_check = db.execute(
                    select(TenantAddon).where(
                        TenantAddon.tenant_id == t_koi_pub,
                        TenantAddon.addon_code == "pond_management",
                    )
                ).scalar_one()
                assert row_check.expires_at is not None
                assert abs(
                    (ensure_utc(row_check.expires_at) - ensure_utc(sentinel_exp)).total_seconds()
                ) < 5

            # 6. RBAC & Isolasi Tenant Mutlak
            forbidden_sa = client_toko.put(
                f"/api/superadmin/tenants/{t_koi_pub}/business-mode",
                json={"business_mode": "koi_farm"},
                headers=hdr_toko,
            )
            assert forbidden_sa.status_code == 403

            # 7. Uji Regresi Alur Inti pada Vendor Toko Kelontong (t_toko)
            # 7a. Anti-Rugi 2%: unit_price < 1.02 * unit_hpp ditolak 422
            bad_margin = client_toko.post(
                "/api/v1/pos/sales",
                json={
                    "client_request_id": f"rugi-{tag}",
                    "customer_name": "Pembeli Ritel",
                    "payment_method": "cash",
                    "paid_amount": "100000.00",
                    "items": [
                        {
                            "source_mode": "direct",
                            "item_name": "Beras 5kg",
                            "qty": 1,
                            "unit_hpp": "100000.00",
                            "unit_price": "101000.00",
                        }
                    ],
                },
                headers=hdr_toko,
            )
            assert bad_margin.status_code == 422, bad_margin.text

            # 7b. Float money ditolak 422
            bad_float = client_toko.post(
                "/api/v1/pos/sales",
                json={
                    "client_request_id": f"flt-{tag}",
                    "customer_name": "Pembeli Float",
                    "payment_method": "cash",
                    "paid_amount": "150000.00",
                    "items": [
                        {
                            "source_mode": "direct",
                            "item_name": "Gula Pasir",
                            "qty": 1,
                            "unit_hpp": "10000.00",
                            "unit_price": 15000.5,
                        }
                    ],
                },
                headers=hdr_toko,
            )
            assert bad_float.status_code == 422

            # 7c. POS Sale sukses + Jurnal SAK seimbang
            ok_sale = client_toko.post(
                "/api/v1/pos/sales",
                json={
                    "client_request_id": f"pos-{tag}",
                    "customer_name": "Pelanggan Kelontong",
                    "payment_method": "cash",
                    "shipping_fee": "15000.00",
                    "paid_amount": "165000.00",
                    "items": [
                        {
                            "source_mode": "direct",
                            "item_name": "Minyak Goreng 2L",
                            "qty": 3,
                            "unit_hpp": "30000.00",
                            "unit_price": "50000.00",
                        }
                    ],
                },
                headers=hdr_toko,
            )
            assert ok_sale.status_code == 201, ok_sale.text
            sale_pub = ok_sale.json()["public_id"]

            # 7d. Stock Opname sukses
            op_res = client_toko.post(
                "/api/v1/stock-opname",
                json={
                    "source_module": "warehouse",
                    "opname_date": date.today().isoformat(),
                    "notes": "Opname rutin toko kelontong 69A",
                    "client_request_id": f"opn-{tag}",
                    "items": [
                        {
                            "item_name": "Gula Pasir 1kg",
                            "physical_qty": "25.00",
                            "unit_cost": "14000.00",
                            "selling_price": "17500.00",
                            "reason": "Stok awal rak",
                        }
                    ],
                },
                headers=hdr_toko,
            )
            assert op_res.status_code == 201, op_res.text

            # 7e. Perkiraan Harga & Tagihan Pelanggan + Quick Pay
            est_res = client_toko.post(
                "/api/v1/invoices/estimates",
                json={
                    "recipient_name": "Warung Berkah",
                    "estimate_date": date.today().isoformat(),
                    "items": [
                        {
                            "item_name": "Paket Sembako",
                            "item_type": "goods",
                            "qty": "2",
                            "unit": "paket",
                            "unit_price": "125000.00",
                        }
                    ],
                },
                headers=hdr_toko,
            )
            assert est_res.status_code == 201, est_res.text

            inv_res = client_toko.post(
                "/api/v1/invoices",
                json={
                    "customer_name": "Warung Maju",
                    "invoice_date": date.today().isoformat(),
                    "billing_mode": "one_time",
                    "items": [
                        {
                            "item_name": "Beras Premium 25kg",
                            "item_type": "goods",
                            "qty": "1",
                            "unit": "karung",
                            "unit_price": "350000.00",
                        }
                    ],
                },
                headers=hdr_toko,
            )
            assert inv_res.status_code == 201, inv_res.text
            inv_pub = inv_res.json()["public_id"]

            pay_res = client_toko.patch(
                f"/api/v1/invoices/{inv_pub}/pay",
                json={"amount": "350000.00", "payment_method": "cash"},
                headers=hdr_toko,
            )
            assert pay_res.status_code == 200, pay_res.text
            assert pay_res.json()["status"] == "paid"

            # Cek isolasi silang: tenant koi tidak boleh akses invoice atau sale milik tenant toko
            cross_inv = client_koi.get(f"/api/v1/invoices/{inv_pub}")
            assert cross_inv.status_code == 404
            cross_sale = client_koi.get(f"/api/v1/pos/sales/{sale_pub}")
            assert cross_sale.status_code == 404

            # 7f. Piutang & Status AI Rekap
            rec_res = client_toko.get("/api/v1/finance/receivables")
            assert rec_res.status_code == 200
            ai_res = client_toko.get("/api/v1/ai-recaps/status")
            assert ai_res.status_code == 200

            # 7g. TTD Basah + Ekspor PDF A4 (Profit/Loss & CashFlow)
            sig_res = client_toko.post(
                "/api/v1/settings/signature/draw",
                json={"image_data_url": _make_sig_data_url((10, 110, 189))},
                headers=hdr_toko,
            )
            assert sig_res.status_code == 200
            sig_url = sig_res.json()["owner_signature_url"]
            assert sig_url
            uploaded_paths.append(sig_url.lstrip("/"))

            pl_pdf = client_toko.get("/api/v1/reports/export-pdf/profit_loss")
            assert pl_pdf.status_code == 200
            assert pl_pdf.content.startswith(b"%PDF-1.4")
            assert b"/Subtype /Image" in pl_pdf.content
            assert b"Mengetahui / Disahkan oleh," in _extract_pdf_streams(pl_pdf.content)

            cf_pdf = client_toko.get("/api/v1/finance/cashflow/export-pdf")
            assert cf_pdf.status_code == 200
            assert cf_pdf.content.startswith(b"%PDF-1.4")
            assert b"/Subtype /Image" in cf_pdf.content

            # 7h. Pastikan semua Jurnal SAK tenant toko seimbang (Debit == Kredit)
            with SessionLocal() as db:
                entries = db.execute(
                    select(JournalEntry).where(JournalEntry.tenant_id == t_toko_pub)
                ).scalars().all()
                assert len(entries) >= 1
                for je in entries:
                    lines = db.execute(
                        select(JournalLine).where(JournalLine.journal_entry_id == je.id)
                    ).scalars().all()
                    sum_d = sum((Decimal(str(ln.debit)) for ln in lines), Decimal("0.00"))
                    sum_k = sum((Decimal(str(ln.credit)) for ln in lines), Decimal("0.00"))
                    assert sum_d == sum_k, f"Jurnal tidak seimbang: {sum_d} vs {sum_k}"

        print("[TASK_69A] Add-on sync per business_mode, history preservation, RBAC/Tenant isolation, Decimal(18,2), & full core regression LULUS 100%.")
        return 0
    finally:
        for p in uploaded_paths:
            try:
                delete_uploaded_media_file(p)
            except Exception:
                pass
        with SessionLocal() as db:
            _cleanup_tenant(db, t_koi_pub)
            _cleanup_tenant(db, t_toko_pub)
            db.execute(delete(User).where(User.identifier == sa_id))
            db.commit()


if __name__ == "__main__":
    raise SystemExit(main())
