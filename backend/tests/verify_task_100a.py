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
from app.models.master_item import MasterItem  # noqa: E402
from app.models.pond_warehouse import PondWarehouse  # noqa: E402
from app.models.proposal import Proposal, ProposalItem  # noqa: E402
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
    db.execute(delete(ProposalItem).where(ProposalItem.tenant_id == tid))
    db.execute(delete(Proposal).where(Proposal.tenant_id == tid))
    db.execute(delete(InventoryMovement).where(InventoryMovement.tenant_id == tid))
    db.execute(delete(SalesItem).where(SalesItem.tenant_id == tid))
    db.execute(delete(SalesTransaction).where(SalesTransaction.tenant_id == tid))
    db.execute(delete(MasterItem).where(MasterItem.tenant_id == tid))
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
    email_a = f"owner-100a-{tag}@niatra.local"
    email_b = f"owner-b-100a-{tag}@niatra.local"
    secret_a = f"AIzaSy-TASK100A-SECRET-{tag}"

    try:
        with SessionLocal() as db:
            now = utcnow()
            t_a = Tenant(
                public_id=t_a_pub,
                name=f"Farm Mitra Koi {tag}",
                slug=f"farm-100a-{tag}",
                subscription_plan="PRO",
                subscription_status="AKTIF",
                subscription_start_at=now,
                subscription_expires_at=now.replace(year=2030),
                max_branches=5,
                ai_api_enabled=False,
            )
            t_b = Tenant(
                public_id=t_b_pub,
                name=f"Farm Tetangga {tag}",
                slug=f"farm-b-100a-{tag}",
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
            wh_a = get_or_create_default_warehouse(db, t_a_pub, b_a.public_id)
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
            wh_a_id = wh_a.id

        anon = TestClient(app)
        assert anon.get("/api/v1/proposals").status_code == 401

        client_a = TestClient(app)
        headers_a = _login_and_csrf(client_a, email_a, pin)

        client_b = TestClient(app)
        headers_b = _login_and_csrf(client_b, email_b, pin)

        # 1. CSRF & float check
        assert client_a.post("/api/v1/proposals", json={"title": "Tanpa CSRF"}).status_code == 403
        float_res = client_a.post(
            "/api/v1/proposals",
            headers=headers_a,
            json={
                "title": "Test Float Reject",
                "items": [{"item_type": "goods", "item_name": "Pakan", "qty": 1.5, "unit_price": "10000"}],
            },
        )
        assert float_res.status_code == 422, float_res.text

        # 2. Fallback AI narrative sebelum API AI disetting
        ai_fb = client_a.post(
            "/api/v1/proposals/generate-narrative",
            headers=headers_a,
            json={
                "branch_id": branch_a_id,
                "title": "Paket Upgrade Filtrasi Kolam",
                "recipient_name": "Pak Darmawan",
                "recipient_company": "Villa Koi Nusantara",
                "items": [
                    {
                        "item_type": "goods",
                        "item_name": f"Pompa Sirkulasi Pro {tag}",
                        "qty": "2",
                        "unit": "unit",
                        "unit_price": "1250000.00",
                    },
                    {
                        "item_type": "service",
                        "item_name": "Jasa Instalasi & Uji Aliran",
                        "qty": "1",
                        "unit": "paket",
                        "unit_price": "450000.00",
                    },
                ],
            },
        )
        assert ai_fb.status_code == 200, ai_fb.text
        ai_fb_json = ai_fb.json()
        assert ai_fb_json["used_ai_setting"] is False
        assert ai_fb_json["why_text"] and ai_fb_json["how_text"] and ai_fb_json["what_text"]
        assert ai_fb_json["illustration_summary"]
        assert len(ai_fb_json["acceptance_reasons"]) >= 3
        assert "hpp" not in str(ai_fb_json).lower()

        # 3. Simpan API AI terenkripsi untuk Tenant A & generate via AI mock
        with SessionLocal() as db:
            db.add(
                TenantAiProvider(
                    tenant_id=t_a_pub,
                    provider_code="gemini",
                    display_name="Gemini Proposal",
                    model_name="gemini-2.5-flash",
                    api_key_enc=encrypt_secret(secret_a),
                    is_active=True,
                    is_primary=True,
                    priority_order=1,
                )
            )
            db.commit()

        seen_keys: List[str] = []

        def fake_llm(**kwargs: Any) -> str:
            seen_keys.append(str(kwargs.get("api_key") or ""))
            return (
                '{"why_text":"Air kolam perlu sirkulasi stabil sepanjang hari agar ikan sehat.",'
                '"how_text":"Tim memasang dua pompa dan memeriksa debit saluran hingga stabil.",'
                '"what_text":"Dua unit Pompa Sirkulasi Pro beserta jasa instalasi siap pakai.",'
                '"illustration_summary":"Paket gabungan barang pompa hemat listrik dan jasa pemasangan.",'
                '"acceptance_reasons":["Pompa bekerja paralel sehingga sirkulasi lebih merata.",'
                '"Instalasi langsung diuji oleh teknisi berpengalaman.",'
                '"Rincian biaya transparan sesuai spesifikasi."]}'
            )

        with patch("app.services.proposal_service._call_external_llm", side_effect=fake_llm):
            ai_live = client_a.post(
                "/api/v1/proposals/generate-narrative",
                headers=headers_a,
                json={
                    "branch_id": branch_a_id,
                    "title": "Paket Upgrade Filtrasi Kolam",
                    "recipient_name": "Pak Darmawan",
                    "items": [
                        {
                            "item_type": "goods",
                            "item_name": f"Pompa Sirkulasi Pro {tag}",
                            "qty": "2",
                            "unit": "unit",
                            "unit_price": "1250000.00",
                        },
                        {
                            "item_type": "service",
                            "item_name": "Jasa Instalasi & Uji Aliran",
                            "qty": "1",
                            "unit": "paket",
                            "unit_price": "450000.00",
                        },
                    ],
                },
            )
            assert ai_live.status_code == 200, ai_live.text
            live_json = ai_live.json()
            assert live_json["used_ai_setting"] is True
            assert live_json["ai_provider_used"] == "gemini"
            assert secret_a not in ai_live.text
            assert seen_keys == [secret_a]

        # 4. Create proposal + Auto-Sync barang baru ke MasterItem & Gudang Outlet (tanpa efek SAK/Sales)
        new_goods_1 = f"Pompa Sirkulasi Pro {tag}"
        new_goods_2 = f"Keramik Filter Bio {tag}"
        create_res = client_a.post(
            "/api/v1/proposals",
            headers=headers_a,
            json={
                "branch_id": branch_a_id,
                "title": "Paket Upgrade Filtrasi Kolam",
                "recipient_name": "Pak Darmawan",
                "recipient_company": "Villa Koi Nusantara",
                "why_text": live_json["why_text"],
                "how_text": live_json["how_text"],
                "what_text": live_json["what_text"],
                "illustration_summary": live_json["illustration_summary"],
                "acceptance_reasons": live_json["acceptance_reasons"],
                "mark_ai_generated": True,
                "items": [
                    {
                        "item_type": "goods",
                        "item_name": new_goods_1,
                        "qty": "2",
                        "unit": "unit",
                        "unit_price": "1250000.00",
                    },
                    {
                        "item_type": "service",
                        "item_name": "Jasa Instalasi & Uji Aliran",
                        "qty": "1",
                        "unit": "paket",
                        "unit_price": "450000.00",
                    },
                ],
            },
        )
        assert create_res.status_code == 201, create_res.text
        c_data = create_res.json()
        prop_id = c_data["public_id"]
        assert Decimal(str(c_data["total_amount"])) == Decimal("2950000.00")
        assert c_data["sync_summary"]["master_created_count"] == 1
        assert c_data["sync_summary"]["warehouse_registered_count"] == 1
        assert new_goods_1 in c_data["sync_summary"]["synced_item_names"]
        assert len(c_data["acceptance_reasons"]) == 3

        # Auto-Save update menambah item barang kedua + edit narasi
        upd_res = client_a.put(
            f"/api/v1/proposals/{prop_id}",
            headers=headers_a,
            json={
                "branch_id": branch_a_id,
                "title": "Paket Upgrade Filtrasi Kolam (Revisi 1)",
                "recipient_name": "Pak Darmawan",
                "status": "sent",
                "why_text": f"{live_json['why_text']} Diedit admin.",
                "how_text": live_json["how_text"],
                "what_text": live_json["what_text"],
                "illustration_summary": live_json["illustration_summary"],
                "acceptance_reasons": live_json["acceptance_reasons"],
                "items": [
                    {
                        "item_type": "goods",
                        "item_name": new_goods_1,
                        "qty": "2",
                        "unit": "unit",
                        "unit_price": "1250000.00",
                    },
                    {
                        "item_type": "goods",
                        "item_name": new_goods_2,
                        "qty": "5.5",
                        "unit": "dus",
                        "unit_price": "100000.00",
                    },
                    {
                        "item_type": "service",
                        "item_name": "Jasa Instalasi & Uji Aliran",
                        "qty": "1",
                        "unit": "paket",
                        "unit_price": "450000.00",
                    },
                ],
            },
        )
        assert upd_res.status_code == 200, upd_res.text
        u_data = upd_res.json()
        assert Decimal(str(u_data["total_amount"])) == Decimal("3500000.00")
        assert u_data["sync_summary"]["master_created_count"] == 1
        assert u_data["sync_summary"]["warehouse_registered_count"] == 1
        assert new_goods_2 in u_data["sync_summary"]["synced_item_names"]
        assert u_data["last_autosaved_at"] is not None

        # Cek MasterItem, InventoryMovement, dan nol efek SAK/Sales di DB
        with SessionLocal() as db:
            masters = (
                db.execute(select(MasterItem).where(MasterItem.tenant_id == t_a_pub)).scalars().all()
            )
            master_names = {m.name for m in masters}
            assert new_goods_1 in master_names and new_goods_2 in master_names
            assert "Jasa Instalasi & Uji Aliran" not in master_names

            movs = (
                db.execute(
                    select(InventoryMovement).where(
                        InventoryMovement.tenant_id == t_a_pub,
                        InventoryMovement.warehouse_id == wh_a_id,
                    )
                )
                .scalars()
                .all()
            )
            mov_names = {m.item_name for m in movs}
            assert new_goods_1 in mov_names and new_goods_2 in mov_names
            assert all(m.qty == 0 and Decimal(str(m.total_cost)) == Decimal("0.00") for m in movs)

            assert (
                len(
                    db.execute(select(SalesTransaction).where(SalesTransaction.tenant_id == t_a_pub))
                    .scalars()
                    .all()
                )
                == 0
            )
            assert (
                len(
                    db.execute(select(JournalEntry).where(JournalEntry.tenant_id == t_a_pub))
                    .scalars()
                    .all()
                )
                == 0
            )

        # 5. Isolasi tenant_id & cross-branch guard
        assert client_b.get("/api/v1/proposals").json()["total_count"] == 0
        assert client_b.get(f"/api/v1/proposals/{prop_id}").status_code == 404
        assert (
            client_b.put(
                f"/api/v1/proposals/{prop_id}",
                headers=headers_b,
                json={"title": "Hack Cross Tenant", "items": []},
            ).status_code
            == 404
        )
        assert (
            client_b.delete(f"/api/v1/proposals/{prop_id}", headers=headers_b).status_code == 404
        )
        assert (
            client_a.post(
                "/api/v1/proposals",
                headers=headers_a,
                json={"branch_id": branch_b_id, "title": "Cross Branch", "items": []},
            ).status_code
            == 404
        )

        # 6. Paginasi default per_page=10 (total 12 proposal -> 10 di hal 1, 2 di hal 2)
        for idx in range(11):
            r_extra = client_a.post(
                "/api/v1/proposals",
                headers=headers_a,
                json={
                    "branch_id": branch_a_id,
                    "title": f"Proposal Tambahan #{idx + 1}",
                    "items": [],
                },
            )
            assert r_extra.status_code == 201, r_extra.text

        p1 = client_a.get("/api/v1/proposals").json()
        assert p1["per_page"] == 10
        assert p1["total_count"] == 12
        assert p1["total_pages"] == 2
        assert len(p1["items"]) == 10

        p2 = client_a.get("/api/v1/proposals?page=2").json()
        assert len(p2["items"]) == 2

        # 7. Delete proposal & verifikasi audit logs
        del_res = client_a.delete(f"/api/v1/proposals/{prop_id}", headers=headers_a)
        assert del_res.status_code == 200, del_res.text
        assert client_a.get(f"/api/v1/proposals/{prop_id}").status_code == 404

        with SessionLocal() as db:
            actions = (
                db.execute(
                    select(AuditLog.action).where(
                        AuditLog.tenant_id == t_a_pub,
                        AuditLog.entity_type == "proposal",
                    )
                )
                .scalars()
                .all()
            )
            assert "proposal_created" in actions
            assert "proposal_updated" in actions
            assert "proposal_deleted" in actions

        print("ALL TASK_100A CHECKS PASSED!")
        return 0
    finally:
        with SessionLocal() as db:
            _cleanup_tenant(db, t_a_pub)
            _cleanup_tenant(db, t_b_pub)


if __name__ == "__main__":
    raise SystemExit(main())
