from functools import lru_cache
from pathlib import Path
from typing import List, Optional
from urllib.parse import quote_plus
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Konfigurasi aplikasi Niatra berbasis environment (.env)."""

    APP_NAME: str = "Niatra"
    APP_ENV: str = "local"
    APP_URL: str = "https://nuhago.id/niatra"
    AUTO_MIGRATE_ON_STARTUP: bool = True

    DB_HOST: str = "127.0.0.1"
    DB_PORT: int = 3306
    DB_USER: str = "root"
    DB_PASS: str = ""
    DB_NAME: str = "niatra_db"

    JWT_SECRET_KEY: str
    SECRET_KEY: Optional[str] = None
    INTEGRATION_ENCRYPTION_KEY: Optional[str] = None
    SIGNATURE_QR_SECRET_KEY: Optional[str] = None
    JWT_ACCESS_MINUTES: int = 15
    JWT_REFRESH_DAYS: int = 7
    CORS_ORIGINS: str = (
        "https://nuhago.id,http://localhost:5173,http://127.0.0.1:5173,http://localhost"
    )
    # Batas umum per IP untuk endpoint tanpa limit khusus. Dinaikkan dari
    # 60/menit (TASK_130) agar burst normal pasca-login tidak mudah memicu 429;
    # endpoint sensitif tetap dibatasi decorator yang lebih ketat per endpoint.
    RATE_LIMIT_DEFAULT: str = "180/minute"
    SUPERADMIN_IDENTIFIER: Optional[str] = "superadmin@nuha.go.id"
    SUPERADMIN_PASSWORD: Optional[str] = None
    SUPERADMIN_PIN: Optional[str] = None
    DEMO_OWNER_IDENTIFIER: Optional[str] = None
    DEMO_OWNER_PASSWORD: Optional[str] = None
    DEMO_OWNER_PIN: Optional[str] = None
    DEFAULT_MIGRATION_PIN: str = "123456"

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @property
    def sqlalchemy_database_url(self) -> str:
        """Bangun DSN SQLAlchemy PyMySQL secara aman."""
        user = quote_plus(self.DB_USER)
        password = quote_plus(self.DB_PASS)
        auth = f"{user}:{password}" if self.DB_PASS else user
        return (
            f"mysql+pymysql://{auth}@{self.DB_HOST}:{self.DB_PORT}/{self.DB_NAME}"
            "?charset=utf8mb4"
        )

    @property
    def cors_origin_list(self) -> List[str]:
        """Daftar origin CORS eksplisit yang diizinkan."""
        return [origin.strip() for origin in self.CORS_ORIGINS.split(",") if origin.strip()]

    @property
    def is_production(self) -> bool:
        return self.APP_ENV.lower() == "production"

    @property
    def UPLOAD_ROOT(self) -> Path:
        root = (Path(__file__).resolve().parent.parent.parent / "uploads").resolve()
        root.mkdir(parents=True, exist_ok=True)
        return root


@lru_cache
def get_settings() -> Settings:
    return Settings()
