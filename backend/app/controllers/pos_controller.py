import math
import uuid
from datetime import date, datetime, time, timedelta, timezone
from decimal import Decimal, ROUND_CEILING, ROUND_HALF_UP
from typing import Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, selectinload

from app.core.database import TenantScopedRepository, get_db
from app.middlewares.auth_guard import get_current_user, require_permission
from app.services.integration_tester import get_active_payment_gateway_summaries
from app.models.branch import Branch
from app.models.core_operations import InventoryMovement, ReceivablePayment, SalesItem, SalesTransaction
from app.models.customer_recurring import Customer
from app.models.koi_item import KoiItem
from app.models.master_item import MasterItem
from app.models.payment_account import PaymentAccount
from app.models.pond_warehouse import PondWarehouse
from app.models.tenant import Tenant
from app.models.tenant_operation import TenantPackingFee, TenantShippingRate
from app.models.tenant_setting import normalize_universal_receipt_footer
from app.models.user import User
from app.schemas.auth_schema import SignerInfoResponse
from app.schemas.pos_schema import (
    BarcodeLookupMatchItem,
    BarcodeLookupResponse,
    InventoryMovementListResponse,
    InventoryMovementResponse,
    InventoryMovementUpdateBarcodeRequest,
    InventoryMovementUpdateHppRequest,
    InventoryMovementUpdateMarketplaceRequest,
    InventoryStockCardItemResponse,
    InventoryStockCardListResponse,
    InventoryStockInCreate,
    StockLookupItemResponse,
    StockLookupResponse,
    PosBootstrapBranchItem,
    PosBootstrapCatalogItem,
    PosBootstrapPackingFee,
    PosBootstrapPaymentAccount,
    PosBootstrapReceiptSettings,
    PosBootstrapResponse,
    PosBootstrapShippingRate,
    PosBootstrapWarehouseItem,
    PosReturnCreate,
    PosSaleCreate,
    PosSaleDeleteResponse,
    PosSaleItemResponse,
    PosSaleListResponse,
    PosSaleResponse,
    PosSaleUpdate,
    PosVendorInfo,
    SalePaymentMethod,
)
from app.services.accounting_service import (
    ZERO_MONEY,
    create_balanced_journal,
    format_compact_items_summary,
    post_pos_return_journal,
    post_pos_sale_journal,
    reverse_entries_by_reference,
    to_decimal,
)
from app.services.addon_registry_service import (
    BRIDGE_POND_CULTIVATION,
    BRIDGE_WAREHOUSE,
    get_active_bridge_modules,
)
from app.services.audit_service import log_audit
from app.services.barcode_service import (
    detect_barcode_format,
    lookup_tenant_items_by_barcode,
    normalize_barcode_code,
    resolve_movement_barcodes,
)
from app.services.master_item_import_service import normalize_item_name
from app.services.auto_item_registry_service import ensure_transaction_item_registered
from app.services.customer_service import resolve_or_create_tenant_customer
from app.services.entitlement_service import (
    get_effective_permissions,
    is_tenant_marketplace_public_effective,
    require_active_addon_for_action_or_raise,
)
from app.services.inventory_pdf_service import generate_grouped_stock_cards_a4_pdf
from app.services.inventory_service import (
    compute_tenant_stock_cards,
    compute_warehouse_item_available_qty,
    get_or_create_default_warehouse,
    lookup_tenant_stock_items,
    restore_and_clear_movements_by_reference,
)
from app.services.pos_finance_helpers import (
    client_ip,
    get_or_create_tenant_setting,
    get_receipt_template_body,
    get_user_can_view_cost,
    load_tenant_signer_context,
    render_whatsapp_receipt_text,
    require_user_tenant_id,
    resolve_effective_logo_url,
    resolve_payment_account,
    resolve_signer_from_loaded,
    resolve_tenant_branch,
    resolve_tenant_branch_optional,
    resolve_tenant_signer,
)
from app.services.security_utils import ensure_utc, utcnow, wib_today

router = APIRouter(prefix="/api/v1", tags=["POSAndInventory"])

ANTI_LOSS_MIN_MULTIPLIER = Decimal("1.02")
ANTI_LOSS_GENERIC_MESSAGE = (
    "Anti-Rugi aktif: Harga jual atau diskon berada di bawah batas aman keuntungan minimal 2%."
)


def _format_id_rupiah(amount: Decimal) -> str:
    """Format Decimal menjadi string Rupiah pemisah titik tanpa kehilangan akurasi."""
    quantized = amount.quantize(Decimal("0.01"), rounding=ROUND_CEILING)
    whole = int(quantized)
    cents = int((quantized - Decimal(whole)) * Decimal("100"))
    whole_str = f"{whole:,}".replace(",", ".")
    if cents > 0:
        return f"{whole_str},{cents:02d}"
    return whole_str


def validate_anti_loss_margin(
    items_resolved: List[SalesItem],
    subtotal_sales: Decimal,
    discount_amount: Decimal,
    can_view_cost: bool,
) -> None:
    """Validasi otoritatif batas aman keuntungan minimal 2% per item dan total bersih (Anti-Rugi)."""
    total_hpp = ZERO_MONEY
    for item in items_resolved:
        unit_hpp = to_decimal(item.unit_hpp)
        unit_price = to_decimal(item.unit_price)
        total_hpp += to_decimal(item.subtotal_hpp)
        if unit_hpp > ZERO_MONEY:
            min_unit_price = (unit_hpp * ANTI_LOSS_MIN_MULTIPLIER).quantize(
                Decimal("0.01"), rounding=ROUND_CEILING
            )
            if unit_price < min_unit_price:
                detail = (
                    f"Anti-Rugi aktif: Harga jual '{item.item_name}' minimal Rp "
                    f"{_format_id_rupiah(min_unit_price)} (untung minimal 2% dari HPP)."
                    if can_view_cost
                    else ANTI_LOSS_GENERIC_MESSAGE
                )
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                    detail=detail,
                )

    total_hpp = total_hpp.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    dpp_sales = (subtotal_sales - discount_amount).quantize(
        Decimal("0.01"), rounding=ROUND_HALF_UP
    )
    if total_hpp > ZERO_MONEY:
        min_total_sales = (total_hpp * ANTI_LOSS_MIN_MULTIPLIER).quantize(
            Decimal("0.01"), rounding=ROUND_CEILING
        )
        if dpp_sales < min_total_sales:
            detail = (
                f"Anti-Rugi aktif: Diskon terlalu besar, total penjualan bersih minimal Rp "
                f"{_format_id_rupiah(min_total_sales)} (untung minimal 2%)."
                if can_view_cost
                else ANTI_LOSS_GENERIC_MESSAGE
            )
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=detail,
            )


def _next_invoice_number(db: Session, tenant_id: str, sale_day: date) -> str:
    prefix = f"INV-{sale_day.strftime('%Y%m%d')}-"
    last_number = db.execute(
        select(SalesTransaction.invoice_number)
        .where(
            SalesTransaction.tenant_id == tenant_id,
            SalesTransaction.invoice_number.like(f"{prefix}%"),
        )
        .order_by(SalesTransaction.invoice_number.desc())
        .limit(1)
    ).scalar_one_or_none()

    next_seq = 1
    if last_number and last_number.startswith(prefix):
        tail = last_number[len(prefix) :]
        if tail.isdigit():
            next_seq = int(tail) + 1
    return f"{prefix}{next_seq:04d}"


def _resolve_warehouse_for_tenant(
    db: Session,
    tenant_id: str,
    *,
    warehouse_public_id: Optional[str] = None,
    warehouse_id: Optional[int] = None,
) -> Optional[PondWarehouse]:
    if not warehouse_public_id and warehouse_id is None:
        return None
    stmt = select(PondWarehouse).where(PondWarehouse.tenant_id == tenant_id)
    if warehouse_public_id:
        stmt = stmt.where(PondWarehouse.public_id == warehouse_public_id)
    else:
        stmt = stmt.where(PondWarehouse.id == warehouse_id)
    wh = db.execute(stmt).scalar_one_or_none()
    if wh is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Gudang/kolam tidak ditemukan pada farm Anda.",
        )
    return wh


def _build_vendor_info(
    tenant: Optional[Tenant],
    branch: Optional[Branch] = None,
) -> Optional[PosVendorInfo]:
    if tenant is None:
        return None
    vendor_name = (
        f"{tenant.name} — {branch.name}"
        if branch is not None and not branch.is_main and branch.name
        else tenant.name
    )
    vendor_address = (
        (branch.address.strip() if branch and branch.address and branch.address.strip() else None)
        or (
            tenant.farm_address.strip()
            if tenant.farm_address and tenant.farm_address.strip()
            else None
        )
        or (tenant.address.strip() if tenant.address and tenant.address.strip() else None)
    )
    vendor_phone = (
        (tenant.store_whatsapp.strip() if tenant.store_whatsapp and tenant.store_whatsapp.strip() else None)
        or (branch.phone.strip() if branch and branch.phone and branch.phone.strip() else None)
        or (tenant.phone_wa.strip() if tenant.phone_wa and tenant.phone_wa.strip() else None)
    )
    logo_url = resolve_effective_logo_url(tenant, branch)
    return PosVendorInfo(
        name=vendor_name,
        address=vendor_address,
        phone=vendor_phone,
        whatsapp=vendor_phone,
        logo_url=logo_url,
    )


def _to_sale_response(
    sale: SalesTransaction,
    *,
    farm_name: str,
    template_body: str,
    can_view_cost: bool,
    customer_public_id: Optional[str] = None,
    tenant: Optional[Tenant] = None,
    branch: Optional[Branch] = None,
    customer: Optional[Customer] = None,
    signer_info: Optional[SignerInfoResponse] = None,
) -> PosSaleResponse:
    sale_dt = ensure_utc(sale.sale_date) or utcnow()
    created_dt = ensure_utc(sale.created_at) or sale_dt
    shipping_payer_val = getattr(sale, "shipping_payer", "buyer") or "buyer"
    packing_payer_val = getattr(sale, "packing_payer", "buyer") or "buyer"
    has_shipping_val = bool(getattr(sale, "has_shipping", False))
    buyer_packing_fee = (
        sale.packing_fee if packing_payer_val == "buyer" else ZERO_MONEY
    )
    buyer_shipping_fee = (
        sale.shipping_fee if shipping_payer_val == "buyer" else ZERO_MONEY
    )
    dpp_sales = (sale.subtotal_sales - sale.discount_amount).quantize(Decimal("0.01"))
    revenue_ex_tax_ship = (dpp_sales + buyer_packing_fee).quantize(Decimal("0.01"))
    gross_profit: Optional[Decimal] = (
        (revenue_ex_tax_ship - sale.total_hpp).quantize(Decimal("0.01"))
        if can_view_cost
        else None
    )

    items_resp: List[PosSaleItemResponse] = []
    for item in sale.items:
        items_resp.append(
            PosSaleItemResponse(
                id=item.id,
                source_mode=item.source_mode,  # type: ignore[arg-type]
                koi_item_id=item.koi_item_id,
                warehouse_id=item.warehouse_id,
                item_name=item.item_name,
                qty=item.qty,
                unit_hpp=item.unit_hpp if can_view_cost else None,
                unit_price=item.unit_price,
                subtotal_hpp=item.subtotal_hpp if can_view_cost else None,
                subtotal_price=item.subtotal_price,
                attachment_url=item.attachment_url,
                source_module=getattr(item, "source_module", None),
                source_ref_id=getattr(item, "source_ref_id", None),
                item_bucket=getattr(item, "item_bucket", "analytic") or "analytic",  # type: ignore[arg-type]
                return_reason=getattr(item, "return_reason", None),
            )
        )

    wa_text = render_whatsapp_receipt_text(
        template_body=template_body,
        customer_name=sale.customer_name,
        farm_name=farm_name,
        invoice_number=sale.invoice_number,
        grand_total=sale.grand_total,
        sale_date=sale_dt,
        shipping_provider=sale.shipping_provider if has_shipping_val else None,
        shipping_fee=buyer_shipping_fee,
    )

    items_summary = format_compact_items_summary(
        [it.item_name for it in (sale.items or [])], max_len=56
    )

    return PosSaleResponse(
        public_id=sale.public_id,
        branch_id=sale.branch_id,
        client_request_id=sale.client_request_id,
        invoice_number=sale.invoice_number,
        invoice_no=sale.invoice_number,
        transaction_code=sale.invoice_number,
        sale_date=sale_dt,
        customer_public_id=customer_public_id or (customer.public_id if customer is not None else None),
        customer_name=sale.customer_name,
        customer_company_name=customer.company_name if customer is not None else None,
        customer_whatsapp=sale.customer_whatsapp,
        shipping_recipient_name=getattr(sale, "shipping_recipient_name", None),
        shipping_recipient_phone=getattr(sale, "shipping_recipient_phone", None),
        shipping_address=sale.shipping_address,
        vendor_info=_build_vendor_info(tenant, branch),
        signer_info=signer_info,
        shipping_provider=sale.shipping_provider,
        shipping_fee=sale.shipping_fee,
        packing_name=sale.packing_name,
        packing_fee=sale.packing_fee,
        has_shipping=has_shipping_val,
        shipping_payer=shipping_payer_val,  # type: ignore[arg-type]
        packing_payer=packing_payer_val,  # type: ignore[arg-type]
        estimated_shipping_days=getattr(sale, "estimated_shipping_days", None),
        shipping_date=getattr(sale, "shipping_date", None),
        estimated_arrival_date=getattr(sale, "estimated_arrival_date", None),
        shipping_receipt_url=getattr(sale, "shipping_receipt_url", None),
        subtotal_sales=sale.subtotal_sales,
        discount_amount=sale.discount_amount,
        dpp_amount=sale.dpp_amount,
        is_pkp_applied=sale.is_pkp_applied,
        tax_percent=sale.tax_percent,
        tax_amount=sale.tax_amount,
        grand_total=sale.grand_total,
        total_hpp=sale.total_hpp if can_view_cost else None,
        gross_profit=gross_profit,
        payment_method=sale.payment_method,  # type: ignore[arg-type]
        payment_account_id=sale.payment_account_id,
        paid_amount=sale.paid_amount,
        remaining_debt=sale.remaining_debt,
        due_date=sale.due_date,
        payment_status=sale.payment_status,  # type: ignore[arg-type]
        notes=sale.notes,
        attachment_url=sale.attachment_url,
        transaction_kind=getattr(sale, "transaction_kind", "sale") or "sale",  # type: ignore[arg-type]
        return_reference_sale_id=getattr(sale, "return_reference_sale_id", None),
        return_reason=getattr(sale, "return_reason", None),
        whatsapp_receipt_text=wa_text,
        can_view_cost=can_view_cost,
        items_summary=items_summary,
        items=items_resp,
        created_at=created_dt,
    )


@router.get("/pos/bootstrap", response_model=PosBootstrapResponse)
def get_pos_bootstrap(
    current_user: User = Depends(require_permission("pos", "view")),
    db: Session = Depends(get_db),
) -> PosBootstrapResponse:
    """Ambil seluruh data awal layar Kasir POS dalam 1 request ringan."""
    tenant_id = require_user_tenant_id(current_user)
    tenant = db.execute(select(Tenant).where(Tenant.public_id == tenant_id)).scalar_one_or_none()
    if tenant is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Tenant tidak ditemukan.")

    setting = get_or_create_tenant_setting(db, tenant_id)
    can_view_cost = get_user_can_view_cost(db, current_user, "pos")
    default_branch = resolve_tenant_branch(db, tenant_id, current_user)
    get_or_create_default_warehouse(db, tenant_id, default_branch.public_id)

    active_methods: List[SalePaymentMethod] = []
    if setting.pay_cash_enabled:
        active_methods.append("cash")
    if setting.pay_transfer_enabled:
        active_methods.append("transfer")
    if setting.pay_qris_enabled:
        active_methods.append("qris")
    active_gateways = get_active_payment_gateway_summaries(db, tenant_id)
    if active_gateways:
        active_methods.append("payment_gateway")
    if setting.pay_tempo_enabled:
        active_methods.append("tempo")
    if not active_methods:
        active_methods = ["cash"]

    pay_accounts = (
        db.execute(
            select(PaymentAccount)
            .where(PaymentAccount.tenant_id == tenant_id, PaymentAccount.is_active.is_(True))
            .order_by(PaymentAccount.sort_order.asc(), PaymentAccount.id.asc())
        )
        .scalars()
        .all()
    )
    if not pay_accounts and (tenant.bank_name or "").strip() and (tenant.bank_account_number or "").strip():
        fallback_account = PaymentAccount(
            tenant_id=tenant_id,
            bank_name=tenant.bank_name.strip(),
            account_number=tenant.bank_account_number.strip(),
            account_holder=(tenant.bank_account_holder or tenant.name or "").strip(),
            is_active=True,
            sort_order=0,
        )
        db.add(fallback_account)
        db.flush()
        pay_accounts = [fallback_account]
    primary_bank = pay_accounts[0] if pay_accounts else None
    shipping_rates = (
        db.execute(
            select(TenantShippingRate)
            .where(TenantShippingRate.tenant_id == tenant_id, TenantShippingRate.is_active.is_(True))
            .order_by(TenantShippingRate.sort_order.asc(), TenantShippingRate.id.asc())
        )
        .scalars()
        .all()
    )
    packing_fees = (
        db.execute(
            select(TenantPackingFee)
            .where(TenantPackingFee.tenant_id == tenant_id, TenantPackingFee.is_active.is_(True))
            .order_by(TenantPackingFee.sort_order.asc(), TenantPackingFee.id.asc())
        )
        .scalars()
        .all()
    )
    template_body = get_receipt_template_body(db, tenant_id)

    koi_rows = (
        db.execute(
            select(KoiItem)
            .options(selectinload(KoiItem.media))
            .where(
                KoiItem.tenant_id == tenant_id,
                KoiItem.deleted_at.is_(None),
                KoiItem.stock_qty > 0,
                KoiItem.status.in_(("available", "reserved")),
            )
            .order_by(KoiItem.created_at.desc())
        )
        .scalars()
        .all()
    )
    catalog_items: List[PosBootstrapCatalogItem] = []
    for k in koi_rows:
        ordered_media = sorted(k.media, key=lambda m: (not m.is_primary, m.sort_order, m.id))
        primary_url = f"/{ordered_media[0].file_path}" if ordered_media else None
        catalog_items.append(
            PosBootstrapCatalogItem(
                id=k.id,
                public_id=k.public_id,
                branch_id=k.branch_id,
                pond_id=k.pond_id,
                sku=k.sku,
                name=k.name,
                variety=k.variety,
                size_cm=k.size_cm,
                stock_qty=k.stock_qty,
                sell_price=k.sell_price,
                promo_price=k.promo_price,
                cost_price=k.cost_price if can_view_cost else None,
                primary_photo_url=primary_url,
            )
        )

    branches = (
        db.execute(
            select(Branch)
            .where(Branch.tenant_id == tenant_id, Branch.is_active.is_(True))
            .order_by(Branch.is_main.desc(), Branch.id.asc())
        )
        .scalars()
        .all()
    )
    warehouses = (
        db.execute(
            select(PondWarehouse)
            .where(PondWarehouse.tenant_id == tenant_id, PondWarehouse.status == "AKTIF")
            .order_by(PondWarehouse.is_default_warehouse.desc(), PondWarehouse.id.asc())
        )
        .scalars()
        .all()
    )
    db.commit()

    active_outlet_branch = resolve_tenant_branch_optional(db, tenant_id, current_user) or default_branch
    effective_logo_url = resolve_effective_logo_url(tenant, active_outlet_branch)

    return PosBootstrapResponse(
        settings=PosBootstrapReceiptSettings(
            farm_name=tenant.name,
            farm_address=tenant.farm_address or tenant.address,
            store_whatsapp=tenant.store_whatsapp or tenant.phone_wa,
            logo_url=effective_logo_url,
            is_pkp=setting.is_pkp,
            tax_enabled=setting.tax_enabled,
            tax_percent=setting.tax_percent,
            umkm_final_tax_enabled=setting.umkm_final_tax_enabled,
            umkm_final_tax_percent=setting.umkm_final_tax_percent,
            receipt_paper_size=setting.receipt_paper_size,  # type: ignore[arg-type]
            receipt_show_logo=setting.receipt_show_logo,
            receipt_show_whatsapp=setting.receipt_show_whatsapp,
            receipt_header_note=setting.receipt_header_note,
            receipt_footer_note=normalize_universal_receipt_footer(setting.receipt_footer_note),
            qris_image_url=(
                f"/{setting.qris_image_path.lstrip('/')}"
                if setting.qris_image_path
                else None
            ),
            bank_name=tenant.bank_name or (primary_bank.bank_name if primary_bank else None),
            bank_account_number=tenant.bank_account_number
            or (primary_bank.account_number if primary_bank else None),
            bank_account_holder=tenant.bank_account_holder
            or (primary_bank.account_holder if primary_bank else None),
        ),
        active_payment_methods=active_methods,
        payment_accounts=[PosBootstrapPaymentAccount.model_validate(a) for a in pay_accounts],
        active_payment_gateways=active_gateways,
        shipping_rates=[PosBootstrapShippingRate.model_validate(r) for r in shipping_rates],
        packing_fees=[PosBootstrapPackingFee.model_validate(p) for p in packing_fees],
        receipt_template_body=template_body,
        catalog_items=catalog_items,
        branches=[
            PosBootstrapBranchItem(
                public_id=b.public_id,
                name=b.name,
                logo_url=resolve_effective_logo_url(tenant, b),
                is_main=b.is_main,
            )
            for b in branches
        ],
        warehouses=[PosBootstrapWarehouseItem.model_validate(w) for w in warehouses],
        default_branch_id=default_branch.public_id,
        can_view_cost=can_view_cost,
    )


@router.post("/pos/sales", response_model=PosSaleResponse, status_code=status.HTTP_201_CREATED)
def create_pos_sale(
    payload: PosSaleCreate,
    request: Request,
    response: Response,
    current_user: User = Depends(require_permission("pos", "create_edit")),
    db: Session = Depends(get_db),
) -> PosSaleResponse:
    """Simpan transaksi POS Sales-First, catat Gudang Fallback, & buat Jurnal SAK otomatis."""
    tenant_id = require_user_tenant_id(current_user)
    tenant = db.execute(select(Tenant).where(Tenant.public_id == tenant_id)).scalar_one_or_none()
    if tenant is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Tenant tidak ditemukan.")

    can_view_cost = get_user_can_view_cost(db, current_user, "pos")
    template_body = get_receipt_template_body(db, tenant_id)
    client_req_id = payload.client_request_id.strip() if payload.client_request_id else str(uuid.uuid4())

    # Idempotensi sinkronisasi offline Android
    if payload.client_request_id:
        existing_sale = db.execute(
            select(SalesTransaction)
            .options(selectinload(SalesTransaction.items))
            .where(
                SalesTransaction.tenant_id == tenant_id,
                SalesTransaction.client_request_id == client_req_id,
            )
        ).scalar_one_or_none()
        if existing_sale is not None:
            response.status_code = status.HTTP_200_OK
            existing_branch = db.execute(
                select(Branch).where(
                    Branch.tenant_id == tenant_id,
                    Branch.public_id == existing_sale.branch_id,
                )
            ).scalar_one_or_none()
            existing_customer = (
                db.execute(
                    select(Customer).where(
                        Customer.tenant_id == tenant_id,
                        Customer.id == existing_sale.customer_id,
                    )
                ).scalar_one_or_none()
                if existing_sale.customer_id is not None
                else None
            )
            return _to_sale_response(
                existing_sale,
                farm_name=tenant.name,
                template_body=template_body,
                can_view_cost=can_view_cost,
                tenant=tenant,
                branch=existing_branch,
                customer=existing_customer,
            )

    branch = resolve_tenant_branch(db, tenant_id, current_user, payload.branch_public_id)
    default_wh = get_or_create_default_warehouse(db, tenant_id, branch.public_id)
    pay_account = resolve_payment_account(
        db,
        tenant_id,
        payment_account_public_id=payload.payment_account_public_id,
        payment_account_id=payload.payment_account_id,
    )
    setting = get_or_create_tenant_setting(db, tenant_id)

    prepared_items: List[SalesItem] = []
    subtotal_sales = ZERO_MONEY
    total_hpp = ZERO_MONEY

    for idx, item_in in enumerate(payload.items, start=1):
        explicit_wh = _resolve_warehouse_for_tenant(
            db,
            tenant_id,
            warehouse_public_id=item_in.warehouse_public_id,
            warehouse_id=item_in.warehouse_id,
        )

        if item_in.source_mode == "direct":
            item_name = (item_in.item_name or "").strip()
            if not item_name:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Nama item pada baris ke-{idx} wajib diisi.",
                )
            if item_in.unit_price is None:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Harga jual item '{item_name}' wajib diisi.",
                )
            unit_price = to_decimal(item_in.unit_price)
            use_existing_stock = bool(item_in.use_existing_stock)
            if use_existing_stock:
                (
                    avail_qty,
                    latest_wh_cost,
                    matched_wh_id,
                    matched_mod,
                    matched_ref,
                ) = compute_warehouse_item_available_qty(
                    db,
                    tenant_id,
                    item_name=item_name,
                    warehouse_id=explicit_wh.id if explicit_wh is not None else None,
                )
                if avail_qty < item_in.qty:
                    raise HTTPException(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        detail=f"Stok '{item_name}' di gudang tidak mencukupi (tersisa {avail_qty}).",
                    )
                req_hpp = (
                    to_decimal(item_in.unit_hpp) if item_in.unit_hpp is not None else ZERO_MONEY
                )
                unit_hpp = req_hpp if req_hpp > ZERO_MONEY else latest_wh_cost
                target_wh_id = (
                    explicit_wh.id
                    if explicit_wh is not None
                    else (matched_wh_id if matched_wh_id is not None else default_wh.id)
                )
                item_source_module: Optional[str] = (
                    item_in.source_module or matched_mod or BRIDGE_WAREHOUSE
                )
                item_source_ref_id: Optional[str] = item_in.source_ref_id or matched_ref
            else:
                unit_hpp = (
                    to_decimal(item_in.unit_hpp) if item_in.unit_hpp is not None else ZERO_MONEY
                )
                target_wh_id = explicit_wh.id if explicit_wh is not None else default_wh.id
                item_source_module = item_in.source_module
                item_source_ref_id = item_in.source_ref_id
            koi_id: Optional[int] = None
        else:
            use_existing_stock = False
            if not item_in.koi_item_public_id and item_in.koi_item_id is None:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"ID item katalog wajib dipilih pada baris ke-{idx}.",
                )
            koi_stmt = select(KoiItem).where(
                KoiItem.tenant_id == tenant_id,
                KoiItem.deleted_at.is_(None),
            )
            if item_in.koi_item_public_id:
                koi_stmt = koi_stmt.where(KoiItem.public_id == item_in.koi_item_public_id)
            else:
                koi_stmt = koi_stmt.where(KoiItem.id == item_in.koi_item_id)
            koi = db.execute(koi_stmt).scalar_one_or_none()
            if koi is None:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail=f"Item katalog pada baris ke-{idx} tidak ditemukan.",
                )
            if koi.stock_qty < item_in.qty:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Stok '{koi.name}' tidak mencukupi (tersisa {koi.stock_qty}).",
                )

            item_name = (item_in.item_name or koi.name).strip()
            default_sell = koi.promo_price if koi.promo_price is not None else koi.sell_price
            unit_price = (
                to_decimal(item_in.unit_price)
                if item_in.unit_price is not None
                else to_decimal(default_sell)
            )
            unit_hpp = to_decimal(koi.cost_price)
            koi_id = koi.id
            if explicit_wh is not None:
                target_wh_id = explicit_wh.id
            elif koi.pond_id:
                pond_row = db.execute(
                    select(PondWarehouse).where(
                        PondWarehouse.tenant_id == tenant_id,
                        PondWarehouse.public_id == koi.pond_id,
                    )
                ).scalar_one_or_none()
                target_wh_id = pond_row.id if pond_row is not None else default_wh.id
            else:
                target_wh_id = default_wh.id
            item_source_module = item_in.source_module or (
                BRIDGE_POND_CULTIVATION if koi.pond_id else BRIDGE_WAREHOUSE
            )
            item_source_ref_id = item_in.source_ref_id or f"koi:{koi.public_id}"

        sub_price = (unit_price * item_in.qty).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        sub_hpp = (unit_hpp * item_in.qty).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        subtotal_sales += sub_price
        total_hpp += sub_hpp

        sale_item_row = SalesItem(
            tenant_id=tenant_id,
            source_mode=item_in.source_mode,
            koi_item_id=koi_id,
            warehouse_id=target_wh_id,
            item_name=item_name,
            qty=item_in.qty,
            unit_hpp=unit_hpp,
            unit_price=unit_price,
            subtotal_hpp=sub_hpp,
            subtotal_price=sub_price,
            attachment_url=item_in.attachment_url,
            source_module=item_source_module,
            source_ref_id=item_source_ref_id,
            item_bucket=item_in.item_bucket,
            return_reason=item_in.return_reason.strip() if item_in.return_reason else None,
        )
        setattr(sale_item_row, "_use_existing_stock", use_existing_stock)
        setattr(
            sale_item_row,
            "_is_listed_online",
            True if item_in.is_listed_online is None else bool(item_in.is_listed_online),
        )
        setattr(sale_item_row, "_item_code", item_in.item_code)
        setattr(sale_item_row, "_barcode", item_in.barcode)
        setattr(
            sale_item_row,
            "_unit_label",
            (item_in.unit_label or "").strip()[:30] or "pcs",
        )
        prepared_items.append(sale_item_row)

    subtotal_sales = subtotal_sales.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    total_hpp = total_hpp.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    discount_amount = to_decimal(payload.discount_amount)
    if discount_amount > subtotal_sales:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Diskon tidak boleh melebihi subtotal penjualan.",
        )

    validate_anti_loss_margin(
        items_resolved=prepared_items,
        subtotal_sales=subtotal_sales,
        discount_amount=discount_amount,
        can_view_cost=can_view_cost,
    )

    raw_packing_fee = to_decimal(payload.packing_fee)
    raw_shipping_fee = to_decimal(payload.shipping_fee)
    has_any_shipping_input = bool(
        raw_shipping_fee > ZERO_MONEY
        or raw_packing_fee > ZERO_MONEY
        or (payload.shipping_provider and payload.shipping_provider.strip())
        or (payload.packing_name and payload.packing_name.strip())
        or (payload.shipping_address and payload.shipping_address.strip())
        or (payload.shipping_recipient_phone and payload.shipping_recipient_phone.strip())
        or (payload.shipping_recipient_name and payload.shipping_recipient_name.strip())
        or payload.estimated_shipping_days is not None
        or payload.shipping_date is not None
        or payload.estimated_arrival_date is not None
        or payload.shipping_receipt_url
    )
    has_shipping = (
        bool(payload.has_shipping)
        if payload.has_shipping is not None
        else has_any_shipping_input
    )

    if not has_shipping:
        packing_fee = ZERO_MONEY
        shipping_fee = ZERO_MONEY
        shipping_payer = "buyer"
        packing_payer = "buyer"
        shipping_provider_clean: Optional[str] = None
        packing_name_clean: Optional[str] = None
        estimated_shipping_days_val: Optional[int] = None
        shipping_date_val: Optional[date] = None
        estimated_arrival_date_val: Optional[date] = None
        shipping_receipt_url_val: Optional[str] = None
    else:
        packing_fee = raw_packing_fee
        shipping_fee = raw_shipping_fee
        shipping_payer = payload.shipping_payer
        packing_payer = payload.packing_payer
        shipping_provider_clean = (
            payload.shipping_provider.strip()
            if payload.shipping_provider and payload.shipping_provider.strip()
            else None
        )
        packing_name_clean = (
            payload.packing_name.strip()
            if payload.packing_name and payload.packing_name.strip()
            else None
        )
        wib_today = datetime.now(timezone(timedelta(hours=7))).date()
        shipping_date_val = payload.shipping_date or wib_today
        estimated_shipping_days_val = payload.estimated_shipping_days
        if payload.estimated_arrival_date is not None:
            if payload.estimated_arrival_date < shipping_date_val:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                    detail="Perkiraan tanggal sampai tidak boleh lebih awal dari tanggal pengiriman.",
                )
            estimated_arrival_date_val = payload.estimated_arrival_date
            if estimated_shipping_days_val is None:
                estimated_shipping_days_val = (
                    estimated_arrival_date_val - shipping_date_val
                ).days
        elif estimated_shipping_days_val is not None:
            estimated_arrival_date_val = shipping_date_val + timedelta(
                days=estimated_shipping_days_val
            )
        else:
            estimated_arrival_date_val = None
        shipping_receipt_url_val = payload.shipping_receipt_url

    buyer_packing_fee = (
        packing_fee if (has_shipping and packing_payer == "buyer") else ZERO_MONEY
    )
    buyer_shipping_fee = (
        shipping_fee if (has_shipping and shipping_payer == "buyer") else ZERO_MONEY
    )

    dpp_sales = (subtotal_sales - discount_amount).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    dpp_amount = (dpp_sales + buyer_packing_fee).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

    is_pkp_applied = bool(
        setting.is_pkp and setting.tax_enabled and to_decimal(setting.tax_percent) > ZERO_MONEY
    )
    tax_percent = to_decimal(setting.tax_percent) if is_pkp_applied else ZERO_MONEY
    tax_amount = (
        (dpp_amount * tax_percent / Decimal("100")).quantize(
            Decimal("0.01"), rounding=ROUND_HALF_UP
        )
        if is_pkp_applied
        else ZERO_MONEY
    )
    grand_total = (dpp_amount + tax_amount + buyer_shipping_fee).quantize(
        Decimal("0.01"), rounding=ROUND_HALF_UP
    )
    if grand_total <= ZERO_MONEY:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Total transaksi wajib lebih besar dari Rp 0.",
        )

    if payload.payment_method == "tempo":
        paid_amount = (
            to_decimal(payload.paid_amount) if payload.paid_amount is not None else ZERO_MONEY
        )
        if paid_amount < ZERO_MONEY or paid_amount >= grand_total:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Pembayaran tempo wajib memiliki DP lebih kecil dari total tagihan.",
            )
        remaining_debt = (grand_total - paid_amount).quantize(
            Decimal("0.01"), rounding=ROUND_HALF_UP
        )
        payment_status = "unpaid" if paid_amount == ZERO_MONEY else "partial"
    else:
        paid_amount = grand_total
        remaining_debt = ZERO_MONEY
        payment_status = "paid"

    sale_due_date: Optional[date] = payload.due_date if remaining_debt > ZERO_MONEY else None

    sale_dt = ensure_utc(payload.sale_date) or utcnow()
    invoice_number = _next_invoice_number(db, tenant_id, sale_dt.date())
    sale_attachment = payload.attachment_url or next(
        (it.attachment_url for it in prepared_items if it.attachment_url),
        None,
    )
    resolved_customer, resolved_customer_name = resolve_or_create_tenant_customer(
        db,
        tenant_id=tenant_id,
        branch_id=branch.public_id,
        customer_id=payload.customer_public_id or payload.customer_id,
        customer_name=payload.customer_name,
        user_id=current_user.id,
        ip_address=client_ip(request),
    )

    customer_wa_val = (
        payload.customer_whatsapp.strip()
        if payload.customer_whatsapp and payload.customer_whatsapp.strip()
        else None
    )
    if has_shipping:
        req_rec_name = (
            payload.shipping_recipient_name.strip()
            if payload.shipping_recipient_name and payload.shipping_recipient_name.strip()
            else None
        )
        req_rec_phone = (
            payload.shipping_recipient_phone.strip()
            if payload.shipping_recipient_phone and payload.shipping_recipient_phone.strip()
            else customer_wa_val
        )
        req_ship_addr = (
            payload.shipping_address.strip()
            if payload.shipping_address and payload.shipping_address.strip()
            else None
        )

        shipping_recipient_name_val: Optional[str] = req_rec_name or resolved_customer_name
        shipping_recipient_phone_val: Optional[str] = req_rec_phone
        shipping_address_val: Optional[str] = req_ship_addr

        if resolved_customer is not None:
            if (
                shipping_address_val is None
                and resolved_customer.address
                and resolved_customer.address.strip()
            ):
                shipping_address_val = resolved_customer.address.strip()
            if (
                shipping_recipient_phone_val is None
                and resolved_customer.whatsapp
                and resolved_customer.whatsapp.strip()
            ):
                shipping_recipient_phone_val = resolved_customer.whatsapp.strip()

            if (
                shipping_address_val
                and not (resolved_customer.address and resolved_customer.address.strip())
            ):
                resolved_customer.address = shipping_address_val
            if (
                shipping_recipient_phone_val
                and not (resolved_customer.whatsapp and resolved_customer.whatsapp.strip())
            ):
                resolved_customer.whatsapp = shipping_recipient_phone_val

        if customer_wa_val is None and shipping_recipient_phone_val:
            customer_wa_val = shipping_recipient_phone_val
    else:
        shipping_recipient_name_val = None
        shipping_recipient_phone_val = None
        shipping_address_val = None

    sale = SalesTransaction(
        tenant_id=tenant_id,
        branch_id=branch.public_id,
        client_request_id=client_req_id,
        invoice_number=invoice_number,
        sale_date=sale_dt,
        customer_id=resolved_customer.id if resolved_customer is not None else None,
        customer_name=resolved_customer_name,
        customer_whatsapp=customer_wa_val,
        shipping_recipient_name=shipping_recipient_name_val,
        shipping_recipient_phone=shipping_recipient_phone_val,
        shipping_address=shipping_address_val,
        shipping_provider=shipping_provider_clean,
        shipping_fee=shipping_fee,
        packing_name=packing_name_clean,
        packing_fee=packing_fee,
        has_shipping=has_shipping,
        shipping_payer=shipping_payer,
        packing_payer=packing_payer,
        estimated_shipping_days=estimated_shipping_days_val,
        shipping_date=shipping_date_val,
        estimated_arrival_date=estimated_arrival_date_val,
        shipping_receipt_url=shipping_receipt_url_val,
        subtotal_sales=subtotal_sales,
        discount_amount=discount_amount,
        dpp_amount=dpp_amount,
        is_pkp_applied=is_pkp_applied,
        tax_percent=tax_percent,
        tax_amount=tax_amount,
        grand_total=grand_total,
        total_hpp=total_hpp,
        payment_method=payload.payment_method,
        payment_account_id=pay_account.id if pay_account is not None else None,
        paid_amount=paid_amount,
        remaining_debt=remaining_debt,
        due_date=sale_due_date,
        payment_status=payment_status,
        notes=payload.notes.strip() if payload.notes else None,
        attachment_url=sale_attachment,
        transaction_kind=payload.transaction_kind,
        return_reason=payload.return_reason.strip() if payload.return_reason else None,
        created_by=current_user.id,
    )
    db.add(sale)
    db.flush()

    for line_item in prepared_items:
        line_item.sale_id = sale.id
        db.add(line_item)
    db.flush()

    try:
        post_pos_sale_journal(
            db,
            sale=sale,
            items=prepared_items,
            dp_payment_channel=payload.dp_payment_channel,
            created_by=current_user.id,
        )
    except (ValueError, TypeError) as exc:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    auto_registered_master_items: List[str] = []
    for line_item in prepared_items:
        if line_item.source_mode == "direct":
            reg = ensure_transaction_item_registered(
                db,
                tenant_id=tenant_id,
                branch_id=branch.public_id,
                item_name=line_item.item_name,
                item_code=getattr(line_item, "_item_code", None),
                barcode=getattr(line_item, "_barcode", None),
                unit_label=getattr(line_item, "_unit_label", "pcs"),
                cost_price=line_item.unit_hpp,
                sell_price=line_item.unit_price,
                source_tag="auto_pos",
                warehouse=default_wh,
                warehouse_movement_handled=True,
                reference_type="pos_sale",
                reference_id=sale.public_id,
                qty=line_item.qty,
                is_listed_online=bool(getattr(line_item, "_is_listed_online", True)),
            )
            if reg.get("master_created") and reg.get("canonical_name"):
                auto_registered_master_items.append(str(reg["canonical_name"]))

    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=tenant_id,
        action="POS_SALE_CREATE",
        entity_type="sales_transaction",
        entity_public_id=sale.public_id,
        after_data={
            "invoice_number": sale.invoice_number,
            "customer_name": sale.customer_name,
            "grand_total": sale.grand_total,
            "dpp_amount": sale.dpp_amount,
            "shipping_fee": sale.shipping_fee,
            "tax_amount": sale.tax_amount,
            "payment_method": sale.payment_method,
            "payment_status": sale.payment_status,
            "attachment_url": sale.attachment_url,
            "auto_registered_master_items": auto_registered_master_items,
        },
        ip_address=client_ip(request),
    )
    db.commit()

    saved_sale = db.execute(
        select(SalesTransaction)
        .options(selectinload(SalesTransaction.items))
        .where(SalesTransaction.id == sale.id)
    ).scalar_one()
    response.status_code = status.HTTP_201_CREATED
    sale_signer = SignerInfoResponse(
        **resolve_tenant_signer(
            db,
            tenant_id,
            staff_user=current_user,
            tenant=tenant,
            doc_type="pos_sale",
            doc_number=saved_sale.invoice_number,
            doc_public_id=saved_sale.public_id,
            doc_date=saved_sale.sale_date.date().isoformat() if saved_sale.sale_date else None,
            branch_id=saved_sale.branch_id,
            branch_name=branch.name if branch is not None else None,
        )
    )
    return _to_sale_response(
        saved_sale,
        farm_name=tenant.name,
        template_body=template_body,
        can_view_cost=can_view_cost,
        customer_public_id=resolved_customer.public_id if resolved_customer is not None else None,
        tenant=tenant,
        branch=branch,
        customer=resolved_customer,
        signer_info=sale_signer,
    )


@router.post("/pos/returns", response_model=PosSaleResponse, status_code=status.HTTP_201_CREATED)
def create_pos_return(
    payload: PosReturnCreate,
    request: Request,
    response: Response,
    current_user: User = Depends(require_permission("pos", "create_edit")),
    db: Session = Depends(get_db),
) -> PosSaleResponse:
    """Catat transaksi Barang Retur terpisah dari penjualan biasa (non-retur), kembalikan stok, & buat jurnal retur SAK."""
    tenant_id = require_user_tenant_id(current_user)
    tenant = db.execute(select(Tenant).where(Tenant.public_id == tenant_id)).scalar_one_or_none()
    if tenant is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Tenant tidak ditemukan.")

    can_view_cost = get_user_can_view_cost(db, current_user, "pos")
    template_body = get_receipt_template_body(db, tenant_id)
    client_req_id = payload.client_request_id.strip() if payload.client_request_id else str(uuid.uuid4())

    if payload.client_request_id:
        existing_ret = db.execute(
            select(SalesTransaction)
            .options(selectinload(SalesTransaction.items))
            .where(
                SalesTransaction.tenant_id == tenant_id,
                SalesTransaction.client_request_id == client_req_id,
            )
        ).scalar_one_or_none()
        if existing_ret is not None:
            response.status_code = status.HTTP_200_OK
            return _to_sale_response(
                existing_ret,
                farm_name=tenant.name,
                template_body=template_body,
                can_view_cost=can_view_cost,
                tenant=tenant,
            )

    ref_sale: Optional[SalesTransaction] = None
    if payload.reference_sale_public_id and payload.reference_sale_public_id.strip():
        ref_sale = db.execute(
            select(SalesTransaction).where(
                SalesTransaction.tenant_id == tenant_id,
                SalesTransaction.public_id == payload.reference_sale_public_id.strip(),
            )
        ).scalar_one_or_none()
        if ref_sale is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Transaksi penjualan asal untuk retur tidak ditemukan pada usaha Anda.",
            )

    branch = resolve_tenant_branch(db, tenant_id, current_user, payload.branch_public_id)
    default_wh = get_or_create_default_warehouse(db, tenant_id, branch.public_id)
    pay_account = resolve_payment_account(
        db,
        tenant_id,
        payment_account_public_id=payload.payment_account_public_id,
    )

    ret_dt = ensure_utc(payload.return_date) or utcnow()
    prefix = f"RTR-{ret_dt.date().strftime('%Y%m%d')}-"
    last_ret = db.execute(
        select(SalesTransaction.invoice_number)
        .where(
            SalesTransaction.tenant_id == tenant_id,
            SalesTransaction.invoice_number.like(f"{prefix}%"),
        )
        .order_by(SalesTransaction.invoice_number.desc())
        .limit(1)
    ).scalar_one_or_none()
    seq = 1
    if last_ret and last_ret.startswith(prefix) and last_ret[len(prefix) :].isdigit():
        seq = int(last_ret[len(prefix) :]) + 1
    return_number = f"{prefix}{seq:04d}"

    resolved_customer, resolved_customer_name = resolve_or_create_tenant_customer(
        db,
        tenant_id=tenant_id,
        branch_id=branch.public_id,
        customer_id=payload.customer_public_id,
        customer_name=payload.customer_name,
        user_id=current_user.id,
        ip_address=client_ip(request),
    )

    prepared_items: List[SalesItem] = []
    subtotal_ret = ZERO_MONEY
    total_hpp = ZERO_MONEY
    stock_restore_ops: List[Dict[str, object]] = []

    for idx, item_in in enumerate(payload.items, start=1):
        explicit_wh = _resolve_warehouse_for_tenant(
            db,
            tenant_id,
            warehouse_public_id=item_in.warehouse_public_id,
            warehouse_id=item_in.warehouse_id,
        )
        target_wh_id = explicit_wh.id if explicit_wh is not None else default_wh.id
        koi_id: Optional[int] = None
        if item_in.source_mode == "catalog" and (item_in.koi_item_public_id or item_in.koi_item_id):
            koi_stmt = select(KoiItem).where(
                KoiItem.tenant_id == tenant_id,
                KoiItem.deleted_at.is_(None),
            )
            if item_in.koi_item_public_id:
                koi_stmt = koi_stmt.where(KoiItem.public_id == item_in.koi_item_public_id)
            else:
                koi_stmt = koi_stmt.where(KoiItem.id == item_in.koi_item_id)
            koi = db.execute(koi_stmt).scalar_one_or_none()
            if koi is None:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail=f"Item katalog retur baris ke-{idx} tidak ditemukan.",
                )
            koi_id = koi.id
            if payload.restore_stock:
                koi.stock_qty += item_in.qty
                if koi.stock_qty > 0 and koi.status == "sold":
                    koi.status = "available"

        unit_price = to_decimal(item_in.unit_price)
        unit_hpp = to_decimal(item_in.unit_hpp)
        sub_price = (unit_price * item_in.qty).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        sub_hpp = (unit_hpp * item_in.qty).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        subtotal_ret += sub_price
        total_hpp += sub_hpp

        item_reason = (
            item_in.return_reason.strip()
            if item_in.return_reason and item_in.return_reason.strip()
            else (payload.return_reason.strip() if payload.return_reason else None)
        )
        prepared_items.append(
            SalesItem(
                tenant_id=tenant_id,
                source_mode=item_in.source_mode,
                koi_item_id=koi_id,
                warehouse_id=target_wh_id,
                item_name=item_in.item_name.strip(),
                qty=item_in.qty,
                unit_hpp=unit_hpp,
                unit_price=unit_price,
                subtotal_hpp=sub_hpp,
                subtotal_price=sub_price,
                item_bucket="return",
                return_reason=item_reason,
            )
        )
        if payload.restore_stock:
            stock_restore_ops.append(
                {
                    "warehouse_id": target_wh_id,
                    "koi_item_id": koi_id,
                    "item_name": item_in.item_name.strip(),
                    "qty": item_in.qty,
                    "unit_hpp": unit_hpp,
                    "subtotal_hpp": sub_hpp,
                }
            )

    subtotal_ret = subtotal_ret.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    total_hpp = total_hpp.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

    ret_sale = SalesTransaction(
        tenant_id=tenant_id,
        branch_id=branch.public_id,
        client_request_id=client_req_id,
        invoice_number=return_number,
        sale_date=ret_dt,
        customer_id=resolved_customer.id if resolved_customer is not None else (ref_sale.customer_id if ref_sale else None),
        customer_name=resolved_customer_name,
        customer_whatsapp=(
            payload.customer_whatsapp.strip()
            if payload.customer_whatsapp and payload.customer_whatsapp.strip()
            else (resolved_customer.whatsapp if resolved_customer is not None else None)
        ),
        subtotal_sales=subtotal_ret,
        discount_amount=ZERO_MONEY,
        dpp_amount=subtotal_ret,
        is_pkp_applied=False,
        tax_percent=ZERO_MONEY,
        tax_amount=ZERO_MONEY,
        grand_total=subtotal_ret,
        total_hpp=total_hpp,
        payment_method=payload.payment_method,
        payment_account_id=pay_account.id if pay_account is not None else None,
        paid_amount=subtotal_ret,
        remaining_debt=ZERO_MONEY,
        payment_status="paid",
        notes=payload.notes.strip() if payload.notes else None,
        transaction_kind="return",
        return_reference_sale_id=ref_sale.id if ref_sale is not None else None,
        return_reason=payload.return_reason.strip() if payload.return_reason else None,
        created_by=current_user.id,
    )
    db.add(ret_sale)
    db.flush()

    for line_item in prepared_items:
        line_item.sale_id = ret_sale.id
        db.add(line_item)
    db.flush()

    for op in stock_restore_ops:
        db.add(
            InventoryMovement(
                tenant_id=tenant_id,
                branch_id=branch.public_id,
                warehouse_id=int(op["warehouse_id"]),  # type: ignore[arg-type]
                koi_item_id=op["koi_item_id"],  # type: ignore[arg-type]
                item_name=str(op["item_name"]),
                movement_type="stock_in",
                qty=int(op["qty"]),  # type: ignore[arg-type]
                unit_cost=op["unit_hpp"],  # type: ignore[arg-type]
                total_cost=op["subtotal_hpp"],  # type: ignore[arg-type]
                reference_type="pos_return",
                reference_id=ret_sale.public_id,
                source_module="pos_return",
                source_ref_id=ret_sale.public_id,
                is_listed_online=False,
                notes=f"Stok kembali dari retur {ret_sale.invoice_number}",
            )
        )

    post_pos_return_journal(db, ret_sale=ret_sale, items=prepared_items, created_by=current_user.id)
    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=tenant_id,
        action="POS_RETURN_CREATE",
        entity_type="sales_transaction",
        entity_public_id=ret_sale.public_id,
        after_data={
            "invoice_number": ret_sale.invoice_number,
            "customer_name": ret_sale.customer_name,
            "grand_total": ret_sale.grand_total,
            "transaction_kind": "return",
            "return_reason": ret_sale.return_reason,
        },
        ip_address=client_ip(request),
    )
    db.commit()

    saved_ret = db.execute(
        select(SalesTransaction)
        .options(selectinload(SalesTransaction.items))
        .where(SalesTransaction.id == ret_sale.id)
    ).scalar_one()
    response.status_code = status.HTTP_201_CREATED
    return _to_sale_response(
        saved_ret,
        farm_name=tenant.name,
        template_body=template_body,
        can_view_cost=can_view_cost,
        customer_public_id=resolved_customer.public_id if resolved_customer is not None else None,
        tenant=tenant,
        branch=branch,
        customer=resolved_customer,
    )


@router.get("/pos/sales", response_model=PosSaleListResponse)
def list_pos_sales(
    start_date: Optional[date] = Query(default=None),
    end_date: Optional[date] = Query(default=None),
    payment_status: Optional[str] = Query(default=None),
    transaction_kind: Optional[str] = Query(default="all", max_length=20),
    search: Optional[str] = Query(default=None, max_length=100),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    current_user: User = Depends(require_permission("pos", "view")),
    db: Session = Depends(get_db),
) -> PosSaleListResponse:
    tenant_id = require_user_tenant_id(current_user)
    tenant = db.execute(select(Tenant).where(Tenant.public_id == tenant_id)).scalar_one_or_none()
    farm_name = tenant.name if tenant else "Niatra Farm"
    can_view_cost = get_user_can_view_cost(db, current_user, "pos")
    template_body = get_receipt_template_body(db, tenant_id)

    repo = TenantScopedRepository(db, SalesTransaction, tenant_id)
    stmt = repo.base_query().options(selectinload(SalesTransaction.items))
    count_stmt = select(func.count(SalesTransaction.id)).where(
        SalesTransaction.tenant_id == tenant_id
    )

    if start_date is not None:
        start_dt = datetime.combine(start_date, time.min, tzinfo=timezone.utc)
        stmt = stmt.where(SalesTransaction.sale_date >= start_dt)
        count_stmt = count_stmt.where(SalesTransaction.sale_date >= start_dt)
    if end_date is not None:
        end_next_dt = datetime.combine(end_date + timedelta(days=1), time.min, tzinfo=timezone.utc)
        stmt = stmt.where(SalesTransaction.sale_date < end_next_dt)
        count_stmt = count_stmt.where(SalesTransaction.sale_date < end_next_dt)
    if payment_status in ("paid", "partial", "unpaid"):
        stmt = stmt.where(SalesTransaction.payment_status == payment_status)
        count_stmt = count_stmt.where(SalesTransaction.payment_status == payment_status)
    clean_tx_kind = (transaction_kind or "all").strip().lower()
    if clean_tx_kind in ("sale", "non_return"):
        non_ret_cond = or_(
            SalesTransaction.transaction_kind.is_(None),
            SalesTransaction.transaction_kind != "return",
        )
        stmt = stmt.where(non_ret_cond)
        count_stmt = count_stmt.where(non_ret_cond)
    elif clean_tx_kind == "return":
        stmt = stmt.where(SalesTransaction.transaction_kind == "return")
        count_stmt = count_stmt.where(SalesTransaction.transaction_kind == "return")
    if search and search.strip():
        kw = f"%{search.strip()}%"
        item_match_ids = select(SalesItem.sale_id).where(
            SalesItem.tenant_id == tenant_id,
            SalesItem.item_name.ilike(kw),
        )
        cond = or_(
            SalesTransaction.invoice_number.ilike(kw),
            SalesTransaction.customer_name.ilike(kw),
            SalesTransaction.id.in_(item_match_ids),
        )
        stmt = stmt.where(cond)
        count_stmt = count_stmt.where(cond)

    total = int(db.execute(count_stmt).scalar_one() or 0)
    rows = (
        db.execute(
            stmt.order_by(SalesTransaction.sale_date.desc(), SalesTransaction.id.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
        .scalars()
        .all()
    )

    branch_map: Dict[str, Branch] = {
        b.public_id: b
        for b in db.execute(
            select(Branch).where(Branch.tenant_id == tenant_id)
        )
        .scalars()
        .all()
    }
    cust_ids = list({r.customer_id for r in rows if r.customer_id is not None})
    cust_map: Dict[int, Customer] = (
        {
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
        if cust_ids
        else {}
    )

    signer_ctx = load_tenant_signer_context(
        db,
        tenant_id,
        [int(r.created_by) for r in rows if r.created_by is not None],
        tenant=tenant,
    )

    def _sale_signer(sale_row: SalesTransaction) -> SignerInfoResponse:
        staff_obj = (
            signer_ctx["users"].get(int(sale_row.created_by))
            if sale_row.created_by is not None
            else None
        )
        return SignerInfoResponse(
            **resolve_signer_from_loaded(
                tenant_id=tenant_id,
                tenant=signer_ctx["tenant"],
                owner_user=signer_ctx["owner"],
                staff_user=staff_obj,
                doc_type="pos_sale",
                doc_number=sale_row.invoice_number,
                doc_public_id=sale_row.public_id,
                doc_date=sale_row.sale_date.date().isoformat() if sale_row.sale_date else None,
                branch_id=sale_row.branch_id,
            )
        )

    return PosSaleListResponse(
        items=[
            _to_sale_response(
                r,
                farm_name=farm_name,
                template_body=template_body,
                can_view_cost=can_view_cost,
                tenant=tenant,
                branch=branch_map.get(r.branch_id),
                customer=cust_map.get(r.customer_id) if r.customer_id is not None else None,
                signer_info=_sale_signer(r),
            )
            for r in rows
        ],
        total=total,
        page=page,
        page_size=page_size,
    )


@router.get("/pos/sales/{public_id}", response_model=PosSaleResponse)
def get_pos_sale_detail(
    public_id: str,
    current_user: User = Depends(require_permission("pos", "view")),
    db: Session = Depends(get_db),
) -> PosSaleResponse:
    tenant_id = require_user_tenant_id(current_user)
    sale = db.execute(
        select(SalesTransaction)
        .options(selectinload(SalesTransaction.items))
        .where(
            SalesTransaction.tenant_id == tenant_id,
            SalesTransaction.public_id == public_id,
        )
    ).scalar_one_or_none()
    if sale is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Nota penjualan tidak ditemukan.",
        )

    tenant = db.execute(select(Tenant).where(Tenant.public_id == tenant_id)).scalar_one_or_none()
    farm_name = tenant.name if tenant else "Niatra Farm"
    can_view_cost = get_user_can_view_cost(db, current_user, "pos")
    template_body = get_receipt_template_body(db, tenant_id)
    branch = db.execute(
        select(Branch).where(
            Branch.tenant_id == tenant_id,
            Branch.public_id == sale.branch_id,
        )
    ).scalar_one_or_none()
    customer = (
        db.execute(
            select(Customer).where(
                Customer.tenant_id == tenant_id,
                Customer.id == sale.customer_id,
            )
        ).scalar_one_or_none()
        if sale.customer_id is not None
        else None
    )
    detail_signer = SignerInfoResponse(
        **resolve_tenant_signer(
            db,
            tenant_id,
            staff_user_id=sale.created_by,
            tenant=tenant,
            doc_type="pos_sale",
            doc_number=sale.invoice_number,
            doc_public_id=sale.public_id,
            doc_date=sale.sale_date.date().isoformat() if sale.sale_date else None,
            branch_id=sale.branch_id,
            branch_name=branch.name if branch is not None else None,
        )
    )
    return _to_sale_response(
        sale,
        farm_name=farm_name,
        template_body=template_body,
        can_view_cost=can_view_cost,
        tenant=tenant,
        branch=branch,
        customer=customer,
        signer_info=detail_signer,
    )


@router.put("/pos/sales/{public_id}", response_model=PosSaleResponse)
def update_pos_sale(
    public_id: str,
    payload: PosSaleUpdate,
    request: Request,
    current_user: User = Depends(require_permission("pos", "create_edit")),
    db: Session = Depends(get_db),
) -> PosSaleResponse:
    """Ubah nota penjualan POS/Wizard secara aman (anti-rugi 2%, pulihkan & potong stok ulang, balik & posting Jurnal SAK)."""
    tenant_id = require_user_tenant_id(current_user)
    sale = db.execute(
        select(SalesTransaction)
        .options(selectinload(SalesTransaction.items))
        .where(
            SalesTransaction.tenant_id == tenant_id,
            SalesTransaction.public_id == public_id,
        )
    ).scalar_one_or_none()
    if sale is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Nota penjualan tidak ditemukan.",
        )

    tenant = db.execute(select(Tenant).where(Tenant.public_id == tenant_id)).scalar_one_or_none()
    if tenant is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Tenant tidak ditemukan.")

    has_followups = (
        db.execute(
            select(ReceivablePayment.id)
            .where(
                ReceivablePayment.tenant_id == tenant_id,
                ReceivablePayment.sale_id == sale.id,
            )
            .limit(1)
        ).scalar_one_or_none()
        is not None
    )
    if has_followups:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                "Nota ini sudah punya riwayat cicilan piutang susulan, sehingga nominal dan item "
                "tidak dapat diubah langsung. Kelola pembayaran di menu Piutang."
            ),
        )

    can_view_cost = get_user_can_view_cost(db, current_user, "pos")
    template_body = get_receipt_template_body(db, tenant_id)
    branch = db.execute(
        select(Branch).where(
            Branch.tenant_id == tenant_id,
            Branch.public_id == sale.branch_id,
        )
    ).scalar_one_or_none()
    if branch is None:
        branch = resolve_tenant_branch(db, tenant_id, current_user, None)
    default_wh = get_or_create_default_warehouse(db, tenant_id, branch.public_id)
    pay_account = resolve_payment_account(
        db,
        tenant_id,
        payment_account_public_id=payload.payment_account_public_id,
        payment_account_id=payload.payment_account_id,
    )
    setting = get_or_create_tenant_setting(db, tenant_id)

    before_data = {
        "invoice_number": sale.invoice_number,
        "customer_name": sale.customer_name,
        "grand_total": sale.grand_total,
        "paid_amount": sale.paid_amount,
        "payment_method": sale.payment_method,
        "items_count": len(sale.items or []),
    }

    # Pulihkan dulu stok & balikkan jurnal lama di dalam transaksi ini sebelum hitung item baru
    restore_and_clear_movements_by_reference(
        db,
        tenant_id=tenant_id,
        reference_types=("pos_sale",),
        reference_id=sale.public_id,
    )
    reversal_numbers = reverse_entries_by_reference(
        db,
        tenant_id=tenant_id,
        reference_type="pos_sale",
        reference_id=sale.public_id,
        superseded_reference_type="pos_sale_revised",
        reversal_reference_type="pos_sale_reversal",
        memo_label=f"Jurnal balik ubah nota {sale.invoice_number}",
        description_tag="Diubah",
        actor_user_id=current_user.id,
    )

    prepared_items: List[SalesItem] = []
    subtotal_sales = ZERO_MONEY
    total_hpp = ZERO_MONEY

    for idx, item_in in enumerate(payload.items, start=1):
        explicit_wh = _resolve_warehouse_for_tenant(
            db,
            tenant_id,
            warehouse_public_id=item_in.warehouse_public_id,
            warehouse_id=item_in.warehouse_id,
        )
        if item_in.source_mode == "direct":
            item_name = (item_in.item_name or "").strip()
            if not item_name:
                db.rollback()
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Nama item pada baris ke-{idx} wajib diisi.",
                )
            if item_in.unit_price is None:
                db.rollback()
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Harga jual item '{item_name}' wajib diisi.",
                )
            unit_price = to_decimal(item_in.unit_price)
            use_existing_stock = bool(item_in.use_existing_stock)
            if use_existing_stock:
                (
                    avail_qty,
                    latest_wh_cost,
                    matched_wh_id,
                    matched_mod,
                    matched_ref,
                ) = compute_warehouse_item_available_qty(
                    db,
                    tenant_id,
                    item_name=item_name,
                    warehouse_id=explicit_wh.id if explicit_wh is not None else None,
                )
                if avail_qty < item_in.qty:
                    db.rollback()
                    raise HTTPException(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        detail=f"Stok '{item_name}' di gudang tidak mencukupi (tersisa {avail_qty}).",
                    )
                req_hpp = to_decimal(item_in.unit_hpp) if item_in.unit_hpp is not None else ZERO_MONEY
                unit_hpp = req_hpp if req_hpp > ZERO_MONEY else latest_wh_cost
                target_wh_id = (
                    explicit_wh.id
                    if explicit_wh is not None
                    else (matched_wh_id if matched_wh_id is not None else default_wh.id)
                )
                item_source_module: Optional[str] = item_in.source_module or matched_mod or BRIDGE_WAREHOUSE
                item_source_ref_id: Optional[str] = item_in.source_ref_id or matched_ref
            else:
                unit_hpp = to_decimal(item_in.unit_hpp) if item_in.unit_hpp is not None else ZERO_MONEY
                target_wh_id = explicit_wh.id if explicit_wh is not None else default_wh.id
                item_source_module = item_in.source_module
                item_source_ref_id = item_in.source_ref_id
            koi_id: Optional[int] = None
        else:
            use_existing_stock = False
            if not item_in.koi_item_public_id and item_in.koi_item_id is None:
                db.rollback()
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"ID item katalog wajib dipilih pada baris ke-{idx}.",
                )
            koi_stmt = select(KoiItem).where(
                KoiItem.tenant_id == tenant_id,
                KoiItem.deleted_at.is_(None),
            )
            if item_in.koi_item_public_id:
                koi_stmt = koi_stmt.where(KoiItem.public_id == item_in.koi_item_public_id)
            else:
                koi_stmt = koi_stmt.where(KoiItem.id == item_in.koi_item_id)
            koi = db.execute(koi_stmt).scalar_one_or_none()
            if koi is None:
                db.rollback()
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail=f"Item katalog pada baris ke-{idx} tidak ditemukan.",
                )
            if koi.stock_qty < item_in.qty:
                db.rollback()
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Stok '{koi.name}' tidak mencukupi (tersisa {koi.stock_qty}).",
                )
            item_name = (item_in.item_name or koi.name).strip()
            default_sell = koi.promo_price if koi.promo_price is not None else koi.sell_price
            unit_price = to_decimal(item_in.unit_price) if item_in.unit_price is not None else to_decimal(default_sell)
            unit_hpp = to_decimal(koi.cost_price)
            koi_id = koi.id
            if explicit_wh is not None:
                target_wh_id = explicit_wh.id
            elif koi.pond_id:
                pond_row = db.execute(
                    select(PondWarehouse).where(
                        PondWarehouse.tenant_id == tenant_id,
                        PondWarehouse.public_id == koi.pond_id,
                    )
                ).scalar_one_or_none()
                target_wh_id = pond_row.id if pond_row is not None else default_wh.id
            else:
                target_wh_id = default_wh.id
            item_source_module = item_in.source_module or (
                BRIDGE_POND_CULTIVATION if koi.pond_id else BRIDGE_WAREHOUSE
            )
            item_source_ref_id = item_in.source_ref_id or f"koi:{koi.public_id}"

        sub_price = (unit_price * item_in.qty).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        sub_hpp = (unit_hpp * item_in.qty).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        subtotal_sales += sub_price
        total_hpp += sub_hpp

        sale_item_row = SalesItem(
            tenant_id=tenant_id,
            sale_id=sale.id,
            source_mode=item_in.source_mode,
            koi_item_id=koi_id,
            warehouse_id=target_wh_id,
            item_name=item_name,
            qty=item_in.qty,
            unit_hpp=unit_hpp,
            unit_price=unit_price,
            subtotal_hpp=sub_hpp,
            subtotal_price=sub_price,
            attachment_url=item_in.attachment_url,
            source_module=item_source_module,
            source_ref_id=item_source_ref_id,
        )
        setattr(sale_item_row, "_use_existing_stock", use_existing_stock)
        setattr(
            sale_item_row,
            "_is_listed_online",
            True if item_in.is_listed_online is None else bool(item_in.is_listed_online),
        )
        setattr(sale_item_row, "_item_code", item_in.item_code)
        setattr(sale_item_row, "_barcode", item_in.barcode)
        setattr(sale_item_row, "_unit_label", (item_in.unit_label or "").strip()[:30] or "pcs")
        prepared_items.append(sale_item_row)

    subtotal_sales = subtotal_sales.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    total_hpp = total_hpp.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    discount_amount = to_decimal(payload.discount_amount)
    if discount_amount > subtotal_sales:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Diskon tidak boleh melebihi subtotal penjualan.",
        )

    try:
        validate_anti_loss_margin(
            items_resolved=prepared_items,
            subtotal_sales=subtotal_sales,
            discount_amount=discount_amount,
            can_view_cost=can_view_cost,
        )
    except HTTPException:
        db.rollback()
        raise

    raw_packing_fee = to_decimal(payload.packing_fee)
    raw_shipping_fee = to_decimal(payload.shipping_fee)
    has_shipping = (
        bool(payload.has_shipping)
        if payload.has_shipping is not None
        else bool(sale.has_shipping or raw_shipping_fee > ZERO_MONEY or raw_packing_fee > ZERO_MONEY)
    )
    packing_fee = raw_packing_fee if has_shipping else ZERO_MONEY
    shipping_fee = raw_shipping_fee if has_shipping else ZERO_MONEY
    shipping_payer = payload.shipping_payer if has_shipping else "buyer"
    packing_payer = payload.packing_payer if has_shipping else "buyer"
    buyer_packing_fee = packing_fee if (has_shipping and packing_payer == "buyer") else ZERO_MONEY
    buyer_shipping_fee = shipping_fee if (has_shipping and shipping_payer == "buyer") else ZERO_MONEY

    dpp_sales = (subtotal_sales - discount_amount).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    dpp_amount = (dpp_sales + buyer_packing_fee).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    is_pkp_applied = bool(sale.is_pkp_applied)
    tax_percent = to_decimal(sale.tax_percent) if is_pkp_applied else ZERO_MONEY
    tax_amount = (
        (dpp_amount * tax_percent / Decimal("100")).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        if is_pkp_applied
        else ZERO_MONEY
    )
    grand_total = (dpp_amount + tax_amount + buyer_shipping_fee).quantize(
        Decimal("0.01"), rounding=ROUND_HALF_UP
    )
    if grand_total <= ZERO_MONEY:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Total transaksi wajib lebih besar dari Rp 0.",
        )

    if payload.payment_method == "tempo":
        paid_amount = to_decimal(payload.paid_amount) if payload.paid_amount is not None else ZERO_MONEY
        if paid_amount < ZERO_MONEY or paid_amount >= grand_total:
            db.rollback()
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Pembayaran tempo wajib memiliki DP lebih kecil dari total tagihan.",
            )
        remaining_debt = (grand_total - paid_amount).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        payment_status = "unpaid" if paid_amount == ZERO_MONEY else "partial"
    else:
        paid_amount = grand_total
        remaining_debt = ZERO_MONEY
        payment_status = "paid"

    resolved_customer, resolved_customer_name = resolve_or_create_tenant_customer(
        db,
        tenant_id=tenant_id,
        branch_id=branch.public_id,
        customer_id=payload.customer_public_id or payload.customer_id,
        customer_name=payload.customer_name,
        user_id=current_user.id,
        ip_address=client_ip(request),
    )

    sale.sale_date = ensure_utc(payload.sale_date) or sale.sale_date
    sale.customer_id = resolved_customer.id if resolved_customer is not None else None
    sale.customer_name = resolved_customer_name
    sale.customer_whatsapp = (
        payload.customer_whatsapp.strip()
        if payload.customer_whatsapp and payload.customer_whatsapp.strip()
        else None
    )
    sale.has_shipping = has_shipping
    sale.shipping_payer = shipping_payer
    sale.packing_payer = packing_payer
    sale.shipping_fee = shipping_fee
    sale.packing_fee = packing_fee
    if payload.shipping_provider is not None:
        sale.shipping_provider = payload.shipping_provider.strip() or None
    if payload.packing_name is not None:
        sale.packing_name = payload.packing_name.strip() or None
    sale.subtotal_sales = subtotal_sales
    sale.discount_amount = discount_amount
    sale.dpp_amount = dpp_amount
    sale.tax_amount = tax_amount
    sale.grand_total = grand_total
    sale.total_hpp = total_hpp
    sale.payment_method = payload.payment_method
    sale.payment_account_id = pay_account.id if pay_account is not None else None
    sale.paid_amount = paid_amount
    sale.remaining_debt = remaining_debt
    sale.due_date = payload.due_date if remaining_debt > ZERO_MONEY else None
    sale.payment_status = payment_status
    sale.notes = payload.notes.strip() if payload.notes and payload.notes.strip() else None
    if payload.attachment_url is not None:
        sale.attachment_url = payload.attachment_url

    sale.items.clear()
    db.flush()
    for line_item in prepared_items:
        sale.items.append(line_item)
    db.flush()

    try:
        post_pos_sale_journal(
            db,
            sale=sale,
            items=prepared_items,
            dp_payment_channel=payload.dp_payment_channel,
            created_by=current_user.id,
        )
    except (ValueError, TypeError) as exc:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    for line_item in prepared_items:
        if line_item.source_mode == "direct":
            ensure_transaction_item_registered(
                db,
                tenant_id=tenant_id,
                branch_id=branch.public_id,
                item_name=line_item.item_name,
                item_code=getattr(line_item, "_item_code", None),
                barcode=getattr(line_item, "_barcode", None),
                unit_label=getattr(line_item, "_unit_label", "pcs"),
                cost_price=line_item.unit_hpp,
                sell_price=line_item.unit_price,
                source_tag="auto_pos",
                warehouse=default_wh,
                warehouse_movement_handled=True,
                reference_type="pos_sale",
                reference_id=sale.public_id,
                qty=line_item.qty,
                is_listed_online=bool(getattr(line_item, "_is_listed_online", True)),
            )

    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=tenant_id,
        action="POS_SALE_UPDATE",
        entity_type="sales_transaction",
        entity_public_id=sale.public_id,
        before_data=before_data,
        after_data={
            "invoice_number": sale.invoice_number,
            "customer_name": sale.customer_name,
            "grand_total": sale.grand_total,
            "paid_amount": sale.paid_amount,
            "payment_method": sale.payment_method,
            "items_count": len(prepared_items),
            "reversal_journal_numbers": reversal_numbers,
        },
        ip_address=client_ip(request),
    )
    db.commit()

    updated_sale = db.execute(
        select(SalesTransaction)
        .options(selectinload(SalesTransaction.items))
        .where(SalesTransaction.id == sale.id)
    ).scalar_one()
    sale_signer = SignerInfoResponse(
        **resolve_tenant_signer(
            db,
            tenant_id,
            staff_user_id=updated_sale.created_by,
            tenant=tenant,
            doc_type="pos_sale",
            doc_number=updated_sale.invoice_number,
            doc_public_id=updated_sale.public_id,
            doc_date=updated_sale.sale_date.date().isoformat() if updated_sale.sale_date else None,
            branch_id=updated_sale.branch_id,
            branch_name=branch.name if branch is not None else None,
        )
    )
    return _to_sale_response(
        updated_sale,
        farm_name=tenant.name,
        template_body=template_body,
        can_view_cost=can_view_cost,
        customer_public_id=resolved_customer.public_id if resolved_customer is not None else None,
        tenant=tenant,
        branch=branch,
        customer=resolved_customer,
        signer_info=sale_signer,
    )


@router.delete("/pos/sales/{public_id}", response_model=PosSaleDeleteResponse)
def delete_pos_sale(
    public_id: str,
    request: Request,
    current_user: User = Depends(require_permission("pos", "create_edit")),
    db: Session = Depends(get_db),
) -> PosSaleDeleteResponse:
    """Hapus nota penjualan POS/Wizard milik tenant, balikkan Jurnal SAK, & kembalikan stok."""
    tenant_id = require_user_tenant_id(current_user)
    sale = db.execute(
        select(SalesTransaction)
        .options(selectinload(SalesTransaction.items))
        .where(
            SalesTransaction.tenant_id == tenant_id,
            SalesTransaction.public_id == public_id,
        )
    ).scalar_one_or_none()
    if sale is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Nota penjualan tidak ditemukan.",
        )

    has_followups = (
        db.execute(
            select(ReceivablePayment.id)
            .where(
                ReceivablePayment.tenant_id == tenant_id,
                ReceivablePayment.sale_id == sale.id,
            )
            .limit(1)
        ).scalar_one_or_none()
        is not None
    )
    if has_followups:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                "Nota ini sudah punya pembayaran cicilan piutang susulan. "
                "Batalkan atau sesuaikan di menu Piutang terlebih dahulu."
            ),
        )

    invoice_num = sale.invoice_number
    before_data = {
        "invoice_number": invoice_num,
        "customer_name": sale.customer_name,
        "grand_total": sale.grand_total,
        "paid_amount": sale.paid_amount,
        "payment_method": sale.payment_method,
    }

    reversal_numbers = reverse_entries_by_reference(
        db,
        tenant_id=tenant_id,
        reference_type="pos_sale",
        reference_id=sale.public_id,
        superseded_reference_type="pos_sale_deleted",
        reversal_reference_type="pos_sale_reversal",
        memo_label=f"Jurnal balik hapus nota {invoice_num}",
        description_tag="Dihapus",
        actor_user_id=current_user.id,
    )
    restore_and_clear_movements_by_reference(
        db,
        tenant_id=tenant_id,
        reference_types=("pos_sale",),
        reference_id=sale.public_id,
    )

    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=tenant_id,
        action="POS_SALE_DELETE",
        entity_type="sales_transaction",
        entity_public_id=sale.public_id,
        before_data=before_data,
        after_data={"deleted": True, "reversal_journal_numbers": reversal_numbers},
        ip_address=client_ip(request),
    )
    db.delete(sale)
    db.commit()

    return PosSaleDeleteResponse(
        public_id=public_id,
        invoice_number=invoice_num,
        deleted=True,
        message=f"Nota {invoice_num} berhasil dihapus dan stok serta pembukuan sudah disesuaikan.",
        reversal_journal_numbers=reversal_numbers,
    )


def _is_tenant_marketplace_public(db: Session, tenant_id: str) -> bool:
    return is_tenant_marketplace_public_effective(db, tenant_id)


def _sync_item_marketplace_visibility(
    db: Session,
    *,
    tenant_id: str,
    item_name: str,
    koi_item_id: Optional[int],
    is_listed_online: bool,
) -> None:
    """Sinkronkan flag tampil marketplace ke MasterItem & pergerakan item yang sama pada tenant."""
    if koi_item_id is not None:
        koi = db.execute(
            select(KoiItem)
            .options(selectinload(KoiItem.media))
            .where(KoiItem.id == koi_item_id, KoiItem.tenant_id == tenant_id)
        ).scalar_one_or_none()
        if koi is not None and (not is_listed_online or len(koi.media) >= 1):
            koi.is_listed_online = is_listed_online
        siblings = (
            db.execute(
                select(InventoryMovement).where(
                    InventoryMovement.tenant_id == tenant_id,
                    InventoryMovement.koi_item_id == koi_item_id,
                )
            )
            .scalars()
            .all()
        )
        for row in siblings:
            row.is_listed_online = is_listed_online
        return

    norm_name = normalize_item_name(item_name)[1]
    if not norm_name:
        return

    master = db.execute(
        select(MasterItem).where(
            MasterItem.tenant_id == tenant_id,
            MasterItem.normalized_name == norm_name,
        )
    ).scalar_one_or_none()
    if master is not None:
        master.is_listed_online = is_listed_online

    siblings = (
        db.execute(
            select(InventoryMovement).where(
                InventoryMovement.tenant_id == tenant_id,
                InventoryMovement.koi_item_id.is_(None),
            )
        )
        .scalars()
        .all()
    )
    for row in siblings:
        if normalize_item_name(row.item_name)[1] == norm_name:
            row.is_listed_online = is_listed_online


@router.get("/inventory/movements", response_model=InventoryMovementListResponse)
def list_inventory_movements(
    movement_type: Optional[str] = Query(default=None),
    warehouse_public_id: Optional[str] = Query(default=None),
    branch_public_id: Optional[str] = Query(default=None, max_length=36),
    q: Optional[str] = Query(default=None, max_length=120),
    category: Optional[str] = Query(default=None, max_length=60),
    critical_only: bool = Query(default=False),
    missing_hpp: bool = Query(default=False),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    limit: Optional[int] = Query(default=None, ge=1, le=500),
    current_user: User = Depends(require_permission("inventory", "view")),
    db: Session = Depends(get_db),
) -> InventoryMovementListResponse:
    tenant_id = require_user_tenant_id(current_user)
    can_view_cost = get_user_can_view_cost(db, current_user, "inventory")
    outlet_public = _is_tenant_marketplace_public(db, tenant_id)
    scoped_branch_id: Optional[str] = None
    if branch_public_id and branch_public_id.strip():
        scoped_branch = resolve_tenant_branch(db, tenant_id, current_user, branch_public_id.strip())
        scoped_branch_id = scoped_branch.public_id

    stock_summary = compute_tenant_stock_cards(
        db,
        tenant_id,
        branch_id=scoped_branch_id,
        can_view_cost=can_view_cost,
        outlet_is_public_marketplace=outlet_public,
        paginate=False,
    )
    koi_card_map: Dict[int, Dict[str, object]] = {}
    norm_card_map: Dict[str, Dict[str, object]] = {}
    for card in stock_summary["items"]:
        if card.get("koi_item_id") is not None:
            koi_card_map[int(card["koi_item_id"])] = card
        else:
            _, c_norm = normalize_item_name(str(card["item_name"]))
            if c_norm:
                norm_card_map[c_norm] = card

    stmt = select(InventoryMovement).where(InventoryMovement.tenant_id == tenant_id)
    if scoped_branch_id:
        stmt = stmt.where(InventoryMovement.branch_id == scoped_branch_id)
    if movement_type in ("auto_in", "stock_in", "sale_out", "adjustment"):
        stmt = stmt.where(InventoryMovement.movement_type == movement_type)
    if warehouse_public_id:
        wh = _resolve_warehouse_for_tenant(db, tenant_id, warehouse_public_id=warehouse_public_id)
        if wh is not None:
            stmt = stmt.where(InventoryMovement.warehouse_id == wh.id)
    if missing_hpp and can_view_cost:
        stmt = stmt.where(InventoryMovement.unit_cost <= ZERO_MONEY)

    raw_rows = (
        db.execute(stmt.order_by(InventoryMovement.created_at.desc(), InventoryMovement.id.desc()))
        .scalars()
        .all()
    )
    wh_rows = (
        db.execute(select(PondWarehouse).where(PondWarehouse.tenant_id == tenant_id))
        .scalars()
        .all()
    )
    wh_names: Dict[int, str] = {w.id: w.name for w in wh_rows}
    koi_bc_map, master_bc_map = resolve_movement_barcodes(db, tenant_id, raw_rows)

    clean_q = q.strip().lower() if q and q.strip() else None
    clean_cat = category.strip().lower() if category and category.strip() else None

    filtered_items: List[InventoryMovementResponse] = []
    for r in raw_rows:
        bc: Optional[str] = None
        bfmt: Optional[str] = None
        card_info: Optional[Dict[str, object]] = None
        if r.koi_item_id is not None:
            card_info = koi_card_map.get(r.koi_item_id)
            if r.koi_item_id in koi_bc_map:
                bc, bfmt = koi_bc_map[r.koi_item_id]
        else:
            norm_n = normalize_item_name(r.item_name)[1]
            card_info = norm_card_map.get(norm_n)
            if norm_n in master_bc_map:
                bc, bfmt = master_bc_map[norm_n]

        item_cat = str(card_info["category"]) if card_info is not None else "Umum"
        item_unit = str(card_info["unit_label"]) if card_info is not None else "pcs"
        curr_qty = (
            int(card_info["stock_qty"])  # type: ignore[arg-type]
            if card_info is not None and card_info.get("stock_qty") is not None
            else None
        )
        is_crit = bool(card_info["is_critical"]) if card_info is not None else False
        wh_label = wh_names.get(r.warehouse_id)

        if clean_cat and clean_cat not in ("all", "semua") and item_cat.lower() != clean_cat:
            continue
        if critical_only and not is_crit:
            continue
        if clean_q:
            hay = " ".join(
                [
                    r.item_name or "",
                    item_cat,
                    bc or "",
                    wh_label or "",
                    r.notes or "",
                ]
            ).lower()
            if clean_q not in hay:
                continue

        filtered_items.append(
            InventoryMovementResponse(
                public_id=r.public_id,
                branch_id=r.branch_id,
                warehouse_id=r.warehouse_id,
                warehouse_name=wh_label,
                koi_item_id=r.koi_item_id,
                item_name=r.item_name,
                category=item_cat,
                unit_label=item_unit,
                current_stock_qty=curr_qty,
                is_critical=is_crit,
                movement_type=r.movement_type,  # type: ignore[arg-type]
                qty=r.qty,
                unit_cost=r.unit_cost if can_view_cost else None,
                total_cost=r.total_cost if can_view_cost else None,
                reference_type=r.reference_type,
                reference_id=r.reference_id,
                source_module=getattr(r, "source_module", None),
                source_ref_id=getattr(r, "source_ref_id", None),
                barcode=bc,
                barcode_format=bfmt,
                is_listed_online=bool(getattr(r, "is_listed_online", True)),
                effective_marketplace_visible=bool(
                    outlet_public and getattr(r, "is_listed_online", True)
                ),
                notes=r.notes,
                created_at=ensure_utc(r.created_at) or utcnow(),
            )
        )

    total = len(filtered_items)
    if limit is not None:
        eff_page = 1
        eff_size = limit
        total_pages = 1
        paged_items = filtered_items[:limit]
    else:
        eff_page = page
        eff_size = page_size
        total_pages = max(1, math.ceil(total / eff_size))
        offset = (eff_page - 1) * eff_size
        paged_items = filtered_items[offset : offset + eff_size]

    missing_hpp_count: Optional[int] = None
    if can_view_cost:
        missing_hpp_count = int(
            db.execute(
                select(func.count(InventoryMovement.id)).where(
                    InventoryMovement.tenant_id == tenant_id,
                    InventoryMovement.unit_cost <= ZERO_MONEY,
                )
            ).scalar_one()
        )

    return InventoryMovementListResponse(
        items=paged_items,
        total=total,
        page=eff_page,
        page_size=eff_size,
        total_pages=total_pages,
        categories=list(stock_summary["categories"]),
        critical_stock_count=int(stock_summary["critical_stock_count"]),
        can_view_cost=can_view_cost,
        missing_hpp_count=missing_hpp_count,
        outlet_is_public_marketplace=outlet_public,
    )


@router.get("/inventory/stock-cards", response_model=InventoryStockCardListResponse)
def list_inventory_stock_cards(
    branch_public_id: Optional[str] = Query(default=None, max_length=36),
    q: Optional[str] = Query(default=None, max_length=120),
    category: Optional[str] = Query(default=None, max_length=60),
    critical_only: bool = Query(default=False),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    current_user: User = Depends(require_permission("inventory", "view")),
    db: Session = Depends(get_db),
) -> InventoryStockCardListResponse:
    """Daftar Kartu Stok & Saldo Gudang aktif per item dengan pencarian, kelompok kategori, & hitung stok kritis (<10)."""
    tenant_id = require_user_tenant_id(current_user)
    can_view_cost = get_user_can_view_cost(db, current_user, "inventory")
    outlet_public = _is_tenant_marketplace_public(db, tenant_id)
    scoped_branch_id: Optional[str] = None
    if branch_public_id and branch_public_id.strip():
        scoped_branch = resolve_tenant_branch(db, tenant_id, current_user, branch_public_id.strip())
        scoped_branch_id = scoped_branch.public_id

    data = compute_tenant_stock_cards(
        db,
        tenant_id,
        branch_id=scoped_branch_id,
        q=q,
        category=category,
        critical_only=critical_only,
        can_view_cost=can_view_cost,
        outlet_is_public_marketplace=outlet_public,
        page=page,
        page_size=page_size,
        paginate=True,
    )
    return InventoryStockCardListResponse(
        items=[InventoryStockCardItemResponse(**row) for row in data["items"]],
        total=int(data["total"]),
        page=int(data["page"]),
        page_size=int(data["page_size"]),
        total_pages=int(data["total_pages"]),
        categories=list(data["categories"]),
        critical_stock_count=int(data["critical_stock_count"]),
        total_stock_units=int(data["total_stock_units"]),
        total_inventory_value=data["total_inventory_value"],
        can_view_cost=can_view_cost,
        outlet_is_public_marketplace=outlet_public,
    )


@router.get("/inventory/stock-cards/export-pdf")
def export_inventory_stock_cards_pdf(
    request: Request,
    branch_public_id: Optional[str] = Query(default=None, max_length=36),
    q: Optional[str] = Query(default=None, max_length=120),
    category: Optional[str] = Query(default=None, max_length=60),
    critical_only: bool = Query(default=False),
    current_user: User = Depends(require_permission("inventory", "view")),
    db: Session = Depends(get_db),
) -> Response:
    """Ekspor PDF ukuran A4 Laporan Kartu Stok & Gudang terkelompok seluruh item aktif (tanpa batas halaman)."""
    tenant_id = require_user_tenant_id(current_user)
    tenant = db.execute(select(Tenant).where(Tenant.public_id == tenant_id)).scalar_one_or_none()
    if tenant is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Data vendor / farm tidak ditemukan.",
        )

    can_view_cost = get_user_can_view_cost(db, current_user, "inventory")
    outlet_public = _is_tenant_marketplace_public(db, tenant_id)
    scoped_branch: Optional[Branch] = None
    scoped_branch_id: Optional[str] = None
    if branch_public_id and branch_public_id.strip():
        scoped_branch = resolve_tenant_branch(db, tenant_id, current_user, branch_public_id.strip())
        scoped_branch_id = scoped_branch.public_id
    else:
        scoped_branch = resolve_tenant_branch_optional(db, tenant_id, current_user)

    full_stock_data = compute_tenant_stock_cards(
        db,
        tenant_id,
        branch_id=scoped_branch_id,
        q=q,
        category=category,
        critical_only=critical_only,
        can_view_cost=can_view_cost,
        outlet_is_public_marketplace=outlet_public,
        paginate=False,
    )
    signer_info = resolve_tenant_signer(db, tenant_id, staff_user=current_user, tenant=tenant)
    pdf_bytes = generate_grouped_stock_cards_a4_pdf(
        full_stock_data,
        tenant=tenant,
        branch=scoped_branch,
        category_filter=category,
        search_query=q,
        critical_only=critical_only,
        signer_info=signer_info,
    )

    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=tenant_id,
        action="INVENTORY_STOCK_PDF_EXPORT",
        entity_type="inventory_stock_report",
        entity_public_id=scoped_branch_id or "all_branches",
        after_data={
            "total_items": int(full_stock_data["total"]),
            "critical_stock_count": int(full_stock_data["critical_stock_count"]),
            "bytes_len": len(pdf_bytes),
        },
        ip_address=client_ip(request),
    )
    db.commit()

    date_suffix = utcnow().strftime("%Y%m%d")
    filename = f"niatra-laporan-stok-a4-{date_suffix}.pdf"
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
        },
    )


@router.patch("/inventory/movements/{public_id}/hpp", response_model=InventoryMovementResponse)
def update_inventory_movement_hpp(
    public_id: str,
    payload: InventoryMovementUpdateHppRequest,
    request: Request,
    current_user: User = Depends(require_permission("inventory", "create_edit")),
    db: Session = Depends(get_db),
) -> InventoryMovementResponse:
    """Isi atau perbarui HPP item pergerakan gudang bertahap + sinkron ke Master/Katalog jika masih kosong."""
    tenant_id = require_user_tenant_id(current_user)
    can_view_cost = get_user_can_view_cost(db, current_user, "inventory")
    if not can_view_cost:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Peran akun Anda tidak memiliki izin melihat atau mengisi HPP.",
        )

    repo = TenantScopedRepository(db, InventoryMovement, tenant_id)
    mov = repo.get_by_public_id(public_id)
    if mov is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Catatan pergerakan stok tidak ditemukan.",
        )

    before_cost = to_decimal(mov.unit_cost)
    new_unit_cost = to_decimal(payload.unit_cost)
    new_total_cost = (new_unit_cost * Decimal(int(mov.qty))).quantize(
        Decimal("0.01"), rounding=ROUND_HALF_UP
    )
    mov.unit_cost = new_unit_cost
    mov.total_cost = new_total_cost

    if mov.koi_item_id is not None:
        koi = db.execute(
            select(KoiItem).where(
                KoiItem.id == mov.koi_item_id,
                KoiItem.tenant_id == tenant_id,
            )
        ).scalar_one_or_none()
        if koi is not None and to_decimal(koi.cost_price) <= ZERO_MONEY:
            koi.cost_price = new_unit_cost
    else:
        norm_name = normalize_item_name(mov.item_name)[1]
        if norm_name:
            master = db.execute(
                select(MasterItem).where(
                    MasterItem.tenant_id == tenant_id,
                    MasterItem.normalized_name == norm_name,
                )
            ).scalar_one_or_none()
            if master is not None and to_decimal(master.default_cost_price) <= ZERO_MONEY:
                master.default_cost_price = new_unit_cost

    wh = db.execute(
        select(PondWarehouse).where(
            PondWarehouse.id == mov.warehouse_id,
            PondWarehouse.tenant_id == tenant_id,
        )
    ).scalar_one_or_none()

    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=tenant_id,
        action="INVENTORY_MOVEMENT_HPP_UPDATE",
        entity_type="inventory_movement",
        entity_public_id=mov.public_id,
        before_data={"unit_cost": str(before_cost)},
        after_data={"unit_cost": str(new_unit_cost), "total_cost": str(new_total_cost)},
        ip_address=client_ip(request),
    )
    db.commit()
    db.refresh(mov)

    outlet_public = _is_tenant_marketplace_public(db, tenant_id)
    mov_listed = bool(getattr(mov, "is_listed_online", True))

    return InventoryMovementResponse(
        public_id=mov.public_id,
        branch_id=mov.branch_id,
        warehouse_id=mov.warehouse_id,
        warehouse_name=wh.name if wh is not None else None,
        koi_item_id=mov.koi_item_id,
        item_name=mov.item_name,
        movement_type=mov.movement_type,  # type: ignore[arg-type]
        qty=mov.qty,
        unit_cost=mov.unit_cost,
        total_cost=mov.total_cost,
        reference_type=mov.reference_type,
        reference_id=mov.reference_id,
        source_module=getattr(mov, "source_module", None),
        source_ref_id=getattr(mov, "source_ref_id", None),
        is_listed_online=mov_listed,
        effective_marketplace_visible=bool(outlet_public and mov_listed),
        notes=mov.notes,
        created_at=ensure_utc(mov.created_at) or utcnow(),
    )


@router.patch(
    "/inventory/movements/{public_id}/marketplace",
    response_model=InventoryMovementResponse,
)
def update_inventory_movement_marketplace(
    public_id: str,
    payload: Optional[InventoryMovementUpdateMarketplaceRequest] = None,
    request: Request = None,  # type: ignore[assignment]
    current_user: User = Depends(require_permission("inventory", "create_edit")),
    db: Session = Depends(get_db),
) -> InventoryMovementResponse:
    """Atur tampil/sembunyikan item gudang di marketplace (tunduk pada status outlet/vendor)."""
    tenant_id = require_user_tenant_id(current_user)
    can_view_cost = get_user_can_view_cost(db, current_user, "inventory")
    outlet_public = _is_tenant_marketplace_public(db, tenant_id)

    repo = TenantScopedRepository(db, InventoryMovement, tenant_id)
    mov = repo.get_by_public_id(public_id)
    if mov is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Item gudang tidak ditemukan.",
        )

    before_state = bool(getattr(mov, "is_listed_online", True))
    next_state = (
        bool(payload.is_listed_online)
        if payload is not None and payload.is_listed_online is not None
        else not before_state
    )
    if next_state:
        require_active_addon_for_action_or_raise(
            db,
            current_user,
            tenant_id,
            "public_marketplace",
            addon_label="Etalase Toko Online (Marketplace)",
            action_desc="Menampilkan barang gudang ke toko online/marketplace",
        )
    mov.is_listed_online = next_state
    _sync_item_marketplace_visibility(
        db,
        tenant_id=tenant_id,
        item_name=mov.item_name,
        koi_item_id=mov.koi_item_id,
        is_listed_online=next_state,
    )

    wh = db.execute(
        select(PondWarehouse).where(
            PondWarehouse.id == mov.warehouse_id,
            PondWarehouse.tenant_id == tenant_id,
        )
    ).scalar_one_or_none()
    koi_bc_map, master_bc_map = resolve_movement_barcodes(db, tenant_id, [mov])
    bc: Optional[str] = None
    bfmt: Optional[str] = None
    if mov.koi_item_id is not None and mov.koi_item_id in koi_bc_map:
        bc, bfmt = koi_bc_map[mov.koi_item_id]
    else:
        norm_n = normalize_item_name(mov.item_name)[1]
        if norm_n in master_bc_map:
            bc, bfmt = master_bc_map[norm_n]

    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=tenant_id,
        action="INVENTORY_MOVEMENT_MARKETPLACE_UPDATE",
        entity_type="inventory_movement",
        entity_public_id=mov.public_id,
        before_data={"is_listed_online": before_state},
        after_data={
            "is_listed_online": next_state,
            "outlet_is_public_marketplace": outlet_public,
            "effective_marketplace_visible": bool(outlet_public and next_state),
        },
        ip_address=client_ip(request) if request is not None else "unknown",
    )
    db.commit()
    db.refresh(mov)

    return InventoryMovementResponse(
        public_id=mov.public_id,
        branch_id=mov.branch_id,
        warehouse_id=mov.warehouse_id,
        warehouse_name=wh.name if wh is not None else None,
        koi_item_id=mov.koi_item_id,
        item_name=mov.item_name,
        movement_type=mov.movement_type,  # type: ignore[arg-type]
        qty=mov.qty,
        unit_cost=mov.unit_cost if can_view_cost else None,
        total_cost=mov.total_cost if can_view_cost else None,
        reference_type=mov.reference_type,
        reference_id=mov.reference_id,
        source_module=getattr(mov, "source_module", None),
        source_ref_id=getattr(mov, "source_ref_id", None),
        barcode=bc,
        barcode_format=bfmt,
        is_listed_online=next_state,
        effective_marketplace_visible=bool(outlet_public and next_state),
        notes=mov.notes,
        created_at=ensure_utc(mov.created_at) or utcnow(),
    )


@router.get("/inventory/stock-lookup", response_model=StockLookupResponse)
def stock_lookup_on_typing(
    q: str = Query(default="", max_length=150),
    limit: int = Query(default=8, ge=1, le=200),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> StockLookupResponse:
    """
    Deteksi cepat item yang sudah ada di gudang atau hasil panen kolam/lahan
    saat mengetik nama item pada POS, Wizard, Pengeluaran, maupun Pemasukan.
    """
    tenant_id = require_user_tenant_id(current_user)
    if current_user.role not in ("superadmin", "owner"):
        perms, _ = get_effective_permissions(db, current_user)
        allowed = any(
            bool(perms.get(mod, {}).get("can_view", False))
            or bool(perms.get(mod, {}).get("can_create_edit", False))
            for mod in ("pos", "inventory", "finance_sak")
        )
        if not allowed:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Peran Anda belum memiliki izin melihat data stok.",
            )

    can_view_cost = (
        get_user_can_view_cost(db, current_user, "inventory")
        or get_user_can_view_cost(db, current_user, "pos")
    )
    active_modules = get_active_bridge_modules(db, tenant_id)
    found = lookup_tenant_stock_items(
        db,
        tenant_id,
        q,
        include_cost=can_view_cost,
        limit=limit,
    )
    return StockLookupResponse(
        query=q.strip(),
        items=[StockLookupItemResponse(**item) for item in found],
        active_modules=active_modules,
        can_view_cost=can_view_cost,
    )


@router.post(
    "/inventory/stock-in",
    response_model=InventoryMovementResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_manual_stock_in(
    payload: InventoryStockInCreate,
    request: Request,
    current_user: User = Depends(require_permission("inventory", "create_edit")),
    db: Session = Depends(get_db),
) -> InventoryMovementResponse:
    """Input stok masuk / penyesuaian gudang konvensional + jurnal SAK otomatis."""
    tenant_id = require_user_tenant_id(current_user)
    can_view_cost = get_user_can_view_cost(db, current_user, "inventory")
    branch = resolve_tenant_branch(db, tenant_id, current_user, payload.branch_public_id)
    default_wh = get_or_create_default_warehouse(db, tenant_id, branch.public_id)

    explicit_wh = _resolve_warehouse_for_tenant(
        db,
        tenant_id,
        warehouse_public_id=payload.warehouse_public_id,
        warehouse_id=payload.warehouse_id,
    )

    koi_row: Optional[KoiItem] = None
    if payload.koi_item_public_id or payload.koi_item_id is not None:
        koi_stmt = select(KoiItem).where(
            KoiItem.tenant_id == tenant_id,
            KoiItem.deleted_at.is_(None),
        )
        if payload.koi_item_public_id:
            koi_stmt = koi_stmt.where(KoiItem.public_id == payload.koi_item_public_id)
        else:
            koi_stmt = koi_stmt.where(KoiItem.id == payload.koi_item_id)
        koi_row = db.execute(koi_stmt).scalar_one_or_none()
        if koi_row is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Item katalog koi tidak ditemukan.",
            )
        koi_row.stock_qty += payload.qty
        if koi_row.status == "sold" and koi_row.stock_qty > 0:
            koi_row.status = "available"

    raw_item_name = (
        payload.item_name.strip()
        if payload.item_name
        else (koi_row.name if koi_row is not None else "")
    )
    if not raw_item_name:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Nama barang atau item katalog wajib diisi.",
        )

    if explicit_wh is not None:
        target_wh = explicit_wh
    elif koi_row is not None and koi_row.pond_id:
        pond_row = db.execute(
            select(PondWarehouse).where(
                PondWarehouse.tenant_id == tenant_id,
                PondWarehouse.public_id == koi_row.pond_id,
            )
        ).scalar_one_or_none()
        target_wh = pond_row if pond_row is not None else default_wh
    else:
        target_wh = default_wh

    unit_cost = to_decimal(payload.unit_cost)
    if unit_cost == ZERO_MONEY and koi_row is not None:
        unit_cost = to_decimal(koi_row.cost_price)
    total_cost = (unit_cost * payload.qty).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

    item_listed_online = True if payload.is_listed_online is None else bool(payload.is_listed_online)
    outlet_public = _is_tenant_marketplace_public(db, tenant_id)

    item_name = raw_item_name
    item_cat_label = (payload.category or "").strip() or "Umum"
    item_unit_label = (payload.unit_label or "").strip()[:30] or "pcs"
    if koi_row is None:
        reg_manual = ensure_transaction_item_registered(
            db,
            tenant_id=tenant_id,
            branch_id=branch.public_id,
            item_name=raw_item_name,
            item_code=payload.item_code,
            barcode=payload.barcode,
            category=item_cat_label,
            unit_label=item_unit_label,
            cost_price=unit_cost,
            sell_price=ZERO_MONEY,
            source_tag="manual_stock",
            warehouse=target_wh,
            warehouse_movement_handled=True,
            reference_type="manual_stock",
            qty=payload.qty,
            is_listed_online=item_listed_online,
        )
        item_name = str(reg_manual.get("canonical_name") or raw_item_name)[:150]
        if unit_cost > ZERO_MONEY:
            _, norm_manual = normalize_item_name(item_name)
            if norm_manual:
                master_manual = db.execute(
                    select(MasterItem).where(
                        MasterItem.tenant_id == tenant_id,
                        MasterItem.normalized_name == norm_manual,
                    )
                ).scalar_one_or_none()
                if master_manual is not None:
                    item_cat_label = master_manual.category or item_cat_label
                    item_unit_label = master_manual.unit_label or item_unit_label
                    if to_decimal(master_manual.default_cost_price) <= ZERO_MONEY:
                        master_manual.default_cost_price = unit_cost
    else:
        item_cat_label = f"Ikan Koi - {koi_row.variety}" if koi_row.variety else "Ikan Koi"
        item_unit_label = "ekor"

    movement = InventoryMovement(
        tenant_id=tenant_id,
        branch_id=branch.public_id,
        warehouse_id=target_wh.id,
        koi_item_id=koi_row.id if koi_row is not None else None,
        item_name=item_name,
        movement_type=payload.movement_type,
        qty=payload.qty,
        unit_cost=unit_cost,
        total_cost=total_cost,
        reference_type="manual_stock",
        reference_id=None,
        source_module=payload.source_module or BRIDGE_WAREHOUSE,
        source_ref_id=payload.source_ref_id,
        is_listed_online=item_listed_online,
        notes=payload.notes.strip() if payload.notes else None,
    )
    db.add(movement)
    db.flush()
    movement.reference_id = movement.public_id

    if total_cost > ZERO_MONEY:
        try:
            create_balanced_journal(
                db,
                tenant_id=tenant_id,
                branch_id=branch.public_id,
                entry_date=wib_today(),
                reference_type="manual_stock",
                reference_id=movement.public_id,
                description=f"Stok masuk manual: {item_name} ({payload.qty} unit)",
                lines=[
                    {
                        "account_code": "1104",
                        "debit": total_cost,
                        "credit": ZERO_MONEY,
                        "memo": f"Penambahan stok {item_name}",
                    },
                    {
                        "account_code": payload.credit_account_code,
                        "debit": ZERO_MONEY,
                        "credit": total_cost,
                        "memo": f"Sumber pengadaan stok {item_name}",
                    },
                ],
                created_by=current_user.id,
            )
        except (ValueError, TypeError) as exc:
            db.rollback()
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=tenant_id,
        action="INVENTORY_STOCK_IN",
        entity_type="inventory_movement",
        entity_public_id=movement.public_id,
        after_data={
            "item_name": movement.item_name,
            "movement_type": movement.movement_type,
            "qty": movement.qty,
            "total_cost": movement.total_cost,
            "credit_account_code": payload.credit_account_code,
        },
        ip_address=client_ip(request),
    )
    db.commit()
    db.refresh(movement)

    return InventoryMovementResponse(
        public_id=movement.public_id,
        branch_id=movement.branch_id,
        warehouse_id=movement.warehouse_id,
        warehouse_name=target_wh.name,
        koi_item_id=movement.koi_item_id,
        item_name=movement.item_name,
        category=item_cat_label,
        unit_label=item_unit_label,
        movement_type=movement.movement_type,  # type: ignore[arg-type]
        qty=movement.qty,
        unit_cost=movement.unit_cost if can_view_cost else None,
        total_cost=movement.total_cost if can_view_cost else None,
        reference_type=movement.reference_type,
        reference_id=movement.reference_id,
        source_module=getattr(movement, "source_module", None),
        source_ref_id=getattr(movement, "source_ref_id", None),
        is_listed_online=bool(getattr(movement, "is_listed_online", True)),
        effective_marketplace_visible=bool(
            outlet_public and getattr(movement, "is_listed_online", True)
        ),
        notes=movement.notes,
        created_at=ensure_utc(movement.created_at) or utcnow(),
    )


@router.get("/pos/barcode-lookup", response_model=BarcodeLookupResponse)
def lookup_pos_barcode(
    code: str = Query(..., min_length=1, max_length=120),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> BarcodeLookupResponse:
    """Cari barang di Master Barang & Katalog Koi berdasarkan hasil scan Barcode / QR Code."""
    tenant_id = require_user_tenant_id(current_user)
    if current_user.role not in ("superadmin", "owner"):
        perms, _ = get_effective_permissions(db, current_user)
        allowed = any(
            bool(perms.get(mod, {}).get("can_view", False))
            or bool(perms.get(mod, {}).get("can_create_edit", False))
            for mod in ("pos", "inventory", "finance_sak")
        )
        if not allowed:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Peran Anda belum memiliki izin mencari barcode barang.",
            )

    can_view_cost = (
        get_user_can_view_cost(db, current_user, "pos")
        or get_user_can_view_cost(db, current_user, "inventory")
    )
    result = lookup_tenant_items_by_barcode(db, tenant_id, code, include_cost=can_view_cost)
    matches = [BarcodeLookupMatchItem(**row) for row in result["matches"]]  # type: ignore[arg-type]
    return BarcodeLookupResponse(
        code=str(result["code"]),
        detected_format=str(result["detected_format"]),
        duplicate_barcode=bool(result["duplicate_barcode"]),
        matches=matches,
    )


@router.patch("/inventory/movements/{public_id}/barcode", response_model=InventoryMovementResponse)
def update_inventory_movement_barcode(
    public_id: str,
    payload: InventoryMovementUpdateBarcodeRequest,
    request: Request,
    current_user: User = Depends(require_permission("inventory", "create_edit")),
    db: Session = Depends(get_db),
) -> InventoryMovementResponse:
    """Simpan atau perbarui barcode & format barang langsung dari ikon Barcode Gudang."""
    tenant_id = require_user_tenant_id(current_user)
    can_view_cost = get_user_can_view_cost(db, current_user, "inventory")
    repo = TenantScopedRepository(db, InventoryMovement, tenant_id)
    mov = repo.get_by_public_id(public_id)
    if mov is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Catatan item gudang tidak ditemukan.",
        )

    clean_barcode = normalize_barcode_code(payload.barcode)
    resolved_format = (
        detect_barcode_format(clean_barcode, payload.barcode_format)
        if clean_barcode
        else None
    )
    before_bc: Optional[str] = None
    before_fmt: Optional[str] = None

    if mov.koi_item_id is not None:
        koi = db.execute(
            select(KoiItem).where(
                KoiItem.id == mov.koi_item_id,
                KoiItem.tenant_id == tenant_id,
            )
        ).scalar_one_or_none()
        if koi is not None:
            before_bc = koi.barcode
            before_fmt = koi.barcode_format
            koi.barcode = clean_barcode
            koi.barcode_format = resolved_format
    else:
        display_name, norm_name = normalize_item_name(mov.item_name)
        if norm_name:
            master = db.execute(
                select(MasterItem).where(
                    MasterItem.tenant_id == tenant_id,
                    MasterItem.normalized_name == norm_name,
                )
            ).scalar_one_or_none()
            if master is not None:
                before_bc = master.barcode
                before_fmt = master.barcode_format
                master.barcode = clean_barcode
                master.barcode_format = resolved_format
                master.is_active = True
            elif clean_barcode:
                # Buat entri MasterItem otomatis agar hasil scan POS langsung menemukan barang ini
                master = MasterItem(
                    tenant_id=tenant_id,
                    branch_id=mov.branch_id,
                    barcode=clean_barcode,
                    barcode_format=resolved_format,
                    name=display_name or mov.item_name[:140],
                    normalized_name=norm_name[:140],
                    category="Umum",
                    unit_label="pcs",
                    default_cost_price=to_decimal(mov.unit_cost),
                    default_sell_price=ZERO_MONEY,
                    default_stock_qty=max(0, int(mov.qty)),
                    source_tag="warehouse_barcode",
                    is_active=True,
                )
                db.add(master)

    wh = db.execute(
        select(PondWarehouse).where(
            PondWarehouse.id == mov.warehouse_id,
            PondWarehouse.tenant_id == tenant_id,
        )
    ).scalar_one_or_none()

    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=tenant_id,
        action="INVENTORY_MOVEMENT_BARCODE_UPDATE",
        entity_type="inventory_movement",
        entity_public_id=mov.public_id,
        before_data={"barcode": before_bc, "barcode_format": before_fmt},
        after_data={"barcode": clean_barcode, "barcode_format": resolved_format},
        ip_address=client_ip(request),
    )
    db.commit()
    db.refresh(mov)

    outlet_public = _is_tenant_marketplace_public(db, tenant_id)
    mov_listed = bool(getattr(mov, "is_listed_online", True))

    return InventoryMovementResponse(
        public_id=mov.public_id,
        branch_id=mov.branch_id,
        warehouse_id=mov.warehouse_id,
        warehouse_name=wh.name if wh is not None else None,
        koi_item_id=mov.koi_item_id,
        item_name=mov.item_name,
        movement_type=mov.movement_type,  # type: ignore[arg-type]
        qty=mov.qty,
        unit_cost=mov.unit_cost if can_view_cost else None,
        total_cost=mov.total_cost if can_view_cost else None,
        reference_type=mov.reference_type,
        reference_id=mov.reference_id,
        source_module=getattr(mov, "source_module", None),
        source_ref_id=getattr(mov, "source_ref_id", None),
        barcode=clean_barcode,
        barcode_format=resolved_format,
        is_listed_online=mov_listed,
        effective_marketplace_visible=bool(outlet_public and mov_listed),
        notes=mov.notes,
        created_at=ensure_utc(mov.created_at) or utcnow(),
    )
