import io
import os
import sys
import uuid
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path
from typing import List

from dotenv import load_dotenv
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy import delete, inspect, select

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))
load_dotenv(BACKEND_DIR / ".env")

from app.core.database import SessionLocal, engine  # noqa: E402
from app.main import app  # noqa: E402
from app.models.accounting import ChartOfAccount, JournalEntry, JournalLine  # noqa: E402
from app.models.audit_log import AuditLog  # noqa: E402
from app.models.branch import Branch  # noqa: E402
from app.models.core_operations import (  # noqa: E402
    InventoryMovement,
    OperationalExpense,
    OperationalIncome,
    ReceivablePayment,
    SalesItem,
    SalesTransaction,
    TaxRecord,
)
from app.models.customer_recurring import (  # noqa: E402
    Customer,
    RecurringInvoice,
    RecurringSchedule,
)
from app.models.payment_account import PaymentAccount  # noqa: E402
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


def _csrf_headers(client: TestClient) -> dict:
    csrf = client.cookies.get("XSRF-TOKEN")
    return {"X-CSRF-Token": csrf} if csrf else {}


def _make_sample_png() -> bytes:
    img = Image.new("RGB", (640, 480), color=(10, 110, 189))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def _cleanup_tenant(tenant_public_id: str) -> None:
    if not tenant_public_id:
        return
    with SessionLocal() as db:
        uids = (
            db.execute(select(User.id).where(User.tenant_id == tenant_public_id))
            .scalars()
            .all()
        )
        if uids:
            db.execute(delete(RefreshToken).where(RefreshToken.user_id.in_(uids)))
        db.execute(delete(AuditLog).where(AuditLog.tenant_id == tenant_public_id))
        db.execute(delete(TaxRecord).where(TaxRecord.tenant_id == tenant_public_id))
        db.execute(
            delete(InventoryMovement).where(InventoryMovement.tenant_id == tenant_public_id)
        )
        db.execute(
            delete(ReceivablePayment).where(ReceivablePayment.tenant_id == tenant_public_id)
        )
        db.execute(
            delete(RecurringInvoice).where(RecurringInvoice.tenant_id == tenant_public_id)
        )
        db.execute(
            delete(RecurringSchedule).where(RecurringSchedule.tenant_id == tenant_public_id)
        )
        db.execute(
            delete(OperationalExpense).where(OperationalExpense.tenant_id == tenant_public_id)
        )
        db.execute(
            delete(OperationalIncome).where(OperationalIncome.tenant_id == tenant_public_id)
        )
        db.execute(delete(SalesItem).where(SalesItem.tenant_id == tenant_public_id))
        db.execute(
            delete(SalesTransaction).where(SalesTransaction.tenant_id == tenant_public_id)
        )
        db.execute(delete(Customer).where(Customer.tenant_id == tenant_public_id))
        db.execute(delete(JournalLine).where(JournalLine.tenant_id == tenant_public_id))
        db.execute(delete(JournalEntry).where(JournalEntry.tenant_id == tenant_public_id))
        db.execute(delete(PaymentAccount).where(PaymentAccount.tenant_id == tenant_public_id))
        db.execute(delete(ChartOfAccount).where(ChartOfAccount.tenant_id == tenant_public_id))
        db.execute(delete(TenantSetting).where(TenantSetting.tenant_id == tenant_public_id))
        db.execute(delete(PondWarehouse).where(PondWarehouse.tenant_id == tenant_public_id))
        db.execute(
            delete(TenantRolePermission).where(
                TenantRolePermission.tenant_id == tenant_public_id
            )
        )
        db.execute(delete(TenantRole).where(TenantRole.tenant_id == tenant_public_id))
        db.execute(delete(TenantAddon).where(TenantAddon.tenant_id == tenant_public_id))
        db.execute(delete(User).where(User.tenant_id == tenant_public_id))
        db.execute(delete(Branch).where(Branch.tenant_id == tenant_public_id))
        db.execute(delete(Tenant).where(Tenant.public_id == tenant_public_id))
        db.commit()


def main() -> None:
    sa_identifier = os.environ["SUPERADMIN_IDENTIFIER"]
    sa_password = os.environ["SUPERADMIN_PASSWORD"]
    tag = uuid.uuid4().hex[:8]
    owner_a_email = f"owner-11g-a-{tag}@niatra.local"
    owner_b_email = f"owner-11g-b-{tag}@niatra.local"
    password = "KoiNiatra#2026"
    tenant_a_id = ""
    tenant_b_id = ""
    uploaded_files: List[Path] = []
    wib_today = datetime.now(timezone(timedelta(hours=7))).date()

    # 1. Verifikasi kolom DB tax_records
    inspector = inspect(engine)
    assert "tax_records" in inspector.get_table_names(), "Tabel tax_records wajib tersedia"
    cols = {c["name"] for c in inspector.get_columns("tax_records")}
    for col in ("is_paid", "paid_at", "paid_amount", "payment_notes", "payment_proof_url"):
        assert col in cols, f"Kolom tax_records.{col} belum ada"
    print("[PASS] 1. Skema DB tax_records dan kolom pembayaran pajak terverifikasi")

    try:
        sa = TestClient(app)
        assert (
            sa.post(
                "/api/auth/login",
                json={"identifier": sa_identifier, "password": sa_password},
            ).status_code
            == 200
        )

        res_a = sa.post(
            "/api/superadmin/tenants",
            headers=_csrf_headers(sa),
            json={
                "farm_name": f"Niatra Farm 11G {tag}",
                "phone_wa": "081234581111",
                "city": "Blitar",
                "owner_name": "Owner Alpha 11G",
                "owner_identifier": owner_a_email,
                "owner_password": password,
                "duration_days": 30,
                "max_branches": 1,
            },
        )
        assert res_a.status_code == 201
        tenant_a_id = res_a.json()["public_id"]

        res_b = sa.post(
            "/api/superadmin/tenants",
            headers=_csrf_headers(sa),
            json={
                "farm_name": f"Niatra Farm 11G Beta {tag}",
                "phone_wa": "081234581222",
                "city": "Kediri",
                "owner_name": "Owner Beta 11G",
                "owner_identifier": owner_b_email,
                "owner_password": password,
                "duration_days": 30,
                "max_branches": 1,
            },
        )
        assert res_b.status_code == 201
        tenant_b_id = res_b.json()["public_id"]

        client_a = TestClient(app)
        assert (
            client_a.post(
                "/api/auth/login",
                json={"identifier": owner_a_email, "password": password},
            ).status_code
            == 200
        )
        client_b = TestClient(app)
        assert (
            client_b.post(
                "/api/auth/login",
                json={"identifier": owner_b_email, "password": password},
            ).status_code
            == 200
        )

        # Aktifkan PPh Final UMKM 0.5% dulu
        umkm_cfg = client_a.put(
            "/api/v1/settings/pos",
            headers=_csrf_headers(client_a),
            json={
                "is_pkp": False,
                "tax_enabled": False,
                "tax_percent": "0.00",
                "umkm_final_tax_enabled": True,
                "umkm_final_tax_percent": "0.50",
            },
        )
        assert umkm_cfg.status_code == 200, umkm_cfg.text

        # 2. Catat penjualan Rp 10.000.000 agar ada PPh Final UMKM 0.5% = Rp 50.000
        sale_res = client_a.post(
            "/api/v1/pos/sales",
            headers=_csrf_headers(client_a),
            json={
                "client_request_id": str(uuid.uuid4()),
                "customer_name": "Pelanggan Pajak 11G",
                "customer_whatsapp": "0811100099",
                "has_shipping": False,
                "discount_amount": "0.00",
                "payment_method": "transfer",
                "paid_amount": "10000000.00",
                "items": [
                    {
                        "source_mode": "direct",
                        "item_name": "Kohaku Jumbo Pajak",
                        "qty": 1,
                        "unit_hpp": "6000000.00",
                        "unit_price": "10000000.00",
                    }
                ],
            },
        )
        assert sale_res.status_code in (200, 201), sale_res.text

        summary_res = client_a.get("/api/v1/reports/tax-summary")
        assert summary_res.status_code == 200, summary_res.text
        summary = summary_res.json()
        assert Decimal(summary["estimated_umkm_final_tax"]) == Decimal("50000.00")
        active = summary["active_record"]
        assert active is not None
        assert active["is_paid"] is False
        assert active["tax_type"] == "UMKM"
        assert Decimal(active["tax_due_amount"]) == Decimal("50000.00")
        tax_id = active["public_id"]

        # 3. Unggah bukti bayar <= 200 KB WebP
        upload_res = client_a.post(
            "/api/v1/media/transaction-image",
            headers=_csrf_headers(client_a),
            files={"file": ("bukti_pajak.png", _make_sample_png(), "image/png")},
        )
        assert upload_res.status_code == 200, upload_res.text
        upload_json = upload_res.json()
        assert upload_json["size_bytes"] <= 200 * 1024
        proof_url = upload_json["attachment_url"]
        assert proof_url.startswith("/uploads/transactions/")
        uploaded_files.append(BACKEND_DIR / proof_url.lstrip("/"))

        # 4. Security checks: cross-tenant 404, external URL 422, float rejection 422
        assert (
            client_b.post(
                f"/api/v1/finance/tax/{tax_id}/pay",
                headers=_csrf_headers(client_b),
                json={
                    "paid_at": wib_today.isoformat(),
                    "paid_amount": "50000.00",
                    "payment_method": "transfer",
                    "payment_proof_url": proof_url,
                },
            ).status_code
            == 404
        )
        assert (
            client_a.post(
                f"/api/v1/finance/tax/{tax_id}/pay",
                headers=_csrf_headers(client_a),
                json={
                    "paid_at": wib_today.isoformat(),
                    "paid_amount": "50000.00",
                    "payment_method": "transfer",
                    "payment_proof_url": "https://evil.example/proof.png",
                },
            ).status_code
            == 422
        )
        assert (
            client_a.post(
                f"/api/v1/finance/tax/{tax_id}/pay",
                headers=_csrf_headers(client_a),
                json={
                    "paid_at": wib_today.isoformat(),
                    "paid_amount": 50000.5,
                    "payment_method": "transfer",
                },
            ).status_code
            == 422
        )
        print("[PASS] 2. Ringkasan pajak, upload bukti <= 200 KB & validasi keamanan lulus")

        # 5. Konfirmasi pembayaran pajak UMKM + Jurnal SAK + AuditLog
        pay_res = client_a.post(
            f"/api/v1/finance/tax/{tax_id}/pay",
            headers=_csrf_headers(client_a),
            json={
                "paid_at": wib_today.isoformat(),
                "paid_amount": "50000.00",
                "payment_method": "transfer",
                "payment_notes": "NTPN-11G-998877",
                "payment_proof_url": proof_url,
            },
        )
        assert pay_res.status_code == 200, pay_res.text
        paid_rec = pay_res.json()
        assert paid_rec["is_paid"] is True
        assert Decimal(paid_rec["paid_amount"]) == Decimal("50000.00")
        assert paid_rec["payment_notes"] == "NTPN-11G-998877"
        assert paid_rec["payment_proof_url"] == proof_url
        assert paid_rec["journal_entry_id"] is not None

        # Tidak boleh dibayar ganda
        dup_res = client_a.post(
            f"/api/v1/finance/tax/{tax_id}/pay",
            headers=_csrf_headers(client_a),
            json={
                "paid_at": wib_today.isoformat(),
                "paid_amount": "50000.00",
                "payment_method": "transfer",
            },
        )
        assert dup_res.status_code == 400

        # Verifikasi persistensi GET /tax-summary & GET /finance/tax
        summary_after = client_a.get("/api/v1/reports/tax-summary").json()
        assert summary_after["active_record"]["is_paid"] is True
        assert summary_after["active_record"]["payment_proof_url"] == proof_url
        hist_res = client_a.get("/api/v1/finance/tax").json()
        assert len(hist_res["items"]) >= 1
        assert hist_res["items"][0]["is_paid"] is True

        with SessionLocal() as db:
            jrn = db.execute(
                select(JournalEntry).where(
                    JournalEntry.tenant_id == tenant_a_id,
                    JournalEntry.reference_type == "tax_payment",
                    JournalEntry.reference_id == tax_id,
                )
            ).scalar_one_or_none()
            assert jrn is not None
            lines = (
                db.execute(select(JournalLine).where(JournalLine.journal_entry_id == jrn.id))
                .scalars()
                .all()
            )
            coa_by_id = {
                c.id: c.code
                for c in db.execute(
                    select(ChartOfAccount).where(ChartOfAccount.tenant_id == tenant_a_id)
                )
                .scalars()
                .all()
            }
            debit_sum = sum((line.debit for line in lines), Decimal("0.00"))
            credit_sum = sum((line.credit for line in lines), Decimal("0.00"))
            assert debit_sum == Decimal("50000.00") == credit_sum
            codes = {coa_by_id[line.account_id] for line in lines}
            assert codes == {"6109", "1102"}

            audit = db.execute(
                select(AuditLog).where(
                    AuditLog.tenant_id == tenant_a_id,
                    AuditLog.action == "tax_payment_confirmed",
                    AuditLog.entity_public_id == tax_id,
                )
            ).scalar_one_or_none()
            assert audit is not None

        # 6. Verifikasi mode PKP (PPN Debit 2102, Cash Kredit 1101)
        pkp_res = client_a.put(
            "/api/v1/settings/pos",
            headers=_csrf_headers(client_a),
            json={
                "is_pkp": True,
                "tax_enabled": True,
                "tax_percent": "11.00",
                "umkm_final_tax_enabled": False,
                "umkm_final_tax_percent": "0.50",
                "npwp_number": "01.234.567.8-901.000",
            },
        )
        assert pkp_res.status_code == 200, pkp_res.text

        prev_month_start = (wib_today.replace(day=1) - timedelta(days=1)).replace(day=1)
        prev_month_end = wib_today.replace(day=1) - timedelta(days=1)
        pkp_summary = client_a.get(
            f"/api/v1/reports/tax-summary?start_date={prev_month_start.isoformat()}&end_date={prev_month_end.isoformat()}"
        )
        assert pkp_summary.status_code == 200, pkp_summary.text
        pkp_rec = pkp_summary.json()["active_record"]
        assert pkp_rec is not None
        assert pkp_rec["tax_type"] == "PPN"
        assert pkp_rec["is_paid"] is False

        pkp_pay = client_a.post(
            f"/api/v1/finance/tax/{pkp_rec['public_id']}/pay",
            headers=_csrf_headers(client_a),
            json={
                "paid_at": wib_today.isoformat(),
                "paid_amount": "125000.00",
                "payment_method": "cash",
                "payment_notes": "Setor PPN Masa",
            },
        )
        assert pkp_pay.status_code == 200, pkp_pay.text
        with SessionLocal() as db:
            jrn_pkp = db.execute(
                select(JournalEntry).where(
                    JournalEntry.tenant_id == tenant_a_id,
                    JournalEntry.reference_type == "tax_payment",
                    JournalEntry.reference_id == pkp_rec["public_id"],
                )
            ).scalar_one()
            lines_pkp = (
                db.execute(select(JournalLine).where(JournalLine.journal_entry_id == jrn_pkp.id))
                .scalars()
                .all()
            )
            coa_by_id = {
                c.id: c.code
                for c in db.execute(
                    select(ChartOfAccount).where(ChartOfAccount.tenant_id == tenant_a_id)
                )
                .scalars()
                .all()
            }
            assert {coa_by_id[line.account_id] for line in lines_pkp} == {"2102", "1101"}

        print("[PASS] 3. Konfirmasi bayar pajak UMKM (6109/1102), PKP (2102/1101) & AuditLog lulus")
        print("=== SEMUA VERIFIKASI BACKEND TASK_11G LULUS 100% ===")
    finally:
        for path in uploaded_files:
            try:
                if path.exists():
                    path.unlink()
            except OSError:
                pass
        _cleanup_tenant(tenant_a_id)
        _cleanup_tenant(tenant_b_id)


if __name__ == "__main__":
    main()
