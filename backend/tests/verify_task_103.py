import sys
import uuid
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path
from typing import Dict, List

from dotenv import load_dotenv
from fastapi.testclient import TestClient
from sqlalchemy import delete, select

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))
load_dotenv(BACKEND_DIR / ".env")

from app.core.database import SessionLocal  # noqa: E402
from app.core.init_db import init_db  # noqa: E402
from app.main import app  # noqa: E402
from app.models.accounting import ChartOfAccount  # noqa: E402
from app.models.audit_log import AuditLog  # noqa: E402
from app.models.branch import Branch  # noqa: E402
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
from app.services.entitlement_service import ensure_default_roles, ensure_tenant_addons  # noqa: E402
from app.services.security_utils import hash_password, utcnow  # noqa: E402


def _login_and_csrf(client: TestClient, identifier: str, pin: str) -> Dict[str, str]:
    res = client.post("/api/v1/auth/login", json={"identifier": identifier, "pin": pin})
    assert res.status_code == 200, f"Login gagal ({identifier}): {res.status_code} {res.text}"
    csrf = client.cookies.get("XSRF-TOKEN") or ""
    assert csrf, "Cookie XSRF-TOKEN tidak ditemukan."
    return {"X-CSRF-Token": csrf}


def _create_test_tenant(tag: str, suffix: str) -> Dict[str, str]:
    t_pub = str(uuid.uuid4())
    pin = "357911"
    email = f"owner-103-{suffix}-{tag}@niatra.local"
    with SessionLocal() as db:
        now = utcnow()
        tenant = Tenant(
            public_id=t_pub,
            name=f"Farm Uji {suffix} {tag}",
            slug=f"farm-103-{suffix}-{tag}",
            subscription_plan="BASIC",
            subscription_status="AKTIF",
            subscription_start_at=now,
            subscription_expires_at=now.replace(year=2030),
            max_branches=2,
            ai_api_enabled=False,
        )
        db.add(tenant)
        db.flush()
        branch = Branch(
            tenant_id=t_pub,
            name="Outlet Utama",
            is_main=True,
            is_active=True,
        )
        db.add(branch)
        db.flush()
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
    db.execute(delete(User).where(User.tenant_id == tid))
    db.execute(delete(Branch).where(Branch.tenant_id == tid))
    db.execute(delete(Tenant).where(Tenant.public_id == tid))
    db.commit()


def main() -> int:
    init_db()
    tag = uuid.uuid4().hex[:8]
    t1 = _create_test_tenant(tag, "t1")
    t2 = _create_test_tenant(tag, "t2")
    today_wib = (datetime.now(timezone.utc) + timedelta(hours=7)).date()
    today_str = today_wib.isoformat()
    future_start_str = (today_wib + timedelta(days=3)).isoformat()

    try:
        sa_client = TestClient(app)
        sa_csrf = _login_and_csrf(sa_client, "superadmin@nuha.go.id", "191333")

        t1_client = TestClient(app)
        t1_csrf = _login_and_csrf(t1_client, t1["email"], t1["pin"])

        t2_client = TestClient(app)
        t2_csrf = _login_and_csrf(t2_client, t2["email"], t2["pin"])

        # 1. Pastikan proposal awalnya nonaktif di tenant T1
        store_0 = t1_client.get(f"/api/v1/settings/addons/store?branch_public_id={t1['branch_id']}")
        assert store_0.status_code == 200, store_0.text
        prop_0 = [it for it in store_0.json()["items"] if it["addon_code"] == "proposal"][0]
        assert prop_0["is_effectively_active"] is False

        # 2. Owner checkout metode TRANSFER -> walaupun mencoba kirim payment_status="paid",
        #    backend wajib memaksa status "waiting_verification" & fitur add-on BELUM aktif!
        pur_1 = t1_client.post(
            "/api/v1/settings/addons/purchase",
            headers=t1_csrf,
            json={
                "addon_code": "proposal",
                "duration_code": "1_month",
                "duration_days": 30,
                "branch_public_id": t1["branch_id"],
                "requested_start_date": today_str,
                "payment_status": "paid",
                "payment_method": "transfer",
                "paid_amount": "15000.00",
                "billing_channel": "manual_transfer",
                "external_tx_ref": f"TRF-{tag}-01",
                "payment_notes": "Transfer BCA a.n. Juragan Koi",
                "client_request_id": f"req-103-a-{tag}",
            },
        )
        assert pur_1.status_code in (200, 201), pur_1.text
        ord1 = pur_1.json()["order"]
        ord1_id = ord1["public_id"]
        assert ord1["payment_status"] == "waiting_verification", ord1
        assert ord1["requested_start_date"] == today_str
        assert Decimal(str(ord1["total_price"])) == Decimal("15000.00")

        store_after_transfer = t1_client.get(
            f"/api/v1/settings/addons/store?branch_public_id={t1['branch_id']}"
        )
        prop_after_transfer = [
            it for it in store_after_transfer.json()["items"] if it["addon_code"] == "proposal"
        ][0]
        assert prop_after_transfer["is_effectively_active"] is False, (
            "Add-on tidak boleh aktif sebelum Super Admin verifikasi & ACC."
        )

        # 3. Owner TIDAK boleh memanggil confirm untuk bypass verifikasi transfer,
        #    dan Owner TIDAK boleh akses endpoint Super Admin (`403`)
        confirm_bypass = t1_client.post(
            f"/api/v1/settings/addons/orders/{ord1_id}/confirm",
            headers=t1_csrf,
            json={
                "payment_status": "paid",
                "paid_amount": "15000.00",
                "billing_channel": "manual_transfer",
            },
        )
        assert confirm_bypass.status_code == 200, confirm_bypass.text
        assert confirm_bypass.json()["order"]["payment_status"] == "waiting_verification"

        assert t1_client.get("/api/superadmin/addon-orders").status_code == 403
        assert (
            t1_client.post(
                f"/api/superadmin/addon-orders/{ord1_id}/approve",
                headers=t1_csrf,
                json={"verification_notes": "Coba ACC sendiri"},
            ).status_code
            == 403
        )

        # 4. Super Admin melihat daftar pesanan waiting_verification
        sa_list = sa_client.get(
            f"/api/superadmin/addon-orders?status_filter=waiting_verification&tenant_id={t1['tenant_id']}"
        )
        assert sa_list.status_code == 200, sa_list.text
        sa_data = sa_list.json()
        assert sa_data["waiting_verification_count"] >= 1
        found_orders = [o for o in sa_data["items"] if o["public_id"] == ord1_id]
        assert len(found_orders) == 1
        assert found_orders[0]["tenant_name"] == f"Farm Uji t1 {tag}"
        assert found_orders[0]["branch_name"] == "Outlet Utama"

        # Validasi ketat: float JSON ditolak di skema Super Admin
        float_reject = sa_client.post(
            f"/api/superadmin/addon-orders/{ord1_id}/verify",
            headers=sa_csrf,
            json={"verified_amount": 15000.5},
        )
        assert float_reject.status_code == 422, float_reject.text

        # 5. Super Admin Langkah 1: Verifikasi Pembayaran (belum ACC -> add-on masih off)
        ver_res = sa_client.post(
            f"/api/superadmin/addon-orders/{ord1_id}/verify",
            headers=sa_csrf,
            json={
                "verified_amount": "15000.00",
                "external_tx_ref": f"MUTASI-BCA-{tag}",
                "verification_notes": "Mutasi masuk sesuai Rp 15.000",
                "activate_now": False,
            },
        )
        assert ver_res.status_code == 200, ver_res.text
        assert ver_res.json()["order"]["payment_status"] == "verified"

        store_mid = t1_client.get(f"/api/v1/settings/addons/store?branch_public_id={t1['branch_id']}")
        prop_mid = [it for it in store_mid.json()["items"] if it["addon_code"] == "proposal"][0]
        assert prop_mid["is_effectively_active"] is False

        # 6. Super Admin Langkah 2: ACC & Aktifkan Add-On -> Add-on AKTIF & countdown 30 hari!
        acc_res = sa_client.post(
            f"/api/superadmin/addon-orders/{ord1_id}/approve",
            headers=sa_csrf,
            json={
                "paid_amount": "15000.00",
                "external_tx_ref": f"MUTASI-BCA-{tag}",
                "verification_notes": "ACC resmi dari Super Admin",
                "start_date": today_str,
            },
        )
        assert acc_res.status_code == 200, acc_res.text
        acc_json = acc_res.json()
        assert acc_json["order"]["payment_status"] == "paid"
        assert acc_json["days_remaining"] == 30, acc_json

        store_active = t1_client.get(
            f"/api/v1/settings/addons/store?branch_public_id={t1['branch_id']}"
        )
        prop_active = [it for it in store_active.json()["items"] if it["addon_code"] == "proposal"][0]
        assert prop_active["is_effectively_active"] is True
        assert prop_active["days_remaining"] == 30

        # 7. Perpanjang (saat add-on aktif): Order kedua via Transfer -> ACC -> masa sewa tersambung (60 hari)
        pur_renew = t1_client.post(
            "/api/v1/settings/addons/purchase",
            headers=t1_csrf,
            json={
                "addon_code": "proposal",
                "duration_code": "1_month",
                "duration_days": 30,
                "branch_public_id": t1["branch_id"],
                "requested_start_date": today_str,
                "payment_status": "waiting_verification",
                "payment_method": "transfer",
                "paid_amount": "15000.00",
                "billing_channel": "manual_transfer",
                "client_request_id": f"req-103-b-{tag}",
            },
        )
        assert pur_renew.status_code in (200, 201), pur_renew.text
        ord2_id = pur_renew.json()["order"]["public_id"]

        acc_renew = sa_client.post(
            f"/api/superadmin/addon-orders/{ord2_id}/approve",
            headers=sa_csrf,
            json={"verification_notes": "ACC perpanjangan +30 hari"},
        )
        assert acc_renew.status_code == 200, acc_renew.text
        assert acc_renew.json()["days_remaining"] == 60, acc_renew.json()

        # 8. Isolasi tenant_id & Alur Tolak Pesanan (pond_management dengan requested_start_date masa depan)
        pur_3 = t1_client.post(
            "/api/v1/settings/addons/purchase",
            headers=t1_csrf,
            json={
                "addon_code": "pond_management",
                "duration_code": "1_month",
                "duration_days": 30,
                "branch_public_id": t1["branch_id"],
                "requested_start_date": future_start_str,
                "payment_status": "waiting_verification",
                "payment_method": "transfer",
                "paid_amount": "50000.00",
                "billing_channel": "manual_transfer",
                "client_request_id": f"req-103-c-{tag}",
            },
        )
        assert pur_3.status_code in (200, 201), pur_3.text
        ord3_id = pur_3.json()["order"]["public_id"]

        # Tenant T2 tidak boleh menyentuh order milik Tenant T1!
        cross_confirm = t2_client.post(
            f"/api/v1/settings/addons/orders/{ord3_id}/confirm",
            headers=t2_csrf,
            json={"payment_status": "paid", "paid_amount": "50000.00"},
        )
        assert cross_confirm.status_code in (403, 404), cross_confirm.text

        # Super Admin menolak ord3
        rej_res = sa_client.post(
            f"/api/superadmin/addon-orders/{ord3_id}/reject",
            headers=sa_csrf,
            json={"verification_notes": "Dana transfer belum masuk rekening"},
        )
        assert rej_res.status_code == 200, rej_res.text
        assert rej_res.json()["payment_status"] == "rejected"

        store_final = t1_client.get(
            f"/api/v1/settings/addons/store?branch_public_id={t1['branch_id']}"
        )
        pond_final = [
            it for it in store_final.json()["items"] if it["addon_code"] == "pond_management"
        ][0]
        assert pond_final["is_effectively_active"] is False

        # 9. Audit Log tercatat untuk verify, approve, dan reject
        with SessionLocal() as db:
            audits: List[AuditLog] = (
                db.execute(
                    select(AuditLog).where(
                        AuditLog.tenant_id == t1["tenant_id"],
                        AuditLog.action.in_(
                            [
                                "SUPERADMIN_VERIFY_ADDON_PAYMENT",
                                "SUPERADMIN_APPROVE_ADDON_ORDER",
                                "SUPERADMIN_REJECT_ADDON_ORDER",
                            ]
                        ),
                    )
                )
                .scalars()
                .all()
            )
            recorded_actions = {a.action for a in audits}
            assert {
                "SUPERADMIN_VERIFY_ADDON_PAYMENT",
                "SUPERADMIN_APPROVE_ADDON_ORDER",
                "SUPERADMIN_REJECT_ADDON_ORDER",
            }.issubset(recorded_actions), f"Audit log kurang: {recorded_actions}"

        print("VERIFY_TASK_103=ALL_PASS")
        return 0
    finally:
        with SessionLocal() as db:
            _cleanup_tenant(db, t1["tenant_id"])
            _cleanup_tenant(db, t2["tenant_id"])


if __name__ == "__main__":
    raise SystemExit(main())
