from typing import Tuple

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from starlette.middleware.gzip import GZipMiddleware
from slowapi import Limiter, _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded
from slowapi.middleware import SlowAPIMiddleware
from slowapi.util import get_remote_address
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.responses import JSONResponse, Response

from app.core.config import get_settings
from app.middlewares.auth_guard import CSRFMiddleware

settings = get_settings()

limiter = Limiter(
    key_func=get_remote_address,
    default_limits=[settings.RATE_LIMIT_DEFAULT],
)

BLOCKED_RECON_UA_SIGNATURES: Tuple[str, ...] = (
    "sqlmap",
    "nikto",
    "nuclei",
    "gobuster",
    "dirbuster",
    "masscan",
    "zgrab",
    "wpscan",
    "scrapy",
    "acunetix",
    "nessus",
    "openvas",
    "havij",
    "nmap",
)

BLOCKED_RECON_PATH_FRAGMENTS: Tuple[str, ...] = (
    "/.env",
    "/.git",
    "/wp-login.php",
    "/wp-admin",
    "/phpmyadmin",
    "/xmlrpc.php",
    "/.htaccess",
    "/server-status",
)


def _is_api_or_admin_path(req_path: str) -> Tuple[bool, bool]:
    """Deteksi jalur API maupun rute superadmin (termasuk prefix subpath /niatra)."""
    clean = (req_path or "").lower()
    is_api = clean.startswith("/api") or clean.startswith("/niatra/api")
    is_admin = clean.startswith("/superadmin") or clean.startswith("/niatra/superadmin")
    return is_api, is_admin


class AntiBotReconMiddleware(BaseHTTPMiddleware):
    """Tolak scanner/scraper otomatis agresif & probing jalur sensitif tanpa mengganggu pengguna sah."""

    async def dispatch(self, request: Request, call_next) -> Response:
        req_path = (request.url.path or "").lower()
        if any(frag in req_path for frag in BLOCKED_RECON_PATH_FRAGMENTS):
            return JSONResponse(
                status_code=403,
                content={"detail": "Akses ditolak oleh pelindung keamanan Niatra."},
            )

        is_api, is_admin = _is_api_or_admin_path(req_path)
        if is_api or is_admin:
            ua = (request.headers.get("User-Agent") or "").strip().lower()
            if ua and any(sig in ua for sig in BLOCKED_RECON_UA_SIGNATURES):
                return JSONResponse(
                    status_code=403,
                    content={"detail": "Permintaan bot / pemindai otomatis ditolak."},
                )

        return await call_next(request)


class SecurityHeadersMiddleware(BaseHTTPMiddleware):
    """Terapkan strict security headers pada setiap response HTTP."""

    async def dispatch(self, request: Request, call_next) -> Response:
        response = await call_next(request)
        response.headers["Content-Security-Policy"] = (
            "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'"
        )
        response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        response.headers["Permissions-Policy"] = (
            "camera=(self), geolocation=(self), microphone=(self)"
        )
        is_public_upload = request.url.path.startswith("/api/uploads/") or request.url.path.startswith(
            "/uploads/"
        )
        response.headers["Cross-Origin-Resource-Policy"] = (
            "cross-origin" if is_public_upload else "same-origin"
        )
        response.headers["Cross-Origin-Opener-Policy"] = "same-origin-allow-popups"
        is_api, is_admin = _is_api_or_admin_path(request.url.path or "")
        if is_api or is_admin:
            response.headers["X-Robots-Tag"] = "noindex, nofollow, noarchive"
        return response


def configure_security(app: FastAPI) -> None:
    """Daftarkan rate limiter, anti-bot recon, security headers, dan CORS ketat."""
    app.state.limiter = limiter
    app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)
    app.add_middleware(CSRFMiddleware)
    app.add_middleware(SlowAPIMiddleware)
    app.add_middleware(AntiBotReconMiddleware)
    app.add_middleware(SecurityHeadersMiddleware)
    # Kompresi gzip respons JSON >1 KB bila client mendukung (hemat bandwidth HP).
    # Security headers tetap terpasang karena middleware ini membungkus body saja.
    app.add_middleware(GZipMiddleware, minimum_size=1024, compresslevel=6)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type", "X-CSRF-Token"],
    )
