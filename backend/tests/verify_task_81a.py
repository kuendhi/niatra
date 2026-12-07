import sys
import uuid
from datetime import timedelta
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
from app.models.accounting import ChartOfAccount  # noqa: E402
from app.models.audit_log import AuditLog  # noqa: E402
from app.models.branch import Branch  # noqa: E402
from app.models.pond_warehouse import PondWarehouse  # noqa: E402
from app.models.refresh_token import RefreshToken  # noqa: E402
from app.models.tenant import Tenant  # noqa: E402
from app.models.tenant_entitlement import (  # noqa: E402
    AddonPurchaseOrder,
    TenantAddon,
    TenantRole,
    TenantRolePermission,
)
from app.models.tenant_setting import TenantSetting  # noqa: E402
from app.models.user import User  # noqa: E402
from app.services.accounting_service import ensure_tenant_coa  # noqa: E402
from app.services.addon_store_service import (  # noqa: E402
    evaluate_addon_countdown,
    purchase_outlet_addon,
)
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
    db.execute(delete(AddonPurchaseOrder).where(AddonPurchaseOrder.tenant_id == tid))
    db.execute(delete(ChartOfAccount).where(ChartOfAccount.tenant_id == tid))
    db.execute(delete(AuditLog).where(AuditLog.tenant_id == tid))
    uids = db.execute(select(User.id).where(User.tenant_id == tid)).scalars().all()
    if uids:
        db.execute(delete(RefreshToken).where(RefreshToken.user_id.in_(uids)))
    db.execute(delete(TenantSetting).where(TenantSetting.tenant_id == tid))
    db.execute(delete(TenantRolePermission).where(TenantRolePermission.tenant_id == tid))
    db.execute(delete(TenantRole).where(TenantRole.tenant_id == tid))
    db.execute(delete(TenantAddon).where(TenantAddon.tenant_id == tid))
    db.execute(text("DELETE FROM inventory_movements WHERE tenant_id = :tid"), {"tid": tid})
    db.execute(delete(PondWarehouse).where(PondWarehouse.tenant_id == tid))
    db.execute(delete(User).where(User.tenant_id == tid))
    db.execute(delete(Branch).where(Branch.tenant_id == tid))
    db.execute(delete(Tenant).where(Tenant.public_id == tid))


def main() -> int:
    init_db()
    tag = uuid.uuid4().hex[:8]
    owner_a_id = f"own81a-a-{tag}@test.local"
    owner_b_id = f"own81a-b-{tag}@test.local"
    t_a_pub = f"t81aa-{tag}"
    t_b_pub = f"t81ab-{tag}"
    pin_code = "818199"

    b_a1_pub = ""
    b_a2_pub = ""

    with SessionLocal() as db:
        now = utcnow()
        t_a = Tenant(
            public_id=t_a_pub,
            name=f"Farm 81A Koi {tag}",
            slug=f"farm-81a-a-{tag}",
            subscription_plan="BASIC",
            subscription_status="AKTIF",
            subscription_start_at=now,
            subscription_expires_at=now + timedelta(days=30),
            grace_period_days=3,
            billing_amount=Decimal("99000.00"),
            max_branches=1,
            business_mode="koi_farm",
            is_active=True,
        )
        t_b = Tenant(
            public_id=t_b_pub,
            name=f"Toko 81A Retail {tag}",
            slug=f"toko-81a-b-{tag}",
            subscription_plan="BASIC",
            subscription_status="AKTIF",
            subscription_start_at=now,
            subscription_expires_at=now + timedelta(days=30),
            grace_period_days=3,
            billing_amount=Decimal("99000.00"),
            max_branches=1,
            business_mode="grocery_store",
            is_active=True,
        )
        db.add_all([t_a, t_b])
        db.flush()

        b_a1 = Branch(
            tenant_id=t_a_pub,
            name="Outlet Kolam Pusat",
            is_main=True,
            is_active=True,
        )
        b_a2 = Branch(
            tenant_id=t_a_pub,
            name="Outlet Ritel Kering",
            business_mode="grocery_store",
            is_main=False,
            is_active=True,
        )
        b_b1 = Branch(
            tenant_id=t_b_pub,
            name="Outlet Toko B",
            is_main=True,
            is_active=True,
        )
        db.add_all([b_a1, b_a2, b_b1])
        db.flush()
        b_a1_pub = b_a1.public_id
        b_a2_pub = b_a2.public_id

        pin_hash = hash_password(pin_code)
        db.add_all(
            [
                User(
                    tenant_id=t_a_pub,
                    branch_id=b_a1.public_id,
                    full_name="Owner A",
                    identifier=owner_a_id,
                    password_hash=pin_hash,
                    pin_hash=pin_hash,
                    role="owner",
                    is_active=True,
                ),
                User(
                    tenant_id=t_b_pub,
                    branch_id=b_b1.public_id,
                    full_name="Owner B",
                    identifier=owner_b_id,
                    password_hash=pin_hash,
                    pin_hash=pin_hash,
                    role="owner",
                    is_active=True,
                ),
            ]
        )
        for t_obj, b_obj in [(t_a, b_a1), (t_b, b_b1)]:
            ensure_tenant_addons(db, t_obj)
            ensure_default_roles(db, t_obj.public_id)
            ensure_tenant_coa(db, t_obj.public_id)
            get_or_create_default_warehouse(db, t_obj.public_id, b_obj.public_id)
        db.commit()

    try:
        print("== Verify TASK_81A: Add-On Store, Pricing Decimal(18,2), & Countdown Mulai Hari Bayar ==")
        client_a = TestClient(app)
        hdr_a = _login_and_csrf(client_a, owner_a_id, pin_code)

        # 1. Katalog outlet Koi Farm (termasuk filter tersedia vs rencana_addon & variasi durasi)
        store_koi = client_a.get(
            f"/api/v1/settings/addons/store?branch_public_id={b_a1_pub}",
            headers=hdr_a,
        )
        assert store_koi.status_code == 200, store_koi.text
        sk_data = store_koi.json()
        assert sk_data["business_mode"] == "koi_farm"
        assert sk_data["branch_public_id"] == b_a1_pub
        items_by_code = {it["addon_code"]: it for it in sk_data["items"]}
        assert "pond_management" in items_by_code
        assert "multi_branch" in items_by_code
        assert "employee_payroll" in items_by_code
        assert items_by_code["employee_payroll"]["availability_status"] == "rencana_addon"
        assert items_by_code["employee_payroll"]["purchasable"] is False
        assert "palawija_cultivation" not in items_by_code

        mb_opts = {o["duration_code"]: o for o in items_by_code["multi_branch"]["duration_options"]}
        assert Decimal(str(mb_opts["1_month"]["final_price"])) == Decimal("75000.00")
        assert Decimal(str(mb_opts["3_months"]["list_price"])) == Decimal("225000.00")
        assert Decimal(str(mb_opts["3_months"]["final_price"])) == Decimal("200000.00")
        assert Decimal(str(mb_opts["3_months"]["discount_amount"])) == Decimal("25000.00")
        assert mb_opts["3_months"]["product_ref"] == "niatra.addon.multi_branch.3_months"

        # 2. Katalog outlet override grocery_store tidak menampilkan add-on kolam/budidaya ikan
        store_retail = client_a.get(
            f"/api/v1/settings/addons/store?branch_public_id={b_a2_pub}",
            headers=hdr_a,
        )
        assert store_retail.status_code == 200, store_retail.text
        sr_codes = {it["addon_code"] for it in store_retail.json()["items"]}
        assert "pond_management" not in sr_codes
        assert "fish_keeping" not in sr_codes
        assert "multi_branch" in sr_codes
        print("[PASS] Katalog add-on & variasi durasi Decimal(18,2) selaras business_mode outlet")

        # 3. Validasi keamanan: tolak float paid_amount, rencana_addon, core_erp, dan mode tak cocok
        bad_float = client_a.post(
            "/api/v1/settings/addons/purchase",
            headers=hdr_a,
            json={
                "addon_code": "public_marketplace",
                "duration_code": "1_month",
                "payment_status": "paid",
                "paid_amount": 50000.5,
            },
        )
        assert bad_float.status_code == 422, bad_float.text

        bad_plan_only = client_a.post(
            "/api/v1/settings/addons/purchase",
            headers=hdr_a,
            json={"addon_code": "employee_payroll", "duration_code": "1_month", "payment_status": "paid"},
        )
        assert bad_plan_only.status_code == 400, bad_plan_only.text

        bad_mode_mismatch = client_a.post(
            "/api/v1/settings/addons/purchase",
            headers=hdr_a,
            json={
                "addon_code": "pond_management",
                "branch_public_id": b_a2_pub,
                "duration_code": "1_month",
                "payment_status": "paid",
            },
        )
        assert bad_mode_mismatch.status_code == 400, bad_mode_mismatch.text

        bad_underpay = client_a.post(
            "/api/v1/settings/addons/purchase",
            headers=hdr_a,
            json={
                "addon_code": "public_marketplace",
                "duration_code": "1_month",
                "payment_status": "paid",
                "paid_amount": "10000.00",
            },
        )
        assert bad_underpay.status_code == 400, bad_underpay.text
        print("[PASS] Tolak float (422), rencana_addon, mode tidak sesuai, & pembayaran kurang (400)")

        # 4. Alur 2 langkah: pending -> belum aktif -> konfirmasi paid -> aktif + hitung mundur 30 hari mulai hari bayar
        req_id_1 = f"order81a-mkt-{tag}"
        pend_res = client_a.post(
            "/api/v1/settings/addons/purchase",
            headers=hdr_a,
            json={
                "addon_code": "public_marketplace",
                "duration_code": "1_month",
                "branch_public_id": b_a1_pub,
                "payment_status": "pending",
                "payment_method": "qris",
                "billing_channel": "qris_outlet",
                "client_request_id": req_id_1,
            },
        )
        assert pend_res.status_code == 201, pend_res.text
        pend_json = pend_res.json()
        order_pub = pend_json["order"]["public_id"]
        assert pend_json["order"]["payment_status"] == "pending"
        assert pend_json["countdown_status"] == "inactive"
        assert pend_json["days_remaining"] == 0
        assert Decimal(str(pend_json["order"]["total_price"])) == Decimal("50000.00")

        conf_res = client_a.post(
            f"/api/v1/settings/addons/orders/{order_pub}/confirm",
            headers=hdr_a,
            json={
                "payment_status": "paid",
                "external_tx_ref": f"QRIS-{tag}",
                "payment_notes": "Lunas via QRIS",
            },
        )
        assert conf_res.status_code == 200, conf_res.text
        conf_json = conf_res.json()
        assert conf_json["order"]["payment_status"] == "paid"
        assert conf_json["order"]["activated_at"] is not None
        assert conf_json["started_at"] is not None
        assert conf_json["expires_at"] is not None
        assert conf_json["days_remaining"] == 30
        assert conf_json["countdown_status"] == "active"

        # Pastikan summary /addons ikut sinkron
        addons_after = client_a.get("/api/v1/settings/addons", headers=hdr_a)
        assert addons_after.status_code == 200
        mkt_item = next(x for x in addons_after.json()["addons"] if x["addon_code"] == "public_marketplace")
        assert mkt_item["is_effectively_active"] is True
        assert mkt_item["days_remaining"] == 30
        assert mkt_item["countdown_status"] == "active"
        print("[PASS] Pending order nonaktif, setelah paid aktif + hitung mundur 30 hari dari hari bayar")

        # 5. Pembelian langsung status 'active' (multi_branch 3_months) + idempotensi client_request_id
        mb_req = f"order81a-mb-{tag}"
        mb_res = client_a.post(
            "/api/v1/settings/addons/purchase",
            headers=hdr_a,
            json={
                "addon_code": "multi_branch",
                "duration_code": "3_months",
                "branch_public_id": b_a1_pub,
                "payment_status": "active",
                "billing_channel": "google_play_ready",
                "product_ref": "niatra.addon.multi_branch.3_months",
                "client_request_id": mb_req,
            },
        )
        assert mb_res.status_code == 201, mb_res.text
        mb_json = mb_res.json()
        assert mb_json["days_remaining"] == 90
        assert Decimal(str(mb_json["order"]["total_price"])) == Decimal("200000.00")

        mb_dup = client_a.post(
            "/api/v1/settings/addons/purchase",
            headers=hdr_a,
            json={
                "addon_code": "multi_branch",
                "duration_code": "3_months",
                "branch_public_id": b_a1_pub,
                "payment_status": "active",
                "client_request_id": mb_req,
            },
        )
        assert mb_dup.status_code == 201, mb_dup.text
        assert mb_dup.json()["idempotent_reused"] is True
        assert mb_dup.json()["days_remaining"] == 90

        store_after = client_a.get(
            f"/api/v1/settings/addons/store?branch_public_id={b_a1_pub}",
            headers=hdr_a,
        )
        assert store_after.status_code == 200
        assert store_after.json()["effective_max_branches"] >= 3
        print("[PASS] Aktivasi multi_branch 3 bulan (idempoten, kuota cabang terbuka)")

        # 6. Simulasi hari ke-10 perpanjangan pond_management: tidak menghilangkan sisa 20 hari
        with SessionLocal() as db:
            tenant_a = db.execute(select(Tenant).where(Tenant.public_id == t_a_pub)).scalar_one()
            owner_a_row = db.execute(select(User).where(User.identifier == owner_a_id)).scalar_one()
            day0 = utcnow()
            act1 = purchase_outlet_addon(
                db,
                tenant=tenant_a,
                actor_user_id=owner_a_row.id,
                addon_code="pond_management",
                duration_code="1_month",
                branch_public_id=b_a1_pub,
                payment_status="paid",
                paid_at=day0,
            )
            assert act1["countdown"]["days_remaining"] == 30

            day10 = day0 + timedelta(days=10)
            mid_cd = evaluate_addon_countdown(act1["addon_row"], now=day10)
            assert mid_cd["days_remaining"] == 20

            act2 = purchase_outlet_addon(
                db,
                tenant=tenant_a,
                actor_user_id=owner_a_row.id,
                addon_code="pond_management",
                duration_code="1_month",
                branch_public_id=b_a1_pub,
                payment_status="paid",
                paid_at=day10,
            )
            assert act2["countdown"]["days_remaining"] == 50, act2["countdown"]

            day55 = day10 + timedelta(days=45)
            soon_cd = evaluate_addon_countdown(act2["addon_row"], now=day55)
            assert soon_cd["days_remaining"] == 5
            assert soon_cd["countdown_status"] == "expiring_soon"

            day61 = day10 + timedelta(days=51)
            exp_cd = evaluate_addon_countdown(act2["addon_row"], now=day61)
            assert exp_cd["days_remaining"] == 0
            assert exp_cd["countdown_status"] == "expired"
            assert exp_cd["is_expired"] is True
            db.commit()
        print("[PASS] Perpanjangan saat aktif (20 + 30 = 50 hari), soon warning (5 hari), & expired (0)")

        # 7. Isolasi tenant_id mutlak (Owner B tidak bisa intip/konfirmasi tenant A)
        client_b = TestClient(app)
        hdr_b = _login_and_csrf(client_b, owner_b_id, pin_code)

        idor_store = client_b.get(
            f"/api/v1/settings/addons/store?branch_public_id={b_a1_pub}&tenant_id={t_a_pub}",
            headers=hdr_b,
        )
        assert idor_store.status_code == 404, idor_store.text

        idor_confirm = client_b.post(
            f"/api/v1/settings/addons/orders/{order_pub}/confirm?tenant_id={t_a_pub}",
            headers=hdr_b,
            json={"payment_status": "paid"},
        )
        assert idor_confirm.status_code == 404, idor_confirm.text

        orders_b = client_b.get("/api/v1/settings/addons/orders", headers=hdr_b)
        assert orders_b.status_code == 200
        assert len(orders_b.json()) == 0
        print("[PASS] Isolasi tenant_id mutlak & anti-IDOR outlet/order terjaga")

        # 8. AuditLog tercatat
        with SessionLocal() as db:
            audits = (
                db.execute(
                    select(AuditLog.action).where(AuditLog.tenant_id == t_a_pub)
                )
                .scalars()
                .all()
            )
            assert "ADDON_PURCHASE_CREATE" in audits
            assert "ADDON_PURCHASE_CONFIRM" in audits

        print("VERIFY_TASK_81A_OK")
        return 0
    finally:
        with SessionLocal() as db:
            _cleanup_tenant(db, t_a_pub)
            _cleanup_tenant(db, t_b_pub)
            db.commit()


if __name__ == "__main__":
    raise SystemExit(main())
