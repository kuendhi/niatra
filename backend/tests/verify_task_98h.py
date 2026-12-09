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
from app.models.core_operations import OperationalIncome  # noqa: E402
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
    db.execute(delete(OperationalIncome).where(OperationalIncome.tenant_id == tid))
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
        name=f"Tenant 98H {suffix} {tag}",
        slug=f"tenant-98h-{suffix}-{tag}",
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
        full_name=f"Owner 98H {suffix}",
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
    pin = "246810"
    email_a = f"owner-a-98h-{tag}@niatra.local"
    email_b = f"owner-b-98h-{tag}@niatra.local"

    try:
        with SessionLocal() as db:
            br_a_id = _seed_tenant(
                db,
                tid=t_a_pub,
                tag=tag,
                suffix="A",
                email=email_a,
                pin=pin,
                ai_secret=f"AIzaSy-98HA-{tag}",
            )
            br_b_id = _seed_tenant(
                db,
                tid=t_b_pub,
                tag=tag,
                suffix="B",
                email=email_b,
                pin=pin,
                ai_secret=f"AIzaSy-98HB-{tag}",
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
            db.add_all([cust_budi, cust_rahmat])
            db.commit()
            budi_pub = cust_budi.public_id

        with patch(
            "app.services.ai_income_voice_service._call_external_llm",
            side_effect=RuntimeError("Force deterministic 98H check"),
        ):
            with TestClient(app) as client_a:
                csrf_a = _login_and_csrf(client_a, email_a, pin)

                # Cek status endpoint AI suara pemasukan tanpa membuka key
                st_res = client_a.get(
                    f"/api/v1/wizard/voice-income/status?branch_public_id={br_a_id}"
                )
                assert st_res.status_code == 200, st_res.text
                st_json = st_res.json()
                assert st_json["is_connected"] is True
                assert tag not in str(st_json)

                # 1) Tanpa customer -> default Walk-in Customer & simpan Decimal(18,2)
                res_walkin = client_a.post(
                    "/api/v1/wizard/voice-income/turn",
                    headers=csrf_a,
                    json={
                        "utterance": "Jasa perawatan kolam 250 ribu",
                        "branch_public_id": br_a_id,
                        "draft": {"payer_name": "Walk-in Customer"},
                    },
                )
                assert res_walkin.status_code == 200, res_walkin.text
                body_walkin = res_walkin.json()
                assert body_walkin["status"] == "saved", body_walkin
                assert body_walkin["draft"]["payer_name"] == "Walk-in Customer"
                assert body_walkin["draft"]["customer_matched"] is False
                assert body_walkin["income"]["payer_name"] == "Walk-in Customer"
                assert Decimal(str(body_walkin["income"]["amount"])) == Decimal("250000.00")

                # 2) Customer ~91% mirip + sapaan ("Pak Budi Santosa") tanpa nominal dulu -> cocok ke DB 'Budi Santoso' SEBELUM Simpan
                res_match_pre = client_a.post(
                    "/api/v1/wizard/voice-income/turn",
                    headers=csrf_a,
                    json={
                        "utterance": "Pembayar Pak Budi Santosa bayar jasa perbaikan filter",
                        "branch_public_id": br_a_id,
                        "draft": {"payer_name": "Walk-in Customer"},
                    },
                )
                assert res_match_pre.status_code == 200, res_match_pre.text
                body_pre = res_match_pre.json()
                assert body_pre["status"] == "needs_clarification", body_pre
                assert "amount" in body_pre["missing_fields"]
                assert body_pre["draft"]["payer_name"] == "Budi Santoso", body_pre
                assert body_pre["draft"]["customer_public_id"] == budi_pub
                assert body_pre["draft"]["customer_matched"] is True
                assert int(body_pre["draft"]["customer_similarity_pct"]) >= 80

                # Lanjut lengkapi nominal -> tersimpan atomik ke SAK dengan customer Budi Santoso
                res_match_save = client_a.post(
                    "/api/v1/wizard/voice-income/turn",
                    headers=csrf_a,
                    json={
                        "utterance": "nominal 450 ribu",
                        "branch_public_id": br_a_id,
                        "draft": body_pre["draft"],
                    },
                )
                assert res_match_save.status_code == 200, res_match_save.text
                body_save = res_match_save.json()
                assert body_save["status"] == "saved", body_save
                assert body_save["income"]["payer_name"] == "Budi Santoso"
                assert body_save["income"]["source_ref_id"] == budi_pub
                assert Decimal(str(body_save["income"]["amount"])) == Decimal("450000.00")

                # 3) Customer baru (<80%) -> pakai nama ucapan user, bukan Walk-in Customer
                res_new = client_a.post(
                    "/api/v1/wizard/voice-income/turn",
                    headers=csrf_a,
                    json={
                        "utterance": "Dari CV Tirta Baru bayar komisi lelang 600 ribu",
                        "branch_public_id": br_a_id,
                        "draft": {"payer_name": "Walk-in Customer"},
                    },
                )
                assert res_new.status_code == 200, res_new.text
                body_new = res_new.json()
                assert body_new["status"] == "saved"
                assert body_new["draft"]["customer_matched"] is False
                assert body_new["income"]["payer_name"] == "CV Tirta Baru"
                assert body_new["income"]["category_account_code"] == "4104"
                assert Decimal(str(body_new["income"]["amount"])) == Decimal("600000.00")

            # 4) Isolasi tenant_id: Tenant B menyebut 'Rahmat Hidayah' TIDAK boleh cocok ke Tenant A
            with TestClient(app) as client_b:
                csrf_b = _login_and_csrf(client_b, email_b, pin)
                res_iso = client_b.post(
                    "/api/v1/wizard/voice-income/turn",
                    headers=csrf_b,
                    json={
                        "utterance": "Dari Rahmat Hidayah bayar jasa kuras bak 150 ribu",
                        "branch_public_id": br_b_id,
                        "draft": {"payer_name": "Walk-in Customer"},
                    },
                )
                assert res_iso.status_code == 200, res_iso.text
                body_iso = res_iso.json()
                assert body_iso["status"] == "saved"
                assert body_iso["draft"]["customer_matched"] is False
                assert body_iso["income"]["payer_name"] == "Rahmat Hidayah"

        print("ALL TASK_98H CHECKS PASSED!")
        return 0
    finally:
        with SessionLocal() as db:
            _cleanup_tenant(db, t_a_pub)
            _cleanup_tenant(db, t_b_pub)


if __name__ == "__main__":
    raise SystemExit(main())
