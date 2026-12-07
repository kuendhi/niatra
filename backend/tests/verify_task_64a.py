import io
import sys
import uuid
from datetime import timedelta
from pathlib import Path
from typing import Dict

from dotenv import load_dotenv
from fastapi.testclient import TestClient
from PIL import Image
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
from app.services.accounting_service import ensure_tenant_coa  # noqa: E402
from app.services.entitlement_service import ensure_default_roles, ensure_tenant_addons  # noqa: E402
from app.services.inventory_service import get_or_create_default_warehouse  # noqa: E402
from app.services.media_service import delete_uploaded_media_file  # noqa: E402
from app.services.pos_finance_helpers import (  # noqa: E402
    resolve_effective_logo_path,
    resolve_effective_logo_url,
)
from app.services.security_utils import hash_password, utcnow  # noqa: E402

ALL_REPORT_TYPES = (
    "profit_loss",
    "balance_sheet",
    "general_ledger",
    "cash_flow",
    "tax_summary",
    "analytics_report",
    "expenses",
    "incomes",
    "receivables",
    "recurring_incomes",
    "recurring_expenses",
)


def _make_sample_png_bytes(rgb: tuple) -> bytes:
    img = Image.new("RGB", (64, 48), rgb)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def _login_and_csrf(client: TestClient, identifier: str, pin: str) -> Dict[str, str]:
    res = client.post(
        "/api/v1/auth/login",
        json={"identifier": identifier, "pin": pin},
    )
    assert res.status_code == 200, f"Login gagal: {res.status_code} {res.text}"
    csrf_cookie = client.cookies.get("XSRF-TOKEN") or ""
    assert csrf_cookie, "Cookie CSRF tidak ditemukan setelah login."
    return {"X-CSRF-Token": csrf_cookie}


def _verify_priority_unit_logic() -> None:
    t1 = Tenant(
        public_id="tenant-a",
        name="Tenant A",
        slug="tenant-a",
        logo_path="uploads/branding/tenant-a/vendor.webp",
        subscription_plan="BISNIS",
        subscription_status="AKTIF",
        subscription_start_at=utcnow(),
        subscription_expires_at=utcnow() + timedelta(days=30),
        max_branches=5,
    )
    t_empty = Tenant(
        public_id="tenant-c",
        name="Tenant C",
        slug="tenant-c",
        logo_path=None,
        subscription_plan="BASIC",
        subscription_status="AKTIF",
        subscription_start_at=utcnow(),
        subscription_expires_at=utcnow() + timedelta(days=30),
        max_branches=1,
    )
    br_a_custom = Branch(
        public_id="branch-a1",
        tenant_id="tenant-a",
        name="Outlet A1",
        logo_path="uploads/branding/tenant-a/outlet.webp",
    )
    br_a_inherit = Branch(
        public_id="branch-a2",
        tenant_id="tenant-a",
        name="Outlet A2",
        logo_path=None,
    )
    br_other_tenant = Branch(
        public_id="branch-b1",
        tenant_id="tenant-b",
        name="Outlet B1",
        logo_path="uploads/branding/tenant-b/foreign.webp",
    )

    # 1. Logo outlet menang atas logo vendor
    assert resolve_effective_logo_path(t1, br_a_custom) == "uploads/branding/tenant-a/outlet.webp"
    assert resolve_effective_logo_url(t1, br_a_custom) == "/uploads/branding/tenant-a/outlet.webp"
    # 2. Outlet tanpa logo jatuh ke logo vendor
    assert resolve_effective_logo_path(t1, br_a_inherit) == "uploads/branding/tenant-a/vendor.webp"
    assert resolve_effective_logo_url(t1, br_a_inherit) == "/uploads/branding/tenant-a/vendor.webp"
    # 3. Isolasi tenant: branch tenant lain ditolak dan fallback aman ke tenant aktif
    assert resolve_effective_logo_path(t1, br_other_tenant) == "uploads/branding/tenant-a/vendor.webp"
    assert resolve_effective_logo_path(t_empty, br_other_tenant) is None
    # 4. Tenant tanpa logo & outlet tanpa logo -> None
    assert resolve_effective_logo_url(t_empty, None) is None


def main() -> int:
    _verify_priority_unit_logic()
    print("[TASK_64A] Unit test prioritas & isolasi logo outlet->vendor LULUS.")

    init_db()
    tag = uuid.uuid4().hex[:8]
    tenant_a_pub = f"t64a-{tag}"
    tenant_b_pub = f"t64b-{tag}"
    owner_a_id = f"owner-a-{tag}@test.local"
    owner_b_id = f"owner-b-{tag}@test.local"
    pin_code = "646464"
    uploaded_paths = []

    with SessionLocal() as db:
        now = utcnow()
        t_a = Tenant(
            public_id=tenant_a_pub,
            name=f"Koi Makmur {tag}",
            slug=f"koi-makmur-{tag}",
            farm_address="Jl. Kolam Utama No. 64",
            store_city="Blitar",
            phone_wa="081234567890",
            subscription_plan="PRO",
            subscription_status="AKTIF",
            subscription_start_at=now - timedelta(days=1),
            subscription_expires_at=now + timedelta(days=30),
            max_branches=5,
        )
        t_b = Tenant(
            public_id=tenant_b_pub,
            name=f"Koi Polos {tag}",
            slug=f"koi-polos-{tag}",
            farm_address="Jl. Tanpa Logo No. 1",
            subscription_plan="BASIC",
            subscription_status="AKTIF",
            subscription_start_at=now - timedelta(days=1),
            subscription_expires_at=now + timedelta(days=30),
            max_branches=2,
        )
        db.add_all([t_a, t_b])
        db.flush()

        ensure_tenant_addons(db, t_a)
        ensure_tenant_addons(db, t_b)
        ensure_default_roles(db, tenant_a_pub)
        ensure_default_roles(db, tenant_b_pub)
        ensure_tenant_coa(db, tenant_a_pub)
        ensure_tenant_coa(db, tenant_b_pub)

        br_a_main = Branch(
            tenant_id=tenant_a_pub,
            name="Outlet Pusat",
            address="Jl. Pusat 1",
            phone="0811111111",
            is_main=True,
            is_active=True,
        )
        br_a_sub = Branch(
            tenant_id=tenant_a_pub,
            name="Outlet Selatan",
            address="Jl. Selatan 2",
            phone="0822222222",
            is_main=False,
            is_active=True,
        )
        br_b_main = Branch(
            tenant_id=tenant_b_pub,
            name="Outlet Polos",
            is_main=True,
            is_active=True,
        )
        db.add_all([br_a_main, br_a_sub, br_b_main])
        db.flush()

        get_or_create_default_warehouse(db, tenant_a_pub, br_a_main.public_id)
        get_or_create_default_warehouse(db, tenant_b_pub, br_b_main.public_id)

        user_a = User(
            tenant_id=tenant_a_pub,
            branch_id=br_a_main.public_id,
            full_name="Owner Koi A",
            identifier=owner_a_id,
            email=owner_a_id,
            password_hash=hash_password(pin_code),
            pin_hash=hash_password(pin_code),
            role="owner",
            is_active=True,
        )
        user_b = User(
            tenant_id=tenant_b_pub,
            branch_id=br_b_main.public_id,
            full_name="Owner Koi B",
            identifier=owner_b_id,
            email=owner_b_id,
            password_hash=hash_password(pin_code),
            pin_hash=hash_password(pin_code),
            role="owner",
            is_active=True,
        )
        db.add_all([user_a, user_b])
        db.commit()
        branch_a_main_pub = br_a_main.public_id
        branch_a_sub_pub = br_a_sub.public_id

    try:
        with TestClient(app) as client:
            headers_a = _login_and_csrf(client, owner_a_id, pin_code)

            # 1. Unggah logo vendor Tenant A
            vendor_png = _make_sample_png_bytes((10, 110, 189))
            up_vendor = client.post(
                "/api/v1/settings/logo",
                headers=headers_a,
                files={"file": ("vendor_logo.png", vendor_png, "image/png")},
            )
            assert up_vendor.status_code == 200, up_vendor.text
            vendor_logo_url = up_vendor.json().get("logo_url")
            assert vendor_logo_url and "/uploads/branding/" in vendor_logo_url
            uploaded_paths.append(vendor_logo_url)

            # 2. Unggah logo khusus Outlet Selatan (branch_a_sub)
            branch_png = _make_sample_png_bytes((46, 197, 230))
            up_branch = client.post(
                f"/api/branches/{branch_a_sub_pub}/logo",
                headers=headers_a,
                files={"file": ("outlet_logo.png", branch_png, "image/png")},
            )
            assert up_branch.status_code == 200, up_branch.text
            branch_logo_url = up_branch.json().get("logo_url")
            assert branch_logo_url and branch_logo_url != vendor_logo_url
            uploaded_paths.append(branch_logo_url)

            # 3. Verifikasi bootstrap POS mengembalikan logo cabang pada daftar cabang
            boot_res = client.get("/api/v1/pos/bootstrap")
            assert boot_res.status_code == 200, boot_res.text
            boot_branches = {b["public_id"]: b for b in boot_res.json().get("branches", [])}
            assert boot_branches[branch_a_sub_pub].get("logo_url") == branch_logo_url
            assert boot_branches[branch_a_main_pub].get("logo_url") == vendor_logo_url

            # 4. Uji seluruh 11 laporan PDF A4 dengan logo outlet khusus -> wajib mengandung Image XObject
            for rep in ALL_REPORT_TYPES:
                pdf_res = client.get(
                    f"/api/v1/reports/export-pdf/{rep}",
                    params={"branch_public_id": branch_a_sub_pub},
                )
                assert pdf_res.status_code == 200, f"PDF {rep} gagal: {pdf_res.status_code} {pdf_res.text}"
                assert pdf_res.content.startswith(b"%PDF-1.4"), f"{rep} bukan PDF valid"
                assert b"/Subtype /Image" in pdf_res.content, f"{rep} tidak menyematkan logo gambar!"

            cf_res = client.get(
                "/api/v1/finance/cashflow/export-pdf",
                params={"branch_public_id": branch_a_main_pub},
            )
            assert cf_res.status_code == 200, cf_res.text
            assert cf_res.content.startswith(b"%PDF-1.4")
            assert b"/Subtype /Image" in cf_res.content

            # 5. Reset logo outlet Selatan -> harus kembali memakai logo vendor tanpa error
            rst_res = client.delete(
                f"/api/branches/{branch_a_sub_pub}/logo",
                headers=headers_a,
            )
            assert rst_res.status_code == 200, rst_res.text
            assert rst_res.json().get("logo_url") is None

        # 6. Login Tenant B: verifikasi anti-IDOR & PDF tanpa logo (fallback monogram bersih)
        with TestClient(app) as client_b:
            headers_b = _login_and_csrf(client_b, owner_b_id, pin_code)

            idor_upload = client_b.post(
                f"/api/branches/{branch_a_sub_pub}/logo",
                headers=headers_b,
                files={"file": ("hack.png", _make_sample_png_bytes((220, 38, 38)), "image/png")},
            )
            assert idor_upload.status_code == 404, f"Harusnya 404 anti-IDOR, dapat {idor_upload.status_code}"

            idor_pdf = client_b.get(
                "/api/v1/reports/export-pdf/profit_loss",
                params={"branch_public_id": branch_a_main_pub},
            )
            assert idor_pdf.status_code == 404, f"Harusnya 404 anti-IDOR PDF, dapat {idor_pdf.status_code}"

            clean_pdf = client_b.get("/api/v1/reports/export-pdf/balance_sheet")
            assert clean_pdf.status_code == 200, clean_pdf.text
            assert clean_pdf.content.startswith(b"%PDF-1.4")
            assert b"/Subtype /Image" not in clean_pdf.content

        print(f"[TASK_64A] 11 endpoint PDF A4 + CashFlow + Upload Logo Cabang + Anti-IDOR LULUS 100%.")
        return 0
    finally:
        for p in uploaded_paths:
            try:
                delete_uploaded_media_file(p)
            except Exception:
                pass
        with SessionLocal() as db:
            for tid in (tenant_a_pub, tenant_b_pub):
                je_ids = [
                    r[0]
                    for r in db.execute(
                        select(JournalEntry.id).where(JournalEntry.tenant_id == tid)
                    ).all()
                ]
                if je_ids:
                    db.execute(delete(JournalLine).where(JournalLine.journal_entry_id.in_(je_ids)))
                db.execute(delete(JournalEntry).where(JournalEntry.tenant_id == tid))
                db.execute(delete(ChartOfAccount).where(ChartOfAccount.tenant_id == tid))
                db.execute(delete(AuditLog).where(AuditLog.tenant_id == tid))
                uids = db.execute(select(User.id).where(User.tenant_id == tid)).scalars().all()
                if uids:
                    db.execute(delete(RefreshToken).where(RefreshToken.user_id.in_(uids)))
                db.execute(delete(TenantSetting).where(TenantSetting.tenant_id == tid))
                db.execute(delete(TenantRolePermission).where(TenantRolePermission.tenant_id == tid))
                db.execute(delete(TenantRole).where(TenantRole.tenant_id == tid))
                db.execute(delete(TenantAddon).where(TenantAddon.tenant_id == tid))
                db.execute(delete(PondWarehouse).where(PondWarehouse.tenant_id == tid))
                db.execute(delete(User).where(User.tenant_id == tid))
                db.execute(delete(Branch).where(Branch.tenant_id == tid))
                db.execute(delete(Tenant).where(Tenant.public_id == tid))
            db.commit()


if __name__ == "__main__":
    raise SystemExit(main())
