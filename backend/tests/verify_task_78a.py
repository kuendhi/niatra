import json
import sys
import uuid
from datetime import timedelta
from decimal import Decimal
from pathlib import Path
from typing import Dict

from dotenv import load_dotenv
from fastapi.testclient import TestClient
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
from app.models.core_operations import InventoryMovement, SalesItem, SalesTransaction  # noqa: E402
from app.models.customer_invoice import (  # noqa: E402
    CustomerInvoice,
    CustomerInvoiceItem,
    CustomerInvoicePayment,
)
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
from app.models.tenant_setting import TenantSetting  # noqa: E402
from app.models.user import User  # noqa: E402
from app.services.accounting_service import ensure_tenant_coa  # noqa: E402
from app.services.entitlement_service import ensure_default_roles, ensure_tenant_addons  # noqa: E402
from app.services.inventory_service import get_or_create_default_warehouse  # noqa: E402
from app.services.master_item_import_service import normalize_item_name  # noqa: E402
from app.services.security_utils import hash_password, utcnow  # noqa: E402


def _login_and_csrf(client: TestClient, identifier: str, pin: str) -> Dict[str, str]:
    res = client.post("/api/v1/auth/login", json={"identifier": identifier, "pin": pin})
    assert res.status_code == 200, f"Login gagal ({identifier}): {res.status_code} {res.text}"
    csrf = client.cookies.get("XSRF-TOKEN") or ""
    assert csrf, "Cookie XSRF-TOKEN tidak ditemukan."
    return {"X-CSRF-Token": csrf}


def _cleanup_tenant(db, tid: str) -> None:
    inv_ids = db.execute(select(CustomerInvoice.id).where(CustomerInvoice.tenant_id == tid)).scalars().all()
    if inv_ids:
        db.execute(delete(CustomerInvoicePayment).where(CustomerInvoicePayment.invoice_id.in_(inv_ids)))
        db.execute(delete(CustomerInvoiceItem).where(CustomerInvoiceItem.invoice_id.in_(inv_ids)))
    db.execute(delete(CustomerInvoice).where(CustomerInvoice.tenant_id == tid))
    db.execute(delete(SalesItem).where(SalesItem.tenant_id == tid))
    db.execute(delete(SalesTransaction).where(SalesTransaction.tenant_id == tid))
    db.execute(text("DELETE FROM inventory_movements WHERE tenant_id = :tid"), {"tid": tid})
    db.execute(delete(MasterItem).where(MasterItem.tenant_id == tid))
    db.execute(delete(JournalLine).where(JournalLine.tenant_id == tid))
    db.execute(delete(JournalEntry).where(JournalEntry.tenant_id == tid))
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
    db.execute(delete(PondWarehouse).where(PondWarehouse.tenant_id == tid))
    db.execute(delete(User).where(User.tenant_id == tid))
    db.execute(delete(Branch).where(Branch.tenant_id == tid))
    db.execute(delete(Tenant).where(Tenant.public_id == tid))


def main() -> int:
    init_db()
    tag = uuid.uuid4().hex[:8]
    owner_a_id = f"own78a-a-{tag}@test.local"
    owner_b_id = f"own78a-b-{tag}@test.local"
    t_a_pub = f"t78aa-{tag}"
    t_b_pub = f"t78ab-{tag}"
    pin_code = "787899"

    with SessionLocal() as db:
        now = utcnow()
        t_a = Tenant(
            public_id=t_a_pub,
            name=f"Vendor 78A Koi {tag}",
            slug=f"vendor-78a-a-{tag}",
            subscription_plan="PRO",
            subscription_status="AKTIF",
            subscription_start_at=now - timedelta(days=5),
            subscription_expires_at=now + timedelta(days=60),
            max_branches=3,
            business_mode="koi_farm",
            is_active=True,
        )
        t_b = Tenant(
            public_id=t_b_pub,
            name=f"Vendor 78A Toko {tag}",
            slug=f"vendor-78a-b-{tag}",
            subscription_plan="BASIC",
            subscription_status="AKTIF",
            subscription_start_at=now - timedelta(days=5),
            subscription_expires_at=now + timedelta(days=60),
            max_branches=1,
            business_mode="toko_kelontong",
            is_active=True,
        )
        db.add_all([t_a, t_b])
        db.flush()

        for t_obj in (t_a, t_b):
            ensure_tenant_addons(db, t_obj)
            ensure_default_roles(db, t_obj.public_id)
            ensure_tenant_coa(db, t_obj.public_id)

        br_a1 = Branch(tenant_id=t_a_pub, name="Outlet Utama A", is_main=True, is_active=True)
        br_a2 = Branch(tenant_id=t_a_pub, name="Outlet Cabang A2", is_main=False, is_active=True)
        br_b1 = Branch(tenant_id=t_b_pub, name="Outlet Utama B", is_main=True, is_active=True)
        db.add_all([br_a1, br_a2, br_b1])
        db.flush()
        get_or_create_default_warehouse(db, t_a_pub, br_a1.public_id)
        get_or_create_default_warehouse(db, t_a_pub, br_a2.public_id)
        get_or_create_default_warehouse(db, t_b_pub, br_b1.public_id)
        br_a1_pub = br_a1.public_id
        br_a2_pub = br_a2.public_id

        pin_hash = hash_password(pin_code)
        u_a = User(
            tenant_id=t_a_pub,
            branch_id=br_a1_pub,
            identifier=owner_a_id,
            email=owner_a_id,
            full_name=f"Owner 78A A {tag}",
            role="owner",
            password_hash=pin_hash,
            pin_hash=pin_hash,
            is_active=True,
        )
        u_b = User(
            tenant_id=t_b_pub,
            branch_id=br_b1.public_id,
            identifier=owner_b_id,
            email=owner_b_id,
            full_name=f"Owner 78A B {tag}",
            role="owner",
            password_hash=pin_hash,
            pin_hash=pin_hash,
            is_active=True,
        )
        db.add_all([u_a, u_b])
        db.flush()

        # Seed 1 MasterItem eksisting untuk menguji reuse tanpa duplikasi & tanpa menimpa harga master
        pelet_seed = MasterItem(
            tenant_id=t_a_pub,
            branch_id=br_a1_pub,
            name="Pelet Hemat 78A",
            normalized_name=normalize_item_name("Pelet Hemat 78A")[1],
            category="Pakan",
            unit_label="kg",
            default_cost_price=Decimal("22000.00"),
            default_sell_price=Decimal("32000.00"),
            source_tag="manual",
            is_active=True,
        )
        db.add(pelet_seed)
        db.commit()

    try:
        with TestClient(app) as client_a, TestClient(app) as client_b:
            hdr_a = _login_and_csrf(client_a, owner_a_id, pin_code)
            hdr_b = _login_and_csrf(client_b, owner_b_id, pin_code)

            # 1. Anti-float check di POS & Invoice
            bad_pos = client_a.post(
                "/api/v1/pos/sales",
                content=json.dumps(
                    {
                        "payment_method": "cash",
                        "items": [
                            {
                                "source_mode": "direct",
                                "item_name": "Aerator AntiFloat",
                                "qty": 1,
                                "unit_hpp": "100000.00",
                                "unit_price": 175000.5,
                            }
                        ],
                    }
                ),
                headers={**hdr_a, "Content-Type": "application/json"},
            )
            assert bad_pos.status_code == 422, f"Float POS wajib 422, dapat {bad_pos.status_code}"

            # 2. POS Outlet 1 dengan barang BARU -> otomatis daftar ke Master Barang & Gudang Outlet 1
            pos_new = client_a.post(
                "/api/v1/pos/sales",
                json={
                    "branch_public_id": br_a1_pub,
                    "payment_method": "cash",
                    "items": [
                        {
                            "source_mode": "direct",
                            "item_name": "Aerator Kolam Auto 78A",
                            "item_code": "AER-78A",
                            "barcode": "899780000001",
                            "unit_label": "unit",
                            "qty": 2,
                            "unit_hpp": "120000.00",
                            "unit_price": "175000.00",
                        },
                        {
                            "source_mode": "direct",
                            "item_name": "Pelet Hemat 78A",
                            "qty": 1,
                            "unit_hpp": "25000.00",
                            "unit_price": "35000.00",
                        },
                    ],
                },
                headers=hdr_a,
            )
            assert pos_new.status_code == 201, pos_new.text

            with SessionLocal() as db:
                aer_norm = normalize_item_name("Aerator Kolam Auto 78A")[1]
                aer_masters = (
                    db.execute(
                        select(MasterItem).where(
                            MasterItem.tenant_id == t_a_pub,
                            MasterItem.normalized_name == aer_norm,
                        )
                    )
                    .scalars()
                    .all()
                )
                assert len(aer_masters) == 1, f"Harus tepat 1 MasterItem Aerator, dapat {len(aer_masters)}"
                assert aer_masters[0].branch_id == br_a1_pub
                assert aer_masters[0].item_code == "AER-78A"
                assert aer_masters[0].barcode == "899780000001"
                assert Decimal(str(aer_masters[0].default_cost_price)) == Decimal("120000.00")
                assert Decimal(str(aer_masters[0].default_sell_price)) == Decimal("175000.00")
                assert aer_masters[0].source_tag == "auto_pos"

                # Pelet Hemat 78A tidak tergandakan & mempertahankan entri MasterItem yang sudah ada
                pel_masters = (
                    db.execute(
                        select(MasterItem).where(
                            MasterItem.tenant_id == t_a_pub,
                            MasterItem.normalized_name == normalize_item_name("Pelet Hemat 78A")[1],
                        )
                    )
                    .scalars()
                    .all()
                )
                assert len(pel_masters) == 1
                assert Decimal(str(pel_masters[0].default_cost_price)) == Decimal("22000.00")
                assert Decimal(str(pel_masters[0].default_sell_price)) == Decimal("32000.00")

                # Gudang Outlet 1 mencatat mutasi item baru
                mov_a1 = (
                    db.execute(
                        select(InventoryMovement).where(
                            InventoryMovement.tenant_id == t_a_pub,
                            InventoryMovement.branch_id == br_a1_pub,
                            InventoryMovement.item_name == "Aerator Kolam Auto 78A",
                        )
                    )
                    .scalars()
                    .all()
                )
                assert len(mov_a1) >= 2, "Gudang Outlet 1 harus mencatat auto_in & sale_out."

            # 3. Lookup & POS dari Outlet 2 dengan ejaan/spasi beda -> TIDAK menggandakan MasterItem & mencatat ke Gudang Outlet 2
            lk = client_a.get("/api/v1/master-items/lookup?q=Aerator")
            assert lk.status_code == 200, lk.text
            lk_names = [x["name"] for x in lk.json()["items"]]
            assert "Aerator Kolam Auto 78A" in lk_names, lk_names

            pos_o2 = client_a.post(
                "/api/v1/pos/sales",
                json={
                    "branch_public_id": br_a2_pub,
                    "payment_method": "transfer",
                    "items": [
                        {
                            "source_mode": "direct",
                            "item_name": "aerator   kolam auto 78a",
                            "qty": 1,
                            "unit_hpp": "120000.00",
                            "unit_price": "180000.00",
                        }
                    ],
                },
                headers=hdr_a,
            )
            assert pos_o2.status_code == 201, pos_o2.text

            with SessionLocal() as db:
                aer_count = (
                    db.execute(
                        select(MasterItem).where(
                            MasterItem.tenant_id == t_a_pub,
                            MasterItem.normalized_name == aer_norm,
                        )
                    )
                    .scalars()
                    .all()
                )
                assert len(aer_count) == 1, f"MasterItem tidak boleh ganda lintas outlet! ({len(aer_count)})"
                mov_a2 = (
                    db.execute(
                        select(InventoryMovement).where(
                            InventoryMovement.tenant_id == t_a_pub,
                            InventoryMovement.branch_id == br_a2_pub,
                            InventoryMovement.item_name == "aerator   kolam auto 78a",
                        )
                    )
                    .scalars()
                    .all()
                )
                assert len(mov_a2) >= 2, "Gudang Outlet 2 harus ikut mencatat mutasi."

            # 4. Invoice & Kuitansi (one_time + recurring) dengan item baru & item eksisting
            inv_res = client_a.post(
                "/api/v1/invoices",
                json={
                    "branch_id": br_a1_pub,
                    "customer_name": "Budi Pembudidaya",
                    "billing_mode": "one_time",
                    "initial_paid_amount": "190000.00",
                    "payment_method": "cash",
                    "items": [
                        {
                            "item_name": "Filter Media Japmat 78A",
                            "item_code": "JPM-78A",
                            "item_type": "goods",
                            "qty": "2",
                            "unit": "lembar",
                            "unit_price": "95000.00",
                            "unit_cost": "60000.00",
                        }
                    ],
                },
                headers=hdr_a,
            )
            assert inv_res.status_code in (200, 201), inv_res.text

            rec_receipt = client_a.post(
                "/api/v1/invoices",
                json={
                    "branch_id": br_a2_pub,
                    "customer_name": "Pak RT Kolam",
                    "billing_mode": "recurring",
                    "recurring_frequency": "monthly",
                    "initial_paid_amount": "0.00",
                    "items": [
                        {
                            "item_name": "Aerator Kolam Auto 78A",
                            "item_type": "goods",
                            "qty": "1",
                            "unit": "unit",
                            "unit_price": "175000.00",
                            "unit_cost": "120000.00",
                        }
                    ],
                },
                headers=hdr_a,
            )
            assert rec_receipt.status_code in (200, 201), rec_receipt.text

            with SessionLocal() as db:
                jap_masters = (
                    db.execute(
                        select(MasterItem).where(
                            MasterItem.tenant_id == t_a_pub,
                            MasterItem.normalized_name == normalize_item_name("Filter Media Japmat 78A")[1],
                        )
                    )
                    .scalars()
                    .all()
                )
                assert len(jap_masters) == 1, "Invoice harus auto-simpan 1 MasterItem baru."
                assert jap_masters[0].item_code == "JPM-78A"
                assert Decimal(str(jap_masters[0].default_cost_price)) == Decimal("60000.00")
                assert Decimal(str(jap_masters[0].default_sell_price)) == Decimal("95000.00")
                assert jap_masters[0].source_tag == "auto_invoice"

                aer_after_rec = (
                    db.execute(
                        select(MasterItem).where(
                            MasterItem.tenant_id == t_a_pub,
                            MasterItem.normalized_name == aer_norm,
                        )
                    )
                    .scalars()
                    .all()
                )
                assert len(aer_after_rec) == 1, "Kuitansi rutin tidak boleh menggandakan MasterItem."

            # 5. Isolasi tenant_id mutlak
            lk_b = client_b.get("/api/v1/master-items/lookup?q=Japmat")
            assert lk_b.status_code == 200
            assert len(lk_b.json()["items"]) == 0, "Tenant B tidak boleh melihat MasterItem milik Tenant A!"

            pos_b = client_b.post(
                "/api/v1/pos/sales",
                json={
                    "payment_method": "cash",
                    "items": [
                        {
                            "source_mode": "direct",
                            "item_name": "Aerator Kolam Auto 78A",
                            "qty": 1,
                            "unit_hpp": "100000.00",
                            "unit_price": "150000.00",
                        }
                    ],
                },
                headers=hdr_b,
            )
            assert pos_b.status_code == 201, pos_b.text
            with SessionLocal() as db:
                b_aer = (
                    db.execute(
                        select(MasterItem).where(
                            MasterItem.tenant_id == t_b_pub,
                            MasterItem.normalized_name == aer_norm,
                        )
                    )
                    .scalars()
                    .all()
                )
                assert len(b_aer) == 1 and Decimal(str(b_aer[0].default_sell_price)) == Decimal("150000.00")

        print("VERIFY_TASK_78A_OK")
        return 0
    finally:
        with SessionLocal() as db:
            _cleanup_tenant(db, t_a_pub)
            _cleanup_tenant(db, t_b_pub)
            db.commit()


if __name__ == "__main__":
    raise SystemExit(main())
