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
    InventoryMovement,
    JournalEntry,
    JournalLine,
    OperationalExpense,
    OperationalIncome,
    PondWarehouse,
    ReceivablePayment,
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
    assert inspector.has_table("operational_incomes"), "Tabel operational_incomes belum terbentuk."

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

        owner_a_id_str = f"owner-07a-a-{suffix}@niatra.local"
        owner_b_id_str = f"owner-07a-b-{suffix}@niatra.local"
        owner_pass = "KoiNiatra#2026"

        code, res_a = sa_client.request(
            "POST",
            "/api/superadmin/tenants",
            {
                "farm_name": f"Farm 07A Alpha {suffix}",
                "phone_wa": "081207070001",
                "city": "Blitar",
                "owner_name": "Owner 07A Alpha",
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
                "farm_name": f"Farm 07A Beta {suffix}",
                "phone_wa": "081207070002",
                "city": "Kediri",
                "owner_name": "Owner 07A Beta",
                "owner_identifier": owner_b_id_str,
                "owner_password": owner_pass,
                "duration_days": 30,
                "max_branches": 1,
            },
        )
        assert code == 201, f"Create tenant B gagal: {code} {res_b}"
        tenant_b_id = res_b["public_id"]

        # 2. Login Owner A & aktifkan PPh Final UMKM 0.5% untuk menguji pemisahan 4103 vs 3101 di Pajak
        code, res = owner_a.request(
            "POST",
            "/api/auth/login",
            {"identifier": owner_a_id_str, "password": owner_pass},
            send_csrf=False,
        )
        assert code == 200, f"Login Owner A gagal: {code} {res}"

        code, pos_cfg = owner_a.request(
            "PUT",
            "/api/v1/settings/pos",
            {
                "is_pkp": False,
                "umkm_final_tax_enabled": True,
                "umkm_final_tax_percent": "0.50",
            },
        )
        assert code == 200, f"Set UMKM gagal: {code} {pos_cfg}"

        # 3. Cek /api/v1/finance/categories & validasi COA baru
        code, cats = owner_a.request("GET", "/api/v1/finance/categories")
        assert code == 200, f"Get categories gagal: {code} {cats}"
        exp_codes = {item["code"] for item in cats["expenses"]}
        inc_codes = {item["code"] for item in cats["incomes"]}
        assert exp_codes == {"6101", "6102", "6103", "6104", "6105", "6106", "6107", "6108", "2103"}
        assert inc_codes == {"4103", "4104", "4105", "4109", "3101"}

        today_str = date.today().isoformat()

        # 4. Uji POST /expenses dengan kategori baru (6104 Packing & 6106 Listrik)
        code, exp_1 = owner_a.request(
            "POST",
            "/api/v1/finance/expenses",
            {
                "client_request_id": str(uuid.uuid4()),
                "expense_date": today_str,
                "category_account_code": "6104",
                "title": "=CMD|Kardus & Plastik Oksigen",
                "amount": "150000.00",
                "payment_method": "cash",
                "notes": "Persiapan pengiriman luar kota",
            },
        )
        assert code == 201, f"Expense 6104 gagal: {code} {exp_1}"
        assert exp_1["category_name"] == "Beban Packing & Kemasan"

        code, exp_2 = owner_a.request(
            "POST",
            "/api/v1/finance/expenses",
            {
                "client_request_id": str(uuid.uuid4()),
                "expense_date": today_str,
                "category_account_code": "6106",
                "title": "Token Listrik Pompa Kolam",
                "amount": "350000.00",
                "payment_method": "transfer",
            },
        )
        assert code == 201, f"Expense 6106 gagal: {code} {exp_2}"

        # Tolak kode tidak valid pada /expenses
        code, bad_exp = owner_a.request(
            "POST",
            "/api/v1/finance/expenses",
            {
                "category_account_code": "4103",
                "title": "Harusnya Ditolak",
                "amount": "10000.00",
                "payment_method": "cash",
            },
        )
        assert code == 400, f"Kode non-beban harus ditolak: {code} {bad_exp}"

        code, exp_filtered = owner_a.request(
            "GET",
            f"/api/v1/finance/expenses?start_date={today_str}&end_date={today_str}&category_account_code=6104",
        )
        assert code == 200
        assert exp_filtered["total_count"] == 1
        assert Decimal(str(exp_filtered["total_amount"])) == Decimal("150000.00")

        # 5. Uji POST /incomes: 4103 Pendapatan Jasa & 3101 Tambahan Modal Pemilik + Idempotensi
        inc_req_id = str(uuid.uuid4())
        inc_4103_payload = {
            "client_request_id": inc_req_id,
            "income_date": today_str,
            "category_account_code": "4103",
            "title": "=CMD|Jasa Karantina Koi Showa",
            "payer_name": "Pak Andi Surabaya",
            "amount": "600000.00",
            "payment_method": "transfer",
            "notes": "Keeping & karantina 14 hari",
        }
        code, inc_1 = owner_a.request("POST", "/api/v1/finance/incomes", inc_4103_payload)
        assert code == 201, f"Income 4103 gagal: {code} {inc_1}"
        assert inc_1["category_name"] == "Pendapatan Jasa & Perawatan"

        # Replay idempotensi client_request_id yang sama -> HTTP 200 tanpa jurnal ganda
        code, inc_dup = owner_a.request("POST", "/api/v1/finance/incomes", inc_4103_payload)
        assert code == 200, f"Idempotensi /incomes wajib 200, dapat {code} {inc_dup}"
        assert inc_dup["public_id"] == inc_1["public_id"]

        # 3101 Tambahan Modal Pemilik
        code, inc_modal = owner_a.request(
            "POST",
            "/api/v1/finance/incomes",
            {
                "client_request_id": str(uuid.uuid4()),
                "income_date": today_str,
                "category_account_code": "3101",
                "title": "Suntikan Modal Pribadi Owner",
                "payer_name": "Owner Farm",
                "amount": "2000000.00",
                "payment_method": "cash",
            },
        )
        assert code == 201, f"Income 3101 gagal: {code} {inc_modal}"
        assert inc_modal["category_name"] == "Modal Pemilik"

        # Tolak kode tidak valid pada /incomes
        code, bad_inc = owner_a.request(
            "POST",
            "/api/v1/finance/incomes",
            {
                "category_account_code": "6101",
                "title": "Harusnya Ditolak",
                "amount": "10000.00",
                "payment_method": "cash",
            },
        )
        assert code == 400, f"Kode non-pemasukan harus ditolak: {code} {bad_inc}"

        code, inc_list = owner_a.request("GET", "/api/v1/finance/incomes")
        assert code == 200
        assert inc_list["total_count"] == 2
        assert Decimal(str(inc_list["total_amount"])) == Decimal("2600000.00")
        assert Decimal(str(inc_list["total_revenue_amount"])) == Decimal("600000.00")
        assert Decimal(str(inc_list["total_capital_amount"])) == Decimal("2000000.00")

        # 6. Verifikasi Sinkronisasi Laporan SAK & Pajak
        code, pl = owner_a.request("GET", "/api/v1/reports/profit-loss")
        assert code == 200
        assert Decimal(str(pl["total_revenue"])) == Decimal("600000.00"), f"3101 tak boleh masuk Laba Rugi: {pl}"
        assert Decimal(str(pl["total_expenses"])) == Decimal("500000.00")
        assert Decimal(str(pl["net_profit"])) == Decimal("100000.00")

        code, bs = owner_a.request("GET", "/api/v1/reports/balance-sheet")
        assert code == 200
        assert bs["is_balanced"] is True, f"Neraca tidak seimbang: {bs}"
        assert Decimal(str(bs["total_assets"])) == Decimal("2100000.00")
        assert Decimal(str(bs["total_equity_accounts"])) == Decimal("2000000.00")
        assert Decimal(str(bs["current_earnings"])) == Decimal("100000.00")
        assert Decimal(str(bs["total_liabilities_and_equity"])) == Decimal("2100000.00")

        code, cf = owner_a.request("GET", "/api/v1/reports/cash-flow")
        assert code == 200
        assert Decimal(str(cf["total_cash_in"])) == Decimal("2600000.00")
        assert Decimal(str(cf["total_cash_out"])) == Decimal("500000.00")
        assert Decimal(str(cf["net_cash_flow"])) == Decimal("2100000.00")
        assert Decimal(str(cf["closing_balance"])) == Decimal("2100000.00")

        code, gl = owner_a.request("GET", "/api/v1/reports/general-ledger")
        assert code == 200
        assert gl["total"] == 4, f"Harusnya tepat 4 jurnal (idempoten): {gl['total']}"

        code, tax = owner_a.request("GET", "/api/v1/reports/tax-summary")
        assert code == 200
        assert Decimal(str(tax["other_revenue_amount"])) == Decimal("600000.00")
        assert Decimal(str(tax["total_taxable_turnover"])) == Decimal("600000.00")
        assert Decimal(str(tax["non_taxable_capital_inflow"])) == Decimal("2000000.00")
        assert Decimal(str(tax["estimated_umkm_final_tax"])) == Decimal("3000.00")

        # 7. Verifikasi CSV Export expenses & incomes (UTF-8 BOM + anti-formula injection)
        for rtype, expected_marker in (
            ("expenses", "'=CMD|Kardus & Plastik Oksigen"),
            ("incomes", "'=CMD|Jasa Karantina Koi Showa"),
        ):
            status_csv, csv_bytes, _ = owner_a.request_raw(
                "GET", f"/api/v1/reports/export/{rtype}"
            )
            assert status_csv == 200, f"Export {rtype} gagal: {status_csv}"
            assert csv_bytes.startswith(b"\xef\xbb\xbf")
            assert expected_marker in csv_bytes.decode("utf-8-sig")

        # 8. Isolasi Lintas Tenant (Anti-IDOR)
        code, res = owner_b.request(
            "POST",
            "/api/auth/login",
            {"identifier": owner_b_id_str, "password": owner_pass},
            send_csrf=False,
        )
        assert code == 200

        code, b_incomes = owner_b.request("GET", "/api/v1/finance/incomes")
        assert code == 200 and b_incomes["total_count"] == 0
        code, b_expenses = owner_b.request("GET", "/api/v1/finance/expenses")
        assert code == 200 and b_expenses["total_count"] == 0

        print("ALL TASK_07A CHECKS PASSED")
    finally:
        _cleanup_tenant(tenant_a_id)
        _cleanup_tenant(tenant_b_id)


if __name__ == "__main__":
    main()
