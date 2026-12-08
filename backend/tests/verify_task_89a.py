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
    owner_a_id = f"own89a-a-{tag}@test.local"
    staff_a_id = f"stf89a-a-{tag}@test.local"
    owner_b_id = f"own89a-b-{tag}@test.local"
    t_a_pub = f"t89aa-{tag}"
    t_b_pub = f"t89ab-{tag}"
    pin_code = "898911"

    try:
        with SessionLocal() as db:
            now = utcnow()
            t_a = Tenant(
                public_id=t_a_pub,
                name=f"Farm Niatra 89A {tag}",
                slug=f"farm-niatra-89a-{tag}",
                subscription_plan="PRO",
                subscription_status="AKTIF",
                subscription_start_at=now,
                subscription_expires_at=now + timedelta(days=30),
                max_branches=5,
                is_public_marketplace=False,
            )
            t_b = Tenant(
                public_id=t_b_pub,
                name=f"Farm Pembanding 89A {tag}",
                slug=f"farm-b-89a-{tag}",
                subscription_plan="PRO",
                subscription_status="AKTIF",
                subscription_start_at=now,
                subscription_expires_at=now + timedelta(days=30),
                max_branches=5,
                is_public_marketplace=False,
            )
            db.add_all([t_a, t_b])
            db.flush()

            br_a1 = Branch(tenant_id=t_a_pub, name="Outlet Pusat 89A", is_main=True, is_active=True)
            br_a2 = Branch(tenant_id=t_a_pub, name="Outlet Timur 89A", is_main=False, is_active=True)
            br_b1 = Branch(tenant_id=t_b_pub, name="Outlet Tenant B 89A", is_main=True, is_active=True)
            db.add_all([br_a1, br_a2, br_b1])
            db.flush()

            ensure_tenant_coa(db, t_a_pub)
            ensure_tenant_coa(db, t_b_pub)
            ensure_default_roles(db, t_a_pub)
            ensure_default_roles(db, t_b_pub)
            ensure_tenant_addons(db, t_a)
            ensure_tenant_addons(db, t_b)

            wh_a1 = get_or_create_default_warehouse(db, t_a_pub, br_a1.public_id)
            wh_a2 = PondWarehouse(
                tenant_id=t_a_pub,
                branch_id=br_a2.public_id,
                name="Gudang Timur 89A",
                type="GUDANG",
                status="AKTIF",
                is_default_warehouse=True,
            )
            db.add(wh_a2)
            get_or_create_default_warehouse(db, t_b_pub, br_b1.public_id)
            db.flush()

            staff_role = TenantRole(
                tenant_id=t_a_pub,
                name=f"Staf Tanpa HPP {tag}",
                slug=f"staf-tanpa-hpp-89a-{tag}",
                is_system_owner=False,
                is_active=True,
            )
            db.add(staff_role)
            db.flush()
            db.add(
                TenantRolePermission(
                    tenant_id=t_a_pub,
                    role_id=staff_role.id,
                    module_code="inventory",
                    can_view=True,
                    can_create_edit=False,
                    can_delete=False,
                    can_view_cost=False,
                )
            )

            pin_hash = hash_password(pin_code)
            owner_a = User(
                tenant_id=t_a_pub,
                branch_id=br_a1.public_id,
                identifier=owner_a_id,
                email=owner_a_id,
                password_hash=pin_hash,
                pin_hash=pin_hash,
                full_name="Pemilik Farm 89A",
                role="owner",
                is_active=True,
            )
            staff_a = User(
                tenant_id=t_a_pub,
                branch_id=br_a1.public_id,
                identifier=staff_a_id,
                email=staff_a_id,
                password_hash=pin_hash,
                pin_hash=pin_hash,
                full_name="Staf Master 89A",
                role="staff",
                custom_role_id=staff_role.id,
                is_active=True,
            )
            owner_b = User(
                tenant_id=t_b_pub,
                branch_id=br_b1.public_id,
                identifier=owner_b_id,
                email=owner_b_id,
                password_hash=pin_hash,
                pin_hash=pin_hash,
                full_name="Pemilik B 89A",
                role="owner",
                is_active=True,
            )
            db.add_all([owner_a, staff_a, owner_b])
            db.flush()

            # 1) Seed 22 MasterItem across 3 categories & 2 branches (some missing HPP / barcode)
            cats = ["Pakan", "Peralatan", "Obat"]
            for idx in range(1, 23):
                cat = cats[(idx - 1) % len(cats)]
                br_target = br_a1.public_id if idx <= 16 else br_a2.public_id
                has_hpp = idx > 5
                has_bc = idx > 7
                item_name = f"Master Item {idx:02d} {tag}"
                db.add(
                    MasterItem(
                        tenant_id=t_a_pub,
                        branch_id=br_target,
                        item_code=f"MI89-{idx:02d}",
                        barcode=f"89989{idx:04d}" if has_bc else None,
                        barcode_format="EAN13" if has_bc else None,
                        name=item_name,
                        normalized_name=normalize_item_name(item_name)[1],
                        category=cat,
                        unit_label="sak" if cat == "Pakan" else "pcs",
                        default_cost_price=Decimal("30000.00") if has_hpp else Decimal("0.00"),
                        default_sell_price=Decimal("55000.00"),
                        default_stock_qty=12,
                        source_tag="manual",
                        is_listed_online=(idx % 2 == 1),
                        is_active=True,
                    )
                )

            # 2) Seed unsynced Warehouse Movement (legacy without MasterItem row!) in Gudang Timur
            db.add(
                InventoryMovement(
                    tenant_id=t_a_pub,
                    branch_id=br_a2.public_id,
                    warehouse_id=wh_a2.id,
                    koi_item_id=None,
                    item_name=f"Filter Air Legacy {tag}",
                    movement_type="stock_in",
                    qty=12,
                    unit_cost=Decimal("75000.00"),
                    total_cost=Decimal("900000.00"),
                    reference_type="manual_stock",
                )
            )

            # 3) Seed unsynced POS SalesItem (direct) without MasterItem row
            sale_row = SalesTransaction(
                tenant_id=t_a_pub,
                branch_id=br_a1.public_id,
                client_request_id=str(uuid.uuid4()),
                invoice_number=f"INV-89A-{tag}",
                sale_date=now,
                customer_name="Pelanggan Umum",
                subtotal_sales=Decimal("96000.00"),
                discount_amount=Decimal("0.00"),
                dpp_amount=Decimal("96000.00"),
                is_pkp_applied=False,
                tax_percent=Decimal("0.00"),
                tax_amount=Decimal("0.00"),
                grand_total=Decimal("96000.00"),
                total_hpp=Decimal("60000.00"),
                payment_method="cash",
                paid_amount=Decimal("96000.00"),
                remaining_debt=Decimal("0.00"),
                payment_status="paid",
            )
            db.add(sale_row)
            db.flush()
            db.add(
                SalesItem(
                    tenant_id=t_a_pub,
                    sale_id=sale_row.id,
                    source_mode="direct",
                    warehouse_id=wh_a1.id,
                    item_name=f"Pelet Khusus POS {tag}",
                    qty=2,
                    unit_hpp=Decimal("30000.00"),
                    unit_price=Decimal("48000.00"),
                    subtotal_hpp=Decimal("60000.00"),
                    subtotal_price=Decimal("96000.00"),
                )
            )

            # 4) Seed unsynced CustomerInvoiceItem (goods) without MasterItem row
            cust_a = Customer(
                tenant_id=t_a_pub,
                branch_id=br_a1.public_id,
                name="Pelanggan Invoice 89A",
            )
            db.add(cust_a)
            db.flush()
            inv_row = CustomerInvoice(
                tenant_id=t_a_pub,
                branch_id=br_a1.public_id,
                customer_id=cust_a.id,
                client_request_id=str(uuid.uuid4()),
                invoice_no=f"KWT-89A-{tag}",
                invoice_date=now.date(),
                due_date=now.date(),
                total_amount=Decimal("110000.00"),
                paid_amount=Decimal("110000.00"),
                remaining_amount=Decimal("0.00"),
                status="paid",
            )
            db.add(inv_row)
            db.flush()
            db.add(
                CustomerInvoiceItem(
                    tenant_id=t_a_pub,
                    invoice_id=inv_row.id,
                    item_name=f"Jaring Panen Invoice {tag}",
                    item_type="goods",
                    qty=Decimal("1.00"),
                    unit="unit",
                    unit_price=Decimal("110000.00"),
                    subtotal=Decimal("110000.00"),
                    stock_action="created_warehouse_asset",
                )
            )
            db.commit()

            br_a1_pub = br_a1.public_id
            wh_a2_pub = wh_a2.public_id

        with TestClient(app) as client_a, TestClient(app) as client_staff, TestClient(app) as client_b:
            hdr_a = _login_and_csrf(client_a, owner_a_id, pin_code)
            _login_and_csrf(client_staff, staff_a_id, pin_code)
            _login_and_csrf(client_b, owner_b_id, pin_code)

            # 1. Anti-float check di POST /api/v1/master-items
            bad_float = client_a.post(
                "/api/v1/master-items",
                content=json.dumps({"name": "Item Float 89A", "default_sell_price": 12000.5}),
                headers={**hdr_a, "Content-Type": "application/json"},
            )
            assert bad_float.status_code == 422, bad_float.text

            # 2. Panggil GET /api/v1/master-items -> otomatis sinkronisasi 3 item gudang/POS/invoice + paginasi default 20!
            p1 = client_a.get("/api/v1/master-items")
            assert p1.status_code == 200, p1.text
            d1 = p1.json()
            assert d1["synced_missing_count"] == 3, f"Harus sync 3 item, dapat {d1['synced_missing_count']}"
            assert d1["total_master_count"] == 25, f"Total master harus 25, dapat {d1['total_master_count']}"
            assert d1["total"] == 25
            assert d1["page"] == 1
            assert d1["page_size"] == 20
            assert d1["total_pages"] == 2
            assert len(d1["items"]) == 20

            # Verifikasi analitik kategori & lokasi & kelengkapan
            cat_sum = sum(int(x["count"]) for x in d1["categories_summary"])
            assert cat_sum == 25, f"Jumlah kategori harus 25, dapat {cat_sum}"
            loc_names = [x["location_name"] for x in d1["locations_summary"]]
            assert "Gudang Timur 89A" in loc_names, loc_names
            assert "Outlet Pusat 89A" in loc_names, loc_names
            assert d1["missing_hpp_count"] == 6  # 5 seeded + 1 invoice item without unit_hpp
            assert d1["missing_barcode_count"] == 10  # 7 seeded + 3 synced items

            # Halaman 2 harus berisi tepat 5 item sisa
            p2 = client_a.get("/api/v1/master-items?page=2")
            assert p2.status_code == 200, p2.text
            assert p2.json()["page"] == 2
            assert len(p2.json()["items"]) == 5

            # Filter berdasarkan lokasi Gudang Timur -> Filter Air Legacy muncul beserta live_stock_qty = 12
            wh_flt = client_a.get(f"/api/v1/master-items?location_key=wh:{wh_a2_pub}")
            assert wh_flt.status_code == 200, wh_flt.text
            assert wh_flt.json()["total"] == 1
            legacy_item = wh_flt.json()["items"][0]
            assert legacy_item["name"] == f"Filter Air Legacy {tag}"
            assert legacy_item["live_stock_qty"] == 12
            assert Decimal(legacy_item["default_cost_price"]) == Decimal("75000.00")
            assert "Gudang Timur 89A" in legacy_item["warehouse_names"]

            # Filter missing_barcode=true & smart search q
            mb_res = client_a.get("/api/v1/master-items?missing_barcode=true")
            assert mb_res.status_code == 200
            assert mb_res.json()["total"] == 10

            q_res = client_a.get(f"/api/v1/master-items?q=Pelet Khusus POS {tag}")
            assert q_res.status_code == 200
            assert q_res.json()["total"] == 1
            assert Decimal(q_res.json()["items"][0]["default_sell_price"]) == Decimal("48000.00")

            # Staff tanpa izin HPP -> missing_hpp_count = None & default_cost_price = None
            stf_res = client_staff.get("/api/v1/master-items")
            assert stf_res.status_code == 200, stf_res.text
            assert stf_res.json()["can_view_cost"] is False
            assert stf_res.json()["missing_hpp_count"] is None
            assert all(it["default_cost_price"] is None for it in stf_res.json()["items"])

            # Isolasi Tenant Mutlak (anti-IDOR lintas tenant)
            cross_br = client_b.get(f"/api/v1/master-items?branch_id={br_a1_pub}")
            assert cross_br.status_code == 404, f"Harus 404 lintas tenant, dapat {cross_br.status_code}"

            cross_wh = client_b.get(f"/api/v1/master-items?location_key=wh:{wh_a2_pub}")
            assert cross_wh.status_code == 404, f"Harus 404 lintas tenant, dapat {cross_wh.status_code}"

            own_b = client_b.get("/api/v1/master-items")
            assert own_b.status_code == 200
            assert own_b.json()["total"] == 0

        print("ALL TASK_89A CHECKS PASSED!")
        return 0
    finally:
        with SessionLocal() as db:
            _cleanup_tenant(db, t_a_pub)
            _cleanup_tenant(db, t_b_pub)
            db.commit()


if __name__ == "__main__":
    raise SystemExit(main())
