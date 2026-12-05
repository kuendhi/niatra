import http.cookiejar
import json
import os
import sys
import urllib.error
import urllib.request
import uuid
from datetime import date
from decimal import Decimal
from pathlib import Path
from typing import Any, Dict, Optional, Tuple

from dotenv import load_dotenv
from sqlalchemy import delete, inspect, select

BASE_DIR = Path(__file__).resolve().parents[1]
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))

load_dotenv(BASE_DIR / ".env")

from app.core.database import SessionLocal, engine  # noqa: E402
from app.models import (  # noqa: E402
    AuditLog,
    Branch,
    ChartOfAccount,
    Customer,
    InventoryMovement,
    JournalEntry,
    JournalLine,
    OperationalExpense,
    OperationalIncome,
    PaymentAccount,
    PondWarehouse,
    ReceivablePayment,
    RecurringInvoice,
    RecurringSchedule,
    RefreshToken,
    SalesItem,
    SalesTransaction,
    Tenant,
    TenantAddon,
    TenantRole,
    TenantRolePermission,
    TenantSetting,
    User,
)

BASE_URL = os.getenv("NIATRA_TEST_URL", "http://127.0.0.1:8000")


class ApiClient:
    def __init__(self, base_url: str) -> None:
        self.base_url = base_url.rstrip("/")
        self.jar = http.cookiejar.CookieJar()
        self.opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(self.jar))

    def get_cookie(self, name: str) -> Optional[str]:
        for cookie in self.jar:
            if cookie.name == name:
                return cookie.value
        return None

    def request_raw(
        self,
        method: str,
        path: str,
        payload: Optional[Dict[str, Any]] = None,
        *,
        send_csrf: bool = True,
    ) -> Tuple[int, bytes, Dict[str, str]]:
        url = f"{self.base_url}{path}"
        headers: Dict[str, str] = {"Accept": "application/json, text/csv"}
        data: Optional[bytes] = None
        if payload is not None:
            data = json.dumps(payload).encode("utf-8")
            headers["Content-Type"] = "application/json"
        if send_csrf and method in ("POST", "PUT", "PATCH", "DELETE"):
            csrf = self.get_cookie("XSRF-TOKEN")
            if csrf:
                headers["X-CSRF-Token"] = csrf

        req = urllib.request.Request(url, data=data, headers=headers, method=method)
        try:
            with self.opener.open(req, timeout=20) as resp:
                return resp.status, resp.read(), dict(resp.headers)
        except urllib.error.HTTPError as err:
            return err.code, err.read(), dict(err.headers)

    def request(
        self,
        method: str,
        path: str,
        payload: Optional[Dict[str, Any]] = None,
        *,
        send_csrf: bool = True,
    ) -> Tuple[int, Any]:
        status_code, body, _ = self.request_raw(
            method, path, payload, send_csrf=send_csrf
        )
        if not body:
            return status_code, None
        try:
            return status_code, json.loads(body.decode("utf-8"))
        except Exception:
            return status_code, body.decode("utf-8", errors="replace")


def _cleanup_tenant(tenant_public_id: str) -> None:
    if not tenant_public_id:
        return
    with SessionLocal() as db:
        user_ids = (
            db.execute(select(User.id).where(User.tenant_id == tenant_public_id))
            .scalars()
            .all()
        )
        if user_ids:
            db.execute(delete(RefreshToken).where(RefreshToken.user_id.in_(user_ids)))
        db.execute(delete(AuditLog).where(AuditLog.tenant_id == tenant_public_id))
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
        db.execute(delete(Customer).where(Customer.tenant_id == tenant_public_id))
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
    inspector = inspect(engine)
    for tbl in ("customers", "recurring_schedules", "recurring_invoices"):
        assert inspector.has_table(tbl), f"Tabel {tbl} belum terbentuk."
    sales_cols = {c["name"] for c in inspector.get_columns("sales_transactions")}
    assert "customer_id" in sales_cols, "Kolom sales_transactions.customer_id belum terbentuk."

    super_email = os.getenv("SUPERADMIN_IDENTIFIER", "admin@nuhago.id")
    super_pass = os.getenv("SUPERADMIN_PASSWORD", "NiatraSuper#2026")
    suffix = uuid.uuid4().hex[:8]

    sa_client = ApiClient(BASE_URL)
    owner_a = ApiClient(BASE_URL)
    owner_b = ApiClient(BASE_URL)

    tenant_a_id = ""
    tenant_b_id = ""

    try:
        # 1. Buat 2 tenant terisolasi
        code, res = sa_client.request(
            "POST",
            "/api/auth/login",
            {"identifier": super_email, "password": super_pass},
            send_csrf=False,
        )
        assert code == 200, f"Login superadmin gagal: {code} {res}"

        owner_a_id_str = f"owner-08a-a-{suffix}@niatra.local"
        owner_b_id_str = f"owner-08a-b-{suffix}@niatra.local"
        owner_pass = "KoiNiatra#2026"

        code, res_a = sa_client.request(
            "POST",
            "/api/superadmin/tenants",
            {
                "farm_name": f"Farm 08A Alpha {suffix}",
                "phone_wa": "081208080001",
                "city": "Blitar",
                "owner_name": "Owner 08A Alpha",
                "owner_identifier": owner_a_id_str,
                "owner_password": owner_pass,
                "duration_days": 30,
                "max_branches": 1,
            },
        )
        assert code == 201, f"Create tenant A gagal: {code} {res_a}"
        tenant_a_id = res_a["public_id"]

        code, res_b = sa_client.request(
            "POST",
            "/api/superadmin/tenants",
            {
                "farm_name": f"Farm 08A Beta {suffix}",
                "phone_wa": "081208080002",
                "city": "Malang",
                "owner_name": "Owner 08A Beta",
                "owner_identifier": owner_b_id_str,
                "owner_password": owner_pass,
                "duration_days": 30,
                "max_branches": 1,
            },
        )
        assert code == 201, f"Create tenant B gagal: {code} {res_b}"
        tenant_b_id = res_b["public_id"]

        code, res = owner_a.request(
            "POST",
            "/api/auth/login",
            {"identifier": owner_a_id_str, "password": owner_pass},
            send_csrf=False,
        )
        assert code == 200, f"Login Owner A gagal: {code} {res}"

        # Tambah rekening bank untuk cek kelengkapan dokumen invoice A4
        code, bank_res = owner_a.request(
            "POST",
            "/api/v1/settings/bank-accounts",
            {
                "bank_name": "BCA",
                "account_number": "1234567890",
                "account_holder": "Farm 08A Alpha",
                "is_active": True,
            },
        )
        assert code == 201, f"Create bank account gagal: {code} {bank_res}"

        # 2. Buat 1 Pelanggan
        code, cust_res = owner_a.request(
            "POST",
            "/api/v1/customers",
            {
                "name": "Bapak Hendra Wijaya",
                "company_name": "Kolam Puri Asri",
                "whatsapp": "081299990001",
                "email": "hendra@example.com",
                "address": "Jl. Mawar No. 12",
                "city": "Surabaya",
                "notes": "Langganan maintenance kolam koi bulanan",
            },
        )
        assert code == 201, f"Create customer gagal: {code} {cust_res}"
        cust_pub_id = cust_res["public_id"]

        today_str = date.today().isoformat()

        # 3. Buat 1 jadwal Pemasukan Tetap (Rp500.000/bln, next_run_date=hari ini) & 1 Pengeluaran Tetap (Rp150.000/bln, next_run_date=hari ini)
        code, rec_inc = owner_a.request(
            "POST",
            "/api/v1/finance/recurring",
            {
                "schedule_type": "income",
                "customer_public_id": cust_pub_id,
                "title": "Perawatan Kolam Koi Bulanan",
                "description": "Cek parameter air & probiotik kolam utama",
                "category_account_code": "4103",
                "amount": "500000.00",
                "apply_tax_if_pkp": True,
                "billing_cycle": "monthly",
                "billing_day": min(date.today().day, 28),
                "due_days": 7,
                "start_date": today_str,
                "next_run_date": today_str,
            },
        )
        assert code == 201, f"Create recurring income gagal: {code} {rec_inc}"

        code, rec_exp = owner_a.request(
            "POST",
            "/api/v1/finance/recurring",
            {
                "schedule_type": "expense",
                "counterparty_name": "Langganan Aplikasi Niatra",
                "title": "Sewa Aplikasi ERP Niatra",
                "description": "Langganan bulanan sistem farm koi",
                "category_account_code": "6101",
                "amount": "150000.00",
                "billing_cycle": "monthly",
                "billing_day": min(date.today().day, 28),
                "due_days": 5,
                "start_date": today_str,
                "next_run_date": today_str,
            },
        )
        assert code == 201, f"Create recurring expense gagal: {code} {rec_exp}"

        # 4. Panggil GET /api/v1/finance/recurring 2x berturut-turut -> masing-masing terbit tepat 1 invoice!
        code, run_1 = owner_a.request("GET", "/api/v1/finance/recurring")
        assert code == 200, f"GET recurring #1 gagal: {code} {run_1}"
        assert run_1["unpaid_summary"]["newly_generated_count"] == 2
        assert run_1["unpaid_summary"]["unpaid_income_count"] == 1
        assert Decimal(str(run_1["unpaid_summary"]["unpaid_income_total"])) == Decimal("500000.00")
        assert run_1["unpaid_summary"]["unpaid_expense_count"] == 1
        assert Decimal(str(run_1["unpaid_summary"]["unpaid_expense_total"])) == Decimal("150000.00")

        code, run_2 = owner_a.request("GET", "/api/v1/finance/recurring")
        assert code == 200
        assert run_2["unpaid_summary"]["newly_generated_count"] == 0, f"Anti-duplikasi gagal: {run_2}"

        code, inv_list = owner_a.request("GET", "/api/v1/finance/recurring-invoices")
        assert code == 200 and inv_list["total_count"] == 2
        inc_inv = next(i for i in inv_list["items"] if i["invoice_type"] == "income")
        exp_inv = next(i for i in inv_list["items"] if i["invoice_type"] == "expense")
        assert inc_inv["invoice_number"].startswith("INV-R-")
        assert exp_inv["invoice_number"].startswith("VCH-R-")
        assert inc_inv["status"] == "unpaid"
        assert exp_inv["status"] == "unpaid"

        # 5. Cek Detail Pelanggan Lengkap & Dokumen Invoice A4
        code, cust_detail = owner_a.request("GET", f"/api/v1/customers/{cust_pub_id}")
        assert code == 200, f"Detail customer gagal: {code} {cust_detail}"
        assert cust_detail["summary"]["active_recurring_count"] == 1
        assert cust_detail["summary"]["unpaid_recurring_count"] == 1
        assert Decimal(str(cust_detail["summary"]["unpaid_recurring_total"])) == Decimal("500000.00")
        assert len(cust_detail["recurring_invoices"]) == 1

        code, doc_res = owner_a.request(
            "GET", f"/api/v1/finance/recurring-invoices/{inc_inv['public_id']}"
        )
        assert code == 200, f"Get invoice doc A4 gagal: {code} {doc_res}"
        assert doc_res["company"]["farm_name"].startswith("Farm 08A Alpha")
        assert doc_res["customer"]["public_id"] == cust_pub_id
        assert len(doc_res["payment_accounts"]) >= 1

        # 6. Lunasi kedua invoice (+ uji idempotensi client_request_id)
        pay_inc_req = str(uuid.uuid4())
        code, paid_inc_1 = owner_a.request(
            "POST",
            f"/api/v1/finance/recurring-invoices/{inc_inv['public_id']}/pay",
            {
                "client_request_id": pay_inc_req,
                "payment_date": today_str,
                "payment_method": "transfer",
                "payment_account_public_id": bank_res["public_id"],
                "payment_notes": "Transfer BCA Pak Hendra",
            },
        )
        assert code == 200, f"Pay income invoice gagal: {code} {paid_inc_1}"
        assert paid_inc_1["status"] == "paid"

        # Idempotent replay
        code, paid_inc_2 = owner_a.request(
            "POST",
            f"/api/v1/finance/recurring-invoices/{inc_inv['public_id']}/pay",
            {
                "client_request_id": pay_inc_req,
                "payment_date": today_str,
                "payment_method": "transfer",
            },
        )
        assert code == 200 and paid_inc_2["public_id"] == paid_inc_1["public_id"]

        code, paid_exp = owner_a.request(
            "POST",
            f"/api/v1/finance/recurring-invoices/{exp_inv['public_id']}/pay",
            {
                "client_request_id": str(uuid.uuid4()),
                "payment_date": today_str,
                "payment_method": "cash",
                "payment_notes": "Dibayar tunai kas farm",
            },
        )
        assert code == 200, f"Pay expense invoice gagal: {code} {paid_exp}"
        assert paid_exp["status"] == "paid"

        # 7. Verifikasi Neraca seimbang, Laba Rugi, Arus Kas, & Buku Besar
        code, bs = owner_a.request("GET", "/api/v1/reports/balance-sheet")
        assert code == 200 and bs["is_balanced"] is True, f"Neraca tidak seimbang: {bs}"
        assert Decimal(str(bs["total_assets"])) == Decimal("350000.00")

        code, pl = owner_a.request("GET", "/api/v1/reports/profit-loss")
        assert code == 200
        assert Decimal(str(pl["total_revenue"])) == Decimal("500000.00")
        assert Decimal(str(pl["total_expenses"])) == Decimal("150000.00")
        assert Decimal(str(pl["net_profit"])) == Decimal("350000.00")

        code, cf = owner_a.request("GET", "/api/v1/reports/cash-flow")
        assert code == 200
        assert Decimal(str(cf["total_cash_in"])) == Decimal("500000.00")
        assert Decimal(str(cf["total_cash_out"])) == Decimal("150000.00")
        assert Decimal(str(cf["closing_balance"])) == Decimal("350000.00")

        code, gl = owner_a.request("GET", "/api/v1/reports/general-ledger")
        assert code == 200 and gl["total"] == 4, f"Harus tepat 4 jurnal (2 akrual + 2 bayar): {gl['total']}"

        # 8. Anti-IDOR lintas tenant
        code, res = owner_b.request(
            "POST",
            "/api/auth/login",
            {"identifier": owner_b_id_str, "password": owner_pass},
            send_csrf=False,
        )
        assert code == 200

        code, idor_cust = owner_b.request("GET", f"/api/v1/customers/{cust_pub_id}")
        assert code == 404
        code, idor_doc = owner_b.request(
            "GET", f"/api/v1/finance/recurring-invoices/{inc_inv['public_id']}"
        )
        assert code == 404
        code, idor_list = owner_b.request("GET", "/api/v1/finance/recurring")
        assert code == 200 and len(idor_list["items"]) == 0

        print("ALL TASK_08A CHECKS PASSED")
    finally:
        _cleanup_tenant(tenant_a_id)
        _cleanup_tenant(tenant_b_id)


if __name__ == "__main__":
    main()
