import sys
import uuid
from pathlib import Path
from typing import Dict, List
from unittest.mock import patch

from dotenv import load_dotenv
from fastapi.testclient import TestClient
from sqlalchemy import delete, select

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))
load_dotenv(BACKEND_DIR / ".env")

from app.core.crypto_vault import encrypt_secret  # noqa: E402
from app.core.database import SessionLocal  # noqa: E402
from app.core.init_db import init_db  # noqa: E402
from app.main import app  # noqa: E402
from app.models.accounting import ChartOfAccount  # noqa: E402
from app.models.audit_log import AuditLog  # noqa: E402
from app.models.branch import Branch  # noqa: E402
from app.models.refresh_token import RefreshToken  # noqa: E402
from app.models.tenant import Tenant  # noqa: E402
from app.models.tenant_entitlement import TenantAddon, TenantRole, TenantRolePermission  # noqa: E402
from app.models.tenant_integration import TenantAiProvider  # noqa: E402
from app.models.tenant_setting import TenantSetting  # noqa: E402
from app.models.user import User  # noqa: E402
from app.services.accounting_service import ensure_tenant_coa  # noqa: E402
from app.services.ai_recap_service import _call_external_llm  # noqa: E402
from app.services.entitlement_service import ensure_default_roles, ensure_tenant_addons  # noqa: E402
from app.services.integration_tester import (  # noqa: E402
    DEFAULT_GEMINI_MODEL,
    normalize_ai_model_name,
    test_ai_provider_connection,
)
from app.services.security_utils import hash_password, utcnow  # noqa: E402


class _MockHttpResp:
    def __init__(self, status_code: int, payload: Dict[str, object]) -> None:
        self.status_code = status_code
        self._payload = payload

    def json(self) -> Dict[str, object]:
        return self._payload


def _login_and_csrf(client: TestClient, identifier: str, pin: str) -> Dict[str, str]:
    res = client.post("/api/v1/auth/login", json={"identifier": identifier, "pin": pin})
    assert res.status_code == 200, f"Login gagal ({identifier}): {res.status_code} {res.text}"
    csrf = client.cookies.get("XSRF-TOKEN") or ""
    assert csrf, "Cookie XSRF-TOKEN tidak ditemukan."
    return {"X-CSRF-Token": csrf}


def _create_tenant(tag: str, suffix: str) -> Dict[str, str]:
    t_pub = str(uuid.uuid4())
    pin = "357911"
    email = f"owner-105-{suffix}-{tag}@niatra.local"
    with SessionLocal() as db:
        now = utcnow()
        tenant = Tenant(
            public_id=t_pub,
            name=f"Farm Gemini {suffix} {tag}",
            slug=f"farm-105-{suffix}-{tag}",
            subscription_plan="BASIC",
            subscription_status="AKTIF",
            subscription_start_at=now,
            subscription_expires_at=now.replace(year=2030),
            max_branches=1,
            ai_api_enabled=False,
        )
        db.add(tenant)
        db.flush()
        branch = Branch(
            tenant_id=t_pub,
            name="Cabang Utama",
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
    db.execute(delete(TenantAiProvider).where(TenantAiProvider.tenant_id == tid))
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
    t1 = _create_tenant(tag, "legacy")
    t2 = _create_tenant(tag, "other")

    # 1. Uji helper normalisasi model Gemini & OpenRouter
    assert DEFAULT_GEMINI_MODEL == "gemini-3.5-flash-lite"
    assert normalize_ai_model_name("gemini", "gemini-2.5-flash") == "gemini-3.5-flash-lite"
    assert normalize_ai_model_name("gemini", "models/gemini-2.5-flash") == "gemini-3.5-flash-lite"
    assert normalize_ai_model_name("gemini", "models/gemini-3.5-flash-lite") == "gemini-3.5-flash-lite"
    assert normalize_ai_model_name("gemini", "") == "gemini-3.5-flash-lite"
    assert normalize_ai_model_name("openrouter", "google/gemini-2.5-flash") == "google/gemini-3.5-flash-lite"

    try:
        # Simulasikan data tersimpan lama di DB yang masih memakai gemini-2.5-flash pada T1
        with SessionLocal() as db:
            db.add(
                TenantAiProvider(
                    tenant_id=t1["tenant_id"],
                    provider_code="gemini",
                    display_name="Google Gemini",
                    model_name="gemini-2.5-flash",
                    api_key_enc=encrypt_secret(f"AIzaLegacyKey105_{tag}"),
                    is_active=True,
                    is_primary=True,
                    priority_order=1,
                )
            )
            db.commit()

        c1 = TestClient(app)
        c1_csrf = _login_and_csrf(c1, t1["email"], t1["pin"])

        c2 = TestClient(app)
        c2_csrf = _login_and_csrf(c2, t2["email"], t2["pin"])

        # 2. List AI T1 otomatis menormalkan legacy gemini-2.5-flash -> gemini-3.5-flash-lite
        r_list1 = c1.get("/api/v1/settings/integrations/ai")
        assert r_list1.status_code == 200, r_list1.text
        map1 = {it["provider_code"]: it for it in r_list1.json()}
        assert map1["gemini"]["model_name"] == "gemini-3.5-flash-lite", map1["gemini"]
        assert map1["openrouter"]["model_name"] == "google/gemini-3.5-flash-lite", map1["openrouter"]
        assert "AIzaLegacyKey105" not in r_list1.text

        # Status wizard suara T1 juga melaporkan gemini-3.5-flash-lite
        r_stat1 = c1.get(f"/api/v1/wizard/voice-sale/status?branch_public_id={t1['branch_id']}")
        assert r_stat1.status_code == 200, r_stat1.text
        assert r_stat1.json()["is_connected"] is True
        assert r_stat1.json()["ai_model"] == "gemini-3.5-flash-lite", r_stat1.json()

        # 3. Simpan ulang dengan prefix models/gemini-2.5-flash -> tersimpan & kembali bersih sebagai gemini-3.5-flash-lite
        r_put1 = c1.put(
            "/api/v1/settings/integrations/ai/gemini",
            headers=c1_csrf,
            json={
                "display_name": "Google Gemini",
                "model_name": "models/gemini-2.5-flash",
                "is_active": True,
                "is_primary": True,
                "priority_order": 1,
            },
        )
        assert r_put1.status_code == 200, r_put1.text
        assert r_put1.json()["model_name"] == "gemini-3.5-flash-lite"

        # 4. Pengaturan legacy PUT /api/v1/settings/ai-config menormalkan gemini-2.5-flash
        r_cfg = c1.put(
            "/api/v1/settings/ai-config",
            headers=c1_csrf,
            json={
                "ai_api_enabled": True,
                "ai_provider": "gemini",
                "ai_model": "gemini-2.5-flash",
            },
        )
        assert r_cfg.status_code == 200, r_cfg.text
        assert r_cfg.json()["ai_model"] == "gemini-3.5-flash-lite"

        # 5. Isolasi tenant_id mutlak: T2 tidak boleh melihat atau mengambil key T1 meskipun mengirim ?tenant_id=T1
        r_list2 = c2.get(f"/api/v1/settings/integrations/ai?tenant_id={t1['tenant_id']}")
        assert r_list2.status_code == 200, r_list2.text
        map2 = {it["provider_code"]: it for it in r_list2.json()}
        assert map2["gemini"]["model_name"] == "gemini-3.5-flash-lite"
        assert map2["gemini"]["has_api_key"] is False
        assert "AIzaLegacyKey105" not in r_list2.text

        # Simpan T2 tidak mengubah data T1
        r_put2 = c2.put(
            f"/api/v1/settings/integrations/ai/gemini?tenant_id={t1['tenant_id']}",
            headers=c2_csrf,
            json={
                "display_name": "Google Gemini",
                "model_name": "models/gemini-3.5-flash-lite",
                "is_active": False,
                "is_primary": False,
                "priority_order": 1,
            },
        )
        assert r_put2.status_code == 200, r_put2.text
        r_stat1_after = c1.get(f"/api/v1/wizard/voice-sale/status?branch_public_id={t1['branch_id']}")
        assert r_stat1_after.json()["is_connected"] is True

        # 6. Verifikasi URL panggilan outbound Gemini (generateContent) memakai gemini-3.5-flash-lite tanpa prefix models/
        captured_urls: List[str] = []

        def _mock_post(self, url, **kwargs):
            captured_urls.append(str(url))
            return _MockHttpResp(
                200,
                {"candidates": [{"content": {"parts": [{"text": '{"ok": true}'}]}}]},
            )

        with patch("app.services.integration_tester.validate_whitelisted_url", side_effect=lambda u, **kw: u), patch(
            "app.services.ai_recap_service.validate_whitelisted_url", side_effect=lambda u, **kw: u
        ), patch("httpx.Client.post", new=_mock_post):
            out_txt = _call_external_llm(
                provider_code="gemini",
                model_name="gemini-2.5-flash",
                api_key="dummy-key",
                prompt="halo",
            )
            assert '"ok": true' in out_txt
            t_status, t_msg, _ = test_ai_provider_connection(
                provider_code="gemini",
                model_name="models/gemini-2.5-flash",
                api_key="dummy-key",
            )
            assert t_status == "success", t_msg

        assert len(captured_urls) == 2
        for u in captured_urls:
            assert u.endswith("/v1beta/models/gemini-3.5-flash-lite:generateContent"), u
            assert "gemini-2.5-flash" not in u
            assert "models%2F" not in u

        # Error 404 mengembalikan pesan bahasa Indonesia ramah petani
        def _mock_post_404(self, url, **kwargs):
            return _MockHttpResp(404, {"error": {"message": "models/old is not found"}})

        with patch("app.services.integration_tester.validate_whitelisted_url", side_effect=lambda u, **kw: u), patch(
            "httpx.Client.post", new=_mock_post_404
        ):
            st404, msg404, _ = test_ai_provider_connection(
                provider_code="gemini",
                model_name="gemini-3.5-flash-lite",
                api_key="dummy-key",
            )
            assert st404 == "failed"
            assert "tidak ditemukan" in msg404 and "gemini-3.5-flash-lite" in msg404

        print("VERIFY_TASK_105=ALL_PASS")
        return 0
    finally:
        with SessionLocal() as db:
            _cleanup_tenant(db, t1["tenant_id"])
            _cleanup_tenant(db, t2["tenant_id"])


if __name__ == "__main__":
    raise SystemExit(main())
