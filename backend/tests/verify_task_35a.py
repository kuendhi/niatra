import io
import json
import sys
import uuid
import zipfile
from datetime import timedelta
from decimal import Decimal
from pathlib import Path
from typing import Dict

from dotenv import load_dotenv
from fastapi.testclient import TestClient
from sqlalchemy import delete, func, select

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))
load_dotenv(BACKEND_DIR / ".env")

from app.core.database import SessionLocal  # noqa: E402
from app.core.init_db import init_db  # noqa: E402
from app.main import app  # noqa: E402
from app.models.accounting import ChartOfAccount, JournalEntry, JournalLine  # noqa: E402
from app.models.audit_log import AuditLog  # noqa: E402
from app.models.branch import Branch  # noqa: E402
from app.models.core_operations import InventoryMovement  # noqa: E402
from app.models.customer_invoice import CustomerInvoice, CustomerInvoiceItem  # noqa: E402
from app.models.customer_recurring import Customer  # noqa: E402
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
        db.execute(delete(AuditLog).where(AuditLog.tenant_id == tenant_pub))
        db.execute(delete(CustomerInvoiceItem).where(CustomerInvoiceItem.tenant_id == tenant_pub))
        db.execute(delete(CustomerInvoice).where(CustomerInvoice.tenant_id == tenant_pub))
        db.execute(delete(JournalLine).where(JournalLine.tenant_id == tenant_pub))
        db.execute(delete(JournalEntry).where(JournalEntry.tenant_id == tenant_pub))
        db.execute(delete(InventoryMovement).where(InventoryMovement.tenant_id == tenant_pub))
        db.execute(delete(Customer).where(Customer.tenant_id == tenant_pub))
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
    pin_code = "135793"
    with SessionLocal() as db:
        tenant = Tenant(
            name=f"Import Inv 35A {suffix}",
            slug=f"inv35a-{suffix.lower()}-{uuid.uuid4().hex[:6]}",
            store_slug=f"inv35a-store-{suffix.lower()}-{uuid.uuid4().hex[:6]}",
            phone_wa="081234563535",
            city="Blitar",
            address="Jl. Koi 35A",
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
        owner_ident = f"owner35a_{suffix.lower()}_{uuid.uuid4().hex[:5]}@niatra.test"
        db.add(
            User(
                tenant_id=tenant.public_id,
                branch_id=branch.public_id,
                full_name=f"Owner {suffix}",
                identifier=owner_ident,
                password_hash=hash_password(pin_code),
                pin_hash=hash_password(pin_code),
                role="owner",
                is_active=True,
            )
        )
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


def _build_minimal_xlsx_bytes() -> bytes:
    """Bangun arsip .xlsx valid dalam memori untuk uji unggah Excel di endpoint impor."""
    content_types = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        '<Default Extension="xml" ContentType="application/xml"/>'
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
        '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
        "</Types>"
    )
    rels = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>'
        "</Relationships>"
    )
    workbook = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
        '<sheets><sheet name="Tagihan" sheetId="1" r:id="rId1"/></sheets></workbook>'
    )
    sheet1 = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        "<sheetData>"
        '<row r="1">'
        '<c r="A1" t="inlineStr"><is><t>nama_anggota</t></is></c>'
        '<c r="B1" t="inlineStr"><is><t>paket_item</t></is></c>'
        '<c r="C1" t="inlineStr"><is><t>nominal</t></is></c>'
        "</row>"
        '<row r="2">'
        '<c r="A2" t="inlineStr"><is><t>PAK EXCEL SATU</t></is></c>'
        '<c r="B2" t="inlineStr"><is><t>Wifi 5Mb</t></is></c>'
        '<c r="C2"><v>100000</v></c>'
        "</row>"
        '<row r="3">'
        '<c r="A3" t="inlineStr"><is><t>BU EXCEL DUA</t></is></c>'
        '<c r="B3" t="inlineStr"><is><t>Tagihan Bulanan</t></is></c>'
        '<c r="C3"><v>150000</v></c>'
        "</row>"
        "</sheetData></worksheet>"
    )
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("[Content_Types].xml", content_types)
        zf.writestr("_rels/.rels", rels)
        zf.writestr("xl/workbook.xml", workbook)
        zf.writestr("xl/worksheets/sheet1.xml", sheet1)
    return buf.getvalue()


def run() -> None:
    print("== Verify TASK_35A: Web Invoice Import (CSV/XLSX/JSON), Idempotency & SAK Journals ==")
    init_db()
    tag = uuid.uuid4().hex[:6]
    ta = _create_tenant(f"A{tag}")
    tb = _create_tenant(f"B{tag}")

    try:
        with TestClient(app) as client_a, TestClient(app) as client_b:
            la = client_a.post("/api/v1/auth/login", json={"identifier": ta["owner_ident"], "pin": ta["pin"]})
            assert la.status_code == 200, la.text
            ha = _csrf_headers(client_a)

            lb = client_b.post("/api/v1/auth/login", json={"identifier": tb["owner_ident"], "pin": tb["pin"]})
            assert lb.status_code == 200, lb.text
            hb = _csrf_headers(client_b)

            # 1. Uji CSV dengan 3 baris valid + 1 baris error (nominal 0)
            csv_content = (
                "\ufeffnama_anggota,paket_item,nominal,mode,tanggal,keterangan\r\n"
                "PAK MUHAROM,Tagihan Bulanan,Rp 150.000,bulanan,2026-12-06,Iuran bulanan\r\n"
                "AAN SEMUT,Wifi 5Mb,100000,bulanan,2026-12-06,Wifi rumah\r\n"
                "BARIS SALAH,Wifi 5Mb,0,bulanan,2026-12-06,Harus error\r\n"
                "WARENG,Wifi 5Mb,100000,bulanan,2026-12-06,Wifi toko\r\n"
            ).encode("utf-8")

            # Dry run dulu
            res_dry = client_a.post(
                "/api/v1/invoices/import?dry_run=true",
                files={"file": ("tagihan.csv", csv_content, "text/csv")},
                headers=ha,
            )
            assert res_dry.status_code == 200, res_dry.text
            dry_json = res_dry.json()
            assert dry_json["dry_run"] is True
            assert dry_json["imported_count"] == 3
            assert dry_json["error_count"] == 1
            assert Decimal(str(dry_json["total_amount"])) == Decimal("350000.00")

            # Impor asli #1
            res_csv_1 = client_a.post(
                "/api/v1/invoices/import",
                files={"file": ("tagihan.csv", csv_content, "text/csv")},
                headers=ha,
            )
            assert res_csv_1.status_code == 200, res_csv_1.text
            d1 = res_csv_1.json()
            assert d1["imported_count"] == 3
            assert d1["skipped_duplicate_count"] == 0
            assert d1["error_count"] == 1
            assert Decimal(str(d1["total_amount"])) == Decimal("350000.00")

            # 2. Impor ulang CSV yang sama -> 0 masuk, 3 dilewati duplikat (Idempotency!)
            res_csv_2 = client_a.post(
                "/api/v1/invoices/import",
                files={"file": ("tagihan.csv", csv_content, "text/csv")},
                headers=ha,
            )
            assert res_csv_2.status_code == 200, res_csv_2.text
            d2 = res_csv_2.json()
            assert d2["imported_count"] == 0
            assert d2["skipped_duplicate_count"] == 3
            assert Decimal(str(d2["total_amount"])) == Decimal("0.00")

            # 3. Impor Excel (.xlsx) valid
            xlsx_bytes = _build_minimal_xlsx_bytes()
            res_xlsx = client_a.post(
                "/api/v1/invoices/import?default_invoice_date=2026-12-06",
                files={
                    "file": (
                        "tagihan.xlsx",
                        xlsx_bytes,
                        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    )
                },
                headers=ha,
            )
            assert res_xlsx.status_code == 200, res_xlsx.text
            dx = res_xlsx.json()
            assert dx["file_format"] == "xlsx"
            assert dx["imported_count"] == 2
            assert Decimal(str(dx["total_amount"])) == Decimal("250000.00")

            # 4. Impor JSON valid
            json_bytes = json.dumps(
                [
                    {
                        "nama_anggota": "SITA",
                        "paket_item": "Tagihan Bulanan",
                        "nominal": "150000",
                        "tanggal": "2026-12-06",
                    }
                ]
            ).encode("utf-8")
            res_json = client_a.post(
                "/api/v1/invoices/import",
                files={"file": ("tagihan.json", json_bytes, "application/json")},
                headers=ha,
            )
            assert res_json.status_code == 200, res_json.text
            dj = res_json.json()
            assert dj["file_format"] == "json"
            assert dj["imported_count"] == 1
            assert Decimal(str(dj["total_amount"])) == Decimal("150000.00")

            # 5. Verifikasi Jurnal SAK seimbang di DB Tenant A (total 6 invoice = Rp 750.000)
            with SessionLocal() as db:
                inv_sum, inv_cnt = db.execute(
                    select(
                        func.sum(CustomerInvoice.total_amount),
                        func.count(CustomerInvoice.id),
                    ).where(CustomerInvoice.tenant_id == ta["tenant_id"])
                ).one()
                assert int(inv_cnt) == 6
                assert Decimal(str(inv_sum)) == Decimal("750000.00")

                deb_sum, cred_sum = db.execute(
                    select(func.sum(JournalLine.debit), func.sum(JournalLine.credit)).where(
                        JournalLine.tenant_id == ta["tenant_id"]
                    )
                ).one()
                assert Decimal(str(deb_sum)) == Decimal("750000.00")
                assert Decimal(str(cred_sum)) == Decimal("750000.00")

            # 6. Penolakan file ekstensi berbahaya (.exe) & file kosong
            res_bad = client_a.post(
                "/api/v1/invoices/import",
                files={"file": ("evil.exe", b"MZ...", "application/octet-stream")},
                headers=ha,
            )
            assert res_bad.status_code == 400

            res_empty = client_a.post(
                "/api/v1/invoices/import",
                files={"file": ("kosong.csv", b"", "text/csv")},
                headers=ha,
            )
            assert res_empty.status_code == 400

            # 7. Isolasi Tenant B (data Tenant A tidak terlihat dan Tenant B independen)
            res_list_b = client_b.get("/api/v1/invoices")
            assert res_list_b.status_code == 200
            assert res_list_b.json()["total_count"] == 0

            res_imp_b = client_b.post(
                "/api/v1/invoices/import",
                files={"file": ("tagihan.csv", csv_content, "text/csv")},
                headers=hb,
            )
            assert res_imp_b.status_code == 200
            assert res_imp_b.json()["imported_count"] == 3

            # 8. Uji TASK_35B: CSV 50 baris format penuh (customer_name,item_type,item_name,item_notes,qty,unit_price,billing_mode,recurring_frequency,invoice_date,status)
            lines_50 = [
                "customer_name,item_type,item_name,item_notes,qty,unit_price,billing_mode,recurring_frequency,invoice_date,status"
            ]
            for idx_150 in range(1, 6):
                lines_50.append(
                    f"ANGGOTA KHUSUS {idx_150},service,Tagihan Bulanan,Iuran khusus,1,150000.00,recurring,monthly,2026-12-07,unpaid"
                )
            for idx_100 in range(1, 46):
                lines_50.append(
                    f"WARGA WIFI {idx_100},service,Wifi 5Mb,Internet bulanan,1,100000.00,recurring,monthly,2026-12-07,unpaid"
                )
            csv_50_bytes = ("\r\n".join(lines_50) + "\r\n").encode("utf-8")

            res_50_first = client_b.post(
                "/api/v1/invoices/import",
                files={"file": ("tagihan_50_wifi.csv", csv_50_bytes, "text/csv")},
                headers=hb,
            )
            assert res_50_first.status_code == 200, res_50_first.text
            d50 = res_50_first.json()
            assert d50["error_count"] == 0, f"Tidak boleh ada baris error (header harus dilewati): {d50['errors']}"
            assert d50["imported_count"] == 50, d50
            assert d50["skipped_duplicate_count"] == 0, d50
            assert Decimal(str(d50["total_amount"])) == Decimal("5250000.00"), d50

            # Upload ulang file 50 baris yang sama -> idempoten (50 skipped, 0 imported, 0 error)
            res_50_second = client_b.post(
                "/api/v1/invoices/import",
                files={"file": ("tagihan_50_wifi.csv", csv_50_bytes, "text/csv")},
                headers=hb,
            )
            assert res_50_second.status_code == 200, res_50_second.text
            d50_2 = res_50_second.json()
            assert d50_2["error_count"] == 0
            assert d50_2["imported_count"] == 0
            assert d50_2["skipped_duplicate_count"] == 50

        print("SEMUA UJI TASK_35A & TASK_35B (CSV 50 BARIS, XLSX, JSON, IDEMPOTENCY, SAK & ISOLASI TENANT) LULUS!")
    finally:
        _cleanup_tenant(ta["tenant_id"])
        _cleanup_tenant(tb["tenant_id"])


if __name__ == "__main__":
    run()
