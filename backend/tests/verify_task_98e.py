import sys
import uuid
from decimal import Decimal
from pathlib import Path
from typing import Any, Dict, List
from unittest.mock import patch

from dotenv import load_dotenv
from fastapi.testclient import TestClient
from sqlalchemy import delete, select

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))
load_dotenv(BACKEND_DIR / ".env")

from app.core.crypto_vault import encrypt_secret  # noqa: E402
from app.core.database import SessionLocal  # noqa: E402
from app.core.init_db import init_db  # noqa: E402
from app.main import app  # noqa: E402
from app.models.accounting import ChartOfAccount, JournalEntry, JournalLine  # noqa: E402
from app.models.audit_log import AuditLog  # noqa: E402
from app.models.branch import Branch  # noqa: E402
from app.models.core_operations import InventoryMovement, SalesItem, SalesTransaction  # noqa: E402
from app.models.customer_recurring import Customer  # noqa: E402
from app.models.master_item import MasterItem  # noqa: E402
from app.models.pond_warehouse import PondWarehouse  # noqa: E402
from app.models.refresh_token import RefreshToken  # noqa: E402
from app.models.tenant import Tenant  # noqa: E402
from app.models.tenant_entitlement import (  # noqa: E402
    TenantAddon,
    TenantRole,
    TenantRolePermission,
)
from app.models.tenant_integration import TenantAiProvider  # noqa: E402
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
    db.execute(delete(InventoryMovement).where(InventoryMovement.tenant_id == tid))
    db.execute(delete(SalesItem).where(SalesItem.tenant_id == tid))
    db.execute(delete(SalesTransaction).where(SalesTransaction.tenant_id == tid))
    db.execute(delete(MasterItem).where(MasterItem.tenant_id == tid))
    db.execute(delete(Customer).where(Customer.tenant_id == tid))
    db.execute(delete(JournalLine).where(JournalLine.tenant_id == tid))
    db.execute(delete(JournalEntry).where(JournalEntry.tenant_id == tid))
    db.execute(delete(ChartOfAccount).where(ChartOfAccount.tenant_id == tid))
    db.execute(delete(AuditLog).where(AuditLog.tenant_id == tid))
    uids = db.execute(select(User.id).where(User.tenant_id == tid)).scalars().all()
    if uids:
        db.execute(delete(RefreshToken).where(RefreshToken.user_id.in_(uids)))
    db.execute(delete(TenantAiProvider).where(TenantAiProvider.tenant_id == tid))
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
    pin = "357911"
    email_a = f"owner-98e-{tag}@niatra.local"
    email_b = f"owner-b-98e-{tag}@niatra.local"
    secret_a = f"AIzaSy-TASK98E-SECRET-{tag}"

    try:
        with SessionLocal() as db:
            now = utcnow()
            t_a = Tenant(
                public_id=t_a_pub,
                name=f"Usaha Walk-in A {tag}",
                slug=f"usaha-98e-{tag}",
                subscription_plan="PRO",
                subscription_status="AKTIF",
                subscription_start_at=now,
                subscription_expires_at=now.replace(year=2030),
                max_branches=5,
                ai_api_enabled=False,
            )
            t_b = Tenant(
                public_id=t_b_pub,
                name=f"Usaha Walk-in B {tag}",
                slug=f"usaha-b-98e-{tag}",
                subscription_plan="PRO",
                subscription_status="AKTIF",
                subscription_start_at=now,
                subscription_expires_at=now.replace(year=2030),
                max_branches=5,
                ai_api_enabled=False,
            )
            db.add_all([t_a, t_b])
            db.flush()

            b_a = Branch(tenant_id=t_a_pub, name="Outlet A", is_main=True, is_active=True)
            b_b = Branch(tenant_id=t_b_pub, name="Outlet B", is_main=True, is_active=True)
            db.add_all([b_a, b_b])
            db.flush()

            ensure_tenant_addons(db, t_a)
            ensure_tenant_addons(db, t_b)
            ensure_default_roles(db, t_a_pub)
            ensure_default_roles(db, t_b_pub)
            ensure_tenant_coa(db, t_a_pub)
            ensure_tenant_coa(db, t_b_pub)
            get_or_create_default_warehouse(db, t_a_pub, b_a.public_id)
            get_or_create_default_warehouse(db, t_b_pub, b_b.public_id)

            db.add_all(
                [
                    TenantSetting(tenant_id=t_a_pub, is_pkp=False, tax_enabled=False),
                    TenantSetting(tenant_id=t_b_pub, is_pkp=False, tax_enabled=False),
                ]
            )
            db.add(
                TenantAiProvider(
                    tenant_id=t_a_pub,
                    provider_code="gemini",
                    display_name="Gemini Studio",
                    model_name="gemini-2.5-flash",
                    api_key_enc=encrypt_secret(secret_a),
                    is_active=True,
                    is_primary=True,
                    priority_order=1,
                )
            )

            pin_h = hash_password(pin)
            u_a = User(
                tenant_id=t_a_pub,
                branch_id=b_a.public_id,
                full_name=f"Admin A {tag}",
                identifier=email_a,
                email=email_a,
                password_hash=pin_h,
                pin_hash=pin_h,
                role="owner",
                is_active=True,
            )
            u_b = User(
                tenant_id=t_b_pub,
                branch_id=b_b.public_id,
                full_name=f"Admin B {tag}",
                identifier=email_b,
                email=email_b,
                password_hash=pin_h,
                pin_hash=pin_h,
                role="owner",
                is_active=True,
            )
            db.add_all([u_a, u_b])
            db.commit()
            branch_a_id = b_a.public_id
            branch_b_id = b_b.public_id

        client_a = TestClient(app)
        headers_a = _login_and_csrf(client_a, email_a, pin)

        client_b = TestClient(app)
        _login_and_csrf(client_b, email_b, pin)
        assert client_b.get("/api/v1/wizard/voice-sale/status").json()["is_connected"] is False

        cross_res = client_a.post(
            "/api/v1/wizard/voice-sale/turn",
            headers=headers_a,
            json={"utterance": "Pelet Koi 1 pcs HPP 50rb jual 80rb", "branch_public_id": branch_b_id},
        )
        assert cross_res.status_code == 404, cross_res.text

        # 1. Tanpa nama pembeli -> otomatis "Walk-in Customer" dan langsung tersimpan
        with patch(
            "app.services.ai_sale_voice_service._call_external_llm",
            return_value='{"customer_name": null, "item_name": "Pelet Koi Super", "qty": "3", "unit_hpp": "80000", "unit_price": "120000"}',
        ):
            r_walkin = client_a.post(
                "/api/v1/wizard/voice-sale/turn",
                headers=headers_a,
                json={
                    "utterance": "Jual Pelet Koi Super 3 pcs, HPP 80 ribu, harga jual 120 ribu",
                    "branch_public_id": branch_a_id,
                },
            )
            assert r_walkin.status_code == 200, r_walkin.text
            d1 = r_walkin.json()
            assert d1["status"] == "saved"
            assert d1["draft"]["customer_name"] == "Walk-in Customer"
            assert d1["sale"] is not None
            assert d1["sale"]["customer_name"] == "Walk-in Customer"
            assert Decimal(str(d1["total_amount"])) == Decimal("360000.00")
            assert Decimal(str(d1["total_hpp"])) == Decimal("240000.00")

        # 2. Fallback deterministik tanpa nama pembeli + HPP menyusul, lalu ganti nama di giliran ke-2
        with patch(
            "app.services.ai_sale_voice_service._call_external_llm",
            side_effect=RuntimeError("llm fallback"),
        ):
            r_step1 = client_a.post(
                "/api/v1/wizard/voice-sale/turn",
                headers=headers_a,
                json={
                    "utterance": "Jual Biofilter 2 pcs harga jual 150 ribu",
                    "branch_public_id": branch_a_id,
                },
            )
            assert r_step1.status_code == 200, r_step1.text
            s1 = r_step1.json()
            assert s1["status"] == "needs_clarification"
            assert s1["draft"]["customer_name"] == "Walk-in Customer"
            assert s1["missing_fields"] == ["unit_hpp"]

            r_step2 = client_a.post(
                "/api/v1/wizard/voice-sale/turn",
                headers=headers_a,
                json={
                    "utterance": "Pembeli Pak Joko, HPP 100 ribu",
                    "branch_public_id": branch_a_id,
                    "draft": s1["draft"],
                },
            )
            assert r_step2.status_code == 200, r_step2.text
            s2 = r_step2.json()
            assert s2["status"] == "saved"
            assert s2["sale"]["customer_name"] == "Pak Joko"
            assert Decimal(str(s2["total_amount"])) == Decimal("300000.00")

        # 3. Verifikasi DB & jurnal seimbang serta isolasi Tenant B kosong
        with SessionLocal() as db:
            sales_a: List[SalesTransaction] = (
                db.execute(select(SalesTransaction).where(SalesTransaction.tenant_id == t_a_pub))
                .scalars()
                .all()
            )
            assert len(sales_a) == 2
            names = sorted(s.customer_name for s in sales_a)
            assert names == ["Pak Joko", "Walk-in Customer"], names

            sales_b = (
                db.execute(select(SalesTransaction).where(SalesTransaction.tenant_id == t_b_pub))
                .scalars()
                .all()
            )
            assert len(sales_b) == 0

            journals_a = (
                db.execute(select(JournalEntry).where(JournalEntry.tenant_id == t_a_pub))
                .scalars()
                .all()
            )
            assert len(journals_a) >= 2
            for je in journals_a:
                lines = (
                    db.execute(select(JournalLine).where(JournalLine.journal_entry_id == je.id))
                    .scalars()
                    .all()
                )
                tot_d = sum(Decimal(str(ln.debit)) for ln in lines)
                tot_c = sum(Decimal(str(ln.credit)) for ln in lines)
                assert tot_d == tot_c and tot_d > Decimal("0.00")

        print("ALL TASK_98E CHECKS PASSED!")
        return 0
    finally:
        with SessionLocal() as db:
            _cleanup_tenant(db, t_a_pub)
            _cleanup_tenant(db, t_b_pub)


if __name__ == "__main__":
    raise SystemExit(main())
