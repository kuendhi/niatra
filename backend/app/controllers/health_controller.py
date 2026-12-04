from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.middlewares.security import limiter

router = APIRouter(prefix="/api", tags=["Health"])


@router.get("/health")
@limiter.limit("30/minute")
def health_check(request: Request, db: Session = Depends(get_db)) -> dict[str, str]:
    """Periksa status aplikasi dan koneksi database MySQL/MariaDB."""
    try:
        db.execute(text("SELECT 1"))
    except SQLAlchemyError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Koneksi database gagal.",
        ) from exc

    return {
        "app": "Niatra",
        "status": "ok",
        "database": "connected",
    }
