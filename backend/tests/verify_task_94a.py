import base64
import io
import json
import shutil
import sys
import uuid
from datetime import date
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
from app.services.media_service import SIGNATURE_UPLOADS_DIR  # noqa: E402
from app.services.security_utils import hash_password, utcnow  # noqa: E402


def _make_png_data_url(rgb: tuple) -> str:
    img = Image.new("RGBA", (180, 72), (0, 0, 0, 0))
    for x in range(20, 160):
        img.putpixel((x, 36), (*rgb, 255))
        img.putpixel((x, 37), (*rgb, 255))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    return f"data:image/png;base64,{b64}"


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
    pin = "246810"
    email_owner_a = f"owner-94a-{tag}@niatra.local"
    email_staff_a = f"staff-94a-{tag}@niatra.local"
    email_owner_b = f"owner-b-94a-{tag}@niatra.local"

    try:
        with SessionLocal() as db:
            now = utcnow()
            t_a = Tenant(
                public_id=t_a_pub,
                name=f"Farm QR 94A {tag}",
                slug=f"farm-94a-{tag}",
                subscription_plan="PRO",
                subscription_status="AKTIF",
                subscription_start_at=now,
                subscription_expires_at=now.replace(year=2030),
                max_branches=5,
            )
            t_b = Tenant(
                public_id=t_b_pub,
                name=f"Farm B 94A {tag}",
                slug=f"farm-b-94a-{tag}",
                subscription_plan="PRO",
                subscription_status="AKTIF",
                subscription_start_at=now,
                subscription_expires_at=now.replace(year=2030),
                max_branches=3,
            )
            db.add_all([t_a, t_b])
            db.flush()

            br_a1 = Branch(tenant_id=t_a_pub, name="Cabang A1", is_main=True, is_active=True)
            br_b1 = Branch(tenant_id=t_b_pub, name="Cabang B1", is_main=True, is_active=True)
            db.add_all([br_a1, br_b1])
            db.flush()

            ensure_tenant_coa(db, t_a_pub)
            ensure_tenant_coa(db, t_b_pub)
            ensure_tenant_addons(db, t_a)
            ensure_tenant_addons(db, t_b)
            roles_a = ensure_default_roles(db, t_a_pub)
            roles_b = ensure_default_roles(db, t_b_pub)
            get_or_create_default_warehouse(db, t_a_pub, br_a1.public_id)
            get_or_create_default_warehouse(db, t_b_pub, br_b1.public_id)

            staff_role = TenantRole(
                tenant_id=t_a_pub,
                name=f"Kasir 94A {tag}",
                slug=f"kasir-94a-{tag}",
                is_system_owner=False,
                is_active=True,
            )
            db.add(staff_role)
            db.flush()
            db.add_all(
                [
                    TenantRolePermission(
                        tenant_id=t_a_pub,
                        role_id=staff_role.id,
                        module_code="pos",
                        can_view=True,
                        can_create_edit=True,
                        can_delete=False,
                        can_view_cost=False,
                    ),
                    TenantRolePermission(
                        tenant_id=t_a_pub,
                        role_id=staff_role.id,
                        module_code="finance_sak",
                        can_view=True,
                        can_create_edit=True,
                        can_delete=False,
                        can_view_cost=False,
                    ),
                    TenantRolePermission(
                        tenant_id=t_a_pub,
                        role_id=staff_role.id,
                        module_code="settings",
                        can_view=True,
                        can_create_edit=False,
                        can_delete=False,
                        can_view_cost=False,
                    ),
                ]
            )

            pin_hash = hash_password(pin)
            u_owner_a = User(
                tenant_id=t_a_pub,
                branch_id=br_a1.public_id,
                custom_role_id=next((r.id for r in roles_a if r.is_system_owner), None),
                full_name="Pemilik 94A",
                identifier=email_owner_a,
                email=email_owner_a,
                password_hash=pin_hash,
                pin_hash=pin_hash,
                role="owner",
                is_active=True,
            )
            u_staff_a = User(
                tenant_id=t_a_pub,
                branch_id=br_a1.public_id,
                custom_role_id=staff_role.id,
                full_name="Staf 94A",
                identifier=email_staff_a,
                email=email_staff_a,
                password_hash=pin_hash,
                pin_hash=pin_hash,
                role="staff",
                is_active=True,
            )
            u_owner_b = User(
                tenant_id=t_b_pub,
                branch_id=br_b1.public_id,
                custom_role_id=next((r.id for r in roles_b if r.is_system_owner), None),
                full_name="Pemilik B 94A",
                identifier=email_owner_b,
                email=email_owner_b,
                password_hash=pin_hash,
                pin_hash=pin_hash,
                role="owner",
                is_active=True,
            )
            db.add_all([u_owner_a, u_staff_a, u_owner_b])
            db.commit()

            br_a1_pub = br_a1.public_id
            br_b1_pub = br_b1.public_id
            u_owner_b_pub = u_owner_b.public_id

        with (
            TestClient(app) as client_owner,
            TestClient(app) as client_staff,
            TestClient(app) as client_public,
        ):
            hdr_owner = _login_and_csrf(client_owner, email_owner_a, pin)
            hdr_staff = _login_and_csrf(client_staff, email_staff_a, pin)

            # 1. Kondisi awal: baik Owner maupun Staf belum punya TTD -> missing_signature
            ov_empty = client_staff.get("/api/v1/settings/signatures")
            assert ov_empty.status_code == 200, ov_empty.text
            ov_empty_j = ov_empty.json()
            assert ov_empty_j["owner_configured"] is False
            assert ov_empty_j["missing_signature"] is True
            assert ov_empty_j["effective_current_user"]["signature_status"] == "missing_signature"
            assert ov_empty_j["effective_current_user"]["missing_signature"] is True

            # Staf buat invoice saat kedua TTD kosong
            inv1_res = client_staff.post(
                "/api/v1/invoices",
                headers=hdr_staff,
                json={
                    "customer_name": "Pak Rahman 94A",
                    "invoice_date": date(2026, 12, 8).isoformat(),
                    "billing_mode": "one_time",
                    "items": [
                        {
                            "item_name": f"Pakan Koi 94A {tag}",
                            "item_type": "service",
                            "qty": "1.00",
                            "unit": "paket",
                            "unit_price": "150000.00",
                        }
                    ],
                },
            )
            assert inv1_res.status_code == 201, inv1_res.text
            inv1 = inv1_res.json()
            sig1 = inv1["signer_info"]
            assert sig1["signature_status"] == "missing_signature"
            assert sig1["missing_signature"] is True
            tok1 = sig1["qr_token"]
            assert tok1 and t_a_pub not in tok1

            pub_missing = client_public.get(f"/api/public/signature/verify?token={tok1}")
            assert pub_missing.status_code == 200, pub_missing.text
            pm = pub_missing.json()
            assert pm["valid"] is False
            assert pm["status"] == "missing_signature"
            assert pm["is_encrypted"] is True
            assert pm["is_official"] is False

            # 2. Owner menyimpan TTD basah di Setting -> Staf otomatis memakai fallback Owner resmi!
            save_owner_sig = client_owner.post(
                "/api/v1/settings/signature/draw",
                headers=hdr_owner,
                json={"image_data_url": _make_png_data_url((6, 58, 94))},
            )
            assert save_owner_sig.status_code == 200, save_owner_sig.text

            ov_fb = client_staff.get(f"/api/v1/settings/signatures?branch_public_id={br_a1_pub}")
            assert ov_fb.status_code == 200, ov_fb.text
            ov_fb_j = ov_fb.json()
            assert ov_fb_j["owner_configured"] is True
            assert ov_fb_j["missing_signature"] is False
            assert ov_fb_j["branch_name"] == "Cabang A1"
            assert ov_fb_j["effective_current_user"]["signature_status"] == "fallback_owner"
            assert ov_fb_j["effective_current_user"]["is_fallback_owner"] is True
            assert ov_fb_j["effective_current_user"]["missing_signature"] is False
            assert ov_fb_j["effective_current_user"]["signature_url"]

            # Ambil detail invoice yang sama -> sekarang otomatis terisi fallback TTD Owner + QR valid!
            inv1_fb = client_staff.get(f"/api/v1/invoices/{inv1['public_id']}").json()
            sig_fb = inv1_fb["signer_info"]
            assert sig_fb["signature_status"] == "fallback_owner"
            assert sig_fb["is_fallback_owner"] is True
            assert sig_fb["missing_signature"] is False
            assert sig_fb["signer_name"] == "Pemilik 94A"
            tok_fb = sig_fb["qr_token"]
            assert tok_fb and t_a_pub not in tok_fb
            assert "/verify-signature?token=" in (sig_fb["qr_verify_url"] or "")

            # Endpoint publik (tanpa login) scan QR fallback Owner -> VALID, RESMI, SAH, TERENKRIPSI!
            pub_fb = client_public.get(f"/api/public/signature/verify?token={tok_fb}")
            assert pub_fb.status_code == 200, pub_fb.text
            pf = pub_fb.json()
            assert pf["valid"] is True
            assert pf["status"] == "valid"
            assert pf["is_official"] is True
            assert pf["is_legal"] is True
            assert pf["is_encrypted"] is True
            assert pf["is_fallback_owner"] is True
            assert pf["signer_name"] == "Pemilik 94A"
            assert pf["business_name"] == f"Farm QR 94A {tag}"
            assert pf["document_number"] == inv1["invoice_no"]
            assert t_a_pub not in json.dumps(pf)

            # 3. Staf menyimpan TTD pribadinya sendiri -> memakai TTD Staf (bukan fallback)
            save_staff_sig = client_staff.post(
                "/api/v1/account/signature/draw",
                headers=hdr_staff,
                json={"image_data_url": _make_png_data_url((10, 110, 189))},
            )
            assert save_staff_sig.status_code == 200, save_staff_sig.text

            inv1_staff = client_staff.get(f"/api/v1/invoices/{inv1['public_id']}").json()
            sig_stf = inv1_staff["signer_info"]
            assert sig_stf["signature_status"] == "ready"
            assert sig_stf["is_fallback_owner"] is False
            assert sig_stf["signer_name"] == "Staf 94A"

            pub_stf = client_public.get(f"/api/public/signature/verify?token={sig_stf['qr_token']}")
            assert pub_stf.status_code == 200, pub_stf.text
            ps = pub_stf.json()
            assert ps["valid"] is True
            assert ps["is_official"] is True
            assert ps["is_fallback_owner"] is False
            assert ps["signer_name"] == "Staf 94A"

            # 4. Token diubah / dipalsukan -> ditolak & ditandai tidak valid
            chars = list(sig_stf["qr_token"])
            chars[12] = "A" if chars[12] != "A" else "B"
            tampered_tok = "".join(chars)
            pub_bad = client_public.get(f"/api/public/signature/verify?token={tampered_tok}")
            assert pub_bad.status_code == 200, pub_bad.text
            pb = pub_bad.json()
            assert pb["valid"] is False
            assert pb["status"] == "invalid"
            assert pb["is_official"] is False
            assert pb["is_legal"] is False

            pub_fake = client_public.get("/api/public/signature/verify?token=PALSU-TOKEN-ACAK-12345")
            assert pub_fake.status_code == 200
            assert pub_fake.json()["valid"] is False
            assert pub_fake.json()["status"] == "invalid"

            # 5. Isolasi tenant_id ketat (404 lintas tenant)
            cross_branch = client_owner.get(f"/api/v1/settings/signatures?branch_public_id={br_b1_pub}")
            assert cross_branch.status_code == 404, cross_branch.text

            cross_token_req = client_owner.post(
                "/api/v1/settings/signatures/qr-token",
                headers=hdr_owner,
                json={
                    "doc_type": "customer_invoice",
                    "doc_number": "INV-TEST-CROSS",
                    "staff_user_public_id": u_owner_b_pub,
                },
            )
            assert cross_token_req.status_code == 404, cross_token_req.text

        print("ALL TASK_94A CHECKS PASSED!")
        return 0
    finally:
        shutil.rmtree(SIGNATURE_UPLOADS_DIR / t_a_pub, ignore_errors=True)
        shutil.rmtree(SIGNATURE_UPLOADS_DIR / t_b_pub, ignore_errors=True)
        with SessionLocal() as db:
            _cleanup_tenant(db, t_a_pub)
            _cleanup_tenant(db, t_b_pub)


if __name__ == "__main__":
    raise SystemExit(main())
