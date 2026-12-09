import base64
import hashlib
import ipaddress
import re
import smtplib
import socket
import time
from datetime import datetime
from email.message import EmailMessage
from typing import Dict, List, Optional, Tuple
from urllib.parse import quote, urlparse

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.tenant_integration import TenantPaymentGateway
from app.schemas.settings_schema import ActivePaymentGatewaySummary

TEST_TIMEOUT_SECONDS = 12.0

DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite"
LEGACY_GEMINI_MODEL_ALIASES: Dict[str, str] = {
    "gemini-2.5-flash": DEFAULT_GEMINI_MODEL,
    "models/gemini-2.5-flash": DEFAULT_GEMINI_MODEL,
}
LEGACY_OPENROUTER_GEMINI_ALIASES: Dict[str, str] = {
    "google/gemini-2.5-flash": "google/gemini-3.5-flash-lite",
}


def normalize_ai_model_name(provider_code: str, raw_model: Optional[str]) -> str:
    """Normalisasi nama model AI (migrasi gemini-2.5-flash -> gemini-3.5-flash-lite & rapikan prefix models/)."""
    code = (provider_code or "").strip().lower()
    cleaned = (raw_model or "").strip()
    if code == "gemini":
        if not cleaned:
            return DEFAULT_GEMINI_MODEL
        lowered = cleaned.lower()
        if lowered in LEGACY_GEMINI_MODEL_ALIASES:
            return LEGACY_GEMINI_MODEL_ALIASES[lowered]
        if lowered.startswith("models/"):
            stripped = cleaned[7:].strip()
            if not stripped:
                return DEFAULT_GEMINI_MODEL
            return LEGACY_GEMINI_MODEL_ALIASES.get(stripped.lower(), stripped)
        return cleaned
    if code == "openrouter":
        if not cleaned:
            return "google/gemini-3.5-flash-lite"
        return LEGACY_OPENROUTER_GEMINI_ALIASES.get(cleaned.lower(), cleaned)
    return cleaned


AI_PROVIDER_PRESETS: List[Dict[str, object]] = [
    {
        "provider_code": "gemini",
        "display_name": "Google Gemini",
        "model_name": DEFAULT_GEMINI_MODEL,
        "priority_order": 1,
    },
    {
        "provider_code": "openai",
        "display_name": "OpenAI",
        "model_name": "gpt-4o-mini",
        "priority_order": 2,
    },
    {
        "provider_code": "anthropic",
        "display_name": "Anthropic Claude",
        "model_name": "claude-3-5-haiku-latest",
        "priority_order": 3,
    },
    {
        "provider_code": "groq",
        "display_name": "Groq (Llama)",
        "model_name": "llama-3.3-70b-versatile",
        "priority_order": 4,
    },
    {
        "provider_code": "deepseek",
        "display_name": "DeepSeek",
        "model_name": "deepseek-chat",
        "priority_order": 5,
    },
    {
        "provider_code": "openrouter",
        "display_name": "OpenRouter",
        "model_name": "google/gemini-3.5-flash-lite",
        "priority_order": 6,
    },
]

PAYMENT_GATEWAY_PRESETS: List[Dict[str, str]] = [
    {"provider_code": "midtrans", "display_name": "Midtrans Indonesia"},
    {"provider_code": "xendit", "display_name": "Xendit Indonesia"},
    {"provider_code": "duitku", "display_name": "Duitku Payment"},
    {"provider_code": "tripay", "display_name": "Tripay Indonesia"},
]

_PAYMENT_GATEWAY_LABEL_MAP: Dict[str, str] = {
    item["provider_code"]: item["display_name"] for item in PAYMENT_GATEWAY_PRESETS
}


def get_active_payment_gateway_summaries(
    db: Session, tenant_id: str
) -> List[ActivePaymentGatewaySummary]:
    """Ambil ringkasan non-rahasia Payment Gateway aktif milik tenant (utama lebih dulu)."""
    rows = (
        db.execute(
            select(TenantPaymentGateway)
            .where(
                TenantPaymentGateway.tenant_id == tenant_id,
                TenantPaymentGateway.is_active.is_(True),
            )
            .order_by(TenantPaymentGateway.is_primary.desc(), TenantPaymentGateway.id.asc())
        )
        .scalars()
        .all()
    )
    return [
        ActivePaymentGatewaySummary(
            provider_code=row.provider_code,
            display_name=_PAYMENT_GATEWAY_LABEL_MAP.get(row.provider_code, row.provider_code.upper()),
            environment=str(row.environment or "sandbox"),
            merchant_code=row.merchant_code,
            is_primary=bool(row.is_primary),
            is_active=bool(row.is_active),
        )
        for row in rows
    ]

WHATSAPP_GATEWAY_PRESETS: List[Dict[str, str]] = [
    {"provider_code": "fonnte", "display_name": "Fonnte"},
    {"provider_code": "wablas", "display_name": "Wablas"},
    {"provider_code": "starsender", "display_name": "Starsender"},
]

ALLOWED_AI_HOSTS: Dict[str, Tuple[str, ...]] = {
    "gemini": ("generativelanguage.googleapis.com",),
    "openai": ("api.openai.com",),
    "anthropic": ("api.anthropic.com",),
    "groq": ("api.groq.com",),
    "deepseek": ("api.deepseek.com",),
    "openrouter": ("openrouter.ai",),
}

ALLOWED_PAYMENT_HOSTS = (
    "api.sandbox.midtrans.com",
    "api.midtrans.com",
    "api.xendit.co",
    "tripay.co.id",
    "sandbox.duitku.com",
    "passport.duitku.com",
)

ALLOWED_WA_FIXED_HOSTS = (
    "api.fonnte.com",
    "api.starsender.online",
)

SAFE_MODEL_PATTERN = re.compile(r"^[A-Za-z0-9._:/-]{2,120}$")


def _assert_public_hostname(hostname: str) -> None:
    """Tolak IP privat/loopback/link-local/reserved untuk mencegah SSRF."""
    lowered = hostname.strip().lower()
    if not lowered or lowered in {"localhost", "127.0.0.1", "::1"}:
        raise ValueError("Host internal atau localhost dilarang demi keamanan.")

    try:
        infos = socket.getaddrinfo(lowered, 443, type=socket.SOCK_STREAM)
    except socket.gaierror:
        raise ValueError(f"Domain '{hostname}' tidak dapat diresolusi.")

    for info in infos:
        ip_str = info[4][0]
        ip_obj = ipaddress.ip_address(ip_str)
        if (
            ip_obj.is_private
            or ip_obj.is_loopback
            or ip_obj.is_link_local
            or ip_obj.is_multicast
            or ip_obj.is_reserved
            or ip_obj.is_unspecified
        ):
            raise ValueError("Alamat IP tujuan terdeteksi jaringan internal (anti-SSRF).")


def validate_whitelisted_url(
    url: str,
    *,
    allowed_exact_hosts: Tuple[str, ...] = (),
    allowed_suffixes: Tuple[str, ...] = (),
) -> str:
    """Validasi URL wajib HTTPS dan berada pada whitelist resmi provider."""
    parsed = urlparse(url.strip())
    if parsed.scheme.lower() != "https" or not parsed.netloc:
        raise ValueError("URL endpoint wajib menggunakan HTTPS resmi.")
    if parsed.username or parsed.password:
        raise ValueError("Kredensial pada URL tidak diizinkan.")
    if parsed.port is not None and parsed.port != 443:
        raise ValueError("Port non-standar tidak diizinkan pada URL integrasi.")

    host = (parsed.hostname or "").lower()
    host_ok = host in allowed_exact_hosts or any(
        host == suffix.lstrip(".") or host.endswith(suffix)
        for suffix in allowed_suffixes
    )
    if not host_ok:
        raise ValueError(f"Domain '{host}' tidak termasuk whitelist resmi provider.")

    _assert_public_hostname(host)
    return url.strip()


def validate_smtp_host(host: str) -> str:
    cleaned = host.strip()
    if not cleaned:
        raise ValueError("SMTP Host wajib diisi.")
    lowered = cleaned.lower()
    if lowered in {"localhost", "127.0.0.1", "::1"}:
        raise ValueError("SMTP localhost tidak diizinkan.")
    try:
        ip_obj = ipaddress.ip_address(lowered)
        if ip_obj.is_private or ip_obj.is_loopback or ip_obj.is_link_local or ip_obj.is_reserved:
            raise ValueError("Alamat IP SMTP internal tidak diizinkan.")
    except ValueError as exc:
        if "internal" in str(exc):
            raise
    return cleaned


def _http_client() -> httpx.Client:
    return httpx.Client(timeout=TEST_TIMEOUT_SECONDS, follow_redirects=False)


def _extract_error_detail(resp: httpx.Response) -> str:
    try:
        data = resp.json()
        if isinstance(data, dict):
            err = data.get("error")
            if isinstance(err, dict) and err.get("message"):
                return str(err["message"])[:180]
            if data.get("message"):
                return str(data["message"])[:180]
            if data.get("status_message"):
                return str(data["status_message"])[:180]
            if data.get("reason"):
                return str(data["reason"])[:180]
    except Exception:
        pass
    return f"HTTP {resp.status_code}"


def test_ai_provider_connection(
    *,
    provider_code: str,
    model_name: str,
    api_key: Optional[str],
    base_url: Optional[str] = None,
) -> Tuple[str, str, int]:
    """Uji koneksi AI LLM dengan prompt super hemat token (timeout 12 detik)."""
    start = time.monotonic()
    if not api_key:
        return "failed", "API Key belum diisi.", 0

    safe_model = normalize_ai_model_name(provider_code, model_name)
    if not safe_model or not SAFE_MODEL_PATTERN.match(safe_model):
        return "failed", "Nama model AI tidak valid. Gunakan contoh seperti gemini-3.5-flash-lite.", 0

    try:
        with _http_client() as client:
            if provider_code == "gemini":
                encoded_model = quote(safe_model, safe="._-")
                url = validate_whitelisted_url(
                    f"https://generativelanguage.googleapis.com/v1beta/models/{encoded_model}:generateContent",
                    allowed_exact_hosts=ALLOWED_AI_HOSTS["gemini"],
                )
                resp = client.post(
                    url,
                    headers={"x-goog-api-key": api_key, "Content-Type": "application/json"},
                    json={
                        "contents": [{"parts": [{"text": "Balas hanya: OK"}]}],
                        "generationConfig": {"maxOutputTokens": 10, "temperature": 0},
                    },
                )
            elif provider_code == "anthropic":
                url = validate_whitelisted_url(
                    "https://api.anthropic.com/v1/messages",
                    allowed_exact_hosts=ALLOWED_AI_HOSTS["anthropic"],
                )
                resp = client.post(
                    url,
                    headers={
                        "x-api-key": api_key,
                        "anthropic-version": "2023-06-01",
                        "Content-Type": "application/json",
                    },
                    json={
                        "model": safe_model,
                        "max_tokens": 10,
                        "messages": [{"role": "user", "content": "Balas hanya: OK"}],
                    },
                )
            else:
                default_endpoints = {
                    "openai": "https://api.openai.com/v1/chat/completions",
                    "groq": "https://api.groq.com/openai/v1/chat/completions",
                    "deepseek": "https://api.deepseek.com/chat/completions",
                    "openrouter": "https://openrouter.ai/api/v1/chat/completions",
                }
                raw_url = default_endpoints.get(provider_code)
                if base_url and base_url.strip():
                    cleaned_base = base_url.strip().rstrip("/")
                    raw_url = (
                        cleaned_base
                        if cleaned_base.endswith("/chat/completions")
                        else f"{cleaned_base}/chat/completions"
                    )
                if not raw_url:
                    return "failed", "Provider AI tidak dikenal.", 0

                url = validate_whitelisted_url(
                    raw_url,
                    allowed_exact_hosts=ALLOWED_AI_HOSTS.get(provider_code, ()),
                )
                resp = client.post(
                    url,
                    headers={
                        "Authorization": f"Bearer {api_key}",
                        "Content-Type": "application/json",
                    },
                    json={
                        "model": safe_model,
                        "messages": [{"role": "user", "content": "Balas hanya: OK"}],
                        "max_tokens": 10,
                        "temperature": 0,
                    },
                )

        latency_ms = int((time.monotonic() - start) * 1000)
        if 200 <= resp.status_code < 300:
            return "success", f"Koneksi {provider_code.upper()} sukses ({latency_ms} ms).", latency_ms
        detail = _extract_error_detail(resp)
        if provider_code == "gemini":
            if resp.status_code == 404:
                return (
                    "failed",
                    f"Model '{safe_model}' tidak ditemukan oleh Google Gemini. Coba gunakan '{DEFAULT_GEMINI_MODEL}'. ({detail})",
                    latency_ms,
                )
            if resp.status_code in (400, 401, 403):
                return (
                    "failed",
                    f"Kunci API atau setelan Google Gemini ditolak ({detail}). Pastikan API Key valid dan aktif.",
                    latency_ms,
                )
            if resp.status_code == 429:
                return (
                    "failed",
                    "Batas pemakaian / kuota API Google Gemini sedang penuh. Coba lagi sebentar.",
                    latency_ms,
                )
        return "failed", f"Ditolak {provider_code.upper()}: {detail}", latency_ms
    except Exception as exc:
        latency_ms = int((time.monotonic() - start) * 1000)
        return "failed", f"Gagal terhubung ke {provider_code.upper()}: {str(exc)[:180]}", latency_ms


def test_smtp_connection(
    *,
    smtp_host: str,
    smtp_port: int,
    encryption: str,
    smtp_username: str,
    smtp_password: Optional[str],
    from_name: str,
    from_email: str,
    test_recipient_email: str,
) -> Tuple[str, str, int]:
    """Uji koneksi SMTP dan kirim email percobaan singkat (timeout 12 detik)."""
    start = time.monotonic()
    try:
        clean_host = validate_smtp_host(smtp_host)
        sender_email = (from_email or smtp_username).strip()
        if not sender_email or "@" not in sender_email:
            return "failed", "Email pengirim (From Email) atau SMTP Username wajib diisi.", 0

        msg = EmailMessage()
        msg["Subject"] = "Tes Koneksi Email Niatra"
        msg["From"] = f"{from_name.strip() or 'Niatra ERP'} <{sender_email}>"
        msg["To"] = test_recipient_email.strip()
        msg.set_content(
            "Halo, ini email tes koneksi SMTP dari Pengaturan Integrasi Farm Niatra. "
            "Jika Anda menerima pesan ini, konfigurasi email Anda telah berhasil."
        )

        if encryption == "ssl":
            with smtplib.SMTP_SSL(clean_host, smtp_port, timeout=TEST_TIMEOUT_SECONDS) as server:
                if smtp_username and smtp_password:
                    server.login(smtp_username.strip(), smtp_password)
                server.send_message(msg)
        else:
            with smtplib.SMTP(clean_host, smtp_port, timeout=TEST_TIMEOUT_SECONDS) as server:
                server.ehlo()
                if encryption == "tls":
                    server.starttls()
                    server.ehlo()
                if smtp_username and smtp_password:
                    server.login(smtp_username.strip(), smtp_password)
                server.send_message(msg)

        latency_ms = int((time.monotonic() - start) * 1000)
        return (
            "success",
            f"Email uji berhasil dikirim ke {test_recipient_email} ({latency_ms} ms).",
            latency_ms,
        )
    except Exception as exc:
        latency_ms = int((time.monotonic() - start) * 1000)
        return "failed", f"Tes SMTP gagal: {str(exc)[:190]}", latency_ms


def test_payment_gateway_connection(
    *,
    provider_code: str,
    environment: str,
    merchant_code: Optional[str],
    api_key: Optional[str],
) -> Tuple[str, str, int]:
    """Uji validitas kredensial Payment Gateway Indonesia tanpa membuat tagihan nyata."""
    start = time.monotonic()
    if not api_key:
        return "failed", "Server Key / Secret API Key wajib diisi terlebih dahulu.", 0

    is_prod = environment == "production"
    try:
        with _http_client() as client:
            if provider_code == "midtrans":
                base = "https://api.midtrans.com" if is_prod else "https://api.sandbox.midtrans.com"
                url = validate_whitelisted_url(
                    f"{base}/v2/niatra-conn-check/status",
                    allowed_exact_hosts=ALLOWED_PAYMENT_HOSTS,
                )
                auth_raw = base64.b64encode(f"{api_key}:".encode("utf-8")).decode("utf-8")
                resp = client.get(
                    url,
                    headers={"Authorization": f"Basic {auth_raw}", "Accept": "application/json"},
                )
                latency_ms = int((time.monotonic() - start) * 1000)
                # Midtrans mengembalikan 404 (transaction doesn't exist) bila Server Key valid, 401 jika key salah
                if resp.status_code in {200, 404}:
                    return (
                        "success",
                        f"Kredensial Midtrans ({environment}) valid ({latency_ms} ms).",
                        latency_ms,
                    )
                return "failed", f"Kredensial Midtrans ditolak: {_extract_error_detail(resp)}", latency_ms

            if provider_code == "xendit":
                url = validate_whitelisted_url(
                    "https://api.xendit.co/balance",
                    allowed_exact_hosts=ALLOWED_PAYMENT_HOSTS,
                )
                auth_raw = base64.b64encode(f"{api_key}:".encode("utf-8")).decode("utf-8")
                resp = client.get(
                    url,
                    headers={"Authorization": f"Basic {auth_raw}", "Accept": "application/json"},
                )
                latency_ms = int((time.monotonic() - start) * 1000)
                if resp.status_code == 200:
                    return (
                        "success",
                        f"Koneksi Xendit ({environment}) sukses ({latency_ms} ms).",
                        latency_ms,
                    )
                return "failed", f"Kredensial Xendit ditolak: {_extract_error_detail(resp)}", latency_ms

            if provider_code == "tripay":
                url_raw = (
                    "https://tripay.co.id/api/merchant/payment-channel"
                    if is_prod
                    else "https://tripay.co.id/api-sandbox/merchant/payment-channel"
                )
                url = validate_whitelisted_url(url_raw, allowed_exact_hosts=ALLOWED_PAYMENT_HOSTS)
                resp = client.get(url, headers={"Authorization": f"Bearer {api_key}"})
                latency_ms = int((time.monotonic() - start) * 1000)
                if resp.status_code == 200:
                    data = resp.json()
                    if data.get("success") is True:
                        return (
                            "success",
                            f"Koneksi Tripay ({environment}) aktif ({latency_ms} ms).",
                            latency_ms,
                        )
                return "failed", f"Tripay gagal: {_extract_error_detail(resp)}", latency_ms

            if provider_code == "duitku":
                if not merchant_code or not merchant_code.strip():
                    return "failed", "Kode Merchant Duitku wajib diisi.", 0
                url_raw = (
                    "https://passport.duitku.com/webapi/api/merchant/paymentmethod/getpaymentmethod"
                    if is_prod
                    else "https://sandbox.duitku.com/webapi/api/merchant/paymentmethod/getpaymentmethod"
                )
                url = validate_whitelisted_url(url_raw, allowed_exact_hosts=ALLOWED_PAYMENT_HOSTS)
                now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
                amount = 10000
                sig_plain = f"{merchant_code.strip()}{amount}{now_str}{api_key}"
                signature = hashlib.sha256(sig_plain.encode("utf-8")).hexdigest()
                resp = client.post(
                    url,
                    json={
                        "merchantcode": merchant_code.strip(),
                        "amount": amount,
                        "datetime": now_str,
                        "signature": signature,
                    },
                )
                latency_ms = int((time.monotonic() - start) * 1000)
                if resp.status_code == 200:
                    data = resp.json()
                    if str(data.get("responseCode")) == "00":
                        return (
                            "success",
                            f"Koneksi Duitku ({environment}) sukses ({latency_ms} ms).",
                            latency_ms,
                        )
                    return (
                        "failed",
                        f"Duitku merespons: {data.get('responseMessage', 'Gagal')}",
                        latency_ms,
                    )
                return "failed", f"Duitku ditolak: {_extract_error_detail(resp)}", latency_ms

        return "failed", "Provider payment gateway tidak dikenal.", 0
    except Exception as exc:
        latency_ms = int((time.monotonic() - start) * 1000)
        return "failed", f"Tes {provider_code.upper()} gagal: {str(exc)[:180]}", latency_ms


def test_whatsapp_gateway_connection(
    *,
    provider_code: str,
    api_token: Optional[str],
    secret_key: Optional[str],
    base_url: Optional[str],
    test_phone: str,
) -> Tuple[str, str, int]:
    """Kirim pesan WhatsApp tes koneksi via gateway resmi Indonesia (timeout 12 detik)."""
    start = time.monotonic()
    if not api_token:
        return "failed", "API Token WhatsApp Gateway wajib diisi terlebih dahulu.", 0

    clean_phone = re.sub(r"[^0-9+]", "", test_phone.strip())
    if len(clean_phone) < 8:
        return "failed", "Nomor WhatsApp tujuan tidak valid.", 0

    test_message = "Halo, ini pesan tes koneksi WhatsApp Gateway Niatra."

    try:
        with _http_client() as client:
            if provider_code == "fonnte":
                url = validate_whitelisted_url(
                    "https://api.fonnte.com/send",
                    allowed_exact_hosts=ALLOWED_WA_FIXED_HOSTS,
                )
                resp = client.post(
                    url,
                    headers={"Authorization": api_token},
                    data={"target": clean_phone, "message": test_message},
                )
                latency_ms = int((time.monotonic() - start) * 1000)
                if resp.status_code == 200:
                    data = resp.json()
                    if data.get("status") is True:
                        return (
                            "success",
                            f"Pesan tes Fonnte berhasil dikirim ke {clean_phone} ({latency_ms} ms).",
                            latency_ms,
                        )
                    return "failed", f"Fonnte menolak: {data.get('reason', 'Token tidak valid')}", latency_ms
                return "failed", f"Fonnte gagal: {_extract_error_detail(resp)}", latency_ms

            if provider_code == "wablas":
                domain = (base_url or "https://pati.wablas.com").strip().rstrip("/")
                url = validate_whitelisted_url(
                    f"{domain}/api/send-message",
                    allowed_suffixes=(".wablas.com",),
                )
                auth_header = f"{api_token}.{secret_key}" if secret_key else api_token
                resp = client.post(
                    url,
                    headers={"Authorization": auth_header, "Content-Type": "application/json"},
                    json={"phone": clean_phone, "message": test_message},
                )
                latency_ms = int((time.monotonic() - start) * 1000)
                if resp.status_code == 200:
                    data = resp.json()
                    if data.get("status") is True:
                        return (
                            "success",
                            f"Pesan tes Wablas berhasil dikirim ke {clean_phone} ({latency_ms} ms).",
                            latency_ms,
                        )
                    return "failed", f"Wablas menolak: {data.get('message', 'Gagal')}", latency_ms
                return "failed", f"Wablas gagal: {_extract_error_detail(resp)}", latency_ms

            if provider_code == "starsender":
                url = validate_whitelisted_url(
                    "https://api.starsender.online/api/send",
                    allowed_exact_hosts=ALLOWED_WA_FIXED_HOSTS,
                )
                resp = client.post(
                    url,
                    headers={"Authorization": api_token, "Content-Type": "application/json"},
                    json={"messageType": "text", "to": clean_phone, "body": test_message},
                )
                latency_ms = int((time.monotonic() - start) * 1000)
                if resp.status_code == 200:
                    data = resp.json()
                    if data.get("success") is True or data.get("status") is True:
                        return (
                            "success",
                            f"Pesan tes Starsender berhasil dikirim ke {clean_phone} ({latency_ms} ms).",
                            latency_ms,
                        )
                    return "failed", f"Starsender menolak: {data.get('message', 'Gagal')}", latency_ms
                return "failed", f"Starsender gagal: {_extract_error_detail(resp)}", latency_ms

        return "failed", "Provider WhatsApp Gateway tidak dikenal.", 0
    except Exception as exc:
        latency_ms = int((time.monotonic() - start) * 1000)
        return "failed", f"Tes {provider_code.upper()} gagal: {str(exc)[:180]}", latency_ms
