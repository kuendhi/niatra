import sys
import uuid
from datetime import timedelta
from decimal import Decimal
from pathlib import Path
from typing import Dict

from dotenv import load_dotenv
from fastapi.testclient import TestClient
from sqlalchemy import delete, inspect, select

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))
load_dotenv(BACKEND_DIR / ".env")

from app.core.database import SessionLocal, engine  # noqa: E402
from app.core.init_db import init_db  # noqa: E402
from app.main import app  # noqa: E402
from app.models.accounting import ChartOfAccount, JournalEntry, JournalLine  # noqa: E402
from app.models.audit_log import AuditLog  # noqa: E402
from app.models.branch import Branch  # noqa: E402
from app.models.core_operations import InventoryMovement, SalesItem, SalesTransaction  # noqa: E402
from app.models.customer_recurring import Customer  # noqa: E402
from app.models.koi_item import KoiItem  # noqa: E402
from app.models.master_item import MasterItem  # noqa: E402
from app.models.pond_warehouse import PondWarehouse  # noqa: E402
from app.models.refresh_token import RefreshToken  # noqa: E402
from app.models.stock_opname import StockOpnameItem, StockOpnameSession  # noqa: E402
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
        db.execute(delete(StockOpnameItem).where(StockOpnameItem.tenant_id == tenant_pub))
        db.execute(delete(StockOpnameSession).where(StockOpnameSession.tenant_id == tenant_pub))
        db.execute(delete(JournalLine).where(JournalLine.tenant_id == tenant_pub))
        db.execute(delete(JournalEntry).where(JournalEntry.tenant_id == tenant_pub))
        db.execute(delete(SalesItem).where(SalesItem.tenant_id == tenant_pub))
        db.execute(delete(SalesTransaction).where(SalesTransaction.tenant_id == tenant_pub))
        db.execute(delete(InventoryMovement).where(InventoryMovement.tenant_id == tenant_pub))
        db.execute(delete(MasterItem).where(MasterItem.tenant_id == tenant_pub))
        db.execute(delete(KoiItem).where(KoiItem.tenant_id == tenant_pub))
        db.execute(delete(Customer).where(Customer.tenant_id == tenant_pub))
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
    pin_code = "246810"
    with SessionLocal() as db:
        tenant = Tenant(
            name=f"Farm Opname 30A {suffix}",
            slug=f"opname30a-{suffix.lower()}-{uuid.uuid4().hex[:6]}",
            store_slug=f"opname30a-store-{suffix.lower()}-{uuid.uuid4().hex[:6]}",
            phone_wa="081234563030",
            city="Blitar",
            address="Jl. Koi No. 30A",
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
            name="Outlet Pusat",
            address="Blitar",
            is_main=True,
            is_active=True,
        )
        db.add(branch)
        db.flush()

        ensure_default_roles(db, tenant.public_id)
        owner_ident = f"owner30a_{suffix.lower()}_{uuid.uuid4().hex[:5]}@niatra.test"
        db.add(
            User(
                tenant_id=tenant.public_id,
                branch_id=branch.public_id,
                full_name=f"Owner {suffix}",
                identifier=owner_ident,
                password_hash=hash_password(pin_code),
                pin_hash=hash_password(pin_code),
                role="owner",
                is_active=True,
            )
        )
        ensure_tenant_coa(db, tenant.public_id)
        ensure_tenant_addons(db, tenant)
        wh = get_or_create_default_warehouse(db, tenant.public_id, branch.public_id)

        db.commit()
        return {
            "tenant_id": tenant.public_id,
            "branch_id": branch.public_id,
            "wh_id": str(wh.id),
            "wh_pub": wh.public_id,
            "owner_ident": owner_ident,
            "pin": pin_code,
        }


def run() -> None:
    print("== Verify TASK_30A: Stock Opname 0/Minus, Auto-HET, HPP Opsional & SAK ==")
    init_db()
    init_db()

    insp = inspect(engine)
    sess_cols = {c["name"] for c in insp.get_columns("stock_opname_sessions")}
    item_cols = {c["name"] for c in insp.get_columns("stock_opname_items")}
    assert "has_unrecorded_hpp" in sess_cols
    for col in ("selling_price", "estimated_profit_loss", "hpp_missing", "profit_loss_note"):
        assert col in item_cols

    tag = uuid.uuid4().hex[:6]
    ta = _create_tenant(f"A{tag}")
    tb = _create_tenant(f"B{tag}")

    try:
        with TestClient(app) as client_a, TestClient(app) as client_b:
            la = client_a.post(
                "/api/v1/auth/login",
                json={"identifier": ta["owner_ident"], "pin": ta["pin"]},
            )
            assert la.status_code == 200, la.text
            ha = _csrf_headers(client_a)

            lb = client_b.post(
                "/api/v1/auth/login",
                json={"identifier": tb["owner_ident"], "pin": tb["pin"]},
            )
            assert lb.status_code == 200, lb.text

            # Seed MasterItem stok 0 & HPP 0 & HET 0, MasterItem HET sudah terisi, Koi sold stok 0, dan stok minus
            with SessionLocal() as db:
                wh_id = int(ta["wh_id"])
                db.add(
                    MasterItem(
                        tenant_id=ta["tenant_id"],
                        branch_id=ta["branch_id"],
                        name="Pakan Hi-Silk 5kg",
                        normalized_name=normalize_item_name("Pakan Hi-Silk 5kg")[1],
                        category="Pakan",
                        unit_label="sak",
                        default_cost_price=Decimal("0.00"),
                        default_sell_price=Decimal("0.00"),
                        default_stock_qty=0,
                        source_tag="manual",
                        is_active=True,
                    )
                )
                db.add(
                    MasterItem(
                        tenant_id=ta["tenant_id"],
                        branch_id=ta["branch_id"],
                        name="Garam Kolam Premium",
                        normalized_name=normalize_item_name("Garam Kolam Premium")[1],
                        category="Obat",
                        unit_label="kg",
                        default_cost_price=Decimal("15000.00"),
                        default_sell_price=Decimal("35000.00"),
                        default_stock_qty=0,
                        source_tag="manual",
                        is_active=True,
                    )
                )
                sold_koi = KoiItem(
                    tenant_id=ta["tenant_id"],
                    branch_id=ta["branch_id"],
                    sku=f"KOI-{tag}",
                    name="Kohaku Sold Zero",
                    variety="Kohaku",
                    size_cm=30,
                    cost_price=Decimal("0.00"),
                    sell_price=Decimal("0.00"),
                    stock_qty=0,
                    status="sold",
                )
                db.add(sold_koi)
                db.flush()
                sold_koi_id = sold_koi.id

                # Stok minus: masuk 1, keluar 4 -> net -3
                db.add(
                    InventoryMovement(
                        tenant_id=ta["tenant_id"],
                        branch_id=ta["branch_id"],
                        warehouse_id=wh_id,
                        item_name="Obat Ikan Anti Jamur",
                        movement_type="stock_in",
                        qty=1,
                        unit_cost=Decimal("0.00"),
                        total_cost=Decimal("0.00"),
                        reference_type="manual_stock",
                        source_module="warehouse",
                    )
                )
                db.add(
                    InventoryMovement(
                        tenant_id=ta["tenant_id"],
                        branch_id=ta["branch_id"],
                        warehouse_id=wh_id,
                        item_name="Obat Ikan Anti Jamur",
                        movement_type="sale_out",
                        qty=4,
                        unit_cost=Decimal("0.00"),
                        total_cost=Decimal("0.00"),
                        reference_type="pos_sale",
                        source_module="warehouse",
                    )
                )
                # Transaksi penjualan historis untuk Koi sold zero
                hist_sale = SalesTransaction(
                    tenant_id=ta["tenant_id"],
                    branch_id=ta["branch_id"],
                    client_request_id=f"hist-{uuid.uuid4().hex[:8]}",
                    invoice_number=f"INV-HIST-{tag}",
                    sale_date=utcnow(),
                    customer_name="Pembeli Lama",
                    subtotal_sales=Decimal("500000.00"),
                    discount_amount=Decimal("0.00"),
                    dpp_amount=Decimal("500000.00"),
                    grand_total=Decimal("500000.00"),
                    total_hpp=Decimal("0.00"),
                    payment_method="cash",
                    paid_amount=Decimal("500000.00"),
                    remaining_debt=Decimal("0.00"),
                    payment_status="paid",
                )
                db.add(hist_sale)
                db.flush()
                db.add(
                    SalesItem(
                        tenant_id=ta["tenant_id"],
                        sale_id=hist_sale.id,
                        source_mode="catalog",
                        koi_item_id=sold_koi_id,
                        warehouse_id=wh_id,
                        item_name="Kohaku Sold Zero",
                        qty=1,
                        unit_hpp=Decimal("0.00"),
                        unit_price=Decimal("500000.00"),
                        subtotal_hpp=Decimal("0.00"),
                        subtotal_price=Decimal("500000.00"),
                    )
                )
                db.commit()

            # 1. Penjualan POS langsung untuk "Pakan Hi-Silk 5kg" (harga jual 185.000) & "Garam Kolam Premium" (harga jual 45.000)
            sale_res = client_a.post(
                "/api/v1/pos/sales",
                json={
                    "client_request_id": f"pos30a-{uuid.uuid4().hex[:8]}",
                    "customer_name": "Pak Koi",
                    "payment_method": "cash",
                    "items": [
                        {
                            "source_mode": "direct",
                            "item_name": "Pakan Hi-Silk 5kg",
                            "qty": 2,
                            "unit_price": "185000.00",
                            "unit_hpp": "0.00",
                            "source_module": "warehouse",
                        },
                        {
                            "source_mode": "direct",
                            "item_name": "Garam Kolam Premium",
                            "qty": 1,
                            "unit_price": "45000.00",
                            "unit_hpp": "15000.00",
                            "source_module": "warehouse",
                        },
                    ],
                },
                headers=ha,
            )
            assert sale_res.status_code == 201, sale_res.text

            # 2. Cek GET /api/v1/stock-opname/sources: stok 0, minus, & auto-HET tidak menimpa HET existing
            src_res = client_a.get("/api/v1/stock-opname/sources")
            assert src_res.status_code == 200, src_res.text
            items_by_name = {it["item_name"]: it for it in src_res.json()["items"]}

            assert "Pakan Hi-Silk 5kg" in items_by_name
            pakan = items_by_name["Pakan Hi-Silk 5kg"]
            assert Decimal(pakan["system_qty"]) == Decimal("0.00")
            assert Decimal(pakan["selling_price"]) == Decimal("185000.00")
            assert pakan["het_auto_filled"] is True
            assert pakan["has_hpp"] is False

            assert "Garam Kolam Premium" in items_by_name
            garam = items_by_name["Garam Kolam Premium"]
            assert Decimal(garam["system_qty"]) == Decimal("0.00")
            assert Decimal(garam["selling_price"]) == Decimal("35000.00")
            assert garam["het_auto_filled"] is False

            assert "Obat Ikan Anti Jamur" in items_by_name
            obat = items_by_name["Obat Ikan Anti Jamur"]
            assert Decimal(obat["system_qty"]) == Decimal("-3.00")

            assert "Kohaku Sold Zero" in items_by_name
            koi_z = items_by_name["Kohaku Sold Zero"]
            assert Decimal(koi_z["system_qty"]) == Decimal("0.00")
            assert Decimal(koi_z["selling_price"]) == Decimal("500000.00")
            assert koi_z["het_auto_filled"] is True

            # Cek query parameter ?q=
            q_res = client_a.get("/api/v1/stock-opname/sources?q=Hi-Silk")
            assert q_res.status_code == 200
            assert any(it["item_name"] == "Pakan Hi-Silk 5kg" for it in q_res.json()["items"])

            # 3. Simpan Stock Opname TANPA HPP (harus tetap berhasil 201, stok diperbarui, jurnal SAK tidak dibuat angka fiktif)
            op_no_hpp = client_a.post(
                "/api/v1/stock-opname",
                json={
                    "source_module": "warehouse",
                    "notes": "Opname tanpa HPP dulu",
                    "items": [
                        {
                            "item_name": "Pakan Hi-Silk 5kg",
                            "physical_qty": "10.00",
                            "unit_cost": None,
                        },
                        {
                            "item_name": "Obat Ikan Anti Jamur",
                            "physical_qty": "2.00",
                            "unit_cost": None,
                        },
                    ],
                },
                headers=ha,
            )
            assert op_no_hpp.status_code == 201, op_no_hpp.text
            no_hpp_body = op_no_hpp.json()
            assert no_hpp_body["has_unrecorded_hpp"] is True
            assert no_hpp_body["journal_entry_id"] is None
            by_name_1 = {it["item_name"]: it for it in no_hpp_body["items"]}
            assert by_name_1["Pakan Hi-Silk 5kg"]["hpp_missing"] is True
            assert by_name_1["Pakan Hi-Silk 5kg"]["profit_loss_note"] is not None
            assert Decimal(by_name_1["Obat Ikan Anti Jamur"]["system_qty"]) == Decimal("-3.00")
            assert Decimal(by_name_1["Obat Ikan Anti Jamur"]["diff_qty"]) == Decimal("5.00")

            # Pastikan stok sistem ter-update (Obat menjadi +2, Pakan menjadi +10 & auto-HET tersimpan di MasterItem)
            src_after = client_a.get("/api/v1/stock-opname/sources")
            after_map = {it["item_name"]: it for it in src_after.json()["items"]}
            assert Decimal(after_map["Obat Ikan Anti Jamur"]["system_qty"]) == Decimal("2.00")
            assert Decimal(after_map["Pakan Hi-Silk 5kg"]["system_qty"]) == Decimal("10.00")

            # 4. Input HPP opsional saat Opname berikutnya -> simpan HPP ke Master & catat Jurnal SAK seimbang
            op_with_hpp = client_a.post(
                "/api/v1/stock-opname",
                json={
                    "source_module": "warehouse",
                    "notes": "Opname lengkapi HPP",
                    "items": [
                        {
                            "item_name": "Pakan Hi-Silk 5kg",
                            "physical_qty": "12.00",
                            "unit_cost": "140000.00",
                        }
                    ],
                },
                headers=ha,
            )
            assert op_with_hpp.status_code == 201, op_with_hpp.text
            hpp_body = op_with_hpp.json()
            assert hpp_body["has_unrecorded_hpp"] is False
            assert hpp_body["journal_entry_id"] is not None
            assert Decimal(hpp_body["total_discrepancy_value"]) == Decimal("280000.00")
            pakan_saved = hpp_body["items"][0]
            assert pakan_saved["hpp_missing"] is False
            assert Decimal(pakan_saved["selling_price"]) == Decimal("185000.00")
            assert Decimal(pakan_saved["estimated_profit_loss"]) == Decimal("90000.00")

            with SessionLocal() as db:
                j_lines = (
                    db.execute(
                        select(JournalLine).where(
                            JournalLine.journal_entry_id == hpp_body["journal_entry_id"]
                        )
                    )
                    .scalars()
                    .all()
                )
                assert sum((ln.debit for ln in j_lines), Decimal("0.00")) == Decimal("280000.00")
                assert sum((ln.credit for ln in j_lines), Decimal("0.00")) == Decimal("280000.00")

                mi = db.execute(
                    select(MasterItem).where(
                        MasterItem.tenant_id == ta["tenant_id"],
                        MasterItem.normalized_name == normalize_item_name("Pakan Hi-Silk 5kg")[1],
                    )
                ).scalar_one()
                assert mi.default_cost_price == Decimal("140000.00")
                assert mi.default_sell_price == Decimal("185000.00")
                assert mi.default_stock_qty == 12

            # 5. Isolasi tenant mutlak
            b_src = client_b.get("/api/v1/stock-opname/sources")
            assert b_src.status_code == 200
            b_names = {it["item_name"] for it in b_src.json()["items"]}
            assert "Pakan Hi-Silk 5kg" not in b_names
            assert "Obat Ikan Anti Jamur" not in b_names
            idor = client_b.get(f"/api/v1/stock-opname/{hpp_body['public_id']}")
            assert idor.status_code == 404

        print("VERIFY_TASK_30A: ALL ZERO/NEGATIVE STOCK, AUTO-HET, OPTIONAL HPP & SAK CHECKS PASSED!")
    finally:
        _cleanup_tenant(ta["tenant_id"])
        _cleanup_tenant(tb["tenant_id"])


if __name__ == "__main__":
    run()
