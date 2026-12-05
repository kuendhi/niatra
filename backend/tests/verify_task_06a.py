import http.cookiejar
import json
import os
import sys
import urllib.error
import urllib.request
import uuid
from pathlib import Path
from typing import Optional, Tuple, Union

import cryptography  # noqa: F401
import httpx  # noqa: F401
from dotenv import load_dotenv
from sqlalchemy import delete, inspect, select

BASE_DIR = Path(__file__).resolve().parents[1]
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))

load_dotenv(BASE_DIR / ".env")

from app.core.crypto_vault import decrypt_secret, mask_secret  # noqa: E402
from app.core.database import SessionLocal, engine  # noqa: E402
from app.core.init_db import init_db  # noqa: E402
from app.models import (  # noqa: E402
    AuditLog,
    Branch,
    PondWarehouse,
    RefreshToken,
    Tenant,
    TenantAddon,
    TenantAiProvider,
    TenantEmailSetting,
    TenantPaymentGateway,
    TenantRole,
    TenantRolePermission,
    TenantWhatsappGateway,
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

    def request(
        self,
        method: str,
        path: str,
        payload: Optional[dict] = None,
        *,
        send_csrf: bool = True,
    ) -> Tuple[int, Optional[Union[dict, list]]]:
        url = f"{self.base_url}{path}"
        headers = {"Accept": "application/json"}
        data = None
        if payload is not None:
            data = json.dumps(payload).encode("utf-8")
            headers["Content-Type"] = "application/json"

        if send_csrf and method.upper() in {"POST", "PUT", "PATCH", "DELETE"}:
            csrf = self.get_cookie("XSRF-TOKEN")
            if csrf:
                headers["X-CSRF-Token"] = csrf

        req = urllib.request.Request(url, data=data, headers=headers, method=method.upper())
        try:
            with self.opener.open(req, timeout=15) as resp:
                raw = resp.read().decode("utf-8")
                return resp.status, json.loads(raw) if raw else None
        except urllib.error.HTTPError as err:
            raw = err.read().decode("utf-8")
            body = json.loads(raw) if raw else None
            return err.code, body


def _cleanup_tenant(tid: str) -> None:
    if not tid:
        return
    with SessionLocal() as db:
        uids = db.execute(select(User.id).where(User.tenant_id == tid)).scalars().all()
        if uids:
            db.execute(delete(RefreshToken).where(RefreshToken.user_id.in_(uids)))
        for model in (
            AuditLog,
            TenantAiProvider,
            TenantEmailSetting,
            TenantPaymentGateway,
            TenantWhatsappGateway,
            PondWarehouse,
            TenantRolePermission,
            TenantRole,
            TenantAddon,
            User,
            Branch,
        ):
            db.execute(delete(model).where(model.tenant_id == tid))
        db.execute(delete(Tenant).where(Tenant.public_id == tid))
        db.commit()


def main() -> None:
    # 1. Uji idempoten init_db dan verifikasi 4 tabel integrasi
    init_db()
    init_db()
    tables = set(inspect(engine).get_table_names())
    expected_tables = {
        "tenant_ai_providers",
        "tenant_email_settings",
        "tenant_payment_gateways",
        "tenant_whatsapp_gateways",
    }
    assert expected_tables.issubset(tables), f"Tabel integrasi kurang: {expected_tables - tables}"

    sa_identifier = os.environ["SUPERADMIN_IDENTIFIER"]
    sa_password = os.environ["SUPERADMIN_PASSWORD"]
    tag = uuid.uuid4().hex[:8]
    owner_a_id = f"o06a_a_{tag}@niatra.local"
    owner_b_id = f"o06a_b_{tag}@niatra.local"
    staff_a_id = f"s06a_a_{tag}@niatra.local"
    pwd = "KoiAman06A#2026"
    created_tenants = []

    try:
        sa = ApiClient(BASE_URL)
        sc, _ = sa.request(
            "POST", "/api/auth/login", {"identifier": sa_identifier, "password": sa_password}, send_csrf=False
        )
        assert sc == 200, f"Login superadmin gagal: {sc}"

        sc, t_a = sa.request(
            "POST",
            "/api/superadmin/tenants",
            {
                "farm_name": f"Farm 06A Alpha {tag}",
                "city": "Blitar",
                "phone_wa": "081206010001",
                "owner_name": "Owner Alpha",
                "owner_identifier": owner_a_id,
                "owner_password": pwd,
                "duration_days": 30,
                "max_branches": 1,
            },
        )
        assert sc == 201 and isinstance(t_a, dict)
        tenant_a_id = t_a["public_id"]
        created_tenants.append(tenant_a_id)

        sc, t_b = sa.request(
            "POST",
            "/api/superadmin/tenants",
            {
                "farm_name": f"Farm 06A Beta {tag}",
                "city": "Kediri",
                "phone_wa": "081206010002",
                "owner_name": "Owner Beta",
                "owner_identifier": owner_b_id,
                "owner_password": pwd,
                "duration_days": 30,
                "max_branches": 1,
            },
        )
        assert sc == 201 and isinstance(t_b, dict)
        tenant_b_id = t_b["public_id"]
        created_tenants.append(tenant_b_id)

        owner_a = ApiClient(BASE_URL)
        sc, _ = owner_a.request("POST", "/api/auth/login", {"identifier": owner_a_id, "password": pwd}, send_csrf=False)
        assert sc == 200

        # Create Staff A -> must receive 403 on all integration routes
        sc, _ = owner_a.request(
            "POST",
            "/api/v1/settings/team",
            {
                "full_name": "Staff Alpha",
                "identifier": staff_a_id,
                "password": pwd,
                "role": "staff",
            },
        )
        assert sc == 201

        staff_a = ApiClient(BASE_URL)
        sc, _ = staff_a.request("POST", "/api/auth/login", {"identifier": staff_a_id, "password": pwd}, send_csrf=False)
        assert sc == 200
        for p in (
            "/api/v1/settings/integrations/ai",
            "/api/v1/settings/integrations/email",
            "/api/v1/settings/integrations/payment",
            "/api/v1/settings/integrations/whatsapp",
        ):
            sc, _ = staff_a.request("GET", p)
            assert sc == 403, f"Staff wajib ditolak 403 pada {p}, dapat {sc}"

        # Simpan AI key & verifikasi enkripsi DB + masking GET + pertahankan key saat kosong/mask
        raw_key = "sk-test-secret-06a-4321"
        sc, saved_ai = owner_a.request(
            "PUT",
            "/api/v1/settings/integrations/ai/openai",
            {
                "model_name": "gpt-4o-mini",
                "api_key": raw_key,
                "is_active": True,
                "is_primary": True,
                "priority_order": 1,
            },
        )
        assert sc == 200 and isinstance(saved_ai, dict)
        assert saved_ai["api_key_masked"] == mask_secret(raw_key)
        assert raw_key not in json.dumps(saved_ai)

        # Put kembali dengan api_key == mask & empty -> key lama harus tetap terjaga
        for keep_val in (saved_ai["api_key_masked"], ""):
            sc, keep_res = owner_a.request(
                "PUT",
                "/api/v1/settings/integrations/ai/openai",
                {
                    "model_name": "gpt-4o",
                    "api_key": keep_val,
                    "is_active": True,
                    "is_primary": True,
                    "priority_order": 1,
                },
            )
            assert sc == 200 and keep_res["api_key_masked"] == mask_secret(raw_key)

        with SessionLocal() as db:
            row = db.execute(
                select(TenantAiProvider).where(
                    TenantAiProvider.tenant_id == tenant_a_id,
                    TenantAiProvider.provider_code == "openai",
                )
            ).scalar_one()
            assert row.api_key_enc and raw_key not in row.api_key_enc
            assert decrypt_secret(row.api_key_enc) == raw_key

        # Anti-IDOR: Owner B mencoba intip ?tenant_id=tenant_a_id
        owner_b = ApiClient(BASE_URL)
        sc, _ = owner_b.request("POST", "/api/auth/login", {"identifier": owner_b_id, "password": pwd}, send_csrf=False)
        assert sc == 200
        sc, b_ai = owner_b.request("GET", f"/api/v1/settings/integrations/ai?tenant_id={tenant_a_id}")
        assert sc == 200 and all(not x["has_api_key"] for x in b_ai)

        # Verifikasi callback URL pada Payment Gateway
        sc, pg_list = owner_a.request("GET", "/api/v1/settings/integrations/payment")
        assert sc == 200 and len(pg_list) == 4
        assert all(tenant_a_id in item["callback_url"] for item in pg_list)

        print("ALL TASK_06A CHECKS PASSED")
    finally:
        for tid in created_tenants:
            _cleanup_tenant(tid)


if __name__ == "__main__":
    main()
