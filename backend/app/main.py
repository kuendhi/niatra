from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles

from app.controllers.auth_controller import router as auth_router
from app.controllers.branch_controller import router as branch_router
from app.controllers.health_controller import router as health_router
from app.controllers.integrations_controller import router as integrations_router
from app.controllers.koi_controller import router as koi_router
from app.controllers.marketplace_public_controller import router as marketplace_public_router
from app.controllers.operations_controller import router as operations_router
from app.controllers.pond_controller import router as pond_router
from app.controllers.settings_controller import router as settings_router
from app.controllers.superadmin_controller import router as superadmin_router
from app.controllers.tenant_controller import router as tenant_router
from app.core.config import get_settings
from app.middlewares.security import configure_security
from app.services.media_service import UPLOADS_ROOT

settings = get_settings()

app = FastAPI(
    title="Niatra API",
    version="0.3.0",
    docs_url=None if settings.is_production else "/api/docs",
    redoc_url=None,
    openapi_url=None if settings.is_production else "/api/openapi.json",
)

configure_security(app)
app.include_router(health_router)
app.include_router(auth_router)
app.include_router(superadmin_router)
app.include_router(tenant_router)
app.include_router(branch_router)
app.include_router(pond_router)
app.include_router(koi_router)
app.include_router(settings_router)
app.include_router(integrations_router)
app.include_router(operations_router)
app.include_router(marketplace_public_router)

UPLOADS_ROOT.mkdir(parents=True, exist_ok=True)
app.mount("/uploads", StaticFiles(directory=str(UPLOADS_ROOT)), name="uploads")
