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
from app.models.customer_recurring import Customer  # noqa: E402
from app.models.customer_invoice import (  # noqa: E402
    CustomerInvoice,
    CustomerInvoiceItem,
    CustomerInvoicePayment,
)
from app.models.pond_warehouse import PondWarehouse  # noqa: E402
from app.models.price_estimate import PriceEstimate, PriceEstimateItem  # noqa: E402
from app.models.refresh_token import RefreshToken  # noqa: E402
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
from app.services.security_utils import hash_password, utcnow  # noqa: E402

ALL_REPORT_TYPES = (
    "profit_loss",
    "balance_sheet",
    "general_ledger",
    "cash_flow",
    "tax_summary",
    "analytics_report",
    "expenses",
    "incomes",
    "receivables",
    "recurring_incomes",
    "recurring_expenses",
)


def _make_sig_data_url(rgb: tuple) -> str:
    img = Image.new("RGBA", (200, 72), (255, 255, 255, 0))
    for x in range(18, 180):
        img.putpixel((x, 34), (*rgb, 255))
        img.putpixel((x, 35), (*rgb, 255))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return f"data:image/png;base64,{base64.b64encode(buf.getvalue()).decode('ascii')}"


def _extract_pdf_streams(pdf_bytes: bytes) -> bytes:
    """Dekompresi stream FlateDecode dari PDF 1.4 untuk memverifikasi teks/operator PDF."""
    chunks: List[bytes] = [pdf_bytes]
    for raw_stream in re.findall(rb"stream\r?\n(.*?)\r?\nendstream", pdf_bytes, flags=re.S):
        try:
            chunks.append(zlib.decompress(raw_stream))
        except Exception:
            chunks.append(raw_stream)
    return b"\n".join(chunks)


def _login_and_csrf(client: TestClient, identifier: str, pin: str) -> Dict[str, str]:
    res = client.post("/api/v1/auth/login", json={"identifier": identifier, "pin": pin})
    assert res.status_code == 200, f"Login gagal: {res.status_code} {res.text}"
    csrf_cookie = client.cookies.get("XSRF-TOKEN") or ""
    assert csrf_cookie, "Cookie CSRF tidak ditemukan."
    return {"X-CSRF-Token": csrf_cookie}


def main() -> int:
    init_db()
    tag = uuid.uuid4().hex[:8]
    tenant_a_pub = f"t65b-{tag}"
    tenant_b_pub = f"t65c-{tag}"
    owner_a_id = f"own65b-a-{tag}@test.local"
    staff_a_id = f"stf65b-a-{tag}@test.local"
    owner_b_id = f"own65b-b-{tag}@test.local"
    pin_code = "656599"
    uploaded_paths: List[str] = []

    with SessionLocal() as db:
        now = utcnow()
        t_a = Tenant(
            public_id=tenant_a_pub,
            name=f"Koi Formal {tag}",
            slug=f"koi-formal-{tag}",
            farm_address="Jl. PDF Formal No. 65",
            store_city="Tulungagung",
            phone_wa="081265006500",
            subscription_plan="PRO",
            subscription_status="AKTIF",
            subscription_start_at=now - timedelta(days=1),
            subscription_expires_at=now + timedelta(days=30),
            max_branches=5,
        )
        t_b = Tenant(
            public_id=tenant_b_pub,
            name=f"Koi Polos {tag}",
            slug=f"koi-polos-{tag}",
            subscription_plan="BASIC",
            subscription_status="AKTIF",
            subscription_start_at=now - timedelta(days=1),
            subscription_expires_at=now + timedelta(days=30),
            max_branches=2,
        )
        db.add_all([t_a, t_b])
        db.flush()

        for t_obj in (t_a, t_b):
            ensure_tenant_addons(db, t_obj)
            ensure_default_roles(db, t_obj.public_id)
            ensure_tenant_coa(db, t_obj.public_id)

        br_a = Branch(tenant_id=tenant_a_pub, name="Outlet Formal A", is_main=True, is_active=True)
        br_b = Branch(tenant_id=tenant_b_pub, name="Outlet Polos B", is_main=True, is_active=True)
        db.add_all([br_a, br_b])
        db.flush()
        get_or_create_default_warehouse(db, tenant_a_pub, branch_id=br_a.public_id)
        get_or_create_default_warehouse(db, tenant_b_pub, branch_id=br_b.public_id)

        role_admin_a = db.execute(
            select(TenantRole).where(
                TenantRole.tenant_id == tenant_a_pub, TenantRole.name == "Admin"
            )
        ).scalar_one_or_none()

        u_owner_a = User(
            tenant_id=tenant_a_pub,
            branch_id=br_a.public_id,
            full_name=f"Haji Owner {tag}",
            identifier=owner_a_id,
            email=owner_a_id,
            password_hash=hash_password(pin_code),
            pin_hash=hash_password(pin_code),
            role="owner",
            is_active=True,
        )
        u_staff_a = User(
            tenant_id=tenant_a_pub,
            branch_id=br_a.public_id,
            full_name=f"Kasir Staff {tag}",
            identifier=staff_a_id,
            email=staff_a_id,
            password_hash=hash_password(pin_code),
            pin_hash=hash_password(pin_code),
            role="branch_admin",
            custom_role_id=role_admin_a.id if role_admin_a else None,
            is_active=True,
        )
        u_owner_b = User(
            tenant_id=tenant_b_pub,
            branch_id=br_b.public_id,
            full_name=f"Owner B {tag}",
            identifier=owner_b_id,
            email=owner_b_id,
            password_hash=hash_password(pin_code),
            pin_hash=hash_password(pin_code),
            role="owner",
            is_active=True,
        )
        db.add_all([u_owner_a, u_staff_a, u_owner_b])
        db.commit()
        staff_pub_id = u_staff_a.public_id

    try:
        with TestClient(app) as client_owner, TestClient(app) as client_staff, TestClient(app) as client_b:
            hdr_owner = _login_and_csrf(client_owner, owner_a_id, pin_code)
            hdr_staff = _login_and_csrf(client_staff, staff_a_id, pin_code)
            _login_and_csrf(client_b, owner_b_id, pin_code)

            # 1. Owner A simpan TTD Basah
            res_sig = client_owner.post(
                "/api/v1/settings/signature/draw",
                json={"image_data_url": _make_sig_data_url((6, 58, 94))},
                headers=hdr_owner,
            )
            assert res_sig.status_code == 200
            owner_sig_url = res_sig.json().get("owner_signature_url")
            assert owner_sig_url
            uploaded_paths.append(owner_sig_url.lstrip("/"))

            # 2. Staf A (belum punya TTD) buat POS, Invoice, Perkiraan Harga -> signer_info fallback ke Owner
            pos_res = client_staff.post(
                "/api/v1/pos/sales",
                json={
                    "client_request_id": f"pos-{tag}",
                    "customer_name": "Pelanggan Koi Formal",
                    "payment_method": "cash",
                    "paid_amount": "500000.00",
                    "items": [
                        {
                            "source_mode": "direct",
                            "item_name": "Koi Showa 35cm",
                            "qty": 1,
                            "unit_hpp": "250000.00",
                            "unit_price": "500000.00",
                        }
                    ],
                },
                headers=hdr_staff,
            )
            assert pos_res.status_code == 201, f"POS gagal: {pos_res.text}"
            pos_signer = pos_res.json().get("signer_info") or {}
            assert pos_signer.get("is_fallback_owner") is True
            assert pos_signer.get("signature_url") == owner_sig_url
            assert f"Haji Owner {tag}" in (pos_signer.get("signer_name") or "")

            est_res = client_staff.post(
                "/api/v1/invoices/estimates",
                json={
                    "recipient_name": "Calon Pembeli Kolam",
                    "estimate_date": date.today().isoformat(),
                    "items": [
                        {
                            "item_name": "Paket Koi Pilihan",
                            "item_type": "goods",
                            "qty": "2",
                            "unit": "ekor",
                            "unit_price": "350000",
                        }
                    ],
                },
                headers=hdr_staff,
            )
            assert est_res.status_code == 201, f"Estimate gagal: {est_res.text}"
            est_pub = est_res.json()["public_id"]
            assert est_res.json()["signer_info"]["is_fallback_owner"] is True
            assert est_res.json()["signer_info"]["signature_url"] == owner_sig_url

            inv_res = client_staff.post(
                "/api/v1/invoices",
                json={
                    "customer_name": "Pembeli Invoice Resmi",
                    "invoice_date": date.today().isoformat(),
                    "billing_mode": "one_time",
                    "items": [
                        {
                            "item_name": "Jasa Filter Kolam",
                            "item_type": "service",
                            "qty": "1",
                            "unit": "paket",
                            "unit_price": "750000",
                        }
                    ],
                },
                headers=hdr_staff,
            )
            assert inv_res.status_code == 201, f"Invoice gagal: {inv_res.text}"
            inv_pub = inv_res.json()["public_id"]
            assert inv_res.json()["signer_info"]["is_fallback_owner"] is True
            assert inv_res.json()["signer_info"]["signature_url"] == owner_sig_url

            # 3. Semua 11 report PDF A4 + CashFlow saat diakses Staf A tanpa TTD -> pakai TTD Owner
            for rtype in ALL_REPORT_TYPES:
                rpdf = client_staff.get(f"/api/v1/reports/export-pdf/{rtype}")
                assert rpdf.status_code == 200, f"PDF {rtype} gagal: {rpdf.status_code}"
                assert rpdf.content.startswith(b"%PDF-1.4")
                assert b"/Subtype /Image" in rpdf.content
                decoded = _extract_pdf_streams(rpdf.content)
                assert b"Mengetahui / Disahkan oleh," in decoded, f"Missing signature header in {rtype}"
                assert f"Haji Owner {tag}".encode("latin-1") in decoded, f"Missing owner fallback name in {rtype}"

            cf_pdf = client_staff.get("/api/v1/finance/cashflow/export-pdf")
            assert cf_pdf.status_code == 200
            assert b"/Subtype /Image" in cf_pdf.content
            assert b"Mengetahui / Disahkan oleh," in _extract_pdf_streams(cf_pdf.content)

            # 4. Staf A buat TTD Basah sendiri -> PDF & dokumen beralih ke TTD Staf A
            stf_sig_res = client_owner.post(
                f"/api/v1/settings/team/{staff_pub_id}/signature/draw",
                json={"image_data_url": _make_sig_data_url((10, 110, 189))},
                headers=hdr_owner,
            )
            assert stf_sig_res.status_code == 200
            stf_sig_url = stf_sig_res.json().get("signature_url")
            assert stf_sig_url and stf_sig_url != owner_sig_url
            uploaded_paths.append(stf_sig_url.lstrip("/"))

            pl_staff_pdf = client_staff.get("/api/v1/reports/export-pdf/profit_loss")
            assert pl_staff_pdf.status_code == 200
            assert f"Kasir Staff {tag}".encode("latin-1") in _extract_pdf_streams(pl_staff_pdf.content)

            est_detail = client_staff.get(f"/api/v1/invoices/estimates/{est_pub}")
            assert est_detail.status_code == 200
            assert est_detail.json()["signer_info"]["is_fallback_owner"] is False
            assert est_detail.json()["signer_info"]["signature_url"] == stf_sig_url

            inv_detail = client_staff.get(f"/api/v1/invoices/{inv_pub}")
            assert inv_detail.status_code == 200
            assert inv_detail.json()["signer_info"]["is_fallback_owner"] is False
            assert inv_detail.json()["signer_info"]["signature_url"] == stf_sig_url

            # 5. Tenant B (tanpa TTD) tetap cetak PDF A4 formal bersih tanpa bocor gambar Tenant A
            clean_pdf = client_b.get("/api/v1/reports/export-pdf/balance_sheet")
            assert clean_pdf.status_code == 200
            assert clean_pdf.content.startswith(b"%PDF-1.4")
            assert b"/Subtype /Image" not in clean_pdf.content
            assert b"Mengetahui / Disahkan oleh," in _extract_pdf_streams(clean_pdf.content)

        print("[TASK_65B] 11 PDF SAK A4 + CashFlow + POS + Invoice + Estimate + Dynamic/Fallback Signature LULUS 100%.")
        return 0
    finally:
        for p in uploaded_paths:
            try:
                delete_uploaded_media_file(p)
            except Exception:
                pass
        with SessionLocal() as db:
            for tid in (tenant_a_pub, tenant_b_pub):
                je_ids = [
                    r[0]
                    for r in db.execute(
                        select(JournalEntry.id).where(JournalEntry.tenant_id == tid)
                    ).all()
                ]
                if je_ids:
                    db.execute(delete(JournalLine).where(JournalLine.journal_entry_id.in_(je_ids)))
                db.execute(delete(JournalEntry).where(JournalEntry.tenant_id == tid))
                est_ids = db.execute(select(PriceEstimate.id).where(PriceEstimate.tenant_id == tid)).scalars().all()
                if est_ids:
                    db.execute(delete(PriceEstimateItem).where(PriceEstimateItem.estimate_id.in_(est_ids)))
                db.execute(delete(PriceEstimate).where(PriceEstimate.tenant_id == tid))
                inv_ids = db.execute(select(CustomerInvoice.id).where(CustomerInvoice.tenant_id == tid)).scalars().all()
                if inv_ids:
                    db.execute(delete(CustomerInvoicePayment).where(CustomerInvoicePayment.invoice_id.in_(inv_ids)))
                    db.execute(delete(CustomerInvoiceItem).where(CustomerInvoiceItem.invoice_id.in_(inv_ids)))
                db.execute(delete(CustomerInvoice).where(CustomerInvoice.tenant_id == tid))
                sale_ids = db.execute(select(SalesTransaction.id).where(SalesTransaction.tenant_id == tid)).scalars().all()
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
            db.commit()


if __name__ == "__main__":
    raise SystemExit(main())
