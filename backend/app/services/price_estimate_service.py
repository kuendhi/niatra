from datetime import date
from decimal import Decimal, ROUND_HALF_UP
from typing import Any, Dict, List, Optional

from fastapi import HTTPException, status
from sqlalchemy import or_, select
from sqlalchemy.orm import Session, selectinload

from app.models.customer_invoice import CustomerInvoice
from app.models.price_estimate import PriceEstimate, PriceEstimateItem
from app.models.user import User
from app.schemas.auth_schema import SignerInfoResponse
from app.schemas.invoice_schema import (
    PriceEstimateCreate,
    PriceEstimateItemResponse,
    PriceEstimateListResponse,
    PriceEstimateResponse,
)
from app.services.accounting_service import MONEY_QUANT, ZERO_MONEY, to_decimal
from app.services.audit_service import log_audit
from app.services.pos_finance_helpers import (
    load_tenant_signer_context,
    resolve_signer_from_loaded,
    resolve_tenant_branch,
    resolve_tenant_signer,
)
from app.services.security_utils import ensure_utc, utcnow, wib_today


def _q2(value: Decimal) -> Decimal:
    return value.quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)


def _next_estimate_no(db: Session, tenant_id: str, est_date: date) -> str:
    prefix = f"EST-{est_date.strftime('%Y%m%d')}-"
    existing_nos = db.execute(
        select(PriceEstimate.estimate_no).where(
            PriceEstimate.tenant_id == tenant_id,
            PriceEstimate.estimate_no.like(f"{prefix}%"),
        )
    ).scalars().all()
    max_seq = 0
    for code in existing_nos:
        tail = str(code)[len(prefix) :]
        if tail.isdigit():
            val = int(tail)
            if val > max_seq:
                max_seq = val
    return f"{prefix}{max_seq + 1:04d}"


def serialize_price_estimate(
    est: PriceEstimate,
    *,
    signer_info: Optional[Dict[str, Any]] = None,
) -> PriceEstimateResponse:
    return PriceEstimateResponse(
        public_id=est.public_id,
        branch_id=est.branch_id,
        estimate_no=est.estimate_no,
        recipient_name=est.recipient_name,
        recipient_whatsapp=est.recipient_whatsapp,
        estimate_date=est.estimate_date,
        valid_until=est.valid_until,
        total_amount=_q2(to_decimal(est.total_amount)),
        notes=est.notes,
        status=est.status if est.status in ("draft", "converted") else "draft",  # type: ignore[arg-type]
        converted_invoice_public_id=est.converted_invoice_public_id,
        converted_invoice_no=est.converted_invoice_no,
        created_at=ensure_utc(est.created_at) or utcnow(),
        items=[
            PriceEstimateItemResponse(
                id=it.id,
                item_name=it.item_name,
                item_notes=it.item_notes,
                item_type=it.item_type,  # type: ignore[arg-type]
                qty=_q2(to_decimal(it.qty)),
                unit=it.unit,
                unit_price=_q2(to_decimal(it.unit_price)),
                subtotal=_q2(to_decimal(it.subtotal)),
            )
            for it in (est.items or [])
        ],
        signer_info=SignerInfoResponse(**signer_info) if signer_info else None,
    )


def create_price_estimate(
    db: Session,
    *,
    tenant_id: str,
    current_user: User,
    payload: PriceEstimateCreate,
    ip_address: Optional[str] = None,
) -> PriceEstimateResponse:
    """
    Simpan dokumen Perkiraan Harga / Penawaran untuk klien.
    PENTING: Tidak membuat pelanggan otomatis, tidak memotong stok, dan tidak mencatat jurnal SAK.
    """
    branch = resolve_tenant_branch(db, tenant_id, current_user, payload.branch_id)
    est_date = payload.estimate_date or wib_today()
    clean_recipient = (payload.recipient_name or "").strip()[:120] or None
    clean_wa = (payload.recipient_whatsapp or "").strip()[:30] or None
    clean_notes = (payload.notes or "").strip()[:1000] or None

    built_items: List[PriceEstimateItem] = []
    total_amount = ZERO_MONEY
    for item_in in payload.items:
        qty_dec = _q2(to_decimal(item_in.qty))
        price_dec = _q2(to_decimal(item_in.unit_price))
        sub_dec = _q2(qty_dec * price_dec)
        total_amount = _q2(total_amount + sub_dec)
        built_items.append(
            PriceEstimateItem(
                tenant_id=tenant_id,
                item_name=item_in.item_name.strip()[:150],
                item_notes=(item_in.item_notes or "").strip()[:500] or None,
                item_type=item_in.item_type,
                qty=qty_dec,
                unit=item_in.unit.strip()[:30] or "unit",
                unit_price=price_dec,
                subtotal=sub_dec,
            )
        )

    if total_amount <= ZERO_MONEY:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Total nominal perkiraan harga wajib lebih besar dari Rp 0.",
        )

    est_no = _next_estimate_no(db, tenant_id, est_date)
    est = PriceEstimate(
        tenant_id=tenant_id,
        branch_id=branch.public_id,
        estimate_no=est_no,
        recipient_name=clean_recipient,
        recipient_whatsapp=clean_wa,
        estimate_date=est_date,
        valid_until=payload.valid_until,
        total_amount=total_amount,
        notes=clean_notes,
        status="draft",
        created_by=current_user.id,
        items=built_items,
    )
    db.add(est)
    db.flush()

    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=tenant_id,
        action="price_estimate_created",
        entity_type="price_estimate",
        entity_public_id=est.public_id,
        after_data={
            "estimate_no": est.estimate_no,
            "recipient_name": est.recipient_name,
            "total_amount": str(est.total_amount),
            "non_sak": True,
        },
        ip_address=ip_address,
    )
    db.commit()
    db.refresh(est)
    signer = resolve_tenant_signer(
        db,
        tenant_id,
        staff_user=current_user,
        doc_type="price_estimate",
        doc_number=est.estimate_no,
        doc_public_id=est.public_id,
        doc_date=est.estimate_date.isoformat(),
        branch_id=est.branch_id,
        branch_name=branch.name,
    )
    return serialize_price_estimate(est, signer_info=signer)


def list_price_estimates(
    db: Session,
    *,
    tenant_id: str,
    q: Optional[str] = None,
    limit: int = 100,
) -> PriceEstimateListResponse:
    stmt = (
        select(PriceEstimate)
        .options(selectinload(PriceEstimate.items))
        .where(PriceEstimate.tenant_id == tenant_id)
    )
    if q and q.strip():
        like = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(
                PriceEstimate.estimate_no.ilike(like),
                PriceEstimate.recipient_name.ilike(like),
                PriceEstimate.recipient_whatsapp.ilike(like),
                PriceEstimate.notes.ilike(like),
            )
        )
    rows = (
        db.execute(
            stmt.order_by(PriceEstimate.estimate_date.desc(), PriceEstimate.id.desc())
            .limit(max(1, min(limit, 300)))
        )
        .scalars()
        .all()
    )
    ctx = load_tenant_signer_context(
        db,
        tenant_id,
        [int(r.created_by) for r in rows if getattr(r, "created_by", None) is not None],
    )
    serialized = [
        serialize_price_estimate(
            r,
            signer_info=resolve_signer_from_loaded(
                tenant_id=tenant_id,
                tenant=ctx["tenant"],
                owner_user=ctx["owner"],
                staff_user=(
                    ctx["users"].get(int(r.created_by))
                    if getattr(r, "created_by", None) is not None
                    else None
                ),
                doc_type="price_estimate",
                doc_number=r.estimate_no,
                doc_public_id=r.public_id,
                doc_date=r.estimate_date.isoformat(),
                branch_id=r.branch_id,
            ),
        )
        for r in rows
    ]
    return PriceEstimateListResponse(items=serialized, total_count=len(serialized))


def get_price_estimate_detail(
    db: Session,
    *,
    tenant_id: str,
    estimate_public_id: str,
) -> PriceEstimateResponse:
    est = db.execute(
        select(PriceEstimate)
        .options(selectinload(PriceEstimate.items))
        .where(
            PriceEstimate.tenant_id == tenant_id,
            PriceEstimate.public_id == estimate_public_id,
        )
    ).scalar_one_or_none()
    if est is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Dokumen Perkiraan Harga tidak ditemukan pada outlet Anda.",
        )
    signer = resolve_tenant_signer(
        db,
        tenant_id,
        staff_user_id=getattr(est, "created_by", None),
        doc_type="price_estimate",
        doc_number=est.estimate_no,
        doc_public_id=est.public_id,
        doc_date=est.estimate_date.isoformat(),
        branch_id=est.branch_id,
    )
    return serialize_price_estimate(est, signer_info=signer)


def mark_price_estimate_converted(
    db: Session,
    *,
    tenant_id: str,
    current_user: User,
    estimate_public_id: str,
    invoice_public_id: str,
    invoice_no: Optional[str] = None,
    ip_address: Optional[str] = None,
) -> PriceEstimateResponse:
    est = db.execute(
        select(PriceEstimate)
        .options(selectinload(PriceEstimate.items))
        .where(
            PriceEstimate.tenant_id == tenant_id,
            PriceEstimate.public_id == estimate_public_id,
        )
    ).scalar_one_or_none()
    if est is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Dokumen Perkiraan Harga tidak ditemukan pada outlet Anda.",
        )

    inv = db.execute(
        select(CustomerInvoice).where(
            CustomerInvoice.tenant_id == tenant_id,
            CustomerInvoice.public_id == invoice_public_id.strip(),
        )
    ).scalar_one_or_none()
    if inv is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Kuitansi tujuan konversi tidak ditemukan pada outlet Anda.",
        )

    est.status = "converted"
    est.converted_invoice_public_id = inv.public_id
    est.converted_invoice_no = (invoice_no or inv.invoice_no or "").strip()[:50] or inv.invoice_no

    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=tenant_id,
        action="price_estimate_converted",
        entity_type="price_estimate",
        entity_public_id=est.public_id,
        after_data={
            "estimate_no": est.estimate_no,
            "converted_invoice_public_id": inv.public_id,
            "converted_invoice_no": est.converted_invoice_no,
        },
        ip_address=ip_address,
    )
    db.commit()
    db.refresh(est)
    signer = resolve_tenant_signer(
        db,
        tenant_id,
        staff_user_id=getattr(est, "created_by", None) or current_user.id,
        doc_type="price_estimate",
        doc_number=est.estimate_no,
        doc_public_id=est.public_id,
        doc_date=est.estimate_date.isoformat(),
        branch_id=est.branch_id,
    )
    return serialize_price_estimate(est, signer_info=signer)


def delete_price_estimate(
    db: Session,
    *,
    tenant_id: str,
    current_user: User,
    estimate_public_id: str,
    ip_address: Optional[str] = None,
) -> None:
    est = db.execute(
        select(PriceEstimate).where(
            PriceEstimate.tenant_id == tenant_id,
            PriceEstimate.public_id == estimate_public_id,
        )
    ).scalar_one_or_none()
    if est is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Dokumen Perkiraan Harga tidak ditemukan pada outlet Anda.",
        )

    est_no = est.estimate_no
    db.delete(est)
    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=tenant_id,
        action="price_estimate_deleted",
        entity_type="price_estimate",
        entity_public_id=estimate_public_id,
        after_data={"estimate_no": est_no},
        ip_address=ip_address,
    )
    db.commit()
