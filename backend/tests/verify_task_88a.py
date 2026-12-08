import re
import sys
import uuid
import zlib
from datetime import timedelta
from decimal import Decimal
from pathlib import Path
from typing import Dict, List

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
from app.models.koi_item import KoiItem  # noqa: E402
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


def _extract_pdf_text(pdf_bytes: bytes) -> str:
    """Ekstrak seluruh teks terdekompresi dari stream PDF untuk verifikasi isi laporan."""
    chunks: List[str] = []
    for match in re.finditer(rb"stream\r?\n(.*?)\r?\nendstream", pdf_bytes, re.DOTALL):
        raw = match.group(1)
        try:
            decoded = zlib.decompress(raw).decode("latin-1", errors="ignore")
        except zlib.error:
            decoded = raw.decode("latin-1", errors="ignore")
        chunks.append(decoded)
    return "\n".join(chunks)


def _cleanup_tenant(db, tid: str) -> None:
    inv_ids = db.execute(select(CustomerInvoice.id).where(CustomerInvoice.tenant_id == tid)).scalars().all()
    if inv_ids:
        db.execute(delete(CustomerInvoicePayment).where(CustomerInvoicePayment.invoice_id.in_(inv_ids)))
        db.execute(delete(CustomerInvoiceItem).where(CustomerInvoiceItem.invoice_id.in_(inv_ids)))
    db.execute(delete(CustomerInvoice).where(CustomerInvoice.tenant_id == tid))
    db.execute(delete(SalesItem).where(SalesItem.tenant_id == tid))
    db.execute(delete(SalesTransaction).where(SalesTransaction.tenant_id == tid))
    db.execute(text("DELETE FROM inventory_movements WHERE tenant_id = :tid"), {"tid": tid})
    db.execute(delete(KoiItem).where(KoiItem.tenant_id == tid))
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
    owner_a_id = f"own88a-a-{tag}@test.local"
    staff_a_id = f"stf88a-a-{tag}@test.local"
    owner_b_id = f"own88a-b-{tag}@test.local"
    t_a_pub = f"t88aa-{tag}"
    t_b_pub = f"t88ab-{tag}"
    pin_code = "888811"

    try:
        with SessionLocal() as db:
            now = utcnow()
            t_a = Tenant(
                public_id=t_a_pub,
                name=f"Farm Niatra 88A {tag}",
                slug=f"farm-niatra-88a-{tag}",
                subscription_plan="PRO",
                subscription_status="AKTIF",
                subscription_start_at=now,
                subscription_expires_at=now + timedelta(days=30),
                max_branches=5,
                is_public_marketplace=False,
            )
            t_b = Tenant(
                public_id=t_b_pub,
                name=f"Farm Pembanding 88A {tag}",
                slug=f"farm-b-88a-{tag}",
                subscription_plan="PRO",
                subscription_status="AKTIF",
                subscription_start_at=now,
                subscription_expires_at=now + timedelta(days=30),
                max_branches=5,
                is_public_marketplace=False,
            )
            db.add_all([t_a, t_b])
            db.flush()

            br_a1 = Branch(
                tenant_id=t_a_pub,
                name="Outlet Pusat 88A",
                is_main=True,
                is_active=True,
            )
            br_a2 = Branch(
                tenant_id=t_a_pub,
                name="Outlet Cabang 88A",
                is_main=False,
                is_active=True,
            )
            br_b1 = Branch(
                tenant_id=t_b_pub,
                name="Outlet Tenant B",
                is_main=True,
                is_active=True,
            )
            db.add_all([br_a1, br_a2, br_b1])
            db.flush()

            ensure_tenant_coa(db, t_a_pub)
            ensure_tenant_coa(db, t_b_pub)
            ensure_default_roles(db, t_a_pub)
            ensure_default_roles(db, t_b_pub)
            ensure_tenant_addons(db, t_a)
            ensure_tenant_addons(db, t_b)
            get_or_create_default_warehouse(db, t_a_pub, br_a1.public_id)
            get_or_create_default_warehouse(db, t_a_pub, br_a2.public_id)
            get_or_create_default_warehouse(db, t_b_pub, br_b1.public_id)

            staff_role = TenantRole(
                tenant_id=t_a_pub,
                name=f"Gudang Tanpa HPP {tag}",
                slug=f"gudang-tanpa-hpp-{tag}",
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
                full_name="Pemilik Farm 88A",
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
                full_name="Petugas Gudang 88A",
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
                full_name="Pemilik B 88A",
                role="owner",
                is_active=True,
            )
            db.add_all([owner_a, staff_a, owner_b])
            db.flush()

            koi_a = KoiItem(
                tenant_id=t_a_pub,
                branch_id=br_a1.public_id,
                sku=f"KOI-88A-{tag}",
                barcode=f"8998800{tag[:5]}",
                barcode_format="CODE128",
                name="Kohaku Super 88A",
                variety="Kohaku",
                size_cm=Decimal("32.50"),
                gender="female",
                cost_price=Decimal("450000.00"),
                sell_price=Decimal("850000.00"),
                stock_qty=12,
                status="available",
                is_listed_online=False,
            )
            db.add(koi_a)

            # Seed 22 MasterItem lintas kelompok agar total item > 20 untuk uji paginasi & PDF terkelompok
            categories_pool = ["Obat & Vitamin", "Peralatan Kolam", "Pakan Koi"]
            for i in range(1, 23):
                cat_name = categories_pool[(i - 1) % len(categories_pool)]
                stock_val = 4 if i <= 7 else 18  # 7 item kritis (< 10), 15 item aman (>= 10)
                item_label = f"Barang Stok {i:02d} {tag}"
                db.add(
                    MasterItem(
                        tenant_id=t_a_pub,
                        branch_id=br_a1.public_id,
                        item_code=f"SKU88-{i:02d}",
                        barcode=f"89988{i:04d}",
                        barcode_format="EAN13",
                        name=item_label,
                        normalized_name=normalize_item_name(item_label)[1],
                        category=cat_name,
                        unit_label="pcs" if cat_name == "Peralatan Kolam" else "btl",
                        default_cost_price=Decimal("25000.00") + Decimal(i * 1000),
                        default_sell_price=Decimal("45000.00") + Decimal(i * 1500),
                        default_stock_qty=stock_val,
                        source_tag="manual",
                        is_listed_online=False,
                        is_active=True,
                    )
                )
            db.commit()

            br_a1_pub = br_a1.public_id
            br_a2_pub = br_a2.public_id
            koi_a_pub = koi_a.public_id

        with TestClient(app) as client_a, TestClient(app) as client_staff, TestClient(app) as client_b:
            hdr_a = _login_and_csrf(client_a, owner_a_id, pin_code)
            _login_and_csrf(client_staff, staff_a_id, pin_code)
            _login_and_csrf(client_b, owner_b_id, pin_code)

            # 1. Manual Stock-In -> sinkron ke MasterItem & Kartu Stok
            si_pelet = client_a.post(
                "/api/v1/inventory/stock-in",
                json={
                    "branch_public_id": br_a1_pub,
                    "item_name": f"Pelet Breeder Pro {tag}",
                    "category": "Pakan Koi",
                    "unit_label": "sak",
                    "item_code": f"PLT-{tag[:4]}",
                    "qty": 25,
                    "unit_cost": "180000.00",
                    "credit_account_code": "1101",
                },
                headers=hdr_a,
            )
            assert si_pelet.status_code == 201, si_pelet.text
            assert si_pelet.json()["category"] == "Pakan Koi"

            # 2. Customer Invoice dengan qty 30 (> stok gudang 25) -> shortfall 5 auto_in, saldo akhir wajib 0 (bukan sisa 25!)
            inv_res = client_a.post(
                "/api/v1/invoices",
                json={
                    "branch_public_id": br_a1_pub,
                    "customer_name": "Pelanggan Grosir 88A",
                    "payment_method": "cash",
                    "items": [
                        {
                            "item_name": f"Pelet Breeder Pro {tag}",
                            "item_type": "goods",
                            "qty": "30",
                            "unit": "sak",
                            "unit_price": "240000.00",
                            "unit_cost": "180000.00",
                        }
                    ],
                },
                headers=hdr_a,
            )
            assert inv_res.status_code == 201, inv_res.text

            # 3. Stock-In Filter UV (15 pcs) lalu jual POS 8 pcs -> sisa tepat 7 (Kritis < 10)
            si_uv = client_a.post(
                "/api/v1/inventory/stock-in",
                json={
                    "branch_public_id": br_a1_pub,
                    "item_name": f"Filter UV Kolam {tag}",
                    "category": "Peralatan Kolam",
                    "unit_label": "unit",
                    "qty": 15,
                    "unit_cost": "210000.00",
                    "credit_account_code": "1101",
                },
                headers=hdr_a,
            )
            assert si_uv.status_code == 201, si_uv.text

            pos_sale = client_a.post(
                "/api/v1/pos/sales",
                json={
                    "branch_public_id": br_a1_pub,
                    "payment_method": "cash",
                    "items": [
                        {
                            "source_mode": "direct",
                            "item_name": f"Filter UV Kolam {tag}",
                            "use_existing_stock": True,
                            "qty": 8,
                            "unit_hpp": "210000.00",
                            "unit_price": "320000.00",
                        },
                        {
                            "source_mode": "catalog",
                            "koi_item_public_id": koi_a_pub,
                            "qty": 5,
                            "unit_price": "850000.00",
                        },
                    ],
                },
                headers=hdr_a,
            )
            assert pos_sale.status_code == 201, pos_sale.text

            # 4. Cek Kartu Stok halaman 1 (page_size=20) & halaman 2 + filter + counter stok kritis (< 10)
            sc_p1 = client_a.get("/api/v1/inventory/stock-cards")
            assert sc_p1.status_code == 200, sc_p1.text
            p1_data = sc_p1.json()
            assert p1_data["page"] == 1
            assert p1_data["page_size"] == 20
            assert len(p1_data["items"]) == 20, f"Page 1 harus 20 item, dapat {len(p1_data['items'])}"
            assert p1_data["total"] >= 25, f"Total harus >= 25 item, dapat {p1_data['total']}"
            assert p1_data["total_pages"] >= 2
            # 7 seeded critical + Pelet (0) + Filter UV (7) + Kohaku (7) = 10 critical items (<10)
            assert p1_data["critical_stock_count"] == 10, (
                f"Expected critical_stock_count == 10, got {p1_data['critical_stock_count']}"
            )
            assert "Pakan Koi" in p1_data["categories"]
            assert "Peralatan Kolam" in p1_data["categories"]
            assert "Obat & Vitamin" in p1_data["categories"]

            sc_p2 = client_a.get("/api/v1/inventory/stock-cards?page=2")
            assert sc_p2.status_code == 200, sc_p2.text
            p2_data = sc_p2.json()
            assert p2_data["page"] == 2
            assert len(p2_data["items"]) == p1_data["total"] - 20

            # Cek hasil sinkronisasi saldo Filter UV = 7, Pelet = 0, Kohaku = 7
            sc_uv = client_a.get(f"/api/v1/inventory/stock-cards?q=Filter UV Kolam {tag}")
            assert sc_uv.status_code == 200, sc_uv.text
            assert sc_uv.json()["items"][0]["stock_qty"] == 7
            assert sc_uv.json()["items"][0]["is_critical"] is True
            assert sc_uv.json()["items"][0]["stock_status"] == "kritis"

            sc_pelet = client_a.get(f"/api/v1/inventory/stock-cards?q=Pelet Breeder Pro {tag}")
            assert sc_pelet.status_code == 200, sc_pelet.text
            assert sc_pelet.json()["items"][0]["stock_qty"] == 0
            assert sc_pelet.json()["items"][0]["total_in"] == 30
            assert sc_pelet.json()["items"][0]["total_out"] == 30
            assert sc_pelet.json()["items"][0]["stock_status"] == "habis"

            sc_koi = client_a.get("/api/v1/inventory/stock-cards?q=Kohaku Super 88A")
            assert sc_koi.status_code == 200, sc_koi.text
            assert sc_koi.json()["items"][0]["stock_qty"] == 7
            assert sc_koi.json()["items"][0]["is_critical"] is True

            # Filter kategori & critical_only
            sc_crit = client_a.get("/api/v1/inventory/stock-cards?critical_only=true")
            assert sc_crit.status_code == 200
            assert sc_crit.json()["total"] == 10
            assert all(x["stock_qty"] < 10 for x in sc_crit.json()["items"])

            # Cek backward-compatible /inventory/movements dengan q & page_size=20
            mov_q = client_a.get(f"/api/v1/inventory/movements?q=Filter UV Kolam {tag}")
            assert mov_q.status_code == 200, mov_q.text
            mov_payload = mov_q.json()
            assert mov_payload["page_size"] == 20
            assert mov_payload["critical_stock_count"] == 10
            assert len(mov_payload["items"]) == 2  # stock_in + sale_out
            assert mov_payload["items"][0]["current_stock_qty"] == 7
            assert mov_payload["items"][0]["is_critical"] is True

            # 5. Ekspor PDF Terkelompok penuh (>20 item) untuk Owner (HPP terlihat)
            pdf_owner = client_a.get("/api/v1/inventory/stock-cards/export-pdf")
            assert pdf_owner.status_code == 200, pdf_owner.text
            assert pdf_owner.headers.get("content-type", "").startswith("application/pdf")
            assert "niatra-laporan-stok-a4-" in pdf_owner.headers.get("content-disposition", "")
            assert pdf_owner.content.startswith(b"%PDF-")
            pdf_txt = _extract_pdf_text(pdf_owner.content)
            assert "LAPORAN KARTU STOK" in pdf_txt
            assert "Kelompok: Obat & Vitamin" in pdf_txt
            assert "Kelompok: Pakan Koi" in pdf_txt
            assert "Kelompok: Peralatan Kolam" in pdf_txt
            # Pastikan item di atas batas page 1 (22 item + Pelet + Filter UV + Kohaku) semuanya terquery!
            assert f"Barang Stok 01 {tag}" in pdf_txt
            assert f"Barang Stok 22 {tag}" in pdf_txt
            assert "Kohaku Super 88A" in pdf_txt
            assert f"Pelet Breeder Pro {tag}" in pdf_txt
            assert "Rp 210.000" in pdf_txt

            # 6. Staff tanpa can_view_cost -> HPP & Nilai Persediaan tersamar di JSON dan PDF!
            stf_cards = client_staff.get("/api/v1/inventory/stock-cards?critical_only=true")
            assert stf_cards.status_code == 200, stf_cards.text
            assert stf_cards.json()["can_view_cost"] is False
            assert stf_cards.json()["total_inventory_value"] is None
            assert all(x["unit_hpp"] is None and x["inventory_value"] is None for x in stf_cards.json()["items"])

            stf_pdf = client_staff.get("/api/v1/inventory/stock-cards/export-pdf")
            assert stf_pdf.status_code == 200, stf_pdf.text
            stf_pdf_txt = _extract_pdf_text(stf_pdf.content)
            assert "Terproteksi" in stf_pdf_txt
            assert "Rp 210.000" not in stf_pdf_txt

            # 7. Isolasi Tenant Mutlak (anti-IDOR lintas tenant & cabang)
            cross_cards = client_b.get(f"/api/v1/inventory/stock-cards?branch_public_id={br_a1_pub}")
            assert cross_cards.status_code == 404, f"Harus 404 lintas tenant, dapat {cross_cards.status_code}"

            cross_pdf = client_b.get(f"/api/v1/inventory/stock-cards/export-pdf?branch_public_id={br_a2_pub}")
            assert cross_pdf.status_code == 404, f"Harus 404 lintas tenant, dapat {cross_pdf.status_code}"

            own_b_cards = client_b.get("/api/v1/inventory/stock-cards")
            assert own_b_cards.status_code == 200
            assert own_b_cards.json()["total"] == 0

            # Verifikasi audit log ekspor tercatat
            with SessionLocal() as db:
                aud_row = db.execute(
                    select(AuditLog).where(
                        AuditLog.tenant_id == t_a_pub,
                        AuditLog.action == "INVENTORY_STOCK_PDF_EXPORT",
                    )
                ).scalars().first()
                assert aud_row is not None, "AuditLog INVENTORY_STOCK_PDF_EXPORT wajib tercatat."

        print("ALL TASK_88A CHECKS PASSED!")
        return 0
    finally:
        with SessionLocal() as db:
            _cleanup_tenant(db, t_a_pub)
            _cleanup_tenant(db, t_b_pub)
            db.commit()


if __name__ == "__main__":
    raise SystemExit(main())
