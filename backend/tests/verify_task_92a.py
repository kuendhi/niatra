import sys
import uuid
from datetime import date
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
from app.services.security_utils import hash_password, utcnow  # noqa: E402


def _login_and_csrf(client: TestClient, identifier: str, pin: str) -> Dict[str, str]:
    res = client.post("/api/v1/auth/login", json={"identifier": identifier, "pin": pin})
    assert res.status_code == 200, f"Login gagal ({identifier}): {res.status_code} {res.text}"
    csrf = client.cookies.get("XSRF-TOKEN") or ""
    assert csrf, "Cookie XSRF-TOKEN tidak ditemukan."
    return {"X-CSRF-Token": csrf}


def _cleanup_tenant(db, tid: str) -> None:
    db.execute(delete(CustomerInvoicePayment).where(CustomerInvoicePayment.tenant_id == tid))
    db.execute(delete(CustomerInvoiceItem).where(CustomerInvoiceItem.tenant_id == tid))
    db.execute(delete(CustomerInvoice).where(CustomerInvoice.tenant_id == tid))
    db.execute(delete(Customer).where(Customer.tenant_id == tid))
    db.execute(text("DELETE FROM inventory_movements WHERE tenant_id = :tid"), {"tid": tid})
    db.execute(delete(KoiItem).where(KoiItem.tenant_id == tid))
    db.execute(delete(MasterItem).where(MasterItem.tenant_id == tid))
    db.execute(delete(JournalLine).where(JournalLine.tenant_id == tid))
    db.execute(delete(JournalEntry).where(JournalEntry.tenant_id == tid))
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
    db.commit()


def main() -> int:
    init_db()
    tag = uuid.uuid4().hex[:8]
    t_a_pub = str(uuid.uuid4())
    t_b_pub = str(uuid.uuid4())
    pin = "246810"
    email_a = f"owner-92a-{tag}@niatra.local"
    email_staff = f"staff-92a-{tag}@niatra.local"
    email_b = f"owner-b-92a-{tag}@niatra.local"

    try:
        with SessionLocal() as db:
            t_a = Tenant(
                public_id=t_a_pub,
                name=f"Farm 92A {tag}",
                slug=f"farm-92a-{tag}",
                subscription_plan="PRO",
                subscription_status="AKTIF",
                subscription_start_at=utcnow(),
                subscription_expires_at=utcnow().replace(year=2030),
                max_branches=5,
            )
            t_b = Tenant(
                public_id=t_b_pub,
                name=f"Farm B 92A {tag}",
                slug=f"farm-b-92a-{tag}",
                subscription_plan="PRO",
                subscription_status="AKTIF",
                subscription_start_at=utcnow(),
                subscription_expires_at=utcnow().replace(year=2030),
                max_branches=3,
            )
            db.add_all([t_a, t_b])
            db.flush()

            br_a = Branch(tenant_id=t_a_pub, name="Pusat 92A", is_main=True, is_active=True)
            br_b = Branch(tenant_id=t_b_pub, name="Pusat B", is_main=True, is_active=True)
            db.add_all([br_a, br_b])
            db.flush()

            ensure_tenant_coa(db, t_a_pub)
            ensure_tenant_coa(db, t_b_pub)
            ensure_tenant_addons(db, t_a)
            ensure_tenant_addons(db, t_b)
            roles_a = ensure_default_roles(db, t_a_pub)
            roles_b = ensure_default_roles(db, t_b_pub)
            get_or_create_default_warehouse(db, t_a_pub, br_a.public_id)
            get_or_create_default_warehouse(db, t_b_pub, br_b.public_id)

            ro_view_only = TenantRole(
                tenant_id=t_a_pub,
                name="ViewerOnly92A",
                slug=f"viewer-92a-{tag}",
                is_system_owner=False,
                is_active=True,
            )
            db.add(ro_view_only)
            db.flush()
            db.add_all(
                [
                    TenantRolePermission(
                        tenant_id=t_a_pub,
                        role_id=ro_view_only.id,
                        module_code="finance_sak",
                        can_view=True,
                        can_create_edit=False,
                        can_delete=False,
                        can_view_cost=True,
                    ),
                    TenantRolePermission(
                        tenant_id=t_a_pub,
                        role_id=ro_view_only.id,
                        module_code="pos",
                        can_view=True,
                        can_create_edit=False,
                        can_delete=False,
                        can_view_cost=True,
                    ),
                ]
            )

            pin_hash = hash_password(pin)
            u_a = User(
                tenant_id=t_a_pub,
                branch_id=br_a.public_id,
                custom_role_id=next((r.id for r in roles_a if r.is_system_owner), None),
                full_name="Owner 92A",
                identifier=email_a,
                email=email_a,
                password_hash=pin_hash,
                pin_hash=pin_hash,
                role="owner",
                is_active=True,
            )
            u_staff = User(
                tenant_id=t_a_pub,
                branch_id=br_a.public_id,
                custom_role_id=ro_view_only.id,
                full_name="Viewer 92A",
                identifier=email_staff,
                email=email_staff,
                password_hash=pin_hash,
                pin_hash=pin_hash,
                role="staff",
                is_active=True,
            )
            u_b = User(
                tenant_id=t_b_pub,
                branch_id=br_b.public_id,
                custom_role_id=next((r.id for r in roles_b if r.is_system_owner), None),
                full_name="Owner B 92A",
                identifier=email_b,
                email=email_b,
                password_hash=pin_hash,
                pin_hash=pin_hash,
                role="owner",
                is_active=True,
            )
            db.add_all([u_a, u_staff, u_b])
            db.flush()

            koi_old = KoiItem(
                tenant_id=t_a_pub,
                branch_id=br_a.public_id,
                sku=f"KOI-OLD-{tag}",
                name=f"Koi Showa Awal {tag}",
                variety="Showa",
                size_cm=Decimal("30.00"),
                cost_price=Decimal("60000.00"),
                sell_price=Decimal("100000.00"),
                stock_qty=5,
                status="available",
            )
            koi_new = KoiItem(
                tenant_id=t_a_pub,
                branch_id=br_a.public_id,
                sku=f"KOI-NEW-{tag}",
                name=f"Koi Kohaku Baru {tag}",
                variety="Kohaku",
                size_cm=Decimal("35.00"),
                cost_price=Decimal("90000.00"),
                sell_price=Decimal("150000.00"),
                stock_qty=4,
                status="available",
            )
            db.add_all([koi_old, koi_new])
            db.commit()

            koi_old_pub = koi_old.public_id
            koi_new_pub = koi_new.public_id

        ref_day = date(2026, 12, 8).isoformat()
        with (
            TestClient(app) as client_a,
            TestClient(app) as client_staff,
            TestClient(app) as client_b,
        ):
            hdr_a = _login_and_csrf(client_a, email_a, pin)
            hdr_staff = _login_and_csrf(client_staff, email_staff, pin)
            hdr_b = _login_and_csrf(client_b, email_b, pin)

            # 1. Buat Invoice A belum lunas dan belum ada pembayaran sama sekali (Rp 200.000)
            create_a = client_a.post(
                "/api/v1/invoices",
                headers=hdr_a,
                json={
                    "customer_name": "Pak Agus 92A",
                    "customer_whatsapp": f"0813920{tag[:5]}",
                    "invoice_date": ref_day,
                    "due_date": "2026-12-15",
                    "billing_mode": "one_time",
                    "initial_paid_amount": "0.00",
                    "notes": "Draft awal tagihan",
                    "items": [
                        {
                            "koi_item_public_id": koi_old_pub,
                            "item_name": f"Koi Showa Awal {tag}",
                            "item_type": "goods",
                            "qty": "2.00",
                            "unit": "ekor",
                            "unit_price": "100000.00",
                            "unit_cost": "60000.00",
                        }
                    ],
                },
            )
            assert create_a.status_code == 201, create_a.text
            inv_a = create_a.json()
            inv_a_pub = inv_a["public_id"]
            assert inv_a["status"] == "unpaid"
            assert Decimal(inv_a["paid_amount"]) == Decimal("0.00")
            assert Decimal(inv_a["total_amount"]) == Decimal("200000.00")
            assert inv_a["can_edit"] is True
            assert inv_a["edit_blocked_reason"] is None

            # Cek stok Koi Showa berkurang 5 -> 3 saat invoice dibuat
            with SessionLocal() as db:
                assert (
                    db.execute(
                        select(KoiItem.stock_qty).where(KoiItem.public_id == koi_old_pub)
                    ).scalar_one()
                    == 3
                )

            # 2. Penyelundupan DP di payload update wajib ditolak (422)
            bad_smuggle = client_a.put(
                f"/api/v1/invoices/{inv_a_pub}",
                headers=hdr_a,
                json={
                    "initial_paid_amount": "50000.00",
                    "items": [
                        {
                            "item_name": "Jasa Kolam",
                            "item_type": "service",
                            "qty": "1.00",
                            "unit": "paket",
                            "unit_price": "300000.00",
                        }
                    ],
                },
            )
            assert bad_smuggle.status_code == 422, bad_smuggle.text

            # 3. RBAC staff tanpa izin create_edit wajib ditolak (403)
            stf_edit = client_staff.put(
                f"/api/v1/invoices/{inv_a_pub}",
                headers=hdr_staff,
                json={
                    "items": [
                        {
                            "item_name": "Jasa Kolam",
                            "item_type": "service",
                            "qty": "1.00",
                            "unit": "paket",
                            "unit_price": "300000.00",
                        }
                    ]
                },
            )
            assert stf_edit.status_code == 403, stf_edit.text

            # 4. Cross-tenant B edit invoice A wajib 404
            b_edit = client_b.put(
                f"/api/v1/invoices/{inv_a_pub}",
                headers=hdr_b,
                json={
                    "items": [
                        {
                            "item_name": "Sabotase",
                            "item_type": "service",
                            "qty": "1.00",
                            "unit": "paket",
                            "unit_price": "10000.00",
                        }
                    ]
                },
            )
            assert b_edit.status_code == 404, b_edit.text

            # 5. Edit Invoice A sukses (Koi lama dikembalikan 3->5, ganti jasa 350rb + Koi baru 150rb = Rp 500.000)
            edit_res = client_a.put(
                f"/api/v1/invoices/{inv_a_pub}",
                headers=hdr_a,
                json={
                    "customer_id": inv_a["customer_public_id"],
                    "invoice_date": ref_day,
                    "due_date": "2026-12-20",
                    "billing_mode": "one_time",
                    "notes": "Revisi tagihan sebelum dibayar",
                    "items": [
                        {
                            "item_name": f"Jasa Perawatan Kolam {tag}",
                            "item_type": "service",
                            "qty": "1.00",
                            "unit": "paket",
                            "unit_price": "350000.00",
                        },
                        {
                            "koi_item_public_id": koi_new_pub,
                            "item_name": f"Koi Kohaku Baru {tag}",
                            "item_type": "goods",
                            "qty": "1.00",
                            "unit": "ekor",
                            "unit_price": "150000.00",
                            "unit_cost": "90000.00",
                        },
                    ],
                },
            )
            assert edit_res.status_code == 200, edit_res.text
            edited = edit_res.json()
            assert Decimal(edited["total_amount"]) == Decimal("500000.00")
            assert Decimal(edited["remaining_amount"]) == Decimal("500000.00")
            assert Decimal(edited["paid_amount"]) == Decimal("0.00")
            assert edited["status"] == "unpaid"
            assert edited["notes"] == "Revisi tagihan sebelum dibayar"
            assert edited["due_date"] == "2026-12-20"
            assert edited["can_edit"] is True
            assert len(edited["items"]) == 2

            # Verifikasi stok Koi lama dikembalikan ke 5 & Koi baru berkurang 4->3
            with SessionLocal() as db:
                assert (
                    db.execute(
                        select(KoiItem.stock_qty).where(KoiItem.public_id == koi_old_pub)
                    ).scalar_one()
                    == 5
                )
                assert (
                    db.execute(
                        select(KoiItem.stock_qty).where(KoiItem.public_id == koi_new_pub)
                    ).scalar_one()
                    == 3
                )
                # Verifikasi semua jurnal tenant A seimbang Debit == Kredit + ada reversal & active entry
                entries = (
                    db.execute(
                        select(JournalEntry).where(JournalEntry.tenant_id == t_a_pub)
                    )
                    .scalars()
                    .all()
                )
                ref_types = {e.reference_type for e in entries}
                assert "customer_invoice_revised" in ref_types
                assert "customer_invoice_reversal" in ref_types
                assert "customer_invoice" in ref_types
                for je in entries:
                    assert Decimal(str(je.total_debit)) == Decimal(str(je.total_credit))
                    assert Decimal(str(je.total_debit)) > Decimal("0.00")

                # Cek AuditLog sebelum & sesudah
                aud = db.execute(
                    select(AuditLog).where(
                        AuditLog.tenant_id == t_a_pub,
                        AuditLog.action == "customer_invoice_updated",
                        AuditLog.entity_public_id == inv_a_pub,
                    )
                ).scalar_one_or_none()
                assert aud is not None
                assert aud.before_data and aud.before_data.get("total_amount") == "200000.00"
                assert aud.after_data and aud.after_data.get("total_amount") == "500000.00"

            # 6. Sinkronisasi ke Laporan Keuangan SAK, Laporan Praktis, & Piutang Pelanggan
            pl = client_a.get(
                f"/api/v1/reports/profit-loss?start_date={ref_day}&end_date={ref_day}"
            ).json()
            assert Decimal(pl["total_revenue"]) == Decimal("500000.00"), pl
            assert Decimal(pl["total_cogs"]) == Decimal("90000.00"), pl

            bs = client_a.get(f"/api/v1/reports/balance-sheet?as_of_date={ref_day}").json()
            assert bs["is_balanced"] is True, bs
            piutang_line = next((a for a in bs["assets"] if a["account_code"] == "1103"), None)
            assert piutang_line is not None
            assert Decimal(piutang_line["amount"]) == Decimal("500000.00"), piutang_line

            pr = client_a.get(
                f"/api/v1/reports/practical?period=today&reference_date={ref_day}"
            ).json()
            assert Decimal(pr["revenue_total"]) == Decimal("500000.00"), pr
            assert Decimal(pr["cogs_total"]) == Decimal("90000.00"), pr
            assert Decimal(pr["total_remaining_debt"]) == Decimal("500000.00"), pr

            recv_res = client_a.get("/api/v1/customers/receivables").json()
            assert Decimal(recv_res["summary"]["unpaid_total_value"]) == Decimal("500000.00"), recv_res
            assert Decimal(recv_res["summary"]["global_financials"]["global_sak_receivables_balance"]) == Decimal("500000.00"), recv_res
            assert Decimal(recv_res["summary"]["global_financials"]["customer_invoice_unpaid_total"]) == Decimal("500000.00"), recv_res

            # 7. Bayar cicilan sebagian (Rp 100.000) -> Edit wajib DITOLAK (belum lunas tapi sudah ada pembayaran!)
            pay_part = client_a.patch(
                f"/api/v1/invoices/{inv_a_pub}/pay",
                headers=hdr_a,
                json={"amount": "100000.00", "payment_method": "cash"},
            )
            assert pay_part.status_code == 200, pay_part.text
            part_json = pay_part.json()
            assert part_json["status"] == "partial"
            assert part_json["can_edit"] is False
            assert "pembayaran" in (part_json["edit_blocked_reason"] or "").lower()

            block_partial = client_a.patch(
                f"/api/v1/invoices/{inv_a_pub}",
                headers=hdr_a,
                json={
                    "items": [
                        {
                            "item_name": "Ubah Setelah Cicilan",
                            "item_type": "service",
                            "qty": "1.00",
                            "unit": "paket",
                            "unit_price": "999000.00",
                        }
                    ]
                },
            )
            assert block_partial.status_code == 400, block_partial.text
            assert "pembayaran" in block_partial.json()["detail"].lower()

            # 8. Lunasi sisa Rp 400.000 -> Edit wajib DITOLAK (status paid/lunas)
            pay_full = client_a.patch(
                f"/api/v1/invoices/{inv_a_pub}/pay",
                headers=hdr_a,
                json={"amount": "400000.00", "payment_method": "transfer"},
            )
            assert pay_full.status_code == 200, pay_full.text
            assert pay_full.json()["status"] == "paid"
            assert pay_full.json()["can_edit"] is False

            block_paid = client_a.put(
                f"/api/v1/invoices/{inv_a_pub}",
                headers=hdr_a,
                json={
                    "items": [
                        {
                            "item_name": "Ubah Setelah Lunas",
                            "item_type": "service",
                            "qty": "1.00",
                            "unit": "paket",
                            "unit_price": "100000.00",
                        }
                    ]
                },
            )
            assert block_paid.status_code == 400, block_paid.text
            assert "lunas" in block_paid.json()["detail"].lower()

            # 9. Buat Invoice B dengan DP awal Rp 50.000 -> langsung terkunci edit sejak awal!
            create_b = client_a.post(
                "/api/v1/invoices",
                headers=hdr_a,
                json={
                    "customer_name": "Bu Ratna 92A",
                    "invoice_date": ref_day,
                    "due_date": "2026-12-25",
                    "billing_mode": "one_time",
                    "initial_paid_amount": "50000.00",
                    "payment_method": "cash",
                    "items": [
                        {
                            "item_name": "Servis Pompa Kolam",
                            "item_type": "service",
                            "qty": "1.00",
                            "unit": "jasa",
                            "unit_price": "250000.00",
                        }
                    ],
                },
            )
            assert create_b.status_code == 201, create_b.text
            inv_b = create_b.json()
            assert inv_b["status"] == "partial"
            assert Decimal(inv_b["paid_amount"]) == Decimal("50000.00")
            assert inv_b["can_edit"] is False

            block_dp = client_a.put(
                f"/api/v1/invoices/{inv_b['public_id']}",
                headers=hdr_a,
                json={
                    "items": [
                        {
                            "item_name": "Ubah DP",
                            "item_type": "service",
                            "qty": "1.00",
                            "unit": "jasa",
                            "unit_price": "200000.00",
                        }
                    ]
                },
            )
            assert block_dp.status_code == 400, block_dp.text
            assert "dp" in block_dp.json()["detail"].lower()

        print("ALL TASK_92A CHECKS PASSED!")
        return 0
    finally:
        with SessionLocal() as db:
            _cleanup_tenant(db, t_a_pub)
            _cleanup_tenant(db, t_b_pub)


if __name__ == "__main__":
    raise SystemExit(main())
