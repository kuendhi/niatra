from contextlib import asynccontextmanager
import mimetypes
from typing import AsyncIterator

from fastapi import FastAPI
from fastapi.responses import FileResponse

from app.controllers.account_controller import router as account_router
from app.controllers.accounting_controller import router as accounting_router
from app.controllers.ai_expense_voice_controller import router as ai_expense_voice_router
from app.controllers.ai_income_voice_controller import router as ai_income_voice_router
from app.controllers.ai_quick_receipt_voice_controller import router as ai_quick_receipt_voice_router
from app.controllers.ai_recap_controller import router as ai_recap_router
from app.controllers.ai_sale_voice_controller import router as ai_sale_voice_router
from app.controllers.auth_controller import router as auth_router, v1_auth_router
from app.controllers.branch_controller import router as branch_router
from app.controllers.customer_controller import router as customer_router
from app.controllers.dashboard_controller import router as dashboard_router
from app.controllers.finance_controller import router as finance_router
from app.controllers.health_controller import router as health_router
from app.controllers.integrations_controller import router as integrations_router
from app.controllers.invoice_controller import router as invoice_router
from app.controllers.koi_controller import router as koi_router
from app.controllers.marketplace_public_controller import router as marketplace_public_router
from app.controllers.master_item_controller import router as master_item_router
from app.controllers.media_controller import router as media_router
from app.controllers.operations_controller import router as operations_router
from app.controllers.pond_controller import router as pond_router
from app.controllers.pos_controller import router as pos_router
from app.controllers.proposal_controller import router as proposal_router
from app.controllers.rbac_addons_controller import rbac_router, superadmin_addons_router
from app.controllers.recurring_controller import router as recurring_router
from app.controllers.reports_controller import router as reports_router
from app.controllers.settings_controller import router as settings_router
from app.controllers.signature_public_controller import router as signature_public_router
from app.controllers.stock_opname_controller import router as stock_opname_router
from app.controllers.superadmin_controller import router as superadmin_router
from app.controllers.tenant_controller import router as tenant_router
from app.core.auto_migrate import run_safe_startup_migration
from app.core.config import get_settings
from app.middlewares.security import configure_security
from app.services.media_service import UPLOADS_ROOT, resolve_upload_file

settings = get_settings()


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    """Jalankan auto-migrate startup aman berbasis MySQL lock saat aplikasi hidup."""
    run_safe_startup_migration()
    yield


app = FastAPI(
    title="Niatra API",
    version="0.3.0",
    lifespan=lifespan,
    docs_url=None if settings.is_production else "/api/docs",
    redoc_url=None,
    openapi_url=None if settings.is_production else "/api/openapi.json",
)

configure_security(app)
app.include_router(health_router)
app.include_router(auth_router)
app.include_router(v1_auth_router)
app.include_router(account_router)
app.include_router(accounting_router)
app.include_router(ai_recap_router)
app.include_router(ai_expense_voice_router)
app.include_router(ai_income_voice_router)
app.include_router(ai_quick_receipt_voice_router)
app.include_router(ai_sale_voice_router)
app.include_router(superadmin_router)
app.include_router(superadmin_addons_router)
app.include_router(tenant_router)
app.include_router(branch_router)
app.include_router(pond_router)
app.include_router(koi_router)
app.include_router(settings_router)
app.include_router(rbac_router)
app.include_router(integrations_router)
app.include_router(operations_router)
app.include_router(pos_router)
app.include_router(stock_opname_router)
app.include_router(customer_router)
app.include_router(invoice_router)
app.include_router(proposal_router)
app.include_router(dashboard_router)
app.include_router(finance_router)
app.include_router(recurring_router)
app.include_router(reports_router)
app.include_router(media_router)
app.include_router(master_item_router)
app.include_router(marketplace_public_router)
app.include_router(signature_public_router)

UPLOADS_ROOT.mkdir(parents=True, exist_ok=True)


def _serve_upload_response(filepath: str) -> FileResponse:
    target = resolve_upload_file(filepath)
    if target.suffix.lower() == ".webp":
        media_type = "image/webp"
    else:
        guessed, _ = mimetypes.guess_type(str(target))
        media_type = guessed or "application/octet-stream"
    return FileResponse(
        path=str(target),
        media_type=media_type,
        headers={
            "Cache-Control": "public, max-age=86400",
            "Cross-Origin-Resource-Policy": "cross-origin",
        },
    )


@app.get("/api/uploads/{filepath:path}", tags=["Media"])
def serve_api_uploaded_media(filepath: str) -> FileResponse:
    """Sajikan file gambar terkompresi melalui prefix /api/uploads untuk kompatibilitas cPanel."""
    return _serve_upload_response(filepath)


@app.get("/uploads/{filepath:path}", tags=["Media"])
def serve_uploaded_media(filepath: str) -> FileResponse:
    """Alias kompatibilitas penyajian gambar melalui /uploads."""
    return _serve_upload_response(filepath)
