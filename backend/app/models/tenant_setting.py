from datetime import datetime
from decimal import Decimal
from typing import Optional

from sqlalchemy import Boolean, DateTime, Enum, ForeignKey, Integer, Numeric, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base, _utcnow

DEFAULT_RECEIPT_FOOTER = "Terima kasih atas kepercayaan Anda."

LEGACY_FISH_DOA_FOOTERS = frozenset(
    {
        "terima kasih. garansi ikan (doa) berlaku sesuai kesepakatan saat pengiriman.",
        "garansi ikan (doa) berlaku sesuai kesepakatan saat pengiriman.",
    }
)


def normalize_universal_receipt_footer(note: Optional[str]) -> Optional[str]:
    """Pastikan catatan bawah nota bawaan bersifat universal (hapus teks spesifik DOA ikan)."""
    if note is None:
        return None
    cleaned = note.strip()
    if not cleaned:
        return None
    if cleaned.casefold() in LEGACY_FISH_DOA_FOOTERS:
        return DEFAULT_RECEIPT_FOOTER
    return cleaned


class TenantSetting(Base):
    """Pengaturan kasir, pajak, ukuran struk, catatan bawah struk, dan metode bayar per tenant."""

    __tablename__ = "tenant_settings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    tenant_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("tenants.public_id", ondelete="CASCADE"),
        unique=True,
        nullable=False,
        index=True,
    )

    tax_enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    tax_percent: Mapped[Decimal] = mapped_column(
        Numeric(5, 2), nullable=False, default=Decimal("0.00")
    )
    is_pkp: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    npwp_number: Mapped[Optional[str]] = mapped_column(String(40), nullable=True)
    umkm_final_tax_enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    umkm_final_tax_percent: Mapped[Decimal] = mapped_column(
        Numeric(5, 2), nullable=False, default=Decimal("0.50")
    )

    receipt_paper_size: Mapped[str] = mapped_column(
        Enum("58mm", "80mm", name="receipt_paper_size_enum"),
        nullable=False,
        default="58mm",
    )
    receipt_show_logo: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    receipt_show_whatsapp: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    receipt_header_note: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    receipt_footer_note: Mapped[Optional[str]] = mapped_column(
        Text, nullable=True, default=DEFAULT_RECEIPT_FOOTER
    )

    pay_cash_enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    pay_transfer_enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    pay_qris_enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    pay_tempo_enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)

    qris_image_path: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=_utcnow, onupdate=_utcnow
    )
