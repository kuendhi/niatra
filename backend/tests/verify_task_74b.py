import sys
import uuid
from datetime import timedelta
from decimal import Decimal
from pathlib import Path
from typing import Dict, List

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
    RentalPricingRule,
    TenantAddon,
    TenantRole,
    TenantRolePermission,
    VendorRentalContract,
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
    db.execute(delete(VendorRentalContract).where(VendorRentalContract.tenant_id == tid))
    db.execute(delete(RentalPricingRule).where(RentalPricingRule.tenant_id == tid))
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
    sa_id = f"sa74b-{tag}@test.local"
    owner_a_id = f"own74b-a-{tag}@test.local"
    owner_b_id = f"own74b-b-{tag}@test.local"
    t_a_pub = f"t74ba-{tag}"
    t_b_pub = f"t74bb-{tag}"
    pin_code = "747499"
    created_rule_pubs: List[str] = []

    with SessionLocal() as db:
        now = utcnow()
        t_a = Tenant(
            public_id=t_a_pub,
            name=f"Vendor 74B A {tag}",
            slug=f"vendor-74b-a-{tag}",
            subscription_plan="BASIC",
            subscription_status="AKTIF",
            subscription_start_at=now - timedelta(days=1),
            subscription_expires_at=now + timedelta(days=5),
            max_branches=2,
            business_mode="koi_farm",
        )
        t_b = Tenant(
            public_id=t_b_pub,
            name=f"Vendor 74B B {tag}",
            slug=f"vendor-74b-b-{tag}",
            subscription_plan="BASIC",
            subscription_status="AKTIF",
            subscription_start_at=now - timedelta(days=1),
            subscription_expires_at=now + timedelta(days=5),
            max_branches=1,
            business_mode="grocery_store",
        )
        db.add_all([t_a, t_b])
        db.flush()

        for t_obj in (t_a, t_b):
            ensure_tenant_addons(db, t_obj)
            ensure_default_roles(db, t_obj.public_id)
            ensure_tenant_coa(db, t_obj.public_id)

        br_a1 = Branch(tenant_id=t_a_pub, name="Pusat A", is_main=True, is_active=True)
        br_a2 = Branch(tenant_id=t_a_pub, name="Cabang A2", is_main=False, is_active=True)
        br_b1 = Branch(tenant_id=t_b_pub, name="Pusat B", is_main=True, is_active=True)
        db.add_all([br_a1, br_a2, br_b1])
        db.flush()
        get_or_create_default_warehouse(db, t_a_pub, br_a1.public_id)
        get_or_create_default_warehouse(db, t_b_pub, br_b1.public_id)
        br_a2_pub = br_a2.public_id
        br_b1_pub = br_b1.public_id

        u_sa = User(
            tenant_id=None,
            branch_id=None,
            full_name=f"SuperAdmin 74B {tag}",
            identifier=sa_id,
            email=sa_id,
            password_hash=hash_password(pin_code),
            pin_hash=hash_password(pin_code),
            role="superadmin",
            is_active=True,
        )
        u_own_a = User(
            tenant_id=t_a_pub,
            branch_id=br_a1.public_id,
            full_name=f"Owner A {tag}",
            identifier=owner_a_id,
            email=owner_a_id,
            password_hash=hash_password(pin_code),
            pin_hash=hash_password(pin_code),
            role="owner",
            is_active=True,
        )
        u_own_b = User(
            tenant_id=t_b_pub,
            branch_id=br_b1_pub,
            full_name=f"Owner B {tag}",
            identifier=owner_b_id,
            email=owner_b_id,
            password_hash=hash_password(pin_code),
            pin_hash=hash_password(pin_code),
            role="owner",
            is_active=True,
        )
        db.add_all([u_sa, u_own_a, u_own_b])
        db.commit()

    try:
        with TestClient(app) as client_sa, TestClient(app) as client_own_a:
            hdr_sa = _login_and_csrf(client_sa, sa_id, pin_code)
            hdr_own_a = _login_and_csrf(client_own_a, owner_a_id, pin_code)

            # 1. Cek RBAC non-superadmin ditolak 403 & float ditolak 422
            assert client_own_a.get("/api/superadmin/rental-pricing").status_code == 403
            assert (
                client_own_a.post(
                    f"/api/superadmin/tenants/{t_a_pub}/rental-contracts",
                    json={"plan_code": "BASIC", "duration_code": "1_month"},
                    headers=hdr_own_a,
                ).status_code
                == 403
            )

            bad_float = client_sa.post(
                "/api/superadmin/rental-pricing",
                json={
                    "scope_type": "vendor",
                    "scope_target": t_a_pub,
                    "tenant_id": t_a_pub,
                    "rule_name": "Tes Float",
                    "duration_code": "1_month",
                    "price_amount": 50000.25,
                },
                headers=hdr_sa,
            )
            assert bad_float.status_code == 422, "Float wajib ditolak!"

            # 2. Buat aturan harga bervariasi per Outlet (br_a2) dan per Vendor (t_a_pub) dengan Decimal(18,2)
            r_outlet = client_sa.post(
                "/api/superadmin/rental-pricing",
                json={
                    "scope_type": "outlet",
                    "scope_target": br_a2_pub,
                    "tenant_id": t_a_pub,
                    "rule_name": f"Promo Cabang 2 {tag}",
                    "duration_code": "3_months",
                    "price_amount": "-25000.00",
                    "terms_note": "Diskon khusus pembukaan cabang ke-2",
                },
                headers=hdr_sa,
            )
            assert r_outlet.status_code == 201, r_outlet.text
            created_rule_pubs.append(r_outlet.json()["public_id"])

            r_vendor = client_sa.post(
                "/api/superadmin/rental-pricing",
                json={
                    "scope_type": "vendor",
                    "scope_target": t_a_pub,
                    "tenant_id": t_a_pub,
                    "rule_name": f"Harga Mitra VIP {tag}",
                    "duration_code": "3_months",
                    "price_amount": "-50000.00",
                    "terms_note": "Ketentuan mitra setia 3 bulan",
                },
                headers=hdr_sa,
            )
            assert r_vendor.status_code == 201, r_vendor.text
            created_rule_pubs.append(r_vendor.json()["public_id"])

            # Cross-tenant guard: outlet milik B tidak boleh dipasang di tenant A
            cross_rule = client_sa.post(
                "/api/superadmin/rental-pricing",
                json={
                    "scope_type": "outlet",
                    "scope_target": br_b1_pub,
                    "tenant_id": t_a_pub,
                    "rule_name": "Lintas Tenant",
                    "duration_code": "1_month",
                    "price_amount": "-10000.00",
                },
                headers=hdr_sa,
            )
            assert cross_rule.status_code == 404

            # 3. Preview Quote 3_months untuk Tenant A + Outlet br_a2 + add-on multi_branch & pond_management
            quote_res = client_sa.post(
                f"/api/superadmin/tenants/{t_a_pub}/rental-quote",
                json={
                    "plan_code": "BASIC",
                    "duration_code": "3_months",
                    "branch_public_id": br_a2_pub,
                    "addon_codes": ["multi_branch", "pond_management"],
                    "custom_terms_notes": "Pembayaran transfer lunas di awal",
                },
                headers=hdr_sa,
            )
            assert quote_res.status_code == 200, quote_res.text
            q = quote_res.json()
            assert q["duration_days"] == 90
            assert Decimal(str(q["outlet_adjustment_price"])) == Decimal("-25000.00")
            assert Decimal(str(q["vendor_adjustment_price"])) == Decimal("-50000.00")
            expected_total = (
                Decimal(str(q["base_plan_price"]))
                + Decimal(str(q["mode_adjustment_price"]))
                + Decimal(str(q["addons_total_price"]))
                + Decimal(str(q["outlet_adjustment_price"]))
                + Decimal(str(q["vendor_adjustment_price"]))
            )
            assert Decimal(str(q["final_total_price"])) == expected_total
            assert "Diskon khusus pembukaan cabang ke-2" in q["terms_notes"]
            assert "Ketentuan mitra setia 3 bulan" in q["terms_notes"]
            assert "Pembayaran transfer lunas di awal" in q["terms_notes"]

            # Pastikan Tenant B tidak mewarisi aturan vendor/outlet milik Tenant A
            quote_b = client_sa.post(
                f"/api/superadmin/tenants/{t_b_pub}/rental-quote",
                json={
                    "plan_code": "BASIC",
                    "duration_code": "3_months",
                    "branch_public_id": br_b1_pub,
                },
                headers=hdr_sa,
            )
            assert quote_b.status_code == 200
            qb = quote_b.json()
            assert Decimal(str(qb["outlet_adjustment_price"])) == Decimal("0.00")
            assert Decimal(str(qb["vendor_adjustment_price"])) == Decimal("0.00")

            # Cross-tenant branch saat assign/quote ditolak 404
            cross_quote = client_sa.post(
                f"/api/superadmin/tenants/{t_a_pub}/rental-quote",
                json={
                    "plan_code": "BASIC",
                    "duration_code": "1_month",
                    "branch_public_id": br_b1_pub,
                },
                headers=hdr_sa,
            )
            assert cross_quote.status_code == 404

            # 4. Tetapkan kontrak sewa 1 Tahun & durasi kustom 45 hari secara resmi
            assign_3m = client_sa.post(
                f"/api/superadmin/tenants/{t_a_pub}/rental-contracts",
                json={
                    "plan_code": "BISNIS",
                    "duration_code": "3_months",
                    "branch_public_id": br_a2_pub,
                    "addon_codes": ["multi_branch", "pond_management"],
                    "override_max_branches": 4,
                    "custom_terms_notes": "Kontrak resmi 3 bulan cabang A2",
                },
                headers=hdr_sa,
            )
            assert assign_3m.status_code == 201, assign_3m.text
            c_3m = assign_3m.json()
            assert c_3m["duration_days"] == 90
            assert c_3m["plan_code"] == "BISNIS"
            assert "pond_management" in c_3m["addon_codes"]

            assign_1y = client_sa.post(
                f"/api/superadmin/tenants/{t_b_pub}/rental-contracts",
                json={
                    "plan_code": "BASIC",
                    "duration_code": "1_year",
                    "custom_override_total": "950000.00",
                    "custom_terms_notes": "Harga khusus 1 tahun Toko B",
                },
                headers=hdr_sa,
            )
            assert assign_1y.status_code == 201, assign_1y.text
            c_1y = assign_1y.json()
            assert c_1y["duration_days"] == 365
            assert Decimal(str(c_1y["final_total_price"])) == Decimal("950000.00")

            assign_custom = client_sa.post(
                f"/api/superadmin/tenants/{t_b_pub}/rental-contracts",
                json={
                    "plan_code": "BASIC",
                    "duration_code": "custom",
                    "duration_days": 45,
                },
                headers=hdr_sa,
            )
            assert assign_custom.status_code == 201
            assert assign_custom.json()["duration_days"] == 45

            # Riwayat kontrak terisolasi per tenant_id
            hist_a = client_sa.get(f"/api/superadmin/tenants/{t_a_pub}/rental-contracts").json()
            hist_b = client_sa.get(f"/api/superadmin/tenants/{t_b_pub}/rental-contracts").json()
            assert all(x["tenant_id"] == t_a_pub for x in hist_a) and len(hist_a) == 1
            assert all(x["tenant_id"] == t_b_pub for x in hist_b) and len(hist_b) == 2

            # Cek katalog rental-pricing
            pricing_list = client_sa.get(f"/api/superadmin/rental-pricing?tenant_id={t_a_pub}").json()
            assert len(pricing_list["durations"]) == 5

        print("[TASK_74B] Paket sewa multi-durasi Decimal(18,2), variasi mode/add-on/outlet/vendor, RBAC, & isolasi tenant LULUS 100%.")
        return 0
    finally:
        with SessionLocal() as db:
            if created_rule_pubs:
                db.execute(
                    delete(RentalPricingRule).where(
                        RentalPricingRule.public_id.in_(created_rule_pubs)
                    )
                )
            _cleanup_tenant(db, t_a_pub)
            _cleanup_tenant(db, t_b_pub)
            db.execute(delete(User).where(User.identifier == sa_id))
            db.commit()


if __name__ == "__main__":
    raise SystemExit(main())
