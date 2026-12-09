import sys
import uuid
from decimal import Decimal
from pathlib import Path
from typing import Dict, List

from dotenv import load_dotenv
from fastapi.testclient import TestClient
from sqlalchemy import delete, func, select

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))
load_dotenv(BACKEND_DIR / ".env")

from app.core.database import SessionLocal  # noqa: E402
from app.core.init_db import init_db  # noqa: E402
from app.main import app  # noqa: E402
from app.models.accounting import ChartOfAccount, JournalEntry, JournalLine  # noqa: E402
from app.models.audit_log import AuditLog  # noqa: E402
from app.models.branch import Branch  # noqa: E402
from app.models.core_operations import (  # noqa: E402
    InventoryMovement,
    OperationalIncome,
    ReceivablePayment,
    SalesItem,
    SalesTransaction,
)
from app.models.customer_recurring import Customer  # noqa: E402
from app.models.koi_item import KoiItem  # noqa: E402
from app.models.master_item import MasterItem  # noqa: E402
from app.models.pond_warehouse import PondWarehouse  # noqa: E402
from app.models.refresh_token import RefreshToken  # noqa: E402
from app.models.tenant import Tenant  # noqa: E402
from app.models.tenant_entitlement import TenantAddon, TenantRole, TenantRolePermission  # noqa: E402
from app.models.tenant_setting import TenantSetting  # noqa: E402
from app.models.user import User  # noqa: E402
from app.services.accounting_service import ZERO_MONEY, ensure_tenant_coa  # noqa: E402
from app.services.entitlement_service import ensure_default_roles, ensure_tenant_addons  # noqa: E402
from app.services.security_utils import hash_password, utcnow  # noqa: E402


def _login_and_csrf(client: TestClient, identifier: str, pin: str) -> Dict[str, str]:
    res = client.post("/api/v1/auth/login", json={"identifier": identifier, "pin": pin})
    assert res.status_code == 200, f"Login gagal ({identifier}): {res.status_code} {res.text}"
    csrf = client.cookies.get("XSRF-TOKEN") or ""
    assert csrf, "Cookie XSRF-TOKEN tidak ditemukan."
    return {"X-CSRF-Token": csrf}


def _create_tenant(tag: str, suffix: str) -> Dict[str, str]:
    t_pub = str(uuid.uuid4())
    pin = "357911"
    email = f"owner-106-{suffix}-{tag}@niatra.local"
    with SessionLocal() as db:
        now = utcnow()
        tenant = Tenant(
            public_id=t_pub,
            name=f"Farm EditDel {suffix} {tag}",
            slug=f"farm-106-{suffix}-{tag}",
            subscription_plan="BASIC",
            subscription_status="AKTIF",
            subscription_start_at=now,
            subscription_expires_at=now.replace(year=2030),
            max_branches=1,
            ai_api_enabled=False,
        )
        db.add(tenant)
        db.flush()
        branch = Branch(
            tenant_id=t_pub,
            name="Cabang Utama",
            is_main=True,
            is_active=True,
        )
        db.add(branch)
        db.flush()
        wh = PondWarehouse(
            tenant_id=t_pub,
            branch_id=branch.public_id,
            name="Gudang Utama",
            type="GUDANG",
            status="AKTIF",
            is_default_warehouse=True,
        )
        db.add(wh)
        ensure_tenant_addons(db, tenant)
        ensure_default_roles(db, t_pub)
        ensure_tenant_coa(db, t_pub)
        db.add(TenantSetting(tenant_id=t_pub, is_pkp=False, tax_enabled=False))
        pin_h = hash_password(pin)
        owner = User(
            public_id=str(uuid.uuid4()),
            tenant_id=t_pub,
            branch_id=branch.public_id,
            full_name=f"Owner {suffix} {tag}",
            identifier=email,
            email=email,
            password_hash=pin_h,
            pin_hash=pin_h,
            role="owner",
            is_active=True,
        )
        db.add(owner)
        db.commit()
        return {
            "tenant_id": t_pub,
            "branch_id": branch.public_id,
            "email": email,
            "pin": pin,
        }


def _cleanup_tenant(db, tid: str) -> None:
    je_ids = db.execute(select(JournalEntry.id).where(JournalEntry.tenant_id == tid)).scalars().all()
    if je_ids:
        db.execute(delete(JournalLine).where(JournalLine.journal_entry_id.in_(je_ids)))
    db.execute(delete(JournalEntry).where(JournalEntry.tenant_id == tid))
    db.execute(delete(InventoryMovement).where(InventoryMovement.tenant_id == tid))
    db.execute(delete(ReceivablePayment).where(ReceivablePayment.tenant_id == tid))
    db.execute(delete(SalesItem).where(SalesItem.tenant_id == tid))
    db.execute(delete(SalesTransaction).where(SalesTransaction.tenant_id == tid))
    db.execute(delete(OperationalIncome).where(OperationalIncome.tenant_id == tid))
    db.execute(delete(MasterItem).where(MasterItem.tenant_id == tid))
    db.execute(delete(KoiItem).where(KoiItem.tenant_id == tid))
    db.execute(delete(Customer).where(Customer.tenant_id == tid))
    db.execute(delete(PondWarehouse).where(PondWarehouse.tenant_id == tid))
    db.execute(delete(ChartOfAccount).where(ChartOfAccount.tenant_id == tid))
    db.execute(delete(AuditLog).where(AuditLog.tenant_id == tid))
    uids = db.execute(select(User.id).where(User.tenant_id == tid)).scalars().all()
    if uids:
        db.execute(delete(RefreshToken).where(RefreshToken.user_id.in_(uids)))
    db.execute(delete(TenantSetting).where(TenantSetting.tenant_id == tid))
    db.execute(delete(TenantRolePermission).where(TenantRolePermission.tenant_id == tid))
    db.execute(delete(TenantRole).where(TenantRole.tenant_id == tid))
    db.execute(delete(TenantAddon).where(TenantAddon.tenant_id == tid))
    db.execute(delete(User).where(User.tenant_id == tid))
    db.execute(delete(Branch).where(Branch.tenant_id == tid))
    db.execute(delete(Tenant).where(Tenant.public_id == tid))
    db.commit()


def _assert_ledger_balanced(db, tid: str) -> None:
    row = db.execute(
        select(
            func.coalesce(func.sum(JournalLine.debit), 0),
            func.coalesce(func.sum(JournalLine.credit), 0),
        ).where(JournalLine.tenant_id == tid)
    ).one()
    d_sum = Decimal(str(row[0] or "0")).quantize(Decimal("0.01"))
    c_sum = Decimal(str(row[1] or "0")).quantize(Decimal("0.01"))
    assert d_sum == c_sum, f"Jurnal SAK tidak seimbang: debit={d_sum} credit={c_sum}"


def main() -> int:
    init_db()
    tag = uuid.uuid4().hex[:8]
    t1 = _create_tenant(tag, "main")
    t2 = _create_tenant(tag, "other")

    try:
        c1 = TestClient(app)
        csrf1 = _login_and_csrf(c1, t1["email"], t1["pin"])

        c2 = TestClient(app)
        csrf2 = _login_and_csrf(c2, t2["email"], t2["pin"])

        # ==================== PART 1: PEMASUKAN EDIT & DELETE ====================
        inc_res = c1.post(
            "/api/v1/finance/incomes",
            headers=csrf1,
            json={
                "branch_public_id": t1["branch_id"],
                "category_account_code": "4103",
                "title": "Jasa Rawat Kolam Pak Budi",
                "payer_name": "Pak Budi",
                "amount": "250000.00",
                "payment_method": "cash",
                "client_request_id": f"inc-106-{tag}",
            },
        )
        assert inc_res.status_code == 201, inc_res.text
        inc_pub = inc_res.json()["public_id"]

        # Tolak float Decimal check (422) & blokir cross-tenant (404)
        assert (
            c1.put(
                f"/api/v1/finance/incomes/{inc_pub}",
                headers=csrf1,
                json={
                    "category_account_code": "4103",
                    "title": "Float Ditolak",
                    "amount": 300000.5,
                    "payment_method": "cash",
                },
            ).status_code
            == 422
        )
        assert (
            c2.put(
                f"/api/v1/finance/incomes/{inc_pub}",
                headers=csrf2,
                json={
                    "category_account_code": "4103",
                    "title": "IDOR Edit",
                    "amount": "300000.00",
                    "payment_method": "cash",
                },
            ).status_code
            == 404
        )
        assert c2.delete(f"/api/v1/finance/incomes/{inc_pub}", headers=csrf2).status_code == 404

        # Edit pemasukan -> nominal & kategori berubah + Jurnal SAK seimbang
        inc_upd = c1.put(
            f"/api/v1/finance/incomes/{inc_pub}",
            headers=csrf1,
            json={
                "category_account_code": "4104",
                "title": "Jasa Rawat Kolam VIP",
                "payer_name": "Pak Budi Santosa",
                "amount": "400000.00",
                "payment_method": "transfer",
                "notes": "Dikoreksi jadi VIP",
            },
        )
        assert inc_upd.status_code == 200, inc_upd.text
        assert inc_upd.json()["title"] == "Jasa Rawat Kolam VIP"
        assert Decimal(str(inc_upd.json()["amount"])) == Decimal("400000.00")
        assert inc_upd.json()["category_account_code"] == "4104"

        with SessionLocal() as db:
            _assert_ledger_balanced(db, t1["tenant_id"])

        # Hapus pemasukan -> data hilang, jurnal dibalik seimbang, & AuditLog tercatat
        inc_del = c1.delete(f"/api/v1/finance/incomes/{inc_pub}", headers=csrf1)
        assert inc_del.status_code == 200, inc_del.text
        assert inc_del.json()["deleted"] is True
        assert len(inc_del.json()["reversal_journal_numbers"]) >= 1

        list_inc = c1.get("/api/v1/finance/incomes")
        assert list_inc.status_code == 200
        assert list_inc.json()["total_count"] == 0
        assert Decimal(str(list_inc.json()["total_amount"])) == ZERO_MONEY

        # ==================== PART 2: PENJUALAN EDIT & DELETE ====================
        koi_pub = str(uuid.uuid4())
        with SessionLocal() as db:
            koi = KoiItem(
                public_id=koi_pub,
                tenant_id=t1["tenant_id"],
                branch_id=t1["branch_id"],
                sku=f"KOI-106-{tag}",
                name="Kohaku Super 106",
                variety="Kohaku",
                size_cm=Decimal("32.00"),
                gender="female",
                cost_price=Decimal("100000.00"),
                sell_price=Decimal("150000.00"),
                stock_qty=3,
                status="available",
                is_listed_online=False,
            )
            db.add(koi)
            db.commit()
            koi_id = koi.id

        sale_res = c1.post(
            "/api/v1/pos/sales",
            headers=csrf1,
            json={
                "branch_public_id": t1["branch_id"],
                "customer_name": "Bu Sari",
                "payment_method": "cash",
                "items": [
                    {
                        "source_mode": "catalog",
                        "koi_item_public_id": koi_pub,
                        "qty": 2,
                        "unit_price": "150000.00",
                    }
                ],
                "client_request_id": f"sale-106-{tag}",
            },
        )
        assert sale_res.status_code == 201, sale_res.text
        sale_pub = sale_res.json()["public_id"]

        with SessionLocal() as db:
            k_row = db.execute(select(KoiItem).where(KoiItem.id == koi_id)).scalar_one()
            assert k_row.stock_qty == 1, f"Harusnya sisa 1, dapat {k_row.stock_qty}"

        # Anti-Rugi 2% wajib tetap menolak harga rugi/kurang untung saat edit!
        bad_edit = c1.put(
            f"/api/v1/pos/sales/{sale_pub}",
            headers=csrf1,
            json={
                "customer_name": "Bu Sari",
                "payment_method": "cash",
                "discount_amount": "0.00",
                "items": [
                    {
                        "source_mode": "catalog",
                        "koi_item_public_id": koi_pub,
                        "qty": 1,
                        "unit_price": "100000.00",
                    }
                ],
            },
        )
        assert bad_edit.status_code == 422, bad_edit.text

        # Pastikan stok & nota lama TIDAK rusak setelah rollback validasi gagal
        with SessionLocal() as db:
            k_after_fail = db.execute(select(KoiItem).where(KoiItem.id == koi_id)).scalar_one()
            assert k_after_fail.stock_qty == 1

        # Cross-tenant edit/delete ditolak (404)
        assert (
            c2.put(
                f"/api/v1/pos/sales/{sale_pub}",
                headers=csrf2,
                json={
                    "customer_name": "IDOR",
                    "payment_method": "cash",
                    "items": [
                        {
                            "source_mode": "direct",
                            "item_name": "Pelet",
                            "qty": 1,
                            "unit_hpp": "10000.00",
                            "unit_price": "20000.00",
                        }
                    ],
                },
            ).status_code
            == 404
        )
        assert c2.delete(f"/api/v1/pos/sales/{sale_pub}", headers=csrf2).status_code == 404

        # Edit penjualan valid: ubah jadi 1 koi katalog + 2 Pelet Super -> total 250.000, stok koi jadi 2!
        good_edit = c1.put(
            f"/api/v1/pos/sales/{sale_pub}",
            headers=csrf1,
            json={
                "customer_name": "Bu Sari Koreksi",
                "payment_method": "transfer",
                "discount_amount": "0.00",
                "notes": "Dikoreksi menjadi 1 ikan + 2 pelet",
                "items": [
                    {
                        "source_mode": "catalog",
                        "koi_item_public_id": koi_pub,
                        "qty": 1,
                        "unit_price": "150000.00",
                    },
                    {
                        "source_mode": "direct",
                        "item_name": "Pelet Super 106",
                        "qty": 2,
                        "unit_hpp": "40000.00",
                        "unit_price": "50000.00",
                    },
                ],
            },
        )
        assert good_edit.status_code == 200, good_edit.text
        assert good_edit.json()["customer_name"] == "Bu Sari Koreksi"
        assert Decimal(str(good_edit.json()["grand_total"])) == Decimal("250000.00")
        assert len(good_edit.json()["items"]) == 2

        with SessionLocal() as db:
            k_after_edit = db.execute(select(KoiItem).where(KoiItem.id == koi_id)).scalar_one()
            assert k_after_edit.stock_qty == 2, f"Harusnya sisa 2, dapat {k_after_edit.stock_qty}"
            _assert_ledger_balanced(db, t1["tenant_id"])

        # Hapus nota penjualan -> stok koi kembali ke 3, jurnal seimbang, nota terhapus
        del_sale = c1.delete(f"/api/v1/pos/sales/{sale_pub}", headers=csrf1)
        assert del_sale.status_code == 200, del_sale.text
        assert del_sale.json()["deleted"] is True
        assert len(del_sale.json()["reversal_journal_numbers"]) >= 1

        with SessionLocal() as db:
            k_final = db.execute(select(KoiItem).where(KoiItem.id == koi_id)).scalar_one()
            assert k_final.stock_qty == 3, f"Stok harus kembali ke 3, dapat {k_final.stock_qty}"
            assert k_final.status == "available"
            _assert_ledger_balanced(db, t1["tenant_id"])

            audit_actions = set(
                db.execute(
                    select(AuditLog.action).where(AuditLog.tenant_id == t1["tenant_id"])
                )
                .scalars()
                .all()
            )
            assert {
                "OPERATIONAL_INCOME_UPDATE",
                "OPERATIONAL_INCOME_DELETE",
                "POS_SALE_UPDATE",
                "POS_SALE_DELETE",
            }.issubset(audit_actions), f"Audit log kurang: {audit_actions}"

        # Guard cicilan piutang susulan: nota tempo yang sudah punya cicilan di menu Piutang ditolak edit/hapus langsung
        tempo_res = c1.post(
            "/api/v1/pos/sales",
            headers=csrf1,
            json={
                "branch_public_id": t1["branch_id"],
                "customer_name": "Pak Tempo",
                "payment_method": "tempo",
                "paid_amount": "50000.00",
                "items": [
                    {
                        "source_mode": "direct",
                        "item_name": "Barang Tempo",
                        "qty": 1,
                        "unit_hpp": "100000.00",
                        "unit_price": "200000.00",
                    }
                ],
                "client_request_id": f"tempo-106-{tag}",
            },
        )
        assert tempo_res.status_code == 201, tempo_res.text
        tempo_pub = tempo_res.json()["public_id"]

        pay_rec = c1.post(
            f"/api/v1/finance/receivables/{tempo_pub}/pay",
            headers=csrf1,
            json={"amount": "50000.00", "payment_method": "cash"},
        )
        assert pay_rec.status_code in (200, 201), pay_rec.text
        assert (
            c1.put(
                f"/api/v1/pos/sales/{tempo_pub}",
                headers=csrf1,
                json={
                    "customer_name": "Pak Tempo",
                    "payment_method": "cash",
                    "items": [
                        {
                            "source_mode": "direct",
                            "item_name": "Barang Tempo",
                            "qty": 1,
                            "unit_hpp": "100000.00",
                            "unit_price": "200000.00",
                        }
                    ],
                },
            ).status_code
            == 400
        )
        assert c1.delete(f"/api/v1/pos/sales/{tempo_pub}", headers=csrf1).status_code == 400

        print("VERIFY_TASK_106=ALL_PASS")
        return 0
    finally:
        with SessionLocal() as db:
            _cleanup_tenant(db, t1["tenant_id"])
            _cleanup_tenant(db, t2["tenant_id"])


if __name__ == "__main__":
    raise SystemExit(main())
