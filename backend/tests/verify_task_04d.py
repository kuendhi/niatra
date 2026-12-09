import http.cookiejar
import json
import os
import sys
import urllib.error
import urllib.request
import uuid
from pathlib import Path
from typing import Optional, Tuple, Union

from dotenv import load_dotenv
from sqlalchemy import delete, select

BASE_DIR = Path(__file__).resolve().parents[1]
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))

load_dotenv(BASE_DIR / ".env")

from app.core.crypto_vault import decrypt_secret, mask_secret  # noqa: E402
from app.core.database import SessionLocal  # noqa: E402
from app.models import (  # noqa: E402
    AuditLog,
    Tenant,
    TenantAiProvider,
    TenantEmailSetting,
    TenantPaymentGateway,
    TenantWhatsappGateway,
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


def main() -> None:
    sa_identifier = os.environ["SUPERADMIN_IDENTIFIER"]
    sa_password = os.environ["SUPERADMIN_PASSWORD"]

    run_tag = uuid.uuid4().hex[:8]
    owner_a_id = f"int_a_{run_tag}@niatra.local"
    owner_b_id = f"int_b_{run_tag}@niatra.local"
    staff_a_id = f"int_staff_{run_tag}@niatra.local"
    vendor_pass = "KoiAman123!"
    staff_pass = "StafKoi123!"

    created_tenant_ids = []

    try:
        sa = ApiClient(BASE_URL)
        sc, _ = sa.request(
            "POST",
            "/api/auth/login",
            {"identifier": sa_identifier, "password": sa_password},
            send_csrf=False,
        )
        assert sc == 200, f"Login superadmin gagal: {sc}"

        sc, t_a = sa.request(
            "POST",
            "/api/superadmin/tenants",
            {
                "farm_name": f"Farm Integrasi A {run_tag}",
                "city": "Blitar",
                "phone_wa": "0812300001",
                "main_branch_name": "Cabang Pusat A",
                "owner_name": "Owner A",
                "owner_identifier": owner_a_id,
                "owner_password": vendor_pass,
                "subscription_plan": "PRO",
                "duration_days": 30,
                "max_branches": 2,
            },
        )
        assert sc == 201 and isinstance(t_a, dict), f"Buat Tenant A gagal: {sc} {t_a}"
        tenant_a_id = t_a["public_id"]
        created_tenant_ids.append(tenant_a_id)

        sc, t_b = sa.request(
            "POST",
            "/api/superadmin/tenants",
            {
                "farm_name": f"Farm Integrasi B {run_tag}",
                "city": "Tulungagung",
                "phone_wa": "0812300002",
                "main_branch_name": "Cabang Pusat B",
                "owner_name": "Owner B",
                "owner_identifier": owner_b_id,
                "owner_password": vendor_pass,
                "subscription_plan": "BASIC",
                "duration_days": 30,
                "max_branches": 1,
            },
        )
        assert sc == 201 and isinstance(t_b, dict), f"Buat Tenant B gagal: {sc} {t_b}"
        tenant_b_id = t_b["public_id"]
        created_tenant_ids.append(tenant_b_id)

        owner_a = ApiClient(BASE_URL)
        sc, _ = owner_a.request("POST", "/api/auth/login", {"identifier": owner_a_id, "password": vendor_pass}, send_csrf=False)
        assert sc == 200, f"Login Owner A gagal: {sc}"

        # Create Staff A to test RBAC rejection (403)
        sc, staff_res = owner_a.request(
            "POST",
            "/api/v1/settings/team",
            {
                "full_name": "Staf Integrasi A",
                "identifier": staff_a_id,
                "password": staff_pass,
                "role": "staff",
            },
        )
        assert sc == 201, f"Tambah staf gagal: {sc} {staff_res}"

        staff_a = ApiClient(BASE_URL)
        sc, _ = staff_a.request("POST", "/api/auth/login", {"identifier": staff_a_id, "password": staff_pass})
        assert sc == 200, f"Login Staff A gagal: {sc}"

        for forbidden_path in (
            "/api/v1/settings/integrations/ai",
            "/api/v1/settings/integrations/email",
            "/api/v1/settings/integrations/payment",
            "/api/v1/settings/integrations/whatsapp",
        ):
            sc, _ = staff_a.request("GET", forbidden_path)
            assert sc == 403, f"RBAC gagal! Staff seharusnya ditolak 403 pada {forbidden_path}, dapat {sc}"

        # Test CSRF required
        sc, _ = owner_a.request(
            "PUT",
            "/api/v1/settings/integrations/email",
            {"smtp_host": "smtp.gmail.com", "smtp_port": 587, "encryption": "tls"},
            send_csrf=False,
        )
        assert sc == 403, f"CSRF check gagal: dapat {sc}"

        # 1. AI Presets & Encryption
        sc, ai_list = owner_a.request("GET", "/api/v1/settings/integrations/ai")
        assert sc == 200 and isinstance(ai_list, list) and len(ai_list) == 6, f"Preset AI salah: {ai_list}"
        codes = {item["provider_code"]: item["model_name"] for item in ai_list}
        assert codes["gemini"] == "gemini-3.5-flash-lite"
        assert codes["openai"] == "gpt-4o-mini"
        assert codes["anthropic"] == "claude-3-5-haiku-latest"
        assert codes["groq"] == "llama-3.3-70b-versatile"
        assert codes["deepseek"] == "deepseek-chat"

        secret_ai_key = "AIzaSyFakeTestSecret98765"
        sc, ai_saved = owner_a.request(
            "PUT",
            "/api/v1/settings/integrations/ai/gemini",
            {
                "model_name": "gemini-3.5-flash-lite",
                "api_key": secret_ai_key,
                "is_active": True,
                "is_primary": True,
                "priority_order": 1,
            },
        )
        assert sc == 200 and isinstance(ai_saved, dict), f"Simpan AI gagal: {sc} {ai_saved}"
        assert ai_saved["model_name"] == "gemini-3.5-flash-lite"
        assert ai_saved["has_api_key"] is True
        assert ai_saved["api_key_masked"] == mask_secret(secret_ai_key)
        assert secret_ai_key not in json.dumps(ai_saved), "API key mentah bocor di response!"

        # Update without changing secret (empty & masked) -> secret preserved
        sc, ai_updated = owner_a.request(
            "PUT",
            "/api/v1/settings/integrations/ai/gemini",
            {
                "model_name": "gemini-2.5-pro",
                "api_key": "",
                "is_active": True,
                "is_primary": True,
                "priority_order": 1,
            },
        )
        assert sc == 200 and ai_updated["model_name"] == "gemini-2.5-pro"
        assert ai_updated["api_key_masked"] == "••••••••8765"

        # Verify DB cipher != plaintext & decrypt matches
        with SessionLocal() as db:
            ai_row = db.execute(
                select(TenantAiProvider).where(
                    TenantAiProvider.tenant_id == tenant_a_id,
                    TenantAiProvider.provider_code == "gemini",
                )
            ).scalar_one()
            assert ai_row.api_key_enc and secret_ai_key not in ai_row.api_key_enc
            assert decrypt_secret(ai_row.api_key_enc) == secret_ai_key

        # Switch primary AI to openai -> gemini.is_primary becomes False
        sc, openai_saved = owner_a.request(
            "PUT",
            "/api/v1/settings/integrations/ai/openai",
            {
                "model_name": "gpt-4o-mini",
                "api_key": "sk-proj-fakekey4455",
                "is_active": True,
                "is_primary": True,
                "priority_order": 2,
            },
        )
        assert sc == 200 and openai_saved["is_primary"] is True
        sc, ai_after = owner_a.request("GET", "/api/v1/settings/integrations/ai")
        gem_after = next(x for x in ai_after if x["provider_code"] == "gemini")
        assert gem_after["is_primary"] is False, "Primary AI lama seharusnya otomatis non-primary."

        # 2. SMTP Settings & Encryption
        smtp_secret = "SmtpSecretAppPass4321"
        sc, email_saved = owner_a.request(
            "PUT",
            "/api/v1/settings/integrations/email",
            {
                "smtp_host": "smtp.gmail.com",
                "smtp_port": 587,
                "encryption": "tls",
                "smtp_username": "farm@niatra.id",
                "smtp_password": smtp_secret,
                "from_name": "Farm Koi A",
                "from_email": "farm@niatra.id",
                "is_active": True,
            },
        )
        assert sc == 200 and email_saved["smtp_password_masked"] == "••••••••4321"
        assert smtp_secret not in json.dumps(email_saved)

        # 3. Payment Gateway Indonesia
        pg_server_key = "SB-Mid-server-TestSecret5678"
        sc, pg_saved = owner_a.request(
            "PUT",
            "/api/v1/settings/integrations/payment/midtrans",
            {
                "environment": "sandbox",
                "merchant_code": "G123456",
                "api_key": pg_server_key,
                "client_key": "SB-Mid-client-Test1111",
                "webhook_secret": "WhSecMid9999",
                "is_active": True,
                "is_primary": True,
            },
        )
        assert sc == 200 and pg_saved["api_key_masked"] == "••••••••5678"
        assert tenant_a_id in pg_saved["callback_url"]
        assert pg_server_key not in json.dumps(pg_saved)

        # 4. WhatsApp Gateway Indonesia
        wa_token = "FonnteTokenSecret7788"
        sc, wa_saved = owner_a.request(
            "PUT",
            "/api/v1/settings/integrations/whatsapp/fonnte",
            {
                "api_token": wa_token,
                "sender_number": "081234567890",
                "is_active": True,
                "is_primary": True,
            },
        )
        assert sc == 200 and wa_saved["api_token_masked"] == "••••••••7788"
        assert wa_token not in json.dumps(wa_saved)

        # 5. Anti-SSRF Validation
        sc, ssrf_res = owner_a.request(
            "PUT",
            "/api/v1/settings/integrations/whatsapp/wablas",
            {
                "api_token": "tok123",
                "base_url": "http://127.0.0.1:8080",
                "is_active": True,
            },
        )
        assert sc == 400, f"Anti-SSRF Wablas seharusnya menolak 400, dapat {sc}: {ssrf_res}"

        sc, ssrf_smtp = owner_a.request(
            "PUT",
            "/api/v1/settings/integrations/email",
            {"smtp_host": "127.0.0.1", "smtp_port": 25, "encryption": "none"},
        )
        assert sc == 400, f"Anti-SSRF SMTP seharusnya menolak 400, dapat {sc}: {ssrf_smtp}"

        # 6. Anti-IDOR / Tenant Isolation
        owner_b = ApiClient(BASE_URL)
        sc, _ = owner_b.request("POST", "/api/auth/login", {"identifier": owner_b_id, "password": vendor_pass})
        assert sc == 200
        sc, b_ai = owner_b.request("GET", f"/api/v1/settings/integrations/ai?tenant_id={tenant_a_id}")
        assert sc == 200
        assert all(not item["has_api_key"] for item in b_ai), "IDOR terdeteksi! Owner B melihat key Owner A."

        # Verify DB encrypted values & audit log hygiene
        with SessionLocal() as db:
            em = db.execute(select(TenantEmailSetting).where(TenantEmailSetting.tenant_id == tenant_a_id)).scalar_one()
            assert em.smtp_password_enc and smtp_secret not in em.smtp_password_enc
            assert decrypt_secret(em.smtp_password_enc) == smtp_secret

            pg = db.execute(select(TenantPaymentGateway).where(TenantPaymentGateway.tenant_id == tenant_a_id)).scalar_one()
            assert pg.api_key_enc and pg_server_key not in pg.api_key_enc
            assert decrypt_secret(pg.api_key_enc) == pg_server_key

            wa = db.execute(select(TenantWhatsappGateway).where(TenantWhatsappGateway.tenant_id == tenant_a_id)).scalar_one()
            assert wa.api_token_enc and wa_token not in wa.api_token_enc
            assert decrypt_secret(wa.api_token_enc) == wa_token

            logs = db.execute(
                select(AuditLog).where(
                    AuditLog.tenant_id == tenant_a_id,
                    AuditLog.action.in_(["AI_INTEGRATION_SAVE", "EMAIL_INTEGRATION_SAVE", "PAYMENT_GATEWAY_SAVE", "WA_GATEWAY_SAVE"]),
                )
            ).scalars().all()
            assert len(logs) >= 4
            logs_dump = json.dumps([l.after_data for l in logs])
            assert secret_ai_key not in logs_dump
            assert smtp_secret not in logs_dump
            assert pg_server_key not in logs_dump
            assert wa_token not in logs_dump

        print("ALL TASK_04D VERIFICATION CHECKS PASSED (10/10)")
    finally:
        with SessionLocal() as db:
            for tid in created_tenant_ids:
                db.execute(delete(AuditLog).where(AuditLog.tenant_id == tid))
                db.execute(delete(Tenant).where(Tenant.public_id == tid))
            db.commit()


if __name__ == "__main__":
    main()
