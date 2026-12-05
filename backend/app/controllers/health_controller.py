from typing import Dict

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.middlewares.security import limiter

router = APIRouter(tags=["Health"])


@router.get("/health")
@router.get("/api/v1/health")
@limiter.limit("60/minute")
def quick_health_check(request: Request) -> Dict[str, str]:
    """Endpoint publik super ringan untuk cek ketersediaan layanan tanpa query berat."""
    _ = request
    return {
        "status": "ok",
        "service": "niatra",
        "app": "Niatra",
    }


@router.get("/api/health")
@limiter.limit("30/minute")
def health_check(request: Request, db: Session = Depends(get_db)) -> Dict[str, str]:
    """Periksa status aplikasi dan koneksi database MySQL/MariaDB."""
    _ = request
    try:
        db.execute(text("SELECT 1"))
    except SQLAlchemyError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Koneksi database gagal.",
        ) from exc

    return {
        "app": "Niatra",
        "service": "niatra",
        "status": "ok",
        "database": "connected",
    }
