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


def _cleanup_tenant(db: Any, tid: str) -> None:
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


def _seed_tenant(
    db: Any,
    *,
    tid: str,
    tag: str,
    suffix: str,
    email: str,
    pin: str,
    ai_secret: str,
) -> str:
    now = utcnow()
    t = Tenant(
        public_id=tid,
        name=f"Tenant 98G {suffix} {tag}",
        slug=f"tenant-98g-{suffix}-{tag}",
        subscription_plan="PRO",
        subscription_status="AKTIF",
        subscription_start_at=now,
        subscription_expires_at=now.replace(year=2030),
        max_branches=5,
        ai_api_enabled=False,
    )
    db.add(t)
    db.flush()

    br = Branch(
        tenant_id=tid,
        name=f"Cabang Utama {suffix}",
        is_main=True,
        is_active=True,
    )
    db.add(br)
    db.flush()

    pin_h = hash_password(pin)
    usr = User(
        tenant_id=tid,
        branch_id=br.public_id,
        full_name=f"Owner 98G {suffix}",
        identifier=email,
        email=email,
        password_hash=pin_h,
        pin_hash=pin_h,
        role="owner",
        is_active=True,
    )
    db.add(usr)
    db.add(TenantSetting(tenant_id=tid, is_pkp=False, tax_enabled=False))
    db.add(
        TenantAiProvider(
            tenant_id=tid,
            provider_code="gemini",
            display_name="Google Gemini",
            model_name="gemini-2.5-flash",
            api_key_enc=encrypt_secret(ai_secret),
            is_active=True,
            is_primary=True,
            priority_order=1,
        )
    )
    db.flush()
    ensure_tenant_coa(db, tid)
    ensure_default_roles(db, tid)
    ensure_tenant_addons(db, t)
    get_or_create_default_warehouse(db, tid, br.public_id)
    db.commit()
    return br.public_id


def main() -> int:
    init_db()
    tag = uuid.uuid4().hex[:8]
    t_a_pub = str(uuid.uuid4())
    t_b_pub = str(uuid.uuid4())
    pin = "357911"
    email_a = f"owner-a-98g-{tag}@niatra.local"
    email_b = f"owner-b-98g-{tag}@niatra.local"

    try:
        with SessionLocal() as db:
            br_a_id = _seed_tenant(
                db,
                tid=t_a_pub,
                tag=tag,
                suffix="A",
                email=email_a,
                pin=pin,
                ai_secret=f"AIzaSy-98GA-{tag}",
            )
            br_b_id = _seed_tenant(
                db,
                tid=t_b_pub,
                tag=tag,
                suffix="B",
                email=email_b,
                pin=pin,
                ai_secret=f"AIzaSy-98GB-{tag}",
            )

            cust_budi = Customer(
                tenant_id=t_a_pub,
                branch_id=br_a_id,
                name="Budi Santoso",
                normalized_name="budi santoso",
                is_active=True,
            )
            cust_rahmat = Customer(
                tenant_id=t_a_pub,
                branch_id=br_a_id,
                name="Rahmat Hidayat",
                normalized_name="rahmat hidayat",
                is_active=True,
            )
            cust_b_only = Customer(
                tenant_id=t_b_pub,
                branch_id=br_b_id,
                name="Dewi Lestari",
                normalized_name="dewi lestari",
                is_active=True,
            )
            db.add_all([cust_budi, cust_rahmat, cust_b_only])
            db.commit()
            budi_pub = cust_budi.public_id

        with patch(
            "app.services.ai_sale_voice_service._call_external_llm",
            side_effect=RuntimeError("Force deterministic 98G check"),
        ):
            # 1) Tanpa nama pembeli -> tetap Walk-in Customer dan tidak membuat row pelanggan palsu
            with TestClient(app) as client_a:
                csrf_a = _login_and_csrf(client_a, email_a, pin)
                res_walkin = client_a.post(
                    "/api/v1/wizard/voice-sale/turn",
                    headers=csrf_a,
                    json={
                        "utterance": "Pelet Apung 2 pcs, HPP 40 ribu, jual 60 ribu",
                        "branch_public_id": br_a_id,
                        "draft": {"customer_name": "Walk-in Customer"},
                    },
                )
                assert res_walkin.status_code == 200, res_walkin.text
                body_walkin = res_walkin.json()
                assert body_walkin["status"] == "saved"
                assert body_walkin["draft"]["customer_name"] == "Walk-in Customer"
                assert body_walkin["draft"]["customer_matched"] is False
                assert body_walkin["sale"]["customer_name"] == "Walk-in Customer"
                assert Decimal(str(body_walkin["total_amount"])) == Decimal("120000.00")

                # 2) Sebut nama mirip (~91% mirip + ada sapaan "Pak"): 'Pak Budi Santosa' -> harus cocok ke DB 'Budi Santoso' SEBELUM Simpan
                res_match_pre = client_a.post(
                    "/api/v1/wizard/voice-sale/turn",
                    headers=csrf_a,
                    json={
                        "utterance": "Pembeli Pak Budi Santosa beli Pelet Premium 3 pcs",
                        "branch_public_id": br_a_id,
                        "draft": {"customer_name": "Walk-in Customer"},
                    },
                )
                assert res_match_pre.status_code == 200, res_match_pre.text
                body_pre = res_match_pre.json()
                assert body_pre["status"] == "needs_clarification", body_pre
                assert body_pre["draft"]["customer_name"] == "Budi Santoso", body_pre
                assert body_pre["draft"]["customer_public_id"] == budi_pub, body_pre
                assert body_pre["draft"]["customer_matched"] is True, body_pre
                assert int(body_pre["draft"]["customer_similarity_pct"]) >= 80, body_pre

                # Lanjut lengkapi HPP + Harga Jual -> simpan langsung ke Budi Santoso DB
                res_match_save = client_a.post(
                    "/api/v1/wizard/voice-sale/turn",
                    headers=csrf_a,
                    json={
                        "utterance": "HPP 70 ribu, harga jual 100 ribu",
                        "branch_public_id": br_a_id,
                        "draft": body_pre["draft"],
                    },
                )
                assert res_match_save.status_code == 200, res_match_save.text
                body_save = res_match_save.json()
                assert body_save["status"] == "saved", body_save
                assert body_save["sale"]["customer_name"] == "Budi Santoso", body_save
                assert body_save["sale"]["customer_public_id"] == budi_pub, body_save
                assert Decimal(str(body_save["total_amount"])) == Decimal("300000.00")

                # 3) Nama baru tidak mirip siapa pun di DB (<80%) -> pakai nama ucapan user, BUKAN Walk-in Customer
                res_new_name = client_a.post(
                    "/api/v1/wizard/voice-sale/turn",
                    headers=csrf_a,
                    json={
                        "utterance": "Pembeli CV Tirta Mandiri beli Probiotik 2 pcs, HPP 25 ribu, jual 45 ribu",
                        "branch_public_id": br_a_id,
                        "draft": {"customer_name": "Walk-in Customer"},
                    },
                )
                assert res_new_name.status_code == 200, res_new_name.text
                body_new = res_new_name.json()
                assert body_new["status"] == "saved"
                assert body_new["draft"]["customer_matched"] is False
                assert body_new["sale"]["customer_name"] == "CV Tirta Mandiri"

            # 4) Isolasi tenant_id mutlak: Tenant B menyebut 'Rahmat Hidayah' (milik Tenant A) TIDAK boleh cocok ke data Tenant A
            with TestClient(app) as client_b:
                csrf_b = _login_and_csrf(client_b, email_b, pin)
                res_iso = client_b.post(
                    "/api/v1/wizard/voice-sale/turn",
                    headers=csrf_b,
                    json={
                        "utterance": "Rahmat Hidayah beli Pakan Harian 2 pcs, HPP 30 ribu, jual 50 ribu",
                        "branch_public_id": br_b_id,
                        "draft": {"customer_name": "Walk-in Customer"},
                    },
                )
                assert res_iso.status_code == 200, res_iso.text
                body_iso = res_iso.json()
                assert body_iso["status"] == "saved"
                assert body_iso["draft"]["customer_matched"] is False
                assert body_iso["sale"]["customer_name"] == "Rahmat Hidayah"

        with SessionLocal() as db:
            walkin_rows = (
                db.execute(
                    select(Customer).where(
                        Customer.tenant_id == t_a_pub,
                        Customer.normalized_name == "walk-in customer",
                    )
                )
                .scalars()
                .all()
            )
            assert len(walkin_rows) == 0, "Walk-in Customer tidak boleh membuat row master customer palsu."

        print("ALL TASK_98G CHECKS PASSED!")
        return 0
    finally:
        with SessionLocal() as db:
            _cleanup_tenant(db, t_a_pub)
            _cleanup_tenant(db, t_b_pub)


if __name__ == "__main__":
    raise SystemExit(main())
