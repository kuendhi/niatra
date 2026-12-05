import http.cookiejar
import json
import os
import sys
import urllib.error
import urllib.request
import uuid
from datetime import date, timedelta
from decimal import Decimal
from pathlib import Path
from typing import Any, Dict, Optional, Tuple

from dotenv import load_dotenv
from sqlalchemy import delete, select

BASE_DIR = Path(__file__).resolve().parents[1]
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))

load_dotenv(BASE_DIR / ".env")

from app.core.database import SessionLocal  # noqa: E402
from app.models import (  # noqa: E402
    AuditLog,
    Branch,
    ChartOfAccount,
    InventoryMovement,
    JournalEntry,
    JournalLine,
    OperationalExpense,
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
    super_email = os.getenv("SUPERADMIN_IDENTIFIER", "admin@nuhago.id")
    super_pass = os.getenv("SUPERADMIN_PASSWORD", "NiatraSuper#2026")
    suffix = uuid.uuid4().hex[:8]

    sa_client = ApiClient(BASE_URL)
    owner_a = ApiClient(BASE_URL)
    seller_a = ApiClient(BASE_URL)
    owner_b = ApiClient(BASE_URL)

    tenant_a_id = ""
    tenant_b_id = ""

    try:
        # 1. Login SuperAdmin dan buat 2 vendor uji terisolasi (A & B)
        code, res = sa_client.request(
            "POST",
            "/api/auth/login",
            {"identifier": super_email, "password": super_pass},
            send_csrf=False,
        )
        assert code == 200, f"Login superadmin gagal: {code} {res}"

        owner_a_id_str = f"owner-05b-a-{suffix}@niatra.local"
        owner_b_id_str = f"owner-05b-b-{suffix}@niatra.local"
        owner_pass = "KoiNiatra#2026"

        code, res_a = sa_client.request(
            "POST",
            "/api/superadmin/tenants",
            {
                "farm_name": f"Farm 05B Alpha {suffix}",
                "phone_wa": "081205050001",
                "city": "Blitar",
                "owner_name": "Owner Alpha",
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
                "farm_name": f"Farm 05B Beta {suffix}",
                "phone_wa": "081205050002",
                "city": "Tulungagung",
                "owner_name": "Owner Beta",
                "owner_identifier": owner_b_id_str,
                "owner_password": owner_pass,
                "duration_days": 30,
                "max_branches": 1,
            },
        )
        assert code == 201, f"Create tenant B gagal: {code} {res_b}"
        tenant_b_id = res_b["public_id"]

        # 2. Login Owner A, aktifkan PKP ON 11%, & uji bootstrap POS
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
                "is_pkp": True,
                "tax_enabled": True,
                "tax_percent": "11.00",
                "npwp_number": "09.123.456.7-654.000",
            },
        )
        assert code == 200, f"Set PKP gagal: {code} {pos_cfg}"

        code, boot = owner_a.request("GET", "/api/v1/pos/bootstrap")
        assert code == 200, f"Bootstrap POS gagal: {code} {boot}"
        assert boot["can_view_cost"] is True
        assert boot["settings"]["is_pkp"] is True
        assert Decimal(str(boot["settings"]["tax_percent"])) == Decimal("11.00")
        assert len(boot["warehouses"]) >= 1

        # 3. Buat user Seller A (can_view_cost = False)
        code, roles_res = owner_a.request("GET", "/api/v1/settings/rbac/roles")
        assert code == 200, f"Get roles gagal: {code} {roles_res}"
        seller_role = next(r for r in roles_res["roles"] if r["slug"] == "seller")

        seller_identifier = f"seller-05b-{suffix}@niatra.local"
        code, team_res = owner_a.request(
            "POST",
            "/api/v1/settings/team",
            {
                "full_name": "Kasir Seller Alpha",
                "identifier": seller_identifier,
                "password": owner_pass,
                "role": "staff",
                "custom_role_id": seller_role["id"],
            },
        )
        assert code == 201, f"Create seller gagal: {code} {team_res}"

        # 4. Uji Stock-In manual ke Gudang Default (Debit 1104 / Kredit 1101 sebesar Rp 600.000)
        code, stock_res = owner_a.request(
            "POST",
            "/api/v1/inventory/stock-in",
            {
                "item_name": "Pelet Sugiyama 10kg",
                "movement_type": "stock_in",
                "qty": 5,
                "unit_cost": "120000.00",
                "credit_account_code": "1101",
                "notes": "Kulak stok pakan awal",
            },
        )
        assert code == 201, f"Stock-in manual gagal: {code} {stock_res}"
        assert Decimal(str(stock_res["total_cost"])) == Decimal("600000.00")

        # 5. Uji POS Sales-First mode direct + PKP ON + Titipan Ongkir Rp50rb + Packing Rp25rb + DP/Tempo
        req_id = str(uuid.uuid4())
        due = (date.today() + timedelta(days=7)).isoformat()
        sale_payload = {
            "client_request_id": req_id,
            "customer_name": "=CMD|Pak Budi",
            "customer_whatsapp": "081277776666",
            "shipping_provider": "Bus Herona",
            "shipping_fee": "50000.00",
            "packing_name": "Box Styrofoam + O2",
            "packing_fee": "25000.00",
            "discount_amount": "0.00",
            "payment_method": "tempo",
            "dp_payment_channel": "cash",
            "paid_amount": "500000.00",
            "due_date": due,
            "items": [
                {
                    "source_mode": "direct",
                    "item_name": "Kohaku Pilihan 38cm",
                    "qty": 2,
                    "unit_hpp": "250000.00",
                    "unit_price": "450000.00",
                }
            ],
        }
        code, sale_res = owner_a.request("POST", "/api/v1/pos/sales", sale_payload)
        assert code == 201, f"Create POS sale gagal: {code} {sale_res}"
        assert Decimal(str(sale_res["subtotal_sales"])) == Decimal("900000.00")
        assert Decimal(str(sale_res["dpp_amount"])) == Decimal("925000.00")  # tanpa ongkir 50rb
        assert Decimal(str(sale_res["tax_amount"])) == Decimal("101750.00")  # 11% x 925rb
        assert Decimal(str(sale_res["grand_total"])) == Decimal("1076750.00")
        assert Decimal(str(sale_res["paid_amount"])) == Decimal("500000.00")
        assert Decimal(str(sale_res["remaining_debt"])) == Decimal("576750.00")
        assert sale_res["payment_status"] == "partial"
        assert Decimal(str(sale_res["total_hpp"])) == Decimal("500000.00")
        assert Decimal(str(sale_res["gross_profit"])) == Decimal("425000.00")
        assert sale_res["invoice_number"] in sale_res["whatsapp_receipt_text"]

        # 6. Idempotensi offline Android: client_request_id sama -> HTTP 200 & public_id sama
        code, dup_res = owner_a.request("POST", "/api/v1/pos/sales", sale_payload)
        assert code == 200, f"Idempotensi POS harus mengembalikan 200, dapat {code} {dup_res}"
        assert dup_res["public_id"] == sale_res["public_id"]

        # 7. Uji Seller (can_view_cost = False) -> HPP wajib masked null!
        code, res = seller_a.request(
            "POST",
            "/api/auth/login",
            {"identifier": seller_identifier, "password": owner_pass},
            send_csrf=False,
        )
        assert code == 200, f"Login Seller A gagal: {code} {res}"

        code, seller_boot = seller_a.request("GET", "/api/v1/pos/bootstrap")
        assert code == 200
        assert seller_boot["can_view_cost"] is False

        code, seller_sale = seller_a.request(
            "GET", f"/api/v1/pos/sales/{sale_res['public_id']}"
        )
        assert code == 200
        assert seller_sale["can_view_cost"] is False
        assert seller_sale["total_hpp"] is None
        assert seller_sale["gross_profit"] is None
        assert seller_sale["items"][0]["unit_hpp"] is None
        assert seller_sale["items"][0]["subtotal_hpp"] is None

        # 8. Uji Pelunasan Piutang & Biaya Harian (+ Setor Titipan Ongkir 2103) oleh Owner A
        code, recv_list = owner_a.request("GET", "/api/v1/finance/receivables")
        assert code == 200, f"List receivables gagal: {code} {recv_list}"
        assert Decimal(str(recv_list["total_outstanding_debt"])) == Decimal("576750.00")

        code, paid_res = owner_a.request(
            "POST",
            f"/api/v1/finance/receivables/{sale_res['public_id']}/pay",
            {
                "client_request_id": str(uuid.uuid4()),
                "amount": "576750.00",
                "payment_method": "transfer",
                "notes": "Pelunasan lunas BCA",
            },
        )
        assert code == 201, f"Pay receivable gagal: {code} {paid_res}"
        assert paid_res["payment_status"] == "paid"
        assert Decimal(str(paid_res["remaining_debt"])) == Decimal("0.00")

        code, exp_res = owner_a.request(
            "POST",
            "/api/v1/finance/expenses",
            {
                "client_request_id": str(uuid.uuid4()),
                "category_account_code": "6101",
                "title": "Listrik Kolam & Aerator",
                "amount": "100000.00",
                "payment_method": "cash",
            },
        )
        assert code == 201, f"Expense 6101 gagal: {code} {exp_res}"

        code, ship_settle_res = owner_a.request(
            "POST",
            "/api/v1/finance/expenses",
            {
                "client_request_id": str(uuid.uuid4()),
                "category_account_code": "2103",
                "title": "Setor Titipan Ongkir Bus Herona",
                "amount": "50000.00",
                "payment_method": "transfer",
            },
        )
        assert code == 201, f"Setor ongkir 2103 gagal: {code} {ship_settle_res}"

        # 9. Uji Laporan SAK (Neraca seimbang, Laba Rugi, Arus Kas, Buku Besar, Pajak)
        code, bs = owner_a.request("GET", "/api/v1/reports/balance-sheet")
        assert code == 200, f"Balance sheet gagal: {code} {bs}"
        assert bs["is_balanced"] is True
        liab_2103 = next(x for x in bs["liabilities"] if x["account_code"] == "2103")
        assert Decimal(str(liab_2103["amount"])) == Decimal("0.00")  # 50rb masuk - 50rb disetor

        code, pl = owner_a.request("GET", "/api/v1/reports/profit-loss")
        assert code == 200, f"Profit loss gagal: {code} {pl}"
        assert Decimal(str(pl["total_revenue"])) == Decimal("925000.00")
        assert Decimal(str(pl["total_cogs"])) == Decimal("500000.00")
        assert Decimal(str(pl["gross_profit"])) == Decimal("425000.00")
        assert Decimal(str(pl["total_expenses"])) == Decimal("100000.00")
        assert Decimal(str(pl["net_profit"])) == Decimal("325000.00")

        code, cf = owner_a.request("GET", "/api/v1/reports/cash-flow")
        assert code == 200, f"Cash flow gagal: {code} {cf}"
        assert Decimal(str(cf["total_cash_in"])) == Decimal("1076750.00")
        assert Decimal(str(cf["total_cash_out"])) == Decimal("750000.00")
        assert Decimal(str(cf["net_cash_flow"])) == Decimal("326750.00")

        code, gl = owner_a.request("GET", "/api/v1/reports/general-ledger")
        assert code == 200, f"General ledger gagal: {code} {gl}"
        assert gl["total"] >= 5

        code, tax = owner_a.request("GET", "/api/v1/reports/tax-summary")
        assert code == 200, f"Tax summary gagal: {code} {tax}"
        assert tax["is_pkp"] is True
        assert Decimal(str(tax["total_taxable_turnover"])) == Decimal("925000.00")
        assert Decimal(str(tax["total_shipping_passthrough"])) == Decimal("50000.00")
        assert Decimal(str(tax["total_ppn_keluaran"])) == Decimal("101750.00")

        # 10. Uji Ekspor CSV UTF-8 BOM + anti-Formula Injection
        for rtype in ("profit_loss", "balance_sheet", "general_ledger", "tax_summary", "sales"):
            status_csv, csv_bytes, headers = owner_a.request_raw(
                "GET", f"/api/v1/reports/export/{rtype}"
            )
            assert status_csv == 200, f"Export CSV {rtype} gagal: {status_csv}"
            assert csv_bytes.startswith(b"\xef\xbb\xbf"), f"CSV {rtype} wajib UTF-8 BOM"
            if rtype == "sales":
                csv_text = csv_bytes.decode("utf-8-sig")
                assert "'=CMD|Pak Budi" in csv_text, "Formula injection wajib ter-escape tanda '"

        status_ops_csv, ops_csv_bytes, _ = owner_a.request_raw(
            "GET", "/api/v1/settings/operations/export/transactions"
        )
        assert status_ops_csv == 200
        assert ops_csv_bytes.startswith(b"\xef\xbb\xbf")
        assert sale_res["invoice_number"] in ops_csv_bytes.decode("utf-8-sig")

        # 11. Uji Anti-IDOR lintas tenant (Owner B tidak boleh melihat/melunasi data Tenant A)
        code, res = owner_b.request(
            "POST",
            "/api/auth/login",
            {"identifier": owner_b_id_str, "password": owner_pass},
            send_csrf=False,
        )
        assert code == 200

        code, idor_sale = owner_b.request("GET", f"/api/v1/pos/sales/{sale_res['public_id']}")
        assert code == 404, f"Anti-IDOR detail penjualan gagal: {code} {idor_sale}"

        code, idor_pay = owner_b.request(
            "POST",
            f"/api/v1/finance/receivables/{sale_res['public_id']}/pay",
            {"amount": "10000.00", "payment_method": "cash"},
        )
        assert code == 404, f"Anti-IDOR bayar piutang gagal: {code} {idor_pay}"

        code, idor_list = owner_b.request("GET", "/api/v1/pos/sales")
        assert code == 200 and idor_list["total"] == 0

        print("ALL TASK_05B CHECKS PASSED")
    finally:
        _cleanup_tenant(tenant_a_id)
        _cleanup_tenant(tenant_b_id)


if __name__ == "__main__":
    main()
