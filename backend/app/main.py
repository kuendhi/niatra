from fastapi import FastAPI

from app.controllers.auth_controller import router as auth_router
from app.controllers.branch_controller import router as branch_router
from app.controllers.health_controller import router as health_router
from app.controllers.pond_controller import router as pond_router
from app.controllers.superadmin_controller import router as superadmin_router
from app.controllers.tenant_controller import router as tenant_router
from app.core.config import get_settings
from app.middlewares.security import configure_security

settings = get_settings()

app = FastAPI(
    title="Niatra API",
    version="0.2.0",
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
