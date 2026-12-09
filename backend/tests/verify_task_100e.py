import sys
import uuid
from decimal import Decimal
from pathlib import Path
from typing import Dict

from dotenv import load_dotenv
from fastapi.testclient import TestClient
from sqlalchemy import delete, select

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))
load_dotenv(BACKEND_DIR / ".env")

from app.core.database import SessionLocal  # noqa: E402
from app.core.init_db import init_db  # noqa: E402
from app.main import app  # noqa: E402
from app.models.accounting import ChartOfAccount, JournalEntry, JournalLine  # noqa: E402
from app.models.audit_log import AuditLog  # noqa: E402
from app.models.branch import Branch  # noqa: E402
from app.models.core_operations import InventoryMovement, SalesItem, SalesTransaction  # noqa: E402
from app.models.master_item import MasterItem  # noqa: E402
from app.models.pond_warehouse import PondWarehouse  # noqa: E402
from app.models.proposal import Proposal, ProposalItem  # noqa: E402
from app.models.refresh_token import RefreshToken  # noqa: E402
from app.models.tenant import Tenant  # noqa: E402
from app.models.tenant_entitlement import (  # noqa: E402
    TenantAddon,
    TenantRole,
    TenantRolePermission,
)
from app.models.tenant_integration import TenantAiProvider  # noqa: E402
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


def _cleanup_tenant(db, tid: str) -> None:
    db.execute(delete(ProposalItem).where(ProposalItem.tenant_id == tid))
    db.execute(delete(Proposal).where(Proposal.tenant_id == tid))
    db.execute(delete(InventoryMovement).where(InventoryMovement.tenant_id == tid))
    db.execute(delete(SalesItem).where(SalesItem.tenant_id == tid))
    db.execute(delete(SalesTransaction).where(SalesTransaction.tenant_id == tid))
    db.execute(delete(MasterItem).where(MasterItem.tenant_id == tid))
    db.execute(delete(JournalLine).where(JournalLine.tenant_id == tid))
    db.execute(delete(JournalEntry).where(JournalEntry.tenant_id == tid))
    db.execute(delete(ChartOfAccount).where(ChartOfAccount.tenant_id == tid))
    db.execute(delete(AuditLog).where(AuditLog.tenant_id == tid))
    uids = db.execute(select(User.id).where(User.tenant_id == tid)).scalars().all()
    if uids:
        db.execute(delete(RefreshToken).where(RefreshToken.user_id.in_(uids)))
    db.execute(delete(TenantAiProvider).where(TenantAiProvider.tenant_id == tid))
    db.execute(delete(TenantSetting).where(TenantSetting.tenant_id == tid))
    db.execute(delete(TenantRolePermission).where(TenantRolePermission.tenant_id == tid))
    db.execute(delete(TenantRole).where(TenantRole.tenant_id == tid))
    db.execute(delete(TenantAddon).where(TenantAddon.tenant_id == tid))
    db.execute(delete(PondWarehouse).where(PondWarehouse.tenant_id == tid))
    db.execute(delete(User).where(User.tenant_id == tid))
    db.execute(delete(Branch).where(Branch.tenant_id == tid))
    db.execute(delete(Tenant).where(Tenant.public_id == tid))
    db.commit()


def main() -> int:
    init_db()
    tag = uuid.uuid4().hex[:8]
    t_a_pub = str(uuid.uuid4())
    t_b_pub = str(uuid.uuid4())
    pin = "357911"
    email_a = f"owner-100e-{tag}@niatra.local"
    email_b = f"owner-b-100e-{tag}@niatra.local"
    branch_b_pub = str(uuid.uuid4())

    try:
        with SessionLocal() as db:
            now = utcnow()
            for idx, (tid, slug, email, b_pub) in enumerate(
                [
                    (t_a_pub, f"farm-100e-a-{tag}", email_a, str(uuid.uuid4())),
                    (t_b_pub, f"farm-100e-b-{tag}", email_b, branch_b_pub),
                ]
            ):
                tenant = Tenant(
                    public_id=tid,
                    name=f"Usaha Uji Proposal {idx + 1} {tag}",
                    slug=slug,
                    subscription_plan="PRO",
                    subscription_status="AKTIF",
                    subscription_start_at=now,
                    subscription_expires_at=now.replace(year=2030),
                    max_branches=5,
                    ai_api_enabled=False,
                )
                db.add(tenant)
                db.flush()
                branch = Branch(
                    public_id=b_pub,
                    tenant_id=tid,
                    name=f"Outlet Utama {idx + 1}",
                    is_main=True,
                    is_active=True,
                )
                db.add(branch)
                db.flush()
                ensure_tenant_addons(db, tenant)
                ensure_default_roles(db, tid)
                ensure_tenant_coa(db, tid)
                db.add(TenantSetting(tenant_id=tid, is_pkp=False, tax_enabled=False))
                pin_h = hash_password(pin)
                user = User(
                    public_id=str(uuid.uuid4()),
                    tenant_id=tid,
                    branch_id=b_pub,
                    full_name=f"Owner {idx + 1}",
                    identifier=email,
                    email=email,
                    password_hash=pin_h,
                    pin_hash=pin_h,
                    role="owner",
                    is_active=True,
                )
                db.add(user)
                db.flush()
            db.commit()

        client_a = TestClient(app)
        csrf_a = _login_and_csrf(client_a, email_a, pin)

        # 1. Buat proposal normal dengan Decimal(18,2)
        create_res = client_a.post(
            "/api/v1/proposals",
            headers=csrf_a,
            json={
                "title": f"Penawaran Paket Pompa {tag}",
                "recipient_name": "Pak Budi",
                "status": "draft",
                "pdf_template": "brosur_ilustrasi",
                "acceptance_reasons": ["Harga transparan dan siap pasang"],
                "items": [
                    {
                        "item_type": "goods",
                        "item_name": f"Pompa Kolam {tag}",
                        "qty": "2.00",
                        "unit": "unit",
                        "unit_price": "350000.00",
                    }
                ],
            },
        )
        assert create_res.status_code == 201, f"Create gagal: {create_res.status_code} {create_res.text}"
        prop_a = create_res.json()
        prop_a_id = prop_a["public_id"]
        assert Decimal(str(prop_a["total_amount"])) == Decimal("700000.00")

        # 2. Buat proposal kedua lalu simulasi relasi anak opsional kosong/yatim (branch stale, created_by None, 0 item)
        create_empty = client_a.post(
            "/api/v1/proposals",
            headers=csrf_a,
            json={
                "title": f"Draf Kosong {tag}",
                "status": "draft",
                "acceptance_reasons": [],
                "items": [],
            },
        )
        assert create_empty.status_code == 201, create_empty.text
        prop_empty_id = create_empty.json()["public_id"]

        with SessionLocal() as db:
            orphan_row = db.execute(
                select(Proposal).where(
                    Proposal.tenant_id == t_a_pub,
                    Proposal.public_id == prop_empty_id,
                )
            ).scalar_one()
            orphan_row.branch_id = None
            orphan_row.created_by = None
            db.commit()

        # 3. Pastikan GET list & GET detail tetap 200 OK (tidak 404 / crash) saat relasi opsional kosong/yatim
        list_res = client_a.get("/api/v1/proposals?page=1&per_page=10")
        assert list_res.status_code == 200, f"List gagal: {list_res.status_code} {list_res.text}"
        listed = list_res.json()
        assert listed["total_count"] == 2
        empty_card = [x for x in listed["items"] if x["public_id"] == prop_empty_id][0]
        assert empty_card["branch_name"] is None
        assert empty_card["items"] == []
        assert Decimal(str(empty_card["total_amount"])) == Decimal("0.00")

        detail_orphan = client_a.get(f"/api/v1/proposals/{prop_empty_id}")
        assert detail_orphan.status_code == 200, detail_orphan.text
        assert detail_orphan.json()["branch_name"] is None

        # 4. Pastikan PUT tanpa payload.branch_id tetap sukses meski prop.branch_id sebelumnya yatim (fallback ke cabang aktif)
        upd_orphan = client_a.put(
            f"/api/v1/proposals/{prop_empty_id}",
            headers=csrf_a,
            json={
                "title": f"Draf Pulih {tag}",
                "status": "sent",
                "acceptance_reasons": ["Siap dikirim"],
                "items": [
                    {
                        "item_type": "service",
                        "item_name": "Jasa Konsultasi",
                        "qty": "1.00",
                        "unit": "paket",
                        "unit_price": "125000.00",
                    }
                ],
            },
        )
        assert upd_orphan.status_code == 200, f"Update orphan gagal: {upd_orphan.status_code} {upd_orphan.text}"
        assert Decimal(str(upd_orphan.json()["total_amount"])) == Decimal("125000.00")

        # 5. Isolasi tenant_id & anti-IDOR ketat
        idor_branch = client_a.put(
            f"/api/v1/proposals/{prop_a_id}",
            headers=csrf_a,
            json={
                "branch_id": branch_b_pub,
                "title": "Percobaan IDOR Branch",
                "status": "draft",
                "acceptance_reasons": [],
                "items": [],
            },
        )
        assert idor_branch.status_code == 404, f"Harusnya ditolak IDOR branch: {idor_branch.status_code}"

        client_b = TestClient(app)
        _login_and_csrf(client_b, email_b, pin)
        cross_detail = client_b.get(f"/api/v1/proposals/{prop_a_id}")
        assert cross_detail.status_code == 404, f"Harusnya isolasi tenant: {cross_detail.status_code}"

        print("[PASS] TASK_100E proposal endpoints, empty/orphaned child relations, Decimal(18,2), and tenant isolation verified.")
        return 0
    finally:
        with SessionLocal() as db:
            _cleanup_tenant(db, t_a_pub)
            _cleanup_tenant(db, t_b_pub)


if __name__ == "__main__":
    raise SystemExit(main())
