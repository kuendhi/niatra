import io
import json
import sys
import uuid
from datetime import timedelta
from pathlib import Path
from typing import Dict, List

from dotenv import load_dotenv
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy import delete, select

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))
load_dotenv(BACKEND_DIR / ".env")

from app.core.config import get_settings  # noqa: E402
from app.core.database import SessionLocal  # noqa: E402
from app.core.init_db import init_db  # noqa: E402
from app.main import app  # noqa: E402
from app.models.accounting import ChartOfAccount, JournalEntry, JournalLine  # noqa: E402
from app.models.audit_log import AuditLog  # noqa: E402
from app.models.branch import Branch  # noqa: E402
from app.models.core_operations import InventoryMovement  # noqa: E402
from app.models.customer_invoice import (  # noqa: E402
    CustomerInvoice,
    CustomerInvoiceItem,
    CustomerInvoicePayment,
)
from app.models.customer_recurring import Customer  # noqa: E402
from app.models.payment_account import PaymentAccount  # noqa: E402
from app.models.pond_warehouse import PondWarehouse  # noqa: E402
from app.models.refresh_token import RefreshToken  # noqa: E402
from app.models.tenant import Tenant  # noqa: E402
from app.models.tenant_entitlement import TenantAddon, TenantRole, TenantRolePermission  # noqa: E402
from app.models.tenant_integration import TenantPaymentGateway  # noqa: E402
from app.models.tenant_setting import TenantSetting  # noqa: E402
from app.models.user import User  # noqa: E402
from app.services.accounting_service import ensure_tenant_coa  # noqa: E402
from app.services.entitlement_service import ensure_default_roles, ensure_tenant_addons  # noqa: E402
from app.services.inventory_service import get_or_create_default_warehouse  # noqa: E402
from app.services.security_utils import hash_password, utcnow  # noqa: E402


def _csrf_headers(client: TestClient) -> Dict[str, str]:
    csrf = client.cookies.get("XSRF-TOKEN")
    return {"X-CSRF-Token": csrf} if csrf else {}


def _cleanup_tenant(tenant_pub: str) -> None:
    if not tenant_pub:
        return
    with SessionLocal() as db:
        uids = db.execute(select(User.id).where(User.tenant_id == tenant_pub)).scalars().all()
        if uids:
            db.execute(delete(RefreshToken).where(RefreshToken.user_id.in_(uids)))
        db.execute(delete(AuditLog).where(AuditLog.tenant_id == tenant_pub))
        db.execute(delete(CustomerInvoicePayment).where(CustomerInvoicePayment.tenant_id == tenant_pub))
        db.execute(delete(CustomerInvoiceItem).where(CustomerInvoiceItem.tenant_id == tenant_pub))
        db.execute(delete(CustomerInvoice).where(CustomerInvoice.tenant_id == tenant_pub))
        db.execute(delete(JournalLine).where(JournalLine.tenant_id == tenant_pub))
        db.execute(delete(JournalEntry).where(JournalEntry.tenant_id == tenant_pub))
        db.execute(delete(Customer).where(Customer.tenant_id == tenant_pub))
        db.execute(delete(TenantPaymentGateway).where(TenantPaymentGateway.tenant_id == tenant_pub))
        db.execute(delete(InventoryMovement).where(InventoryMovement.tenant_id == tenant_pub))
        db.execute(delete(PaymentAccount).where(PaymentAccount.tenant_id == tenant_pub))
        db.execute(delete(PondWarehouse).where(PondWarehouse.tenant_id == tenant_pub))
        db.execute(delete(TenantSetting).where(TenantSetting.tenant_id == tenant_pub))
        db.execute(delete(TenantRolePermission).where(TenantRolePermission.tenant_id == tenant_pub))
        db.execute(delete(TenantRole).where(TenantRole.tenant_id == tenant_pub))
        db.execute(delete(TenantAddon).where(TenantAddon.tenant_id == tenant_pub))
        db.execute(delete(ChartOfAccount).where(ChartOfAccount.tenant_id == tenant_pub))
        db.execute(delete(User).where(User.tenant_id == tenant_pub))
        db.execute(delete(Branch).where(Branch.tenant_id == tenant_pub))
        db.execute(delete(Tenant).where(Tenant.public_id == tenant_pub))
        db.commit()


def _create_tenant(suffix: str) -> Dict[str, str]:
    now = utcnow()
    pin_code = "525252"
    with SessionLocal() as db:
        tenant = Tenant(
            name=f"Farm PG52A {suffix}",
            slug=f"pg52a-{suffix.lower()}-{uuid.uuid4().hex[:6]}",
            store_slug=f"pg52a-store-{suffix.lower()}-{uuid.uuid4().hex[:6]}",
            phone_wa="081252525252",
            city="Blitar",
            address="Jl. Koi Digital",
            subscription_plan="BASIC",
            subscription_status="AKTIF",
            subscription_start_at=now,
            subscription_expires_at=now + timedelta(days=30),
            max_branches=1,
            is_active=True,
        )
        db.add(tenant)
        db.flush()

        branch = Branch(
            tenant_id=tenant.public_id,
            name="Cabang Utama",
            address="Blitar",
            is_main=True,
            is_active=True,
        )
        db.add(branch)
        db.flush()

        ensure_default_roles(db, tenant.public_id)
        owner_ident = f"owner52a_{suffix.lower()}_{uuid.uuid4().hex[:5]}@niatra.test"
        owner = User(
            tenant_id=tenant.public_id,
            branch_id=branch.public_id,
            full_name=f"Owner {suffix}",
            identifier=owner_ident,
            password_hash=hash_password(pin_code),
            pin_hash=hash_password(pin_code),
            role="owner",
            is_active=True,
        )
        db.add(owner)
        ensure_tenant_coa(db, tenant.public_id)
        ensure_tenant_addons(db, tenant)
        get_or_create_default_warehouse(db, tenant.public_id, branch.public_id)
        db.commit()
        return {
            "tenant_id": tenant.public_id,
            "branch_id": branch.public_id,
            "owner_ident": owner_ident,
            "pin": pin_code,
        }


def _make_sample_png() -> bytes:
    img = Image.new("RGB", (240, 240), color=(6, 58, 94))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def main() -> None:
    init_db()
    t_a: Dict[str, str] = {}
    t_b: Dict[str, str] = {}
    created_files: List[Path] = []
    secret_key_marker = "SB-Mid-server-RAHASIA-52A"

    try:
        t_a = _create_tenant("A")
        t_b = _create_tenant("B")

        with TestClient(app) as client_a:
            login_a = client_a.post(
                "/api/auth/login",
                json={"identifier": t_a["owner_ident"], "password": t_a["pin"]},
            )
            assert login_a.status_code == 200, login_a.text

            # 1. Simpan Payment Gateway aktif (Midtrans Production)
            pg_put = client_a.put(
                "/api/v1/settings/integrations/payment/midtrans",
                json={
                    "environment": "production",
                    "merchant_code": "NIATRA-MID-01",
                    "api_key": secret_key_marker,
                    "is_active": True,
                    "is_primary": True,
                },
                headers=_csrf_headers(client_a),
            )
            assert pg_put.status_code == 200, pg_put.text

            # 2. Simpan Bank & QRIS outlet
            prof_put = client_a.put(
                "/api/v1/settings/profile",
                json={
                    "bank_name": "Mandiri",
                    "bank_account_number": "1440099887766",
                    "bank_account_holder": "Niatra Koi Farm",
                },
                headers=_csrf_headers(client_a),
            )
            assert prof_put.status_code == 200, prof_put.text

            qris_res = client_a.post(
                "/api/v1/settings/qris",
                files={"file": ("qris52.png", _make_sample_png(), "image/png")},
                headers=_csrf_headers(client_a),
            )
            assert qris_res.status_code == 200, qris_res.text
            qris_path = qris_res.json().get("qris_image_path")
            assert qris_path
            full_qris_file = get_settings().UPLOAD_ROOT.parent / qris_path
            if full_qris_file.exists():
                created_files.append(full_qris_file)

            # 3. Cek sinkronisasi ke /auth/me, /v1/settings/profile, dan /v1/pos/bootstrap (zero secrets!)
            for ep in ("/api/auth/me", "/api/v1/settings/profile", "/api/v1/pos/bootstrap"):
                resp = client_a.get(ep)
                assert resp.status_code == 200, f"{ep}: {resp.text}"
                raw_text = json.dumps(resp.json())
                assert secret_key_marker not in raw_text, f"Secret leaked in {ep}!"

                data = resp.json()
                gws = data["tenant"]["active_payment_gateways"] if ep == "/api/auth/me" else data["active_payment_gateways"]
                assert len(gws) == 1, f"{ep} expected 1 active gateway, got {gws}"
                assert gws[0]["provider_code"] == "midtrans"
                assert gws[0]["display_name"] == "Midtrans Indonesia"
                assert gws[0]["environment"] == "production"
                assert gws[0]["merchant_code"] == "NIATRA-MID-01"
                assert gws[0]["is_primary"] is True
                assert "api_key" not in gws[0]
            print("[PASS] Active Payment Gateway synced across /auth/me, /profile, /pos/bootstrap with zero secret leak")

            # 4. Buat kuitansi tagihan parsial (Decimal presisi) untuk memastikan API kuitansi sehat
            inv_res = client_a.post(
                "/api/v1/invoices",
                json={
                    "customer_name": "Pak Hendra",
                    "customer_whatsapp": "081233445566",
                    "billing_mode": "one_time",
                    "initial_paid_amount": "150000.00",
                    "payment_method": "transfer",
                    "items": [
                        {
                            "item_type": "goods",
                            "item_name": "Kohaku 40cm",
                            "qty": 1,
                            "unit": "ekor",
                            "unit_price": "500000.00",
                            "deduct_warehouse": False,
                        }
                    ],
                },
                headers=_csrf_headers(client_a),
            )
            assert inv_res.status_code in (200, 201), inv_res.text
            inv_data = inv_res.json()
            assert inv_data["total_amount"] == "500000.00"
            assert inv_data["paid_amount"] == "150000.00"
            assert inv_data["remaining_amount"] == "350000.00"
            assert inv_data["status"] == "partial"
            print("[PASS] Invoice creation + partial payment Decimal(18,2) precision verified")

        # 5. Isolasi antar-tenant: Tenant B tidak boleh melihat gateway atau invoice Tenant A
        with TestClient(app) as client_b:
            login_b = client_b.post(
                "/api/auth/login",
                json={"identifier": t_b["owner_ident"], "password": t_b["pin"]},
            )
            assert login_b.status_code == 200, login_b.text
            me_b = client_b.get("/api/auth/me").json()["tenant"]
            assert me_b["active_payment_gateways"] == []
            boot_b = client_b.get("/api/v1/pos/bootstrap").json()
            assert boot_b["active_payment_gateways"] == []
            list_b = client_b.get("/api/v1/invoices").json()
            assert list_b["items"] == [], list_b
            print("[PASS] Tenant isolation verified for active payment gateways & invoices")
    finally:
        for fp in created_files:
            try:
                fp.unlink(missing_ok=True)
            except OSError:
                pass
        _cleanup_tenant(t_a.get("tenant_id", ""))
        _cleanup_tenant(t_b.get("tenant_id", ""))
        with SessionLocal() as db:
            stray_ids = (
                db.execute(select(Tenant.public_id).where(Tenant.slug.like("pg52a-%")))
                .scalars()
                .all()
            )
        for sid in stray_ids:
            _cleanup_tenant(sid)

    print("ALL TASK_52A BACKEND VERIFICATIONS PASSED.")


if __name__ == "__main__":
    main()
