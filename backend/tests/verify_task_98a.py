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
    email_a = f"owner-98a-{tag}@niatra.local"
    email_b = f"owner-b-98a-{tag}@niatra.local"
    secret_a = f"AIzaSy-TASK98A-SECRET-{tag}"

    try:
        with SessionLocal() as db:
            now = utcnow()
            t_a = Tenant(
                public_id=t_a_pub,
                name=f"Usaha Suara A {tag}",
                slug=f"usaha-98a-{tag}",
                subscription_plan="PRO",
                subscription_status="AKTIF",
                subscription_start_at=now,
                subscription_expires_at=now.replace(year=2030),
                max_branches=5,
                ai_api_enabled=False,
            )
            t_b = Tenant(
                public_id=t_b_pub,
                name=f"Usaha Suara B {tag}",
                slug=f"usaha-b-98a-{tag}",
                subscription_plan="PRO",
                subscription_status="AKTIF",
                subscription_start_at=now,
                subscription_expires_at=now.replace(year=2030),
                max_branches=5,
                ai_api_enabled=False,
            )
            db.add_all([t_a, t_b])
            db.flush()

            b_a = Branch(tenant_id=t_a_pub, name="Outlet Utama A", is_main=True, is_active=True)
            b_b = Branch(tenant_id=t_b_pub, name="Outlet Utama B", is_main=True, is_active=True)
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

        # 1. Cek unauthenticated & CSRF guard
        anon_client = TestClient(app)
        assert anon_client.get("/api/v1/wizard/voice-sale/status").status_code == 401
        assert (
            anon_client.post("/api/v1/wizard/voice-sale/turn", json={"utterance": "tes"}).status_code
            in (401, 403)
        )

        # 2. Tenant A belum setting API AI -> status false & turn 400
        client_a = TestClient(app)
        headers_a = _login_and_csrf(client_a, email_a, pin)

        st_before = client_a.get(
            f"/api/v1/wizard/voice-sale/status?branch_public_id={branch_a_id}"
        )
        assert st_before.status_code == 200, st_before.text
        assert st_before.json()["is_connected"] is False

        no_csrf = client_a.post(
            "/api/v1/wizard/voice-sale/turn",
            json={"utterance": "Budi beli 2 pakan"},
        )
        assert no_csrf.status_code == 403

        no_key_turn = client_a.post(
            "/api/v1/wizard/voice-sale/turn",
            headers=headers_a,
            json={"utterance": "Budi beli 2 pakan"},
        )
        assert no_key_turn.status_code == 400, no_key_turn.text

        # Float rejection check (wajib Decimal, tolak float JSON)
        float_turn = client_a.post(
            "/api/v1/wizard/voice-sale/turn",
            headers=headers_a,
            json={"utterance": "tes", "draft": {"unit_price": 125000.5}},
        )
        assert float_turn.status_code == 422, float_turn.text

        # 3. Simpan API AI terenkripsi pada Tenant A saja (Integrasi AI)
        with SessionLocal() as db:
            db.add(
                TenantAiProvider(
                    tenant_id=t_a_pub,
                    provider_code="gemini",
                    display_name="Gemini Pro Studio",
                    model_name="gemini-2.5-flash",
                    api_key_enc=encrypt_secret(secret_a),
                    is_active=True,
                    is_primary=True,
                    priority_order=1,
                )
            )
            db.commit()

        st_after = client_a.get(
            f"/api/v1/wizard/voice-sale/status?branch_public_id={branch_a_id}"
        )
        assert st_after.status_code == 200, st_after.text
        assert st_after.json()["is_connected"] is True
        assert st_after.json()["ai_provider"] == "gemini"
        assert secret_a not in st_after.text

        # Isolasi tenant: Tenant B tidak ikut terkoneksi & Tenant A tidak bisa akses cabang B
        client_b = TestClient(app)
        _login_and_csrf(client_b, email_b, pin)
        st_b = client_b.get("/api/v1/wizard/voice-sale/status")
        assert st_b.status_code == 200 and st_b.json()["is_connected"] is False

        cross_branch = client_a.post(
            "/api/v1/wizard/voice-sale/turn",
            headers=headers_a,
            json={"utterance": "Budi beli 2 barang", "branch_public_id": branch_b_id},
        )
        assert cross_branch.status_code == 404, cross_branch.text

        # 4. Multi-turn suara 5 field wajib & simpan otomatis
        seen_api_keys: List[str] = []
        llm_answers = iter(
            [
                '{"customer_name": "Pak Budi", "item_name": "Pelet Koi Super", "qty": "3", "unit_hpp": null, "unit_price": null}',
                '{"customer_name": null, "item_name": null, "qty": null, "unit_hpp": "80000", "unit_price": "120000"}',
                '{"customer_name": "Bu Rina", "item_name": "Aerasi Kolam", "qty": "1", "unit_hpp": "100000", "unit_price": "90000"}',
            ]
        )

        def fake_call_llm(**kwargs: Any) -> str:
            seen_api_keys.append(str(kwargs.get("api_key") or ""))
            return next(llm_answers)

        with patch("app.services.ai_sale_voice_service._call_external_llm", side_effect=fake_call_llm):
            # Giliran 1: kurang HPP & harga jual
            turn1 = client_a.post(
                "/api/v1/wizard/voice-sale/turn",
                headers=headers_a,
                json={
                    "utterance": "Pak Budi beli Pelet Koi Super 3",
                    "branch_public_id": branch_a_id,
                },
            )
            assert turn1.status_code == 200, turn1.text
            d1 = turn1.json()
            assert secret_a not in turn1.text
            assert d1["status"] == "needs_clarification"
            assert d1["missing_fields"] == ["unit_hpp", "unit_price"]
            assert d1["draft"]["qty"] == "3.00"
            assert d1["sale"] is None
            msg_low = d1["assistant_message"].lower()
            for forbidden in ("ongkir", "alamat", "whatsapp", "metode bayar", "pajak", "diskon"):
                assert forbidden not in msg_low, f"Tidak boleh menanyakan field opsional: {d1['assistant_message']}"

            # Giliran 2: lengkapi HPP & harga jual -> auto-save!
            turn2 = client_a.post(
                "/api/v1/wizard/voice-sale/turn",
                headers=headers_a,
                json={
                    "utterance": "HPP 80 ribu harga jual 120 ribu",
                    "branch_public_id": branch_a_id,
                    "draft": d1["draft"],
                    "history": [
                        {"role": "user", "text": "Pak Budi beli Pelet Koi Super 3"},
                        {"role": "assistant", "text": d1["assistant_message"]},
                    ],
                },
            )
            assert turn2.status_code == 200, turn2.text
            d2 = turn2.json()
            assert secret_a not in turn2.text
            assert d2["status"] == "saved"
            assert d2["missing_fields"] == []
            assert d2["used_ai_setting"] is True
            assert d2["ai_provider_used"] == "gemini"
            assert Decimal(str(d2["total_amount"])) == Decimal("360000.00")
            assert Decimal(str(d2["total_hpp"])) == Decimal("240000.00")
            assert d2["sale"] is not None
            assert d2["sale"]["customer_name"] == "Pak Budi"
            assert Decimal(str(d2["sale"]["grand_total"])) == Decimal("360000.00")

            # Giliran Anti-Rugi 2%: harga jual < HPP ditahan secara ramah
            turn_loss = client_a.post(
                "/api/v1/wizard/voice-sale/turn",
                headers=headers_a,
                json={
                    "utterance": "Bu Rina beli Aerasi Kolam 1, modal 100rb jual 90rb",
                    "branch_public_id": branch_a_id,
                },
            )
            assert turn_loss.status_code == 200, turn_loss.text
            dl = turn_loss.json()
            assert dl["status"] == "needs_clarification"
            assert dl["missing_fields"] == ["unit_price"]
            assert dl["sale"] is None

        # 5. Fallback deterministik bila panggilan eksternal LLM error sementara
        with patch(
            "app.services.ai_sale_voice_service._call_external_llm",
            side_effect=RuntimeError("network blip"),
        ):
            turn_fb = client_a.post(
                "/api/v1/wizard/voice-sale/turn",
                headers=headers_a,
                json={
                    "utterance": "Pembeli Bu Sari, item Pompa Kolam, jumlah 2 pcs, HPP 150 ribu, harga jual 220 ribu",
                    "branch_public_id": branch_a_id,
                },
            )
            assert turn_fb.status_code == 200, turn_fb.text
            dfb = turn_fb.json()
            assert dfb["status"] == "saved"
            assert dfb["draft"]["customer_name"] == "Bu Sari"
            assert dfb["draft"]["item_name"] == "Pompa Kolam"
            assert dfb["draft"]["qty"] == "2.00"
            assert Decimal(str(dfb["total_amount"])) == Decimal("440000.00")

        assert all(k == secret_a for k in seen_api_keys) and len(seen_api_keys) == 3

        # 6. Verifikasi DB: transaksi, item Decimal, jurnal SAK seimbang, & isolasi Tenant B kosong
        with SessionLocal() as db:
            sales_a = (
                db.execute(
                    select(SalesTransaction).where(SalesTransaction.tenant_id == t_a_pub)
                )
                .scalars()
                .all()
            )
            assert len(sales_a) == 2
            sales_b = (
                db.execute(
                    select(SalesTransaction).where(SalesTransaction.tenant_id == t_b_pub)
                )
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

        print("ALL TASK_98A CHECKS PASSED!")
        return 0
    finally:
        with SessionLocal() as db:
            _cleanup_tenant(db, t_a_pub)
            _cleanup_tenant(db, t_b_pub)


if __name__ == "__main__":
    raise SystemExit(main())
