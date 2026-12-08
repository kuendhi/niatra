from datetime import date
from typing import Callable, Dict, List, Optional

from fastapi import APIRouter, Body, Depends, File, HTTPException, Query, Request, UploadFile, status
from sqlalchemy import or_, select
from sqlalchemy.orm import Session, selectinload

from app.core.database import get_db
from app.middlewares.auth_guard import get_current_user
from app.models.customer_invoice import CustomerInvoice
from app.models.customer_recurring import Customer
from app.models.user import User
from app.schemas.auth_schema import SignerInfoResponse
from app.schemas.invoice_schema import (
    BillingMode,
    CustomerInvoiceCreate,
    CustomerInvoiceImportResponse,
    CustomerInvoiceListResponse,
    CustomerInvoicePayPayload,
    CustomerInvoiceProcessRecurringPayload,
    CustomerInvoiceProcessRecurringResponse,
    CustomerInvoiceResponse,
    CustomerInvoiceSummaryResponse,
    CustomerInvoiceUpdate,
    InvoiceStatus,
    PriceEstimateCreate,
    PriceEstimateListResponse,
    PriceEstimateMarkConvertedPayload,
    PriceEstimateResponse,
    RecurringFrequency,
)
from app.services.entitlement_service import get_effective_permissions
from app.services.invoice_import_service import (
    MAX_INVOICE_IMPORT_BYTES,
    import_customer_invoices_from_bytes,
)
from app.services.invoice_service import (
    build_payment_account_public_map,
    create_customer_invoice,
    get_customer_invoice_summary,
    pay_customer_invoice,
    process_due_recurring_invoices,
    serialize_customer_invoice,
    update_customer_invoice,
)
from app.services.pos_finance_helpers import (
    client_ip,
    load_tenant_signer_context,
    require_user_tenant_id,
    resolve_signer_from_loaded,
    resolve_tenant_signer,
)
from app.services.price_estimate_service import (
    create_price_estimate,
    delete_price_estimate,
    get_price_estimate_detail,
    list_price_estimates,
    mark_price_estimate_converted,
)

router = APIRouter(prefix="/api/v1/invoices", tags=["CustomerInvoices"])


def _require_invoice_permission(action: str) -> Callable[..., User]:
    """Izinkan akses tagihan pelanggan bagi user berhak pada modul 'pos' ATAU 'finance_sak'."""
    action_key = f"can_{action}" if not action.startswith("can_") else action

    def checker(
        current_user: User = Depends(get_current_user),
        db: Session = Depends(get_db),
    ) -> User:
        if current_user.role in ("superadmin", "owner"):
            return current_user
        perms, _ = get_effective_permissions(db, current_user)
        has_pos = bool(perms.get("pos", {}).get(action_key, False))
        has_fin = bool(perms.get("finance_sak", {}).get(action_key, False))
        if not (has_pos or has_fin):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Peran Anda tidak memiliki izin mengelola tagihan pelanggan.",
            )
        return current_user

    return checker


@router.get("/summary", response_model=CustomerInvoiceSummaryResponse)
def get_invoices_summary_endpoint(
    current_user: User = Depends(_require_invoice_permission("view")),
    db: Session = Depends(get_db),
) -> CustomerInvoiceSummaryResponse:
    tenant_id = require_user_tenant_id(current_user)
    return get_customer_invoice_summary(db, tenant_id=tenant_id)


@router.post("/process-recurring", response_model=CustomerInvoiceProcessRecurringResponse)
def process_recurring_invoices_endpoint(
    request: Request,
    payload: Optional[CustomerInvoiceProcessRecurringPayload] = Body(default=None),
    current_user: User = Depends(_require_invoice_permission("create_edit")),
    db: Session = Depends(get_db),
) -> CustomerInvoiceProcessRecurringResponse:
    tenant_id = require_user_tenant_id(current_user)
    cutoff = payload.as_of_date if payload is not None else None
    return process_due_recurring_invoices(
        db,
        tenant_id=tenant_id,
        current_user=current_user,
        as_of_date=cutoff,
        ip_address=client_ip(request),
    )


@router.get("", response_model=CustomerInvoiceListResponse)
def list_customer_invoices_endpoint(
    status_filter: Optional[InvoiceStatus] = Query(default=None, alias="status"),
    billing_mode: Optional[str] = Query(default=None),
    start_date: Optional[date] = Query(default=None),
    end_date: Optional[date] = Query(default=None),
    q: Optional[str] = Query(default=None, max_length=120),
    limit: int = Query(default=100, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    current_user: User = Depends(_require_invoice_permission("view")),
    db: Session = Depends(get_db),
) -> CustomerInvoiceListResponse:
    tenant_id = require_user_tenant_id(current_user)
    stmt = (
        select(CustomerInvoice)
        .options(
            selectinload(CustomerInvoice.items),
            selectinload(CustomerInvoice.payments),
        )
        .where(CustomerInvoice.tenant_id == tenant_id)
    )
    if status_filter is not None:
        stmt = stmt.where(CustomerInvoice.status == status_filter)
    if billing_mode in ("one_time", "recurring"):
        stmt = stmt.where(CustomerInvoice.billing_mode == billing_mode)
    if start_date is not None:
        stmt = stmt.where(CustomerInvoice.invoice_date >= start_date)
    if end_date is not None:
        stmt = stmt.where(CustomerInvoice.invoice_date <= end_date)
    if q and q.strip():
        like = f"%{q.strip()}%"
        matching_cust_ids = db.execute(
            select(Customer.id).where(
                Customer.tenant_id == tenant_id,
                or_(
                    Customer.name.ilike(like),
                    Customer.whatsapp.ilike(like),
                ),
            )
        ).scalars().all()
        if matching_cust_ids:
            stmt = stmt.where(
                or_(
                    CustomerInvoice.invoice_no.ilike(like),
                    CustomerInvoice.notes.ilike(like),
                    CustomerInvoice.customer_id.in_(matching_cust_ids),
                )
            )
        else:
            stmt = stmt.where(
                or_(
                    CustomerInvoice.invoice_no.ilike(like),
                    CustomerInvoice.notes.ilike(like),
                )
            )

    rows = db.execute(
        stmt.order_by(CustomerInvoice.invoice_date.desc(), CustomerInvoice.id.desc())
    ).scalars().all()
    total_count = len(rows)
    sliced = rows[offset : offset + limit]

    cust_ids = {r.customer_id for r in sliced}
    cust_map: Dict[int, Customer] = {}
    if cust_ids:
        cust_map = {
            c.id: c
            for c in db.execute(
                select(Customer).where(
                    Customer.tenant_id == tenant_id,
                    Customer.id.in_(cust_ids),
                )
            )
            .scalars()
            .all()
        }

    account_pub_map = build_payment_account_public_map(db, tenant_id, sliced)
    signer_ctx = load_tenant_signer_context(
        db,
        tenant_id,
        [int(r.created_by) for r in sliced if r.created_by is not None],
    )
    serialized: List[CustomerInvoiceResponse] = [
        serialize_customer_invoice(
            row,
            customer=cust_map.get(row.customer_id),
            account_pub_map=account_pub_map,
            signer_info=SignerInfoResponse(
                **resolve_signer_from_loaded(
                    tenant_id=tenant_id,
                    tenant=signer_ctx["tenant"],
                    owner_user=signer_ctx["owner"],
                    staff_user=(
                        signer_ctx["users"].get(int(row.created_by))
                        if row.created_by is not None
                        else None
                    ),
                    doc_type="customer_invoice",
                    doc_number=row.invoice_no,
                    doc_public_id=row.public_id,
                    doc_date=row.invoice_date.isoformat(),
                    branch_id=row.branch_id,
                )
            ),
        )
        for row in sliced
    ]
    return CustomerInvoiceListResponse(items=serialized, total_count=total_count)


@router.post("/import", response_model=CustomerInvoiceImportResponse)
async def import_customer_invoices_endpoint(
    request: Request,
    file: UploadFile = File(...),
    dry_run: bool = Query(default=False),
    default_billing_mode: BillingMode = Query(default="recurring"),
    default_recurring_frequency: RecurringFrequency = Query(default="monthly"),
    default_invoice_date: Optional[date] = Query(default=None),
    current_user: User = Depends(_require_invoice_permission("create_edit")),
    db: Session = Depends(get_db),
) -> CustomerInvoiceImportResponse:
    """Impor massal tagihan/invoice anggota (.csv / .xlsx / .json) dari UI web secara idempoten + Jurnal SAK."""
    tenant_id = require_user_tenant_id(current_user)
    filename = (file.filename or "").strip()
    lower_name = filename.lower()
    if not (
        lower_name.endswith(".csv")
        or lower_name.endswith(".xlsx")
        or lower_name.endswith(".json")
    ):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Format file impor wajib .csv, .xlsx (Excel), atau .json.",
        )

    raw_bytes = await file.read()
    if not raw_bytes:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="File yang diunggah kosong.",
        )
    if len(raw_bytes) > MAX_INVOICE_IMPORT_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="Ukuran file impor maksimal 5 MB.",
        )

    try:
        return import_customer_invoices_from_bytes(
            db,
            raw_bytes=raw_bytes,
            filename=filename,
            tenant_id=tenant_id,
            current_user=current_user,
            dry_run=dry_run,
            default_billing_mode=default_billing_mode,
            default_recurring_frequency=default_recurring_frequency,
            default_invoice_date=default_invoice_date,
            ip_address=client_ip(request),
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc


@router.get("/estimates", response_model=PriceEstimateListResponse)
def list_price_estimates_endpoint(
    q: Optional[str] = Query(default=None, max_length=120),
    limit: int = Query(default=100, ge=1, le=300),
    current_user: User = Depends(_require_invoice_permission("view")),
    db: Session = Depends(get_db),
) -> PriceEstimateListResponse:
    tenant_id = require_user_tenant_id(current_user)
    return list_price_estimates(db, tenant_id=tenant_id, q=q, limit=limit)


@router.post(
    "/estimates",
    response_model=PriceEstimateResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_price_estimate_endpoint(
    request: Request,
    payload: PriceEstimateCreate,
    current_user: User = Depends(_require_invoice_permission("create_edit")),
    db: Session = Depends(get_db),
) -> PriceEstimateResponse:
    tenant_id = require_user_tenant_id(current_user)
    return create_price_estimate(
        db,
        tenant_id=tenant_id,
        current_user=current_user,
        payload=payload,
        ip_address=client_ip(request),
    )


@router.get("/estimates/{estimate_public_id}", response_model=PriceEstimateResponse)
def get_price_estimate_detail_endpoint(
    estimate_public_id: str,
    current_user: User = Depends(_require_invoice_permission("view")),
    db: Session = Depends(get_db),
) -> PriceEstimateResponse:
    tenant_id = require_user_tenant_id(current_user)
    return get_price_estimate_detail(
        db,
        tenant_id=tenant_id,
        estimate_public_id=estimate_public_id,
    )


@router.patch(
    "/estimates/{estimate_public_id}/mark-converted",
    response_model=PriceEstimateResponse,
)
def mark_price_estimate_converted_endpoint(
    estimate_public_id: str,
    request: Request,
    payload: PriceEstimateMarkConvertedPayload,
    current_user: User = Depends(_require_invoice_permission("create_edit")),
    db: Session = Depends(get_db),
) -> PriceEstimateResponse:
    tenant_id = require_user_tenant_id(current_user)
    return mark_price_estimate_converted(
        db,
        tenant_id=tenant_id,
        current_user=current_user,
        estimate_public_id=estimate_public_id,
        invoice_public_id=payload.invoice_public_id,
        invoice_no=payload.invoice_no,
        ip_address=client_ip(request),
    )


@router.delete(
    "/estimates/{estimate_public_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def delete_price_estimate_endpoint(
    estimate_public_id: str,
    request: Request,
    current_user: User = Depends(_require_invoice_permission("create_edit")),
    db: Session = Depends(get_db),
) -> None:
    tenant_id = require_user_tenant_id(current_user)
    delete_price_estimate(
        db,
        tenant_id=tenant_id,
        current_user=current_user,
        estimate_public_id=estimate_public_id,
        ip_address=client_ip(request),
    )


@router.get("/{public_id}", response_model=CustomerInvoiceResponse)
def get_customer_invoice_detail_endpoint(
    public_id: str,
    current_user: User = Depends(_require_invoice_permission("view")),
    db: Session = Depends(get_db),
) -> CustomerInvoiceResponse:
    tenant_id = require_user_tenant_id(current_user)
    invoice = db.execute(
        select(CustomerInvoice)
        .options(
            selectinload(CustomerInvoice.items),
            selectinload(CustomerInvoice.payments),
        )
        .where(
            CustomerInvoice.tenant_id == tenant_id,
            CustomerInvoice.public_id == public_id,
        )
    ).scalar_one_or_none()
    if invoice is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Tagihan pelanggan tidak ditemukan pada outlet/vendor Anda.",
        )
    customer = db.execute(
        select(Customer).where(
            Customer.tenant_id == tenant_id,
            Customer.id == invoice.customer_id,
        )
    ).scalar_one_or_none()
    account_pub_map = build_payment_account_public_map(db, tenant_id, [invoice])
    inv_signer = SignerInfoResponse(
        **resolve_tenant_signer(
            db,
            tenant_id,
            staff_user_id=invoice.created_by,
            doc_type="customer_invoice",
            doc_number=invoice.invoice_no,
            doc_public_id=invoice.public_id,
            doc_date=invoice.invoice_date.isoformat(),
            branch_id=invoice.branch_id,
        )
    )
    return serialize_customer_invoice(
        invoice,
        customer=customer,
        account_pub_map=account_pub_map,
        signer_info=inv_signer,
    )


@router.post("", response_model=CustomerInvoiceResponse, status_code=status.HTTP_201_CREATED)
def create_customer_invoice_endpoint(
    request: Request,
    payload: CustomerInvoiceCreate,
    current_user: User = Depends(_require_invoice_permission("create_edit")),
    db: Session = Depends(get_db),
) -> CustomerInvoiceResponse:
    tenant_id = require_user_tenant_id(current_user)
    return create_customer_invoice(
        db,
        tenant_id=tenant_id,
        current_user=current_user,
        payload=payload,
        ip_address=client_ip(request),
    )


@router.put("/{public_id}", response_model=CustomerInvoiceResponse)
@router.patch("/{public_id}", response_model=CustomerInvoiceResponse)
def update_customer_invoice_endpoint(
    public_id: str,
    request: Request,
    payload: CustomerInvoiceUpdate,
    current_user: User = Depends(_require_invoice_permission("create_edit")),
    db: Session = Depends(get_db),
) -> CustomerInvoiceResponse:
    tenant_id = require_user_tenant_id(current_user)
    return update_customer_invoice(
        db,
        tenant_id=tenant_id,
        current_user=current_user,
        invoice_public_id=public_id,
        payload=payload,
        ip_address=client_ip(request),
    )


@router.patch("/{public_id}/pay", response_model=CustomerInvoiceResponse)
def pay_customer_invoice_endpoint(
    public_id: str,
    request: Request,
    payload: CustomerInvoicePayPayload,
    current_user: User = Depends(_require_invoice_permission("create_edit")),
    db: Session = Depends(get_db),
) -> CustomerInvoiceResponse:
    tenant_id = require_user_tenant_id(current_user)
    return pay_customer_invoice(
        db,
        tenant_id=tenant_id,
        current_user=current_user,
        invoice_public_id=public_id,
        payload=payload,
        ip_address=client_ip(request),
    )
