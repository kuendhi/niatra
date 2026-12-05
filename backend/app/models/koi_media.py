from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base, _utcnow

if TYPE_CHECKING:
    from app.models.koi_item import KoiItem


class KoiMedia(Base):
    """Foto koi terkompresi WebP (< 150 KB), maksimal 4 foto per ikan."""

    __tablename__ = "koi_media"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    tenant_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("tenants.public_id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    koi_item_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("koi_items.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    file_path: Mapped[str] = mapped_column(String(255), nullable=False)
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    is_primary: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=_utcnow
    )

    koi_item: Mapped["KoiItem"] = relationship("KoiItem", back_populates="media")
