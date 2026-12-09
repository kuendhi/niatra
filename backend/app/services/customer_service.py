from typing import Optional, Tuple

from fastapi import HTTPException, status
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.models.customer_recurring import Customer
from app.services.audit_service import log_audit

GENERIC_BUYER_NAMES = frozenset(
    {
        "",
        "-",
        "umum",
        "pelanggan umum",
        "pembeli umum",
        "pembeli langsung",
        "walk-in",
        "walk in",
        "walk-in customer",
        "walk in customer",
        "guest",
        "anonim",
        "tanpa nama",
        "tunai",
        "cash",
    }
)


def normalize_customer_name(raw: Optional[str]) -> str:
    """Rapikan spasi dan huruf kecil untuk pencocokan anti-duplikat pelanggan per tenant."""
    return " ".join((raw or "").strip().lower().split())[:150]


def clean_customer_display_name(raw: Optional[str]) -> str:
    """Rapikan spasi berlebih nama pelanggan sambil mempertahankan kapitalisasi tampilan."""
    return " ".join((raw or "").strip().split())[:120]


def is_customer_profile_incomplete(cust: Customer) -> bool:
    """Bernilai True jika member baru punya nama saja dan belum dilengkapi kontak/usaha/alamat."""
    has_wa = bool(cust.whatsapp and cust.whatsapp.strip())
    has_email = bool(cust.email and cust.email.strip())
    has_address = bool(cust.address and cust.address.strip())
    has_company = bool(cust.company_name and cust.company_name.strip())
    return not (has_wa or has_email or has_address or has_company)


def resolve_or_create_tenant_customer(
    db: Session,
    *,
    tenant_id: str,
    branch_id: str,
    customer_id: Optional[str] = None,
    customer_name: Optional[str] = None,
    user_id: Optional[int] = None,
    ip_address: Optional[str] = None,
) -> Tuple[Optional[Customer], str]:
    """
    Selesaikan atau otomatis daftarkan member pelanggan per tenant secara anti-duplikat.
    Mengembalikan pasangan (Customer | None, display_customer_name).
    """
    clean_pub_id = (customer_id or "").strip()
    if clean_pub_id:
        existing_by_id = db.execute(
            select(Customer).where(
                Customer.tenant_id == tenant_id,
                Customer.public_id == clean_pub_id,
            )
        ).scalar_one_or_none()
        if existing_by_id is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Data pelanggan tidak ditemukan pada tenant Anda.",
            )
        if not existing_by_id.is_active:
            existing_by_id.is_active = True
        return existing_by_id, existing_by_id.name

    display_name = clean_customer_display_name(customer_name)
    norm_name = normalize_customer_name(display_name)
    if len(norm_name) < 2 or norm_name in GENERIC_BUYER_NAMES:
        return None, (display_name or "Pelanggan Umum")

    existing_by_name = db.execute(
        select(Customer)
        .where(
            Customer.tenant_id == tenant_id,
            or_(
                Customer.normalized_name == norm_name,
                func.lower(func.trim(Customer.name)) == norm_name,
            ),
        )
        .order_by(Customer.is_active.desc(), Customer.id.asc())
        .limit(1)
    ).scalar_one_or_none()

    if existing_by_name is not None:
        if not existing_by_name.normalized_name:
            existing_by_name.normalized_name = norm_name
        if not existing_by_name.is_active:
            existing_by_name.is_active = True
        return existing_by_name, existing_by_name.name

    created = Customer(
        tenant_id=tenant_id,
        branch_id=branch_id,
        name=display_name,
        normalized_name=norm_name,
        company_name=None,
        whatsapp=None,
        email=None,
        address=None,
        city=None,
        notes=None,
        is_active=True,
    )
    db.add(created)
    db.flush()

    log_audit(
        db,
        user_id=user_id,
        tenant_id=tenant_id,
        action="customer_auto_registered",
        entity_type="customer",
        entity_public_id=created.public_id,
        after_data={
            "name": created.name,
            "normalized_name": created.normalized_name,
            "branch_id": created.branch_id,
        },
        ip_address=ip_address,
    )
    return created, created.name
