import sys
import uuid
from decimal import Decimal
from pathlib import Path
from typing import Any, Dict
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
from app.models.core_operations import OperationalExpense  # noqa: E402
from app.models.customer_recurring import Customer  # noqa: E402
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
    db.execute(delete(OperationalExpense).where(OperationalExpense.tenant_id == tid))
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
        name=f"Tenant 98I {suffix} {tag}",
        slug=f"tenant-98i-{suffix}-{tag}",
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
        full_name=f"Owner 98I {suffix}",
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
    pin = "192837"
    email_a = f"owner-a-98i-{tag}@niatra.local"
    email_b = f"owner-b-98i-{tag}@niatra.local"

    try:
        with SessionLocal() as db:
            br_a_id = _seed_tenant(
                db,
                tid=t_a_pub,
                tag=tag,
                suffix="A",
                email=email_a,
                pin=pin,
                ai_secret=f"AIzaSy-98IA-{tag}",
            )
            br_b_id = _seed_tenant(
                db,
                tid=t_b_pub,
                tag=tag,
                suffix="B",
                email=email_b,
                pin=pin,
                ai_secret=f"AIzaSy-98IB-{tag}",
            )

            vendor_tani = Customer(
                tenant_id=t_a_pub,
                branch_id=br_a_id,
                name="Toko Pakan Makmur",
                normalized_name="toko pakan makmur",
                is_active=True,
            )
            vendor_rahmat = Customer(
                tenant_id=t_a_pub,
                branch_id=br_a_id,
                name="Rahmat Hidayat",
                normalized_name="rahmat hidayat",
                is_active=True,
            )
            db.add_all([vendor_tani, vendor_rahmat])
            db.commit()
            vendor_pub = vendor_tani.public_id

        with patch(
            "app.services.ai_expense_voice_service._call_external_llm",
            side_effect=RuntimeError("Force deterministic 98I check"),
        ):
            with TestClient(app) as client_a:
                csrf_a = _login_and_csrf(client_a, email_a, pin)

                st_res = client_a.get(
                    f"/api/v1/wizard/voice-expense/status?branch_public_id={br_a_id}"
                )
                assert st_res.status_code == 200, st_res.text
                assert st_res.json()["is_connected"] is True

                # 1) Pengeluaran langsung tanpa penerima -> recipient kosong, simpan pakan 6102 + Decimal(18,2)
                res_plain = client_a.post(
                    "/api/v1/wizard/voice-expense/turn",
                    headers=csrf_a,
                    json={
                        "utterance": "Beli pelet koi 2 sak 350 ribu",
                        "branch_public_id": br_a_id,
                    },
                )
                assert res_plain.status_code == 200, res_plain.text
                body_plain = res_plain.json()
                assert body_plain["status"] == "saved", body_plain
                assert body_plain["draft"]["recipient_name"] is None
                assert body_plain["expense"]["category_account_code"] == "6102"
                assert Decimal(str(body_plain["expense"]["amount"])) == Decimal("350000.00")

                # 2) Sebut vendor mirip (~94% mirip): "Toko Pakan Makmu" tanpa nominal -> match DB 'Toko Pakan Makmur' sebelum Simpan
                res_pre = client_a.post(
                    "/api/v1/wizard/voice-expense/turn",
                    headers=csrf_a,
                    json={
                        "utterance": "Beli probiotik kolam ke Toko Pakan Makmu",
                        "branch_public_id": br_a_id,
                    },
                )
                assert res_pre.status_code == 200, res_pre.text
                body_pre = res_pre.json()
                assert body_pre["status"] == "needs_clarification", body_pre
                assert "amount" in body_pre["missing_fields"]
                assert body_pre["draft"]["recipient_name"] == "Toko Pakan Makmur", body_pre
                assert body_pre["draft"]["recipient_public_id"] == vendor_pub
                assert body_pre["draft"]["recipient_matched"] is True
                assert int(body_pre["draft"]["recipient_similarity_pct"]) >= 80

                # Lengkapi nominal -> simpan atomik ke SAK + notes mencatat Penerima/Vendor DB
                res_save = client_a.post(
                    "/api/v1/wizard/voice-expense/turn",
                    headers=csrf_a,
                    json={
                        "utterance": "nominal 125 ribu",
                        "branch_public_id": br_a_id,
                        "draft": body_pre["draft"],
                    },
                )
                assert res_save.status_code == 200, res_save.text
                body_save = res_save.json()
                assert body_save["status"] == "saved", body_save
                assert body_save["expense"]["source_ref_id"] == vendor_pub
                assert "Toko Pakan Makmur" in (body_save["expense"]["notes"] or "")
                assert Decimal(str(body_save["expense"]["amount"])) == Decimal("125000.00")

            # 3) Isolasi tenant_id: Tenant B menyebut 'Rahmat Hidayah' TIDAK boleh cocok ke Tenant A
            with TestClient(app) as client_b:
                csrf_b = _login_and_csrf(client_b, email_b, pin)
                res_iso = client_b.post(
                    "/api/v1/wizard/voice-expense/turn",
                    headers=csrf_b,
                    json={
                        "utterance": "Bayar token listrik ke Rahmat Hidayah 100 ribu",
                        "branch_public_id": br_b_id,
                    },
                )
                assert res_iso.status_code == 200, res_iso.text
                body_iso = res_iso.json()
                assert body_iso["status"] == "saved"
                assert body_iso["draft"]["recipient_matched"] is False
                assert body_iso["draft"]["recipient_name"] == "Rahmat Hidayah"
                assert body_iso["expense"]["category_account_code"] == "6106"

        print("ALL TASK_98I CHECKS PASSED!")
        return 0
    finally:
        with SessionLocal() as db:
            _cleanup_tenant(db, t_a_pub)
            _cleanup_tenant(db, t_b_pub)


if __name__ == "__main__":
    raise SystemExit(main())
