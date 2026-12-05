import http.cookiejar
import json
import os
import sys
import urllib.error
import urllib.request
import uuid
from decimal import Decimal
from pathlib import Path
from typing import Any, Dict, Optional, Tuple

from dotenv import load_dotenv
from sqlalchemy import delete, select

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))
load_dotenv(BACKEND_DIR / ".env")

from app.core.database import SessionLocal  # noqa: E402
from app.models.accounting import (  # noqa: E402
    ChartOfAccount,
    JournalEntry,
    JournalLine,
)
from app.models.audit_log import AuditLog  # noqa: E402
from app.models.branch import Branch  # noqa: E402
from app.models.core_operations import (  # noqa: E402
    InventoryMovement,
    OperationalExpense,
    OperationalIncome,
    SalesItem,
    SalesTransaction,
)
from app.models.koi_item import KoiItem  # noqa: E402
from app.models.koi_media import KoiMedia  # noqa: E402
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

BASE_URL = "http://127.0.0.1:8000"


class ApiClient:
    def __init__(self, base_url: str) -> None:
        self.base_url = base_url
        self.jar = http.cookiejar.CookieJar()
        self.opener = urllib.request.build_opener(
            urllib.request.HTTPCookieProcessor(self.jar)
        )

    def get_cookie(self, name: str) -> Optional[str]:
        for c in self.jar:
            if c.name == name:
                return c.value
        return None

    def request(
        self,
        method: str,
        path: str,
        payload: Optional[Dict[str, Any]] = None,
        send_csrf: bool = True,
    ) -> Tuple[int, Any]:
        data: Optional[bytes] = None
        headers: Dict[str, str] = {"Accept": "application/json"}
        if payload is not None:
            data = json.dumps(payload).encode("utf-8")
            headers["Content-Type"] = "application/json"
        if send_csrf and method in ("POST", "PUT", "PATCH", "DELETE"):
            csrf = self.get_cookie("XSRF-TOKEN")
            if csrf:
                headers["X-CSRF-Token"] = csrf
        req = urllib.request.Request(
            f"{self.base_url}{path}", data=data, headers=headers, method=method
        )
        try:
            with self.opener.open(req, timeout=20) as resp:
                raw = resp.read().decode("utf-8")
                return resp.status, (json.loads(raw) if raw else None)
        except urllib.error.HTTPError as err:
            raw = err.read().decode("utf-8")
            try:
                return err.code, json.loads(raw)
            except Exception:
                return err.code, raw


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
        koi_ids = (
            db.execute(select(KoiItem.id).where(KoiItem.tenant_id == tenant_public_id))
            .scalars()
            .all()
        )
        if koi_ids:
            db.execute(delete(KoiMedia).where(KoiMedia.koi_item_id.in_(koi_ids)))
        db.execute(delete(AuditLog).where(AuditLog.tenant_id == tenant_public_id))
        db.execute(
            delete(InventoryMovement).where(InventoryMovement.tenant_id == tenant_public_id)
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
        db.execute(delete(KoiItem).where(KoiItem.tenant_id == tenant_public_id))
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
    owner_identifier = f"owner-09g-{tag}@niatra.local"
    seller_identifier = f"seller-09g-{tag}@niatra.local"
    password = "KoiNiatra#2026"
    tenant_id = ""

    try:
        sa = ApiClient(BASE_URL)
        code, res = sa.request(
            "POST",
            "/api/auth/login",
            {"identifier": sa_identifier, "password": sa_password},
            send_csrf=False,
        )
        assert code == 200, f"Login SA gagal: {code} {res}"

        code, t_res = sa.request(
            "POST",
            "/api/superadmin/tenants",
            {
                "farm_name": f"Kolam 09G {tag}",
                "phone_wa": "081209070907",
                "city": "Blitar",
                "owner_name": "Pak Budi 09G",
                "owner_identifier": owner_identifier,
                "owner_password": password,
                "duration_days": 30,
                "max_branches": 1,
            },
        )
        assert code == 201, f"Create tenant gagal: {code} {t_res}"
        tenant_id = t_res["public_id"]

        owner = ApiClient(BASE_URL)
        code, res = owner.request(
            "POST",
            "/api/auth/login",
            {"identifier": owner_identifier, "password": password},
            send_csrf=False,
        )
        assert code == 200, f"Login Owner gagal: {code} {res}"

        code, boot = owner.request("GET", "/api/v1/pos/bootstrap")
        assert code == 200
        branch_id = boot["default_branch_id"]

        # 1. HPP 100.000 & HET 100.000 (untung 0%) -> 422
        code, loss_zero = owner.request(
            "POST",
            "/api/v1/pos/sales",
            {
                "client_request_id": str(uuid.uuid4()),
                "customer_name": "Pembeli Uji 0%",
                "discount_amount": "0.00",
                "payment_method": "cash",
                "items": [
                    {
                        "source_mode": "direct",
                        "item_name": "Koi Uji 0%",
                        "qty": 1,
                        "unit_hpp": "100000.00",
                        "unit_price": "100000.00",
                    }
                ],
            },
        )
        assert code == 422, f"0% margin wajib ditolak 422, dapat {code}: {loss_zero}"
        assert "102.000" in loss_zero["detail"], f"Pesan owner harus informatif: {loss_zero}"
        print("[PASS] 1. HPP 100.000 vs HET 100.000 (0%) ditolak HTTP 422")

        # 2. HPP 100.000 & HET 101.900 (untung 1,9%) -> 422
        code, loss_low = owner.request(
            "POST",
            "/api/v1/pos/sales",
            {
                "client_request_id": str(uuid.uuid4()),
                "customer_name": "Pembeli Uji 1.9%",
                "discount_amount": "0.00",
                "payment_method": "cash",
                "items": [
                    {
                        "source_mode": "direct",
                        "item_name": "Koi Uji 1.9%",
                        "qty": 1,
                        "unit_hpp": "100000.00",
                        "unit_price": "101900.00",
                    }
                ],
            },
        )
        assert code == 422, f"1.9% margin wajib ditolak 422, dapat {code}: {loss_low}"
        print("[PASS] 2. HPP 100.000 vs HET 101.900 (1,9%) ditolak HTTP 422")

        # 3. HPP 100.000 & HET 102.000 (pas 2%) -> 201
        code, ok_min = owner.request(
            "POST",
            "/api/v1/pos/sales",
            {
                "client_request_id": str(uuid.uuid4()),
                "customer_name": "Pembeli Uji Pas 2%",
                "discount_amount": "0.00",
                "payment_method": "cash",
                "items": [
                    {
                        "source_mode": "direct",
                        "item_name": "Koi Uji Pas 2%",
                        "qty": 1,
                        "unit_hpp": "100000.00",
                        "unit_price": "102000.00",
                    }
                ],
            },
        )
        assert code == 201, f"Margin pas 2% wajib lolos 201, dapat {code}: {ok_min}"
        assert Decimal(str(ok_min["grand_total"])) == Decimal("102000.00")
        print("[PASS] 3. HPP 100.000 vs HET 102.000 (pas 2%) diterima HTTP 201")

        # 4. HPP 100.000, HET 120.000, Diskon 19.000 (bersih 101.000 < 102.000) -> 422
        code, loss_disc = owner.request(
            "POST",
            "/api/v1/pos/sales",
            {
                "client_request_id": str(uuid.uuid4()),
                "customer_name": "Pembeli Diskon Berlebih",
                "discount_amount": "19000.00",
                "payment_method": "cash",
                "items": [
                    {
                        "source_mode": "direct",
                        "item_name": "Koi Diskon",
                        "qty": 1,
                        "unit_hpp": "100000.00",
                        "unit_price": "120000.00",
                    }
                ],
            },
        )
        assert code == 422, f"Diskon berlebih wajib ditolak 422, dapat {code}: {loss_disc}"
        assert "Diskon" in loss_disc["detail"] and "102.000" in loss_disc["detail"]
        print("[PASS] 4. Celah diskon berlebih (net 101.000 < 102.000) ditolak HTTP 422")

        # 5. Staf non-HPP (can_view_cost=False) menjual item katalog di bawah +2% -> 422 & zero HPP leak
        code, koi_res = owner.request(
            "POST",
            "/api/v1/koi",
            {
                "branch_id": branch_id,
                "sku": f"KOH-{tag}",
                "name": "Kohaku Katalog Guard",
                "variety": "Kohaku",
                "size_cm": "38.00",
                "cost_price": "150000.00",
                "sell_price": "200000.00",
                "stock_qty": 3,
                "status": "available",
            },
        )
        assert code in (200, 201), f"Create koi katalog gagal: {code} {koi_res}"
        koi_public_id = koi_res["public_id"]

        code, roles_res = owner.request("GET", "/api/v1/settings/rbac/roles")
        assert code == 200
        seller_role = next(r for r in roles_res["roles"] if r["slug"] == "seller")

        code, team_res = owner.request(
            "POST",
            "/api/v1/settings/team",
            {
                "full_name": "Staf Non HPP",
                "identifier": seller_identifier,
                "password": password,
                "role": "staff",
                "custom_role_id": seller_role["id"],
            },
        )
        assert code == 201, f"Create seller gagal: {code} {team_res}"

        seller = ApiClient(BASE_URL)
        code, _ = seller.request(
            "POST",
            "/api/auth/login",
            {"identifier": seller_identifier, "password": password},
            send_csrf=False,
        )
        assert code == 200

        # Seller kirim unit_hpp "0.00" dan unit_price "152000.00" (< 153.000 dari DB HPP 150.000)
        code, staff_loss = seller.request(
            "POST",
            "/api/v1/pos/sales",
            {
                "client_request_id": str(uuid.uuid4()),
                "customer_name": "Pembeli Katalog Rugi",
                "discount_amount": "0.00",
                "payment_method": "cash",
                "items": [
                    {
                        "source_mode": "catalog",
                        "koi_item_public_id": koi_public_id,
                        "qty": 1,
                        "unit_hpp": "0.00",
                        "unit_price": "152000.00",
                    }
                ],
            },
        )
        assert code == 422, f"Penjualan katalog staf < 2% wajib 422, dapat {code}: {staff_loss}"
        err_msg = str(staff_loss.get("detail", ""))
        assert "150" not in err_msg and "153" not in err_msg and "HPP" not in err_msg, (
            f"Pesan anti-rugi membocorkan HPP ke staf non-HPP: {err_msg}"
        )
        assert "minimal 2%" in err_msg

        # Seller kirim diskon besar sehingga net 152.000 < 153.000 -> 422 generik
        code, staff_disc_loss = seller.request(
            "POST",
            "/api/v1/pos/sales",
            {
                "client_request_id": str(uuid.uuid4()),
                "customer_name": "Pembeli Katalog Diskon",
                "discount_amount": "48000.00",
                "payment_method": "cash",
                "items": [
                    {
                        "source_mode": "catalog",
                        "koi_item_public_id": koi_public_id,
                        "qty": 1,
                        "unit_price": "200000.00",
                    }
                ],
            },
        )
        assert code == 422, f"Diskon staf < 2% wajib 422, dapat {code}: {staff_disc_loss}"
        assert "150" not in staff_disc_loss["detail"] and "153" not in staff_disc_loss["detail"]

        # Seller jual pas 153.000 (pas 2% dari 150.000) -> 201 & unit_hpp tetap None
        code, staff_ok = seller.request(
            "POST",
            "/api/v1/pos/sales",
            {
                "client_request_id": str(uuid.uuid4()),
                "customer_name": "Pembeli Katalog Pas 2%",
                "discount_amount": "0.00",
                "payment_method": "cash",
                "items": [
                    {
                        "source_mode": "catalog",
                        "koi_item_public_id": koi_public_id,
                        "qty": 1,
                        "unit_price": "153000.00",
                    }
                ],
            },
        )
        assert code == 201, f"Penjualan katalog pas 2% gagal: {code} {staff_ok}"
        assert staff_ok["items"][0]["unit_hpp"] is None
        print("[PASS] 5. Staf non-HPP ditolak 422 pada katalog < 2% tanpa kebocoran angka HPP")

        print("SEMUA VERIFIKASI TASK_09G LULUS 100%.")
    finally:
        if tenant_id:
            _cleanup_tenant(tenant_id)


if __name__ == "__main__":
    main()
