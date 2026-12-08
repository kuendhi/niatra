import io
import shutil
import sys
import uuid
from datetime import date
from decimal import Decimal
from pathlib import Path
from typing import Dict

from dotenv import load_dotenv
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy import delete, select

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))
load_dotenv(BACKEND_DIR / ".env")

from app.core.database import SessionLocal  # noqa: E402
from app.core.init_db import init_db  # noqa: E402
from app.main import app  # noqa: E402
from app.models.accounting import ChartOfAccount, JournalEntry, JournalLine  # noqa: E402
from app.models.audit_log import AuditLog  # noqa: E402
from app.models.branch import Branch  # noqa: E402
from app.models.customer_invoice import (  # noqa: E402
    CustomerInvoice,
    CustomerInvoiceItem,
    CustomerInvoicePayment,
)
from app.models.customer_recurring import Customer  # noqa: E402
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
from app.services.accounting_service import ensure_tenant_coa  # noqa: E402
from app.services.entitlement_service import ensure_default_roles, ensure_tenant_addons  # noqa: E402
from app.services.inventory_service import get_or_create_default_warehouse  # noqa: E402
from app.services.media_service import BRANDING_UPLOADS_DIR  # noqa: E402
from app.services.security_utils import hash_password, utcnow  # noqa: E402


def _login_and_csrf(client: TestClient, identifier: str, pin: str) -> Dict[str, str]:
    res = client.post("/api/v1/auth/login", json={"identifier": identifier, "pin": pin})
    assert res.status_code == 200, f"Login gagal ({identifier}): {res.status_code} {res.text}"
    csrf = client.cookies.get("XSRF-TOKEN") or ""
    assert csrf, "Cookie XSRF-TOKEN tidak ditemukan."
    return {"X-CSRF-Token": csrf}


def _cleanup_tenant(db, tid: str) -> None:
    db.execute(delete(CustomerInvoicePayment).where(CustomerInvoicePayment.tenant_id == tid))
    db.execute(delete(CustomerInvoiceItem).where(CustomerInvoiceItem.tenant_id == tid))
    db.execute(delete(CustomerInvoice).where(CustomerInvoice.tenant_id == tid))
    db.execute(delete(Customer).where(Customer.tenant_id == tid))
    db.execute(delete(JournalLine).where(JournalLine.tenant_id == tid))
    db.execute(delete(JournalEntry).where(JournalEntry.tenant_id == tid))
    db.execute(delete(ChartOfAccount).where(ChartOfAccount.tenant_id == tid))
    db.execute(delete(AuditLog).where(AuditLog.tenant_id == tid))
    uids = db.execute(select(User.id).where(User.tenant_id == tid)).scalars().all()
    if uids:
        db.execute(delete(RefreshToken).where(RefreshToken.user_id.in_(uids)))
    db.execute(delete(TenantSetting).where(TenantSetting.tenant_id == tid))
    db.execute(delete(TenantRolePermission).where(TenantRolePermission.tenant_id == tid))
    db.execute(delete(TenantRole).where(TenantRole.tenant_id == tid))
    db.execute(delete(TenantAddon).where(TenantAddon.tenant_id == tid))
    db.execute(delete(PondWarehouse).where(PondWarehouse.tenant_id == tid))
    db.execute(delete(User).where(User.tenant_id == tid))
    db.execute(delete(Branch).where(Branch.tenant_id == tid))
    db.execute(delete(Tenant).where(Tenant.public_id == tid))
    db.commit()


def main() -> int:
    init_db()
    tag = uuid.uuid4().hex[:8]
    t_a_pub = str(uuid.uuid4())
    t_b_pub = str(uuid.uuid4())
    pin = "135790"
    email_a = f"owner-93a-{tag}@niatra.local"
    email_b = f"owner-b-93a-{tag}@niatra.local"

    logo_dir = BRANDING_UPLOADS_DIR / t_a_pub
    logo_dir.mkdir(parents=True, exist_ok=True)
    logo_file = logo_dir / f"logo-93a-{tag}.webp"
    qris_file = logo_dir / f"qris-93a-{tag}.webp"

    try:
        # Bangkitkan aset WebP asli untuk logo outlet & QRIS
        img_logo = Image.new("RGB", (96, 96), (10, 110, 189))
        buf_logo = io.BytesIO()
        img_logo.save(buf_logo, format="WEBP")
        logo_file.write_bytes(buf_logo.getvalue())

        img_qris = Image.new("RGB", (96, 96), (6, 58, 94))
        buf_qris = io.BytesIO()
        img_qris.save(buf_qris, format="WEBP")
        qris_file.write_bytes(buf_qris.getvalue())

        logo_rel = f"/api/uploads/branding/{t_a_pub}/{logo_file.name}"
        qris_rel = f"/api/uploads/branding/{t_a_pub}/{qris_file.name}"

        with SessionLocal() as db:
            now = utcnow()
            t_a = Tenant(
                public_id=t_a_pub,
                name=f"Farm LogoQR 93A {tag}",
                slug=f"farm-93a-{tag}",
                logo_path=logo_rel,
                subscription_plan="PRO",
                subscription_status="AKTIF",
                subscription_start_at=now,
                subscription_expires_at=now.replace(year=2030),
                max_branches=3,
            )
            t_b = Tenant(
                public_id=t_b_pub,
                name=f"Farm B 93A {tag}",
                slug=f"farm-b-93a-{tag}",
                subscription_plan="PRO",
                subscription_status="AKTIF",
                subscription_start_at=now,
                subscription_expires_at=now.replace(year=2030),
                max_branches=3,
            )
            db.add_all([t_a, t_b])
            db.flush()

            br_a = Branch(
                tenant_id=t_a_pub,
                name="Outlet Logo 93A",
                logo_path=logo_rel,
                is_main=True,
                is_active=True,
            )
            br_b = Branch(tenant_id=t_b_pub, name="Outlet B 93A", is_main=True, is_active=True)
            db.add_all([br_a, br_b])
            db.flush()

            ensure_tenant_coa(db, t_a_pub)
            ensure_tenant_coa(db, t_b_pub)
            ensure_tenant_addons(db, t_a)
            ensure_tenant_addons(db, t_b)
            roles_a = ensure_default_roles(db, t_a_pub)
            roles_b = ensure_default_roles(db, t_b_pub)
            get_or_create_default_warehouse(db, t_a_pub, br_a.public_id)
            get_or_create_default_warehouse(db, t_b_pub, br_b.public_id)

            db.add(
                TenantSetting(
                    tenant_id=t_a_pub,
                    qris_image_path=qris_rel,
                    receipt_show_logo=True,
                )
            )
            pin_hash = hash_password(pin)
            u_a = User(
                tenant_id=t_a_pub,
                branch_id=br_a.public_id,
                custom_role_id=next((r.id for r in roles_a if r.is_system_owner), None),
                full_name="Owner 93A",
                identifier=email_a,
                email=email_a,
                password_hash=pin_hash,
                pin_hash=pin_hash,
                role="owner",
                is_active=True,
            )
            u_b = User(
                tenant_id=t_b_pub,
                branch_id=br_b.public_id,
                custom_role_id=next((r.id for r in roles_b if r.is_system_owner), None),
                full_name="Owner B 93A",
                identifier=email_b,
                email=email_b,
                password_hash=pin_hash,
                pin_hash=pin_hash,
                role="owner",
                is_active=True,
            )
            db.add_all([u_a, u_b])
            db.commit()

        with TestClient(app) as client_a, TestClient(app) as client_b:
            hdr_a = _login_and_csrf(client_a, email_a, pin)
            _login_and_csrf(client_b, email_b, pin)

            # 1. Media /api/uploads dan /uploads mengembalikan CORP cross-origin agar PDF canvas tidak diblokir browser
            res_logo = client_a.get(
                logo_rel,
                headers={"Origin": "http://localhost:5173"},
            )
            assert res_logo.status_code == 200, res_logo.text
            assert res_logo.headers.get("cross-origin-resource-policy") == "cross-origin"
            assert res_logo.headers.get("content-type") == "image/webp"

            res_qris = client_a.get(f"/uploads/branding/{t_a_pub}/{qris_file.name}")
            assert res_qris.status_code == 200
            assert res_qris.headers.get("cross-origin-resource-policy") == "cross-origin"

            # Path traversal harus diblokir
            trav = client_a.get("/api/uploads/../../.env")
            assert trav.status_code in (400, 404)

            # 2. Bootstrap POS menyediakan logo_url & qris_image_url milik tenant A
            boot = client_a.get("/api/v1/pos/bootstrap")
            assert boot.status_code == 200, boot.text
            boot_json = boot.json()
            assert boot_json["settings"]["logo_url"] == logo_rel
            assert boot_json["settings"]["qris_image_url"] == qris_rel

            # 3. Buat invoice & verifikasi isolasi tenant serta invoice_no (untuk QR) tersedia
            inv_res = client_a.post(
                "/api/v1/invoices",
                headers=hdr_a,
                json={
                    "customer_name": "Pak Darmawan 93A",
                    "invoice_date": date(2026, 12, 8).isoformat(),
                    "billing_mode": "one_time",
                    "initial_paid_amount": "0.00",
                    "items": [
                        {
                            "item_name": f"Jasa Kolam 93A {tag}",
                            "item_type": "service",
                            "qty": "1.00",
                            "unit": "paket",
                            "unit_price": "250000.00",
                        }
                    ],
                },
            )
            assert inv_res.status_code == 201, inv_res.text
            inv = inv_res.json()
            assert inv["invoice_no"]
            assert Decimal(inv["total_amount"]) == Decimal("250000.00")

            # Tenant B tidak boleh mengakses invoice tenant A
            b_get = client_b.get(f"/api/v1/invoices/{inv['public_id']}")
            assert b_get.status_code == 404, b_get.text

        print("ALL TASK_93A CHECKS PASSED!")
        return 0
    finally:
        shutil.rmtree(logo_dir, ignore_errors=True)
        with SessionLocal() as db:
            _cleanup_tenant(db, t_a_pub)
            _cleanup_tenant(db, t_b_pub)


if __name__ == "__main__":
    raise SystemExit(main())
