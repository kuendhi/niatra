import base64
import io
import random
import sys
import uuid
from datetime import date, timedelta
from pathlib import Path
from typing import Dict, List

from dotenv import load_dotenv
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy import delete, select

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))
load_dotenv(BACKEND_DIR / ".env")

from app.core.config import get_settings  # noqa: E402
from app.core.database import SessionLocal  # noqa: E402
from app.core.init_db import init_db  # noqa: E402
from app.main import app  # noqa: E402
from app.models.accounting import ChartOfAccount, JournalEntry, JournalLine  # noqa: E402
from app.models.audit_log import AuditLog  # noqa: E402
from app.models.branch import Branch  # noqa: E402
from app.models.core_operations import (  # noqa: E402
    InventoryMovement,
    ReceivablePayment,
    SalesItem,
    SalesTransaction,
)
from app.models.customer_invoice import (  # noqa: E402
    CustomerInvoice,
    CustomerInvoiceItem,
    CustomerInvoicePayment,
)
from app.models.customer_recurring import Customer, RecurringInvoice, RecurringSchedule  # noqa: E402
from app.models.payment_account import PaymentAccount  # noqa: E402
from app.models.pond_warehouse import PondWarehouse  # noqa: E402
from app.models.refresh_token import RefreshToken  # noqa: E402
from app.models.tenant import Tenant  # noqa: E402
from app.models.tenant_entitlement import TenantAddon, TenantRole, TenantRolePermission  # noqa: E402
from app.models.tenant_setting import TenantSetting  # noqa: E402
from app.models.user import User  # noqa: E402
from app.services.accounting_service import ensure_tenant_coa  # noqa: E402
from app.services.entitlement_service import ensure_default_roles, ensure_tenant_addons  # noqa: E402
from app.services.inventory_service import get_or_create_default_warehouse  # noqa: E402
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
        jids = db.execute(select(JournalEntry.id).where(JournalEntry.tenant_id == tenant_pub)).scalars().all()
        if jids:
            db.execute(delete(JournalLine).where(JournalLine.journal_entry_id.in_(jids)))
        db.execute(delete(JournalEntry).where(JournalEntry.tenant_id == tenant_pub))
        db.execute(delete(CustomerInvoicePayment).where(CustomerInvoicePayment.tenant_id == tenant_pub))
        db.execute(delete(CustomerInvoiceItem).where(CustomerInvoiceItem.tenant_id == tenant_pub))
        db.execute(delete(CustomerInvoice).where(CustomerInvoice.tenant_id == tenant_pub))
        db.execute(delete(RecurringInvoice).where(RecurringInvoice.tenant_id == tenant_pub))
        db.execute(delete(RecurringSchedule).where(RecurringSchedule.tenant_id == tenant_pub))
        db.execute(delete(ReceivablePayment).where(ReceivablePayment.tenant_id == tenant_pub))
        db.execute(delete(SalesItem).where(SalesItem.tenant_id == tenant_pub))
        db.execute(delete(SalesTransaction).where(SalesTransaction.tenant_id == tenant_pub))
        db.execute(delete(InventoryMovement).where(InventoryMovement.tenant_id == tenant_pub))
        db.execute(delete(Customer).where(Customer.tenant_id == tenant_pub))
        db.execute(delete(AuditLog).where(AuditLog.tenant_id == tenant_pub))
        db.execute(delete(PaymentAccount).where(PaymentAccount.tenant_id == tenant_pub))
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
    pin_code = "555555"
    with SessionLocal() as db:
        tenant = Tenant(
            name=f"Farm Proof 55A {suffix}",
            slug=f"proof55a-{suffix.lower()}-{uuid.uuid4().hex[:6]}",
            store_slug=f"proof55a-store-{suffix.lower()}-{uuid.uuid4().hex[:6]}",
            phone_wa="081255555555",
            city="Blitar",
            address="Jl. Koi Kolam 55",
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
            name="Cabang Utama",
            address="Blitar",
            is_main=True,
            is_active=True,
        )
        db.add(branch)
        db.flush()

        ensure_default_roles(db, tenant.public_id)
        owner_ident = f"owner55a_{suffix.lower()}_{uuid.uuid4().hex[:5]}@niatra.test"
        owner = User(
            tenant_id=tenant.public_id,
            branch_id=branch.public_id,
            full_name=f"Owner {suffix}",
            identifier=owner_ident,
            password_hash=hash_password(pin_code),
            pin_hash=hash_password(pin_code),
            role="owner",
            is_active=True,
        )
        db.add(owner)
        ensure_tenant_coa(db, tenant.public_id)
        ensure_tenant_addons(db, tenant)
        get_or_create_default_warehouse(db, tenant.public_id, branch.public_id)
        db.commit()
        return {
            "tenant_id": tenant.public_id,
            "branch_id": branch.public_id,
            "owner_ident": owner_ident,
            "pin": pin_code,
        }


def _make_noisy_large_png() -> bytes:
    """Buat PNG berukuran besar (> 300 KB) agar menguji kompresi < 200.000 bytes backend."""
    rng = random.Random(55)
    img = Image.new("RGB", (900, 900))
    px = img.load()
    for y in range(0, 900, 4):
        for x in range(0, 900, 4):
            c = (rng.randint(10, 240), rng.randint(20, 230), rng.randint(40, 250))
            for dy in range(4):
                for dx in range(4):
                    if x + dx < 900 and y + dy < 900:
                        px[x + dx, y + dy] = c
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def main() -> None:
    init_db()
    init_db()
    print("[PASS] init_db() idempotent (2x)")

    t_a: Dict[str, str] = {}
    t_b: Dict[str, str] = {}
    created_files: List[Path] = []
    uploads_root = get_settings().UPLOAD_ROOT.resolve()

    try:
        t_a = _create_tenant("A")
        t_b = _create_tenant("B")
        noisy_png = _make_noisy_large_png()
        assert len(noisy_png) > 200_000, f"Test image harus > 200 KB mentah, got {len(noisy_png)}"

        # 1. Unauthenticated upload rejected
        with TestClient(app) as anon:
            r0 = anon.post(
                "/api/v1/media/transaction-image",
                files={"file": ("proof.png", noisy_png, "image/png")},
            )
            assert r0.status_code in (401, 403), r0.text
            r1 = anon.post(
                "/api/v1/media/transaction-image/fallback",
                json={"image_data_url": "data:image/png;base64," + base64.b64encode(noisy_png).decode("ascii")},
            )
            assert r1.status_code in (401, 403), r1.text
        print("[PASS] Unauthenticated proof uploads rejected (401/403)")

        with TestClient(app) as client_a:
            la = client_a.post(
                "/api/auth/login",
                json={"identifier": t_a["owner_ident"], "password": t_a["pin"]},
            )
            assert la.status_code == 200, la.text
            headers_a = _csrf_headers(client_a)

            # 2. Multipart & Base64 octet-stream upload compressed < 200.000 bytes + spoof blocked
            up_res = client_a.post(
                "/api/v1/media/transaction-image",
                headers=headers_a,
                files={"file": ("bukti_qris.png", noisy_png, "image/png")},
            )
            assert up_res.status_code == 200, up_res.text
            proof_url_1 = up_res.json()["attachment_url"]
            size_1 = up_res.json()["size_bytes"]
            assert proof_url_1.startswith(f"/uploads/transactions/{t_a['tenant_id']}/")
            assert proof_url_1.endswith(".webp") and size_1 < 200_000, up_res.json()
            disk_1 = uploads_root / proof_url_1[len("/uploads/"):]
            assert disk_1.is_file() and disk_1.stat().st_size < 200_000
            created_files.append(disk_1)

            small_img = Image.new("RGB", (320, 480), color=(10, 110, 189))
            sb = io.BytesIO()
            small_img.save(sb, format="JPEG")
            fb_res = client_a.post(
                "/api/v1/media/transaction-image/fallback",
                headers=headers_a,
                json={"image_data_url": "data:application/octet-stream;base64," + base64.b64encode(sb.getvalue()).decode("ascii")},
            )
            assert fb_res.status_code == 200, fb_res.text
            proof_url_2 = fb_res.json()["attachment_url"]
            assert fb_res.json()["size_bytes"] < 200_000
            disk_2 = uploads_root / proof_url_2[len("/uploads/"):]
            assert disk_2.is_file()
            created_files.append(disk_2)

            bad_html = "data:application/octet-stream;base64," + base64.b64encode(b"<html>hack</html>").decode("ascii")
            bad_fb = client_a.post(
                "/api/v1/media/transaction-image/fallback",
                headers=headers_a,
                json={"image_data_url": bad_html},
            )
            assert bad_fb.status_code == 400, bad_fb.text
            print("[PASS] Transaction proof multipart + WebView Base64 fallback (<200KB) & anti-spoof OK")

            # 3. Security: reject external attachment URL on invoice & receivable pay
            bad_recv = client_a.post(
                "/api/v1/invoices",
                headers=headers_a,
                json={
                    "customer_name": "Pak Budi",
                    "billing_mode": "one_time",
                    "initial_paid_amount": "50000",
                    "payment_method": "qris",
                    "attachment_url": "https://evil.test/steal.webp",
                    "items": [{"item_name": "Pakan", "item_type": "service", "qty": "1", "unit": "pcs", "unit_price": "50000"}],
                },
            )
            assert bad_recv.status_code == 422, bad_recv.text

            # 4a. POS Sale: QRIS WITH proof + Cash WITHOUT proof
            pos_qris = client_a.post(
                "/api/v1/pos/sales",
                headers=headers_a,
                json={
                    "client_request_id": str(uuid.uuid4()),
                    "customer_name": "Pembeli QRIS Bukti",
                    "payment_method": "qris",
                    "paid_amount": "150000.00",
                    "attachment_url": proof_url_1,
                    "items": [{"source_mode": "direct", "item_name": "Koi Showa 25cm", "qty": 1, "unit_hpp": "90000.00", "unit_price": "150000.00"}],
                },
            )
            assert pos_qris.status_code in (200, 201), pos_qris.text
            assert pos_qris.json()["attachment_url"] == proof_url_1

            pos_cash_noproof = client_a.post(
                "/api/v1/pos/sales",
                headers=headers_a,
                json={
                    "client_request_id": str(uuid.uuid4()),
                    "customer_name": "Pembeli Tunai Tanpa Bukti",
                    "payment_method": "cash",
                    "paid_amount": "100000.00",
                    "items": [{"source_mode": "direct", "item_name": "Pelet Koi 1kg", "qty": 1, "unit_hpp": "60000.00", "unit_price": "100000.00"}],
                },
            )
            assert pos_cash_noproof.status_code in (200, 201), pos_cash_noproof.text
            assert pos_cash_noproof.json()["attachment_url"] is None

            # 4b. POS Tempo + Receivable Pay WITH proof (QRIS) & WITHOUT proof (Cash)
            pos_tempo = client_a.post(
                "/api/v1/pos/sales",
                headers=headers_a,
                json={
                    "client_request_id": str(uuid.uuid4()),
                    "customer_name": "Pembeli Piutang 55A",
                    "payment_method": "tempo",
                    "dp_payment_channel": "cash",
                    "paid_amount": "0.00",
                    "due_date": (date.today() + timedelta(days=7)).isoformat(),
                    "items": [{"source_mode": "direct", "item_name": "Koi Kohaku 30cm", "qty": 1, "unit_hpp": "200000.00", "unit_price": "300000.00"}],
                },
            )
            assert pos_tempo.status_code in (200, 201), pos_tempo.text
            sale_tempo_pub = pos_tempo.json()["public_id"]

            pay_recv_with_proof = client_a.post(
                f"/api/v1/finance/receivables/{sale_tempo_pub}/pay",
                headers=headers_a,
                json={
                    "client_request_id": str(uuid.uuid4()),
                    "amount": "150000.00",
                    "payment_method": "qris",
                    "notes": "Cicilan 1 pakai bukti QRIS",
                    "attachment_url": proof_url_2,
                },
            )
            assert pay_recv_with_proof.status_code == 201, pay_recv_with_proof.text
            assert pay_recv_with_proof.json()["payments"][0]["attachment_url"] == proof_url_2

            pay_recv_no_proof = client_a.post(
                f"/api/v1/finance/receivables/{sale_tempo_pub}/pay",
                headers=headers_a,
                json={
                    "client_request_id": str(uuid.uuid4()),
                    "amount": "150000.00",
                    "payment_method": "cash",
                    "notes": "Pelunasan tunai tanpa foto",
                },
            )
            assert pay_recv_no_proof.status_code == 201, pay_recv_no_proof.text
            print("[PASS] POS & Receivable payments with and without proof OK")

            # 4c. Customer Invoice Create (initial paid + proof) & Pay (Transfer + proof, and without proof)
            inv_create_proof = client_a.post(
                "/api/v1/invoices",
                headers=headers_a,
                json={
                    "customer_name": "Pak Tarno Member 55A",
                    "billing_mode": "one_time",
                    "initial_paid_amount": "100000",
                    "payment_method": "qris",
                    "attachment_url": proof_url_1,
                    "items": [{"item_name": "Jasa Kuras Kolam", "item_type": "service", "qty": "1", "unit": "paket", "unit_price": "250000"}],
                },
            )
            assert inv_create_proof.status_code in (200, 201), inv_create_proof.text
            inv_data = inv_create_proof.json()
            assert inv_data["last_payment_attachment_url"] == proof_url_1
            assert inv_data["payments"][0]["attachment_url"] == proof_url_1

            inv_pay_proof = client_a.patch(
                f"/api/v1/invoices/{inv_data['public_id']}/pay",
                headers=headers_a,
                json={
                    "amount": "150000",
                    "payment_method": "transfer",
                    "notes": "Pelunasan transfer BCA",
                    "attachment_url": proof_url_2,
                },
            )
            assert inv_pay_proof.status_code == 200, inv_pay_proof.text
            assert inv_pay_proof.json()["status"] == "paid"
            assert inv_pay_proof.json()["last_payment_attachment_url"] == proof_url_2
            assert inv_pay_proof.json()["payments"][-1]["attachment_url"] == proof_url_2

            # Create invoice without proof (optional!)
            inv_no_proof = client_a.post(
                "/api/v1/invoices",
                headers=headers_a,
                json={
                    "customer_name": "Pak Roni Tanpa Bukti",
                    "billing_mode": "one_time",
                    "initial_paid_amount": "0",
                    "payment_method": "cash",
                    "items": [{"item_name": "Obat Kolam", "item_type": "service", "qty": "1", "unit": "botol", "unit_price": "75000"}],
                },
            )
            assert inv_no_proof.status_code in (200, 201), inv_no_proof.text
            assert inv_no_proof.json()["last_payment_attachment_url"] is None
            print("[PASS] Customer Invoice create & pay with and without proof OK")

            # 4d. Recurring Invoice Pay WITH proof
            sched_res = client_a.post(
                "/api/v1/finance/recurring",
                headers=headers_a,
                json={
                    "schedule_type": "expense",
                    "counterparty_name": "PLN Kolam 55A",
                    "title": "Listrik Pompa Bulanan",
                    "category_account_code": "6104",
                    "amount": "200000.00",
                    "billing_cycle": "monthly",
                    "billing_day": 1,
                    "due_days": 7,
                    "next_run_date": date.today().isoformat(),
                    "is_active": True,
                },
            )
            assert sched_res.status_code in (200, 201), sched_res.text
            sched_pub = sched_res.json()["public_id"]

            gen_res = client_a.post(
                f"/api/v1/finance/recurring/{sched_pub}/generate-now",
                headers=headers_a,
            )
            assert gen_res.status_code in (200, 201), gen_res.text
            rec_inv_pub = gen_res.json()["public_id"]

            rec_pay_res = client_a.post(
                f"/api/v1/finance/recurring-invoices/{rec_inv_pub}/pay",
                headers=headers_a,
                json={
                    "client_request_id": str(uuid.uuid4()),
                    "payment_method": "transfer",
                    "payment_notes": "Bayar listrik via m-banking",
                    "attachment_url": proof_url_1,
                },
            )
            assert rec_pay_res.status_code == 200, rec_pay_res.text
            assert rec_pay_res.json()["status"] == "paid"
            assert rec_pay_res.json()["attachment_url"] == proof_url_1
            print("[PASS] Recurring Invoice pay with proof OK")

        # 5. Tenant B isolation check
        with TestClient(app) as client_b:
            lb = client_b.post(
                "/api/auth/login",
                json={"identifier": t_b["owner_ident"], "password": t_b["pin"]},
            )
            assert lb.status_code == 200, lb.text
            hb = _csrf_headers(client_b)
            # Tenant B cannot pay or read Tenant A's receivable or recurring invoice
            r_iso_1 = client_b.get(f"/api/v1/finance/recurring-invoices/{rec_inv_pub}")
            assert r_iso_1.status_code == 404, r_iso_1.text
            r_iso_2 = client_b.post(
                f"/api/v1/finance/receivables/{sale_tempo_pub}/pay",
                headers=hb,
                json={"client_request_id": str(uuid.uuid4()), "amount": "1000.00", "payment_method": "cash"},
            )
            assert r_iso_2.status_code == 404, r_iso_2.text
        print("[PASS] Strict tenant_id isolation verified")
        print("\nALL TASK_55A CHECKS PASSED!")
    finally:
        for fpath in created_files:
            if fpath.is_file():
                fpath.unlink(missing_ok=True)
        for tpub in (t_a.get("tenant_id", ""), t_b.get("tenant_id", "")):
            if tpub:
                _cleanup_tenant(tpub)
                t_dir = uploads_root / "transactions" / tpub
                if t_dir.is_dir():
                    for leftover in t_dir.iterdir():
                        leftover.unlink(missing_ok=True)
                    t_dir.rmdir()


if __name__ == "__main__":
    main()
