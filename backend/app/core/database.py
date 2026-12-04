import uuid
from datetime import datetime, timezone
from typing import Generator, Generic, Optional, Type, TypeVar

from sqlalchemy import DateTime, String, create_engine, select
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column, sessionmaker

from app.core.config import get_settings

settings = get_settings()

engine = create_engine(
    settings.sqlalchemy_database_url,
    pool_pre_ping=True,
    pool_recycle=1800,
    echo=False,
    future=True,
)

SessionLocal = sessionmaker(
    autocommit=False,
    autoflush=False,
    bind=engine,
    class_=Session,
)


class Base(DeclarativeBase):
    """Base declarative SQLAlchemy untuk seluruh model Niatra."""
    pass


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def generate_uuid() -> str:
    return str(uuid.uuid4())


class TenantMixin:
    """Mixin wajib untuk seluruh entitas bisnis multi-tenant (anti-IDOR)."""

    public_id: Mapped[str] = mapped_column(
        String(36),
        unique=True,
        nullable=False,
        default=generate_uuid,
        index=True,
    )
    tenant_id: Mapped[str] = mapped_column(
        String(36),
        nullable=False,
        index=True,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=_utcnow,
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=_utcnow,
        onupdate=_utcnow,
    )


ModelT = TypeVar("ModelT", bound=TenantMixin)


class TenantScopedRepository(Generic[ModelT]):
    """Base repository yang memaksa filter tenant_id dari sesi server."""

    def __init__(self, db: Session, model: Type[ModelT], session_tenant_id: str) -> None:
        if not session_tenant_id:
            raise ValueError("session_tenant_id wajib diisi untuk isolasi tenant.")
        self.db = db
        self.model = model
        self.session_tenant_id = session_tenant_id

    def base_query(self):
        return select(self.model).where(self.model.tenant_id == self.session_tenant_id)

    def get_by_public_id(self, public_id: str) -> Optional[ModelT]:
        stmt = self.base_query().where(self.model.public_id == public_id)
        return self.db.execute(stmt).scalar_one_or_none()


def get_db() -> Generator[Session, None, None]:
    """Dependency sesi database per request."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
