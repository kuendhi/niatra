import calendar
import uuid
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP
from typing import Any, Dict, List, Optional, Set, Tuple

from fastapi import HTTPException, status
from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from app.models.accounting import ChartOfAccount, JournalEntry, JournalLine
from app.models.core_operations import InventoryMovement
from app.models.customer_invoice import (
    CustomerInvoice,
    CustomerInvoiceItem,
    CustomerInvoicePayment,
)
from app.models.customer_recurring import Customer
from app.models.koi_item import KoiItem
from app.models.payment_account import PaymentAccount
from app.models.pond_warehouse import PondWarehouse
from app.models.user import User
from app.schemas.auth_schema import SignerInfoResponse
from app.schemas.invoice_schema import (
    CustomerInvoiceCreate,
    CustomerInvoiceItemInput,
    CustomerInvoiceItemResponse,
    CustomerInvoicePayPayload,
    CustomerInvoicePaymentResponse,
    CustomerInvoiceProcessRecurringResponse,
    CustomerInvoiceResponse,
    CustomerInvoiceSummaryResponse,
    CustomerInvoiceUpdate,
)
from app.services.accounting_service import (
    MONEY_QUANT,
    ZERO_MONEY,
    create_balanced_journal,
    ensure_tenant_coa,
    format_compact_items_summary,
    to_decimal,
)
from app.services.addon_registry_service import (
    BRIDGE_POND_CULTIVATION,
    BRIDGE_WAREHOUSE,
)
from app.services.auto_item_registry_service import ensure_transaction_item_registered
from app.services.audit_service import log_audit
from app.services.customer_service import (
    clean_customer_display_name,
    normalize_customer_name,
)
from app.services.inventory_service import (
    compute_warehouse_item_available_qty,
    get_or_create_default_warehouse,
)
from app.services.payment_method_service import (
    format_payment_method_label,
    normalize_payment_method_label,
    resolve_sak_cash_bank_code,
)
from app.services.pos_finance_helpers import (
    resolve_payment_account,
    resolve_tenant_branch,
    resolve_tenant_signer,
)
from app.services.security_utils import ensure_utc, utcnow

_RECURRING_FREQUENCIES = frozenset(
    {"weekly", "monthly", "quarterly", "semi_annual", "annual", "custom"}
)
_ALLOWED_PAYMENT_METHODS = frozenset(
    {"qris", "cash", "transfer", "payment_gateway", "other"}
)


def _q2(value: Decimal) -> Decimal:
    return value.quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)


def _normalize_payment_method_label(
    payment_method: str, raw_label: Optional[str]
) -> Optional[str]:
    return normalize_payment_method_label(payment_method, raw_label)


def _resolve_cash_coa_code(
    payment_method: str,
    payment_account_id: Optional[int],
    payment_method_label: Optional[str] = None,
) -> str:
    return resolve_sak_cash_bank_code(
        payment_method,
        payment_account_id=payment_account_id,
        custom_label=payment_method_label,
    )


def _format_payment_method_desc(
    payment_method: str, payment_method_label: Optional[str] = None
) -> str:
    return format_payment_method_label(payment_method, payment_method_label)


def _normalize_phone_digits(raw: Optional[str]) -> str:
    digits = "".join(ch for ch in (raw or "") if ch.isdigit())
    if digits.startswith("62"):
        return "0" + digits[2:]
    return digits


def _add_months_clamped(src: date, months: int) -> date:
    total_months = (src.year * 12 + (src.month - 1)) + months
    target_year = total_months // 12
    target_month = (total_months % 12) + 1
    max_day = calendar.monthrange(target_year, target_month)[1]
    return date(target_year, target_month, min(src.day, max_day))


def advance_recurring_date(
    base_date: date,
    frequency: Optional[str],
    interval_days: Optional[int] = None,
) -> date:
    """Hitung tanggal jatuh siklus tagihan rutin berikutnya secara deterministik."""
    freq = (frequency or "monthly").strip().lower()
    if freq == "weekly":
        return base_date + timedelta(days=7)
    if freq == "monthly":
        return _add_months_clamped(base_date, 1)
    if freq == "quarterly":
        return _add_months_clamped(base_date, 3)
    if freq == "semi_annual":
        return _add_months_clamped(base_date, 6)
    if freq == "annual":
        return _add_months_clamped(base_date, 12)
    if freq == "custom":
        days = max(1, int(interval_days or 30))
        return base_date + timedelta(days=days)
    raise ValueError(f"Frekuensi tagihan rutin tidak dikenal: {frequency}")


def _next_customer_invoice_no(db: Session, tenant_id: str, issue_date: date) -> str:
    prefix = f"TAG-{issue_date.strftime('%Y%m%d')}-"
    existing = db.execute(
        select(CustomerInvoice.invoice_no).where(
            CustomerInvoice.tenant_id == tenant_id,
            CustomerInvoice.invoice_no.like(f"{prefix}%"),
        )
    ).scalars().all()
    max_seq = 0
    for code in existing:
        tail = str(code or "").replace(prefix, "").split("-")[0]
        if tail.isdigit():
            max_seq = max(max_seq, int(tail))
    return f"{prefix}{max_seq + 1:04d}"


def _resolve_or_create_invoice_customer(
    db: Session,
    *,
    tenant_id: str,
    branch_id: str,
    customer_public_id: Optional[str],
    customer_name: Optional[str],
    customer_whatsapp: Optional[str],
    customer_address: Optional[str],
    user_id: Optional[int],
    ip_address: Optional[str],
) -> Tuple[Customer, bool]:
    """
    Cari pelanggan/member di tenant aktif (ID -> No. HP -> Nama),
    atau buat member baru secara otomatis dan catat audit log.
    """
    clean_pub = (customer_public_id or "").strip()
    if clean_pub:
        cust = db.execute(
            select(Customer).where(
                Customer.tenant_id == tenant_id,
                Customer.public_id == clean_pub,
            )
        ).scalar_one_or_none()
        if cust is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Pelanggan tidak ditemukan pada outlet/vendor Anda.",
            )
        if not cust.is_active:
            cust.is_active = True
        return cust, False

    clean_wa = (customer_whatsapp or "").strip()[:30]
    norm_wa = _normalize_phone_digits(clean_wa)
    display_name = clean_customer_display_name(customer_name)
    norm_name = normalize_customer_name(display_name)

    if norm_wa and len(norm_wa) >= 6:
        wa_candidates = db.execute(
            select(Customer).where(
                Customer.tenant_id == tenant_id,
                Customer.whatsapp.is_not(None),
            )
        ).scalars().all()
        for cand in wa_candidates:
            if _normalize_phone_digits(cand.whatsapp) == norm_wa:
                if not cand.is_active:
                    cand.is_active = True
                return cand, False

    if len(norm_name) >= 2:
        by_name = db.execute(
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
        if by_name is not None:
            if clean_wa and not (by_name.whatsapp and by_name.whatsapp.strip()):
                by_name.whatsapp = clean_wa
            if customer_address and not (by_name.address and by_name.address.strip()):
                by_name.address = customer_address.strip()
            if not by_name.normalized_name:
                by_name.normalized_name = norm_name
            if not by_name.is_active:
                by_name.is_active = True
            return by_name, False

    final_name = display_name if len(display_name) >= 2 else f"Member {clean_wa}"
    final_norm = normalize_customer_name(final_name)
    created = Customer(
        tenant_id=tenant_id,
        branch_id=branch_id,
        name=final_name[:120],
        normalized_name=final_norm,
        company_name=None,
        whatsapp=clean_wa or None,
        email=None,
        address=(customer_address or "").strip() or None,
        city=None,
        notes="Otomatis terdaftar dari pembuatan tagihan pelanggan.",
        is_active=True,
    )
    db.add(created)
    db.flush()

    log_audit(
        db,
        user_id=user_id,
        tenant_id=tenant_id,
        action="customer_auto_registered_invoice",
        entity_type="customer",
        entity_public_id=created.public_id,
        after_data={
            "name": created.name,
            "whatsapp": created.whatsapp,
            "branch_id": created.branch_id,
        },
        ip_address=ip_address,
    )
    return created, True


def _resolve_warehouse_and_process_item(
    db: Session,
    *,
    tenant_id: str,
    branch_id: str,
    default_wh: PondWarehouse,
    invoice_public_id: str,
    invoice_no: str,
    item_input: CustomerInvoiceItemInput,
) -> Tuple[CustomerInvoiceItem, Decimal, Decimal]:
    """
    Proses stok per item tagihan:
    - 'goods' & stok tersedia -> potong gudang ('deduct_warehouse').
    - 'goods' & belum ada di gudang -> buat aset gudang baru ('created_warehouse_asset') + catat mutasi.
    - 'service' / 'other' -> 'service_only' tanpa memaksa stok fisik negatif.
    Mengembalikan `(CustomerInvoiceItem, auto_in_cost_total, cogs_out_total)`.
    """
    clean_name = item_input.item_name.strip()[:150]
    clean_item_notes = (item_input.item_notes or "").strip()[:500] or None
    qty = _q2(to_decimal(item_input.qty))
    unit_price = _q2(to_decimal(item_input.unit_price))
    unit_cost = _q2(to_decimal(item_input.unit_cost))
    subtotal = _q2(qty * unit_price)

    if item_input.item_type != "goods":
        inv_item = CustomerInvoiceItem(
            tenant_id=tenant_id,
            item_id=None,
            item_name=clean_name,
            item_notes=clean_item_notes,
            item_type=item_input.item_type,
            qty=qty,
            unit=item_input.unit.strip()[:30] or "unit",
            unit_price=unit_price,
            subtotal=subtotal,
            stock_action="service_only",
            source_module="customer_invoice",
            source_ref_id=f"svc:{clean_name.lower()[:40]}",
        )
        return inv_item, ZERO_MONEY, ZERO_MONEY

    qty_int = max(1, int(qty.to_integral_value(rounding=ROUND_HALF_UP)))

    matched_koi: Optional[KoiItem] = None
    if item_input.koi_item_public_id:
        matched_koi = db.execute(
            select(KoiItem).where(
                KoiItem.tenant_id == tenant_id,
                KoiItem.public_id == item_input.koi_item_public_id.strip(),
                KoiItem.deleted_at.is_(None),
            )
        ).scalar_one_or_none()
        if matched_koi is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Item katalog stok tidak ditemukan pada outlet/vendor Anda.",
            )
    else:
        matched_koi = db.execute(
            select(KoiItem)
            .where(
                KoiItem.tenant_id == tenant_id,
                KoiItem.deleted_at.is_(None),
                func.lower(func.trim(KoiItem.name)) == clean_name.lower(),
                KoiItem.stock_qty >= qty_int,
            )
            .order_by(KoiItem.stock_qty.desc(), KoiItem.id.asc())
            .limit(1)
        ).scalar_one_or_none()

    if matched_koi is not None and matched_koi.stock_qty >= qty_int:
        matched_koi.stock_qty -= qty_int
        if matched_koi.stock_qty == 0:
            matched_koi.status = "sold"
        target_wh_id = default_wh.id
        if matched_koi.pond_id:
            pond_row = db.execute(
                select(PondWarehouse).where(
                    PondWarehouse.tenant_id == tenant_id,
                    PondWarehouse.public_id == matched_koi.pond_id,
                )
            ).scalar_one_or_none()
            if pond_row is not None:
                target_wh_id = pond_row.id

        eff_cost = _q2(to_decimal(matched_koi.cost_price))
        cogs_total = _q2(eff_cost * qty)
        src_mod = BRIDGE_POND_CULTIVATION if matched_koi.pond_id else BRIDGE_WAREHOUSE
        src_ref = f"koi:{matched_koi.public_id}"[:64]

        db.add(
            InventoryMovement(
                tenant_id=tenant_id,
                branch_id=branch_id,
                warehouse_id=target_wh_id,
                koi_item_id=matched_koi.id,
                item_name=matched_koi.name,
                movement_type="sale_out",
                qty=qty_int,
                unit_cost=eff_cost,
                total_cost=cogs_total,
                reference_type="customer_invoice",
                reference_id=invoice_public_id,
                source_module=src_mod,
                source_ref_id=src_ref,
                notes=f"Tagihan {invoice_no}"[:255],
            )
        )
        inv_item = CustomerInvoiceItem(
            tenant_id=tenant_id,
            item_id=matched_koi.id,
            item_name=matched_koi.name,
            item_notes=clean_item_notes,
            item_type="goods",
            qty=qty,
            unit=item_input.unit.strip()[:30] or "ekor",
            unit_price=unit_price,
            subtotal=subtotal,
            stock_action="deduct_warehouse",
            source_module=src_mod,
            source_ref_id=src_ref,
        )
        return inv_item, ZERO_MONEY, cogs_total

    reg_info = ensure_transaction_item_registered(
        db,
        tenant_id=tenant_id,
        branch_id=branch_id,
        item_name=clean_name,
        item_code=item_input.item_code,
        barcode=item_input.barcode,
        category="Umum",
        unit_label=item_input.unit.strip()[:30] or "unit",
        cost_price=unit_cost,
        sell_price=unit_price,
        source_tag="auto_invoice",
        warehouse=default_wh,
        warehouse_movement_handled=True,
        reference_type="customer_invoice",
        reference_id=invoice_public_id,
        qty=qty_int,
        is_listed_online=True,
    )
    canonical_name = str(reg_info.get("canonical_name") or clean_name)[:150]

    available_qty, latest_cost, matched_wh_id, matched_mod, matched_ref = (
        compute_warehouse_item_available_qty(db, tenant_id, item_name=canonical_name)
    )
    if available_qty >= qty_int:
        target_wh_id = matched_wh_id if matched_wh_id is not None else default_wh.id
        eff_cost = latest_cost if latest_cost > ZERO_MONEY else unit_cost
        cogs_total = _q2(eff_cost * qty)
        src_mod = matched_mod or BRIDGE_WAREHOUSE
        src_ref = (matched_ref or f"wh:{target_wh_id}:{canonical_name.lower()[:32]}")[:64]

        db.add(
            InventoryMovement(
                tenant_id=tenant_id,
                branch_id=branch_id,
                warehouse_id=target_wh_id,
                koi_item_id=None,
                item_name=canonical_name,
                movement_type="sale_out",
                qty=qty_int,
                unit_cost=eff_cost,
                total_cost=cogs_total,
                reference_type="customer_invoice",
                reference_id=invoice_public_id,
                source_module=src_mod,
                source_ref_id=src_ref,
                notes=f"Potong stok gudang via tagihan {invoice_no}"[:255],
            )
        )
        inv_item = CustomerInvoiceItem(
            tenant_id=tenant_id,
            item_id=None,
            item_name=canonical_name,
            item_notes=clean_item_notes,
            item_type="goods",
            qty=qty,
            unit=item_input.unit.strip()[:30] or "unit",
            unit_price=unit_price,
            subtotal=subtotal,
            stock_action="deduct_warehouse",
            source_module=src_mod,
            source_ref_id=src_ref,
        )
        return inv_item, ZERO_MONEY, cogs_total

    # Item barang belum ada atau stok kurang -> pakai stok gudang yang ada dulu + catat auto_in selisih
    shortfall_qty = qty_int - available_qty if available_qty > 0 else qty_int
    asset_cost_total = _q2(unit_cost * Decimal(shortfall_qty))
    eff_out_cost = latest_cost if (available_qty > 0 and latest_cost > ZERO_MONEY) else unit_cost
    cogs_total = _q2(eff_out_cost * qty)
    src_ref = matched_ref or f"inv_asset:{canonical_name.lower()[:40]}"[:64]
    target_wh_id = matched_wh_id if (available_qty > 0 and matched_wh_id is not None) else default_wh.id
    if shortfall_qty > 0:
        db.add(
            InventoryMovement(
                tenant_id=tenant_id,
                branch_id=branch_id,
                warehouse_id=target_wh_id,
                koi_item_id=None,
                item_name=canonical_name,
                movement_type="auto_in",
                qty=shortfall_qty,
                unit_cost=unit_cost,
                total_cost=asset_cost_total,
                reference_type="customer_invoice_asset",
                reference_id=invoice_public_id,
                source_module=BRIDGE_WAREHOUSE,
                source_ref_id=src_ref,
                notes=f"Aset gudang otomatis dari tagihan {invoice_no}"[:255],
            )
        )
    db.add(
        InventoryMovement(
            tenant_id=tenant_id,
            branch_id=branch_id,
            warehouse_id=target_wh_id,
            koi_item_id=None,
            item_name=canonical_name,
            movement_type="sale_out",
            qty=qty_int,
            unit_cost=eff_out_cost,
            total_cost=cogs_total,
            reference_type="customer_invoice",
            reference_id=invoice_public_id,
            source_module=BRIDGE_WAREHOUSE,
            source_ref_id=src_ref,
            notes=f"Penyerahan aset gudang tagihan {invoice_no}"[:255],
        )
    )
    inv_item = CustomerInvoiceItem(
        tenant_id=tenant_id,
        item_id=None,
        item_name=canonical_name,
        item_notes=clean_item_notes,
        item_type="goods",
        qty=qty,
        unit=item_input.unit.strip()[:30] or "unit",
        unit_price=unit_price,
        subtotal=subtotal,
        stock_action="created_warehouse_asset",
        source_module=BRIDGE_WAREHOUSE,
        source_ref_id=src_ref,
    )
    return inv_item, asset_cost_total, cogs_total


def _post_customer_invoice_issue_journal(
    db: Session,
    *,
    invoice: CustomerInvoice,
    customer_name: str,
    items: List[CustomerInvoiceItem],
    payment_method: str,
    payment_method_label: Optional[str],
    payment_account_id: Optional[int],
    initial_received: Decimal,
    overpaid_amount: Decimal,
    auto_in_cost_total: Decimal,
    cogs_out_total: Decimal,
    attachment_url: Optional[str] = None,
    created_by: Optional[int],
) -> Optional[JournalEntry]:
    """Catat jurnal akrual/tunai tagihan pelanggan SAK seimbang ke Jurnal Umum & Laporan Keuangan."""
    if invoice.public_id:
        existing_issue_journal = db.execute(
            select(JournalEntry).where(
                JournalEntry.tenant_id == invoice.tenant_id,
                JournalEntry.reference_type == "customer_invoice",
                JournalEntry.reference_id == invoice.public_id,
            )
        ).scalar_one_or_none()
        if existing_issue_journal is not None:
            return existing_issue_journal

    total_amount = _q2(to_decimal(invoice.total_amount))
    if total_amount <= ZERO_MONEY:
        return None

    received_amount = _q2(initial_received)
    overpaid = _q2(overpaid_amount)
    remaining_amount = _q2(to_decimal(invoice.remaining_amount))
    goods_rev = ZERO_MONEY
    service_rev = ZERO_MONEY
    for it in items:
        sub = _q2(to_decimal(it.subtotal))
        if it.item_type == "goods":
            goods_rev += sub
        else:
            service_rev += sub
    goods_rev = _q2(goods_rev)
    service_rev = _q2(service_rev)

    lines: List[Dict[str, Any]] = []
    if received_amount > ZERO_MONEY:
        cash_code = _resolve_cash_coa_code(
            payment_method, payment_account_id, payment_method_label=payment_method_label
        )
        method_desc = _format_payment_method_desc(payment_method, payment_method_label)
        lines.append(
            {
                "account_code": cash_code,
                "debit": received_amount,
                "credit": ZERO_MONEY,
                "memo": f"Pembayaran awal ({method_desc}) tagihan {invoice.invoice_no} ({customer_name})",
            }
        )
    if remaining_amount > ZERO_MONEY:
        lines.append(
            {
                "account_code": "1103",
                "debit": remaining_amount,
                "credit": ZERO_MONEY,
                "memo": f"Piutang tagihan {invoice.invoice_no} ({customer_name})",
            }
        )
    if goods_rev > ZERO_MONEY:
        lines.append(
            {
                "account_code": "4101",
                "debit": ZERO_MONEY,
                "credit": goods_rev,
                "memo": f"Pendapatan barang tagihan {invoice.invoice_no}",
            }
        )
    if service_rev > ZERO_MONEY:
        lines.append(
            {
                "account_code": "4103",
                "debit": ZERO_MONEY,
                "credit": service_rev,
                "memo": f"Pendapatan jasa tagihan {invoice.invoice_no}",
            }
        )
    if overpaid > ZERO_MONEY:
        lines.append(
            {
                "account_code": "2104",
                "debit": ZERO_MONEY,
                "credit": overpaid,
                "memo": f"Titipan / kelebihan bayar tagihan {invoice.invoice_no} ({customer_name})",
            }
        )

    if cogs_out_total > ZERO_MONEY:
        lines.append(
            {
                "account_code": "5101",
                "debit": cogs_out_total,
                "credit": ZERO_MONEY,
                "memo": f"HPP barang tagihan {invoice.invoice_no}",
            }
        )
        lines.append(
            {
                "account_code": "1104",
                "debit": ZERO_MONEY,
                "credit": cogs_out_total,
                "memo": f"Persediaan keluar tagihan {invoice.invoice_no}",
            }
        )

    ensure_tenant_coa(db, invoice.tenant_id)
    items_summary = format_compact_items_summary(
        [it.item_name for it in items], max_len=56
    )
    inv_desc = (
        f"Tagihan {invoice.invoice_no} - {customer_name} | {items_summary}"
        if items_summary
        else f"Tagihan {invoice.invoice_no} - {customer_name}"
    )[:255]
    return create_balanced_journal(
        db,
        tenant_id=invoice.tenant_id,
        branch_id=invoice.branch_id,
        entry_date=invoice.invoice_date,
        reference_type="customer_invoice",
        reference_id=invoice.public_id,
        description=inv_desc,
        lines=lines,
        attachment_url=attachment_url,
        created_by=created_by,
    )


def _post_customer_invoice_payment_journal(
    db: Session,
    *,
    invoice: CustomerInvoice,
    customer_name: str,
    amount_received: Decimal,
    applied_amount: Decimal,
    overpaid_amount: Decimal,
    payment_method: str,
    payment_method_label: Optional[str],
    payment_account_id: Optional[int],
    payment_date: date,
    pay_ref_id: str,
    attachment_url: Optional[str] = None,
    created_by: Optional[int],
) -> JournalEntry:
    cash_code = _resolve_cash_coa_code(
        payment_method, payment_account_id, payment_method_label=payment_method_label
    )
    method_desc = _format_payment_method_desc(payment_method, payment_method_label)
    ensure_tenant_coa(db, invoice.tenant_id)

    lines: List[Dict[str, Any]] = [
        {
            "account_code": cash_code,
            "debit": _q2(amount_received),
            "credit": ZERO_MONEY,
            "memo": f"Terima bayar ({method_desc}) tagihan {invoice.invoice_no}",
        }
    ]
    if applied_amount > ZERO_MONEY:
        lines.append(
            {
                "account_code": "1103",
                "debit": ZERO_MONEY,
                "credit": _q2(applied_amount),
                "memo": f"Pelunasan piutang tagihan {invoice.invoice_no}",
            }
        )
    if overpaid_amount > ZERO_MONEY:
        lines.append(
            {
                "account_code": "2104",
                "debit": ZERO_MONEY,
                "credit": _q2(overpaid_amount),
                "memo": f"Titipan / kelebihan bayar pelanggan tagihan {invoice.invoice_no}",
            }
        )

    return create_balanced_journal(
        db,
        tenant_id=invoice.tenant_id,
        branch_id=invoice.branch_id,
        entry_date=payment_date,
        reference_type="customer_invoice_payment",
        reference_id=pay_ref_id,
        description=f"Pembayaran ({method_desc}) tagihan {invoice.invoice_no} - {customer_name}",
        lines=lines,
        attachment_url=attachment_url,
        created_by=created_by,
    )


def build_payment_account_public_map(
    db: Session,
    tenant_id: str,
    invoices: List[CustomerInvoice],
) -> Dict[int, str]:
    acc_ids: Set[int] = set()
    for inv in invoices:
        for pay in (inv.payments or []):
            if pay.payment_account_id is not None:
                acc_ids.add(int(pay.payment_account_id))
    if not acc_ids:
        return {}
    rows = db.execute(
        select(PaymentAccount.id, PaymentAccount.public_id).where(
            PaymentAccount.tenant_id == tenant_id,
            PaymentAccount.id.in_(acc_ids),
        )
    ).all()
    return {int(row_id): str(row_pub) for row_id, row_pub in rows}


def evaluate_invoice_edit_eligibility(
    invoice: CustomerInvoice,
    *,
    has_payment_rows_override: Optional[bool] = None,
) -> Tuple[bool, Optional[str]]:
    """
    Validasi SAK ketat: invoice hanya boleh diedit jika belum lunas DAN
    belum memiliki pembayaran sama sekali (tanpa DP/cicilan parsial).
    """
    inv_status = (invoice.status or "").strip().lower()
    paid_amt = _q2(to_decimal(invoice.paid_amount))
    overpaid_amt = _q2(to_decimal(invoice.overpaid_amount or ZERO_MONEY))
    rem_amt = _q2(to_decimal(invoice.remaining_amount))
    has_pay_rows = (
        has_payment_rows_override
        if has_payment_rows_override is not None
        else len(invoice.payments or []) > 0
    )

    if inv_status == "cancelled":
        return False, "Tagihan yang sudah dibatalkan tidak bisa diubah."
    if inv_status == "paid" or (paid_amt > ZERO_MONEY and rem_amt <= ZERO_MONEY):
        return False, "Tagihan ini sudah lunas / terbayar penuh sehingga tidak bisa diubah."
    if paid_amt > ZERO_MONEY or overpaid_amt > ZERO_MONEY or has_pay_rows or inv_status == "partial":
        return (
            False,
            "Tagihan tidak bisa diubah karena sudah ada pembayaran (DP atau cicilan). "
            "Menurut pembukuan SAK, silakan buat kuitansi/nota baru agar riwayat bayar tetap aman.",
        )
    if rem_amt <= ZERO_MONEY and _q2(to_decimal(invoice.total_amount)) > ZERO_MONEY:
        return False, "Tagihan ini sudah tidak memiliki sisa tagihan sehingga tidak bisa diubah."
    return True, None


def serialize_customer_invoice(
    invoice: CustomerInvoice,
    *,
    customer: Optional[Customer] = None,
    auto_created_customer: bool = False,
    account_pub_map: Optional[Dict[int, str]] = None,
    signer_info: Optional[SignerInfoResponse] = None,
) -> CustomerInvoiceResponse:
    cust_name = customer.name if customer is not None else "Pelanggan"
    cust_pub = customer.public_id if customer is not None else ""
    cust_wa = customer.whatsapp if customer is not None else None
    cust_deposit = (
        _q2(to_decimal(customer.deposit_balance))
        if customer is not None and customer.deposit_balance is not None
        else ZERO_MONEY
    )
    item_responses = [
        CustomerInvoiceItemResponse(
            id=it.id,
            item_name=it.item_name,
            item_notes=it.item_notes,
            item_type=it.item_type,  # type: ignore[arg-type]
            qty=_q2(to_decimal(it.qty)),
            unit=it.unit,
            unit_price=_q2(to_decimal(it.unit_price)),
            subtotal=_q2(to_decimal(it.subtotal)),
            stock_action=it.stock_action,
            source_module=it.source_module,
            source_ref_id=it.source_ref_id,
        )
        for it in (invoice.items or [])
    ]
    pub_map = account_pub_map or {}
    payment_responses = [
        CustomerInvoicePaymentResponse(
            public_id=pay.public_id,
            payment_date=pay.payment_date,
            amount_received=_q2(to_decimal(pay.amount_received)),
            applied_amount=_q2(to_decimal(pay.applied_amount)),
            overpaid_amount=_q2(to_decimal(pay.overpaid_amount)),
            payment_method=(
                pay.payment_method
                if pay.payment_method in _ALLOWED_PAYMENT_METHODS
                else "other"
            ),  # type: ignore[arg-type]
            payment_method_label=pay.payment_method_label,
            payment_account_id=(
                pub_map.get(int(pay.payment_account_id))
                if pay.payment_account_id is not None
                else None
            ),
            notes=pay.notes,
            attachment_url=pay.attachment_url,
            created_at=ensure_utc(pay.created_at) or utcnow(),
        )
        for pay in (invoice.payments or [])
    ]
    last_method = (
        invoice.last_payment_method
        if invoice.last_payment_method in _ALLOWED_PAYMENT_METHODS
        else None
    )
    last_payment_att = next(
        (p.attachment_url for p in reversed(payment_responses) if p.attachment_url),
        None,
    )
    can_edit, edit_blocked_reason = evaluate_invoice_edit_eligibility(invoice)
    return CustomerInvoiceResponse(
        public_id=invoice.public_id,
        branch_id=invoice.branch_id,
        invoice_no=invoice.invoice_no,
        customer_public_id=cust_pub,
        customer_name=cust_name,
        customer_whatsapp=cust_wa,
        auto_created_customer=auto_created_customer,
        invoice_date=invoice.invoice_date,
        due_date=invoice.due_date,
        billing_mode=invoice.billing_mode,  # type: ignore[arg-type]
        recurring_frequency=invoice.recurring_frequency,  # type: ignore[arg-type]
        recurring_interval_days=invoice.recurring_interval_days,
        next_run_date=invoice.next_run_date,
        is_recurring_active=bool(invoice.is_recurring_active),
        parent_recurring_id=invoice.parent_recurring_id,
        total_amount=_q2(to_decimal(invoice.total_amount)),
        paid_amount=_q2(to_decimal(invoice.paid_amount)),
        remaining_amount=_q2(to_decimal(invoice.remaining_amount)),
        overpaid_amount=_q2(to_decimal(invoice.overpaid_amount or ZERO_MONEY)),
        customer_deposit_balance=cust_deposit,
        last_payment_method=last_method,  # type: ignore[arg-type]
        last_payment_method_label=invoice.last_payment_method_label,
        last_payment_attachment_url=last_payment_att,
        status=invoice.status,  # type: ignore[arg-type]
        notes=invoice.notes,
        can_edit=can_edit,
        edit_blocked_reason=edit_blocked_reason,
        signer_info=signer_info,
        created_at=ensure_utc(invoice.created_at) or utcnow(),
        items=item_responses,
        payments=payment_responses,
    )


def create_customer_invoice(
    db: Session,
    *,
    tenant_id: str,
    current_user: User,
    payload: CustomerInvoiceCreate,
    ip_address: Optional[str] = None,
) -> CustomerInvoiceResponse:
    """Buat tagihan pelanggan (satu kali / rutin) beserta auto-member, stok gudang, dan jurnal SAK."""
    clean_req_id = (payload.client_request_id or "").strip()[:64] or None
    if clean_req_id:
        existing_idemp = db.execute(
            select(CustomerInvoice)
            .options(
                selectinload(CustomerInvoice.items),
                selectinload(CustomerInvoice.payments),
            )
            .where(
                CustomerInvoice.tenant_id == tenant_id,
                CustomerInvoice.client_request_id == clean_req_id,
            )
        ).scalar_one_or_none()
        if existing_idemp is not None:
            cust = db.execute(
                select(Customer).where(
                    Customer.tenant_id == tenant_id,
                    Customer.id == existing_idemp.customer_id,
                )
            ).scalar_one_or_none()
            pub_map = build_payment_account_public_map(db, tenant_id, [existing_idemp])
            inv_signer = SignerInfoResponse(
                **resolve_tenant_signer(
                    db,
                    tenant_id,
                    staff_user_id=existing_idemp.created_by,
                    doc_type="customer_invoice",
                    doc_number=existing_idemp.invoice_no,
                    doc_public_id=existing_idemp.public_id,
                    doc_date=existing_idemp.invoice_date.isoformat(),
                    branch_id=existing_idemp.branch_id,
                )
            )
            return serialize_customer_invoice(
                existing_idemp,
                customer=cust,
                account_pub_map=pub_map,
                signer_info=inv_signer,
            )

    branch = resolve_tenant_branch(db, tenant_id, current_user, payload.branch_id)
    default_wh = get_or_create_default_warehouse(db, tenant_id, branch.public_id)

    customer, auto_created_cust = _resolve_or_create_invoice_customer(
        db,
        tenant_id=tenant_id,
        branch_id=branch.public_id,
        customer_public_id=payload.customer_id,
        customer_name=payload.customer_name,
        customer_whatsapp=payload.customer_whatsapp,
        customer_address=payload.customer_address,
        user_id=current_user.id,
        ip_address=ip_address,
    )

    payment_account = resolve_payment_account(
        db,
        tenant_id,
        payment_account_public_id=payload.payment_account_id,
    )
    issue_date = payload.invoice_date or utcnow().date()

    # Validasi total nominal tagihan dari items
    total_amount = ZERO_MONEY
    for item_in in payload.items:
        total_amount += _q2(to_decimal(item_in.qty) * to_decimal(item_in.unit_price))
    total_amount = _q2(total_amount)
    if total_amount <= ZERO_MONEY:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Total nominal tagihan wajib lebih besar dari Rp 0.",
        )

    initial_paid = _q2(to_decimal(payload.initial_paid_amount))
    applied_init_paid = min(initial_paid, total_amount)
    overpaid_init = _q2(initial_paid - applied_init_paid)
    remaining_amount = _q2(total_amount - applied_init_paid)
    if remaining_amount <= ZERO_MONEY or applied_init_paid >= total_amount:
        remaining_amount = ZERO_MONEY
        inv_status = "paid"
    elif applied_init_paid > ZERO_MONEY:
        inv_status = "partial"
    else:
        inv_status = "unpaid"

    init_method_label = _normalize_payment_method_label(
        payload.payment_method, getattr(payload, "payment_method_label", None)
    )

    next_run_date: Optional[date] = None
    is_rec_active = False
    if payload.billing_mode == "recurring":
        is_rec_active = bool(payload.is_recurring_active)
        next_run_date = payload.next_run_date or advance_recurring_date(
            issue_date,
            payload.recurring_frequency,
            payload.recurring_interval_days,
        )

    invoice_pub_id = str(uuid.uuid4())
    invoice_no = _next_customer_invoice_no(db, tenant_id, issue_date)

    built_items: List[CustomerInvoiceItem] = []
    auto_in_cost_total = ZERO_MONEY
    cogs_out_total = ZERO_MONEY
    for item_in in payload.items:
        inv_item, in_cost, out_cost = _resolve_warehouse_and_process_item(
            db,
            tenant_id=tenant_id,
            branch_id=branch.public_id,
            default_wh=default_wh,
            invoice_public_id=invoice_pub_id,
            invoice_no=invoice_no,
            item_input=item_in,
        )
        built_items.append(inv_item)
        auto_in_cost_total = _q2(auto_in_cost_total + in_cost)
        cogs_out_total = _q2(cogs_out_total + out_cost)

    invoice = CustomerInvoice(
        public_id=invoice_pub_id,
        tenant_id=tenant_id,
        branch_id=branch.public_id,
        invoice_no=invoice_no,
        customer_id=customer.id,
        invoice_date=issue_date,
        due_date=payload.due_date,
        billing_mode=payload.billing_mode,
        recurring_frequency=payload.recurring_frequency if payload.billing_mode == "recurring" else None,
        recurring_interval_days=(
            payload.recurring_interval_days
            if payload.billing_mode == "recurring" and payload.recurring_frequency == "custom"
            else None
        ),
        next_run_date=next_run_date,
        is_recurring_active=is_rec_active,
        parent_recurring_id=None,
        recurring_cycle_date=None,
        total_amount=total_amount,
        paid_amount=applied_init_paid,
        remaining_amount=remaining_amount,
        overpaid_amount=overpaid_init,
        last_payment_method=payload.payment_method if initial_paid > ZERO_MONEY else None,
        last_payment_method_label=init_method_label if initial_paid > ZERO_MONEY else None,
        status=inv_status,
        notes=(payload.notes or "").strip() or None,
        client_request_id=clean_req_id,
        created_by=current_user.id,
        items=built_items,
    )
    db.add(invoice)
    db.flush()

    if overpaid_init > ZERO_MONEY:
        customer.deposit_balance = _q2(
            to_decimal(customer.deposit_balance or ZERO_MONEY) + overpaid_init
        )

    issue_journal = _post_customer_invoice_issue_journal(
        db,
        invoice=invoice,
        customer_name=customer.name,
        items=built_items,
        payment_method=payload.payment_method,
        payment_method_label=init_method_label,
        payment_account_id=payment_account.id if payment_account else None,
        initial_received=initial_paid,
        overpaid_amount=overpaid_init,
        auto_in_cost_total=auto_in_cost_total,
        cogs_out_total=cogs_out_total,
        attachment_url=payload.attachment_url if initial_paid > ZERO_MONEY else None,
        created_by=current_user.id,
    )

    if initial_paid > ZERO_MONEY:
        db.add(
            CustomerInvoicePayment(
                tenant_id=tenant_id,
                branch_id=branch.public_id,
                invoice_id=invoice.id,
                customer_id=customer.id,
                payment_date=issue_date,
                amount_received=initial_paid,
                applied_amount=applied_init_paid,
                overpaid_amount=overpaid_init,
                payment_method=payload.payment_method,
                payment_method_label=init_method_label,
                payment_account_id=payment_account.id if payment_account else None,
                journal_entry_id=issue_journal.id if issue_journal else None,
                notes="Pembayaran awal / DP saat tagihan dibuat.",
                attachment_url=payload.attachment_url,
                created_by=current_user.id,
            )
        )

    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=tenant_id,
        action="customer_invoice_created",
        entity_type="customer_invoice",
        entity_public_id=invoice.public_id,
        after_data={
            "invoice_no": invoice.invoice_no,
            "customer_id": customer.public_id,
            "billing_mode": invoice.billing_mode,
            "total_amount": str(invoice.total_amount),
            "paid_amount": str(invoice.paid_amount),
            "remaining_amount": str(invoice.remaining_amount),
            "overpaid_amount": str(invoice.overpaid_amount),
            "status": invoice.status,
            "stock_actions": [it.stock_action for it in built_items],
        },
        ip_address=ip_address,
    )
    db.commit()
    db.refresh(invoice)
    pub_map = build_payment_account_public_map(db, tenant_id, [invoice])
    inv_signer = SignerInfoResponse(
        **resolve_tenant_signer(
            db,
            tenant_id,
            staff_user=current_user,
            doc_type="customer_invoice",
            doc_number=invoice.invoice_no,
            doc_public_id=invoice.public_id,
            doc_date=invoice.invoice_date.isoformat(),
            branch_id=invoice.branch_id,
            branch_name=branch.name,
        )
    )
    return serialize_customer_invoice(
        invoice,
        customer=customer,
        auto_created_customer=auto_created_cust,
        account_pub_map=pub_map,
        signer_info=inv_signer,
    )


def pay_customer_invoice(
    db: Session,
    *,
    tenant_id: str,
    current_user: User,
    invoice_public_id: str,
    payload: CustomerInvoicePayPayload,
    ip_address: Optional[str] = None,
) -> CustomerInvoiceResponse:
    """Catat pembayaran/pelunasan tagihan (kurang bayar sebagian maupun kelebihan bayar/titipan) + jurnal kas/bank SAK."""
    invoice = db.execute(
        select(CustomerInvoice)
        .options(
            selectinload(CustomerInvoice.items),
            selectinload(CustomerInvoice.payments),
        )
        .where(
            CustomerInvoice.tenant_id == tenant_id,
            CustomerInvoice.public_id == invoice_public_id,
        )
    ).scalar_one_or_none()
    if invoice is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Tagihan pelanggan tidak ditemukan pada outlet/vendor Anda.",
        )

    remaining = _q2(to_decimal(invoice.remaining_amount))
    if invoice.status == "paid" or remaining <= ZERO_MONEY:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Tagihan ini sudah berstatus lunas / selesai.",
        )

    pay_amount = _q2(to_decimal(payload.amount))
    if pay_amount <= ZERO_MONEY:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Nominal pembayaran harus lebih besar dari Rp 0.",
        )

    applied_amount = min(pay_amount, remaining)
    overpaid_amount = _q2(pay_amount - applied_amount)

    payment_account = resolve_payment_account(
        db,
        tenant_id,
        payment_account_public_id=payload.payment_account_id,
    )
    customer = db.execute(
        select(Customer).where(
            Customer.tenant_id == tenant_id,
            Customer.id == invoice.customer_id,
        )
    ).scalar_one_or_none()

    before_snapshot = {
        "paid_amount": str(invoice.paid_amount),
        "remaining_amount": str(invoice.remaining_amount),
        "overpaid_amount": str(invoice.overpaid_amount or ZERO_MONEY),
        "status": invoice.status,
        "customer_deposit_balance": str(customer.deposit_balance or ZERO_MONEY) if customer else "0.00",
    }

    total_amount = _q2(to_decimal(invoice.total_amount))
    new_paid = _q2(to_decimal(invoice.paid_amount) + applied_amount)
    new_remaining = _q2(total_amount - new_paid)
    if new_remaining <= ZERO_MONEY or new_paid >= total_amount:
        new_remaining = ZERO_MONEY
        new_status = "paid"
    else:
        new_status = "partial"

    method_label = _normalize_payment_method_label(
        payload.payment_method, payload.payment_method_label
    )
    method_desc = _format_payment_method_desc(payload.payment_method, method_label)

    invoice.paid_amount = new_paid
    invoice.remaining_amount = new_remaining
    invoice.overpaid_amount = _q2(
        to_decimal(invoice.overpaid_amount or ZERO_MONEY) + overpaid_amount
    )
    invoice.last_payment_method = payload.payment_method
    invoice.last_payment_method_label = method_label
    invoice.status = new_status

    if overpaid_amount > ZERO_MONEY and customer is not None:
        customer.deposit_balance = _q2(
            to_decimal(customer.deposit_balance or ZERO_MONEY) + overpaid_amount
        )

    note_parts: List[str] = []
    if payload.notes and payload.notes.strip():
        note_parts.append(payload.notes.strip())
    if overpaid_amount > ZERO_MONEY:
        note_parts.append(f"Titipan / kelebihan bayar: {overpaid_amount}")
    if note_parts:
        prev_notes = (invoice.notes or "").strip()
        pay_note = f"[Bayar {pay_amount} via {method_desc}]: {' | '.join(note_parts)}"
        invoice.notes = f"{prev_notes}\n{pay_note}".strip() if prev_notes else pay_note

    pay_date = payload.payment_date or utcnow().date()
    pay_journal = _post_customer_invoice_payment_journal(
        db,
        invoice=invoice,
        customer_name=customer.name if customer else "Pelanggan",
        amount_received=pay_amount,
        applied_amount=applied_amount,
        overpaid_amount=overpaid_amount,
        payment_method=payload.payment_method,
        payment_method_label=method_label,
        payment_account_id=payment_account.id if payment_account else None,
        payment_date=pay_date,
        pay_ref_id=f"{invoice.public_id}:{uuid.uuid4().hex[:8]}"[:36],
        attachment_url=payload.attachment_url,
        created_by=current_user.id,
    )

    if customer is not None:
        db.add(
            CustomerInvoicePayment(
                tenant_id=tenant_id,
                branch_id=invoice.branch_id,
                invoice_id=invoice.id,
                customer_id=customer.id,
                payment_date=pay_date,
                amount_received=pay_amount,
                applied_amount=applied_amount,
                overpaid_amount=overpaid_amount,
                payment_method=payload.payment_method,
                payment_method_label=method_label,
                payment_account_id=payment_account.id if payment_account else None,
                journal_entry_id=pay_journal.id,
                notes=(payload.notes or "").strip() or None,
                attachment_url=payload.attachment_url,
                created_by=current_user.id,
            )
        )

    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=tenant_id,
        action="customer_invoice_paid",
        entity_type="customer_invoice",
        entity_public_id=invoice.public_id,
        before_data=before_snapshot,
        after_data={
            "payment_method": payload.payment_method,
            "payment_method_label": method_label,
            "amount_received": str(pay_amount),
            "applied_amount": str(applied_amount),
            "overpaid_amount": str(overpaid_amount),
            "paid_amount": str(invoice.paid_amount),
            "remaining_amount": str(invoice.remaining_amount),
            "invoice_overpaid_total": str(invoice.overpaid_amount),
            "customer_deposit_balance": str(customer.deposit_balance or ZERO_MONEY) if customer else "0.00",
            "status": invoice.status,
        },
        ip_address=ip_address,
    )
    db.commit()
    db.refresh(invoice)
    pub_map = build_payment_account_public_map(db, tenant_id, [invoice])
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
        invoice, customer=customer, account_pub_map=pub_map, signer_info=inv_signer
    )


def _restore_and_clear_invoice_stock_movements(
    db: Session,
    *,
    tenant_id: str,
    invoice_public_id: str,
) -> None:
    """Kembalikan pengurangan stok katalog & hapus mutasi stok lama invoice sebelum hitung ulang item."""
    old_movements = (
        db.execute(
            select(InventoryMovement).where(
                InventoryMovement.tenant_id == tenant_id,
                InventoryMovement.reference_id == invoice_public_id,
                InventoryMovement.reference_type.in_(("customer_invoice", "customer_invoice_asset")),
            )
        )
        .scalars()
        .all()
    )
    koi_restore_map: Dict[int, int] = {}
    for mov in old_movements:
        if mov.movement_type == "sale_out" and mov.koi_item_id is not None:
            koi_id = int(mov.koi_item_id)
            koi_restore_map[koi_id] = koi_restore_map.get(koi_id, 0) + max(0, int(mov.qty or 0))
    if koi_restore_map:
        koi_rows = (
            db.execute(
                select(KoiItem).where(
                    KoiItem.tenant_id == tenant_id,
                    KoiItem.id.in_(list(koi_restore_map.keys())),
                )
            )
            .scalars()
            .all()
        )
        for koi in koi_rows:
            koi.stock_qty = int(koi.stock_qty or 0) + koi_restore_map.get(int(koi.id), 0)
            if koi.stock_qty > 0 and koi.status == "sold":
                koi.status = "available"
    for mov in old_movements:
        db.delete(mov)
    db.flush()


def _reverse_and_supersede_invoice_journals(
    db: Session,
    *,
    tenant_id: str,
    invoice: CustomerInvoice,
    prev_customer_name: str,
    actor_user_id: Optional[int],
) -> List[str]:
    """Balikkan jurnal SAK lama invoice secara seimbang dan tandai jurnal lama agar siap dijurnal ulang."""
    old_entries = (
        db.execute(
            select(JournalEntry)
            .options(selectinload(JournalEntry.lines))
            .where(
                JournalEntry.tenant_id == tenant_id,
                JournalEntry.reference_type == "customer_invoice",
                JournalEntry.reference_id == invoice.public_id,
            )
            .order_by(JournalEntry.id.asc())
        )
        .scalars()
        .all()
    )
    if not old_entries:
        return []

    coa_rows = db.execute(
        select(ChartOfAccount.id, ChartOfAccount.code).where(ChartOfAccount.tenant_id == tenant_id)
    ).all()
    coa_id_to_code = {int(cid): str(ccode) for cid, ccode in coa_rows}

    reversal_numbers: List[str] = []
    for old_je in old_entries:
        rev_lines: List[Dict[str, Any]] = []
        for ln in old_je.lines or []:
            acc_code = coa_id_to_code.get(int(ln.account_id))
            if not acc_code:
                continue
            d_val = _q2(to_decimal(ln.debit))
            c_val = _q2(to_decimal(ln.credit))
            if d_val <= ZERO_MONEY and c_val <= ZERO_MONEY:
                continue
            rev_lines.append(
                {
                    "account_code": acc_code,
                    "debit": c_val,
                    "credit": d_val,
                    "memo": f"Jurnal balik edit tagihan {invoice.invoice_no}"[:255],
                }
            )
        old_je.reference_type = "customer_invoice_revised"
        old_je.reference_id = f"{invoice.public_id}:old-{old_je.id}"[:36]
        old_je.description = f"{old_je.description} [Direvisi]"[:255]
        if len(rev_lines) >= 2:
            rev_entry = create_balanced_journal(
                db,
                tenant_id=tenant_id,
                branch_id=old_je.branch_id,
                entry_date=old_je.entry_date,
                reference_type="customer_invoice_reversal",
                reference_id=f"{invoice.public_id}:rev-{old_je.id}"[:36],
                description=(
                    f"Jurnal balik revisi tagihan {invoice.invoice_no} ({prev_customer_name})"
                )[:255],
                lines=rev_lines,
                created_by=actor_user_id,
            )
            reversal_numbers.append(rev_entry.entry_number)
    db.flush()
    return reversal_numbers


def update_customer_invoice(
    db: Session,
    *,
    tenant_id: str,
    current_user: User,
    invoice_public_id: str,
    payload: CustomerInvoiceUpdate,
    ip_address: Optional[str] = None,
) -> CustomerInvoiceResponse:
    """
    Edit invoice/tagihan pelanggan secara atomik:
    - Wajib belum lunas DAN belum memiliki pembayaran sama sekali (`paid_amount == 0.00`).
    - Membalik jurnal SAK lama & mencatat jurnal SAK baru yang seimbang (Debit == Kredit).
    - Mengembalikan mutasi stok lama & menerapkan ulang stok + piutang pelanggan + audit log.
    """
    invoice = db.execute(
        select(CustomerInvoice)
        .options(
            selectinload(CustomerInvoice.items),
            selectinload(CustomerInvoice.payments),
        )
        .where(
            CustomerInvoice.tenant_id == tenant_id,
            CustomerInvoice.public_id == invoice_public_id,
        )
    ).scalar_one_or_none()
    if invoice is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Tagihan / invoice tidak ditemukan pada outlet/vendor Anda.",
        )

    db_payment_exists = (
        db.execute(
            select(CustomerInvoicePayment.id)
            .where(
                CustomerInvoicePayment.tenant_id == tenant_id,
                CustomerInvoicePayment.invoice_id == invoice.id,
            )
            .limit(1)
        ).scalar_one_or_none()
        is not None
    )
    pay_jrn_exists = (
        db.execute(
            select(JournalEntry.id)
            .where(
                JournalEntry.tenant_id == tenant_id,
                JournalEntry.reference_type == "customer_invoice_payment",
                JournalEntry.reference_id.like(f"{invoice.public_id}:%"),
            )
            .limit(1)
        ).scalar_one_or_none()
        is not None
    )
    can_edit, blocked_reason = evaluate_invoice_edit_eligibility(
        invoice,
        has_payment_rows_override=(len(invoice.payments or []) > 0 or db_payment_exists or pay_jrn_exists),
    )
    if not can_edit:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=blocked_reason
            or "Tagihan ini tidak memenuhi syarat untuk diubah karena sudah terbayar atau lunas.",
        )

    prev_customer = db.execute(
        select(Customer).where(
            Customer.tenant_id == tenant_id,
            Customer.id == invoice.customer_id,
        )
    ).scalar_one_or_none()
    prev_customer_name = prev_customer.name if prev_customer is not None else "Pelanggan"

    before_snapshot: Dict[str, Any] = {
        "invoice_no": invoice.invoice_no,
        "branch_id": invoice.branch_id,
        "customer_id": prev_customer.public_id if prev_customer is not None else None,
        "customer_name": prev_customer_name,
        "invoice_date": invoice.invoice_date.isoformat(),
        "due_date": invoice.due_date.isoformat() if invoice.due_date else None,
        "billing_mode": invoice.billing_mode,
        "total_amount": str(_q2(to_decimal(invoice.total_amount))),
        "remaining_amount": str(_q2(to_decimal(invoice.remaining_amount))),
        "status": invoice.status,
        "notes": invoice.notes,
        "items": [
            {
                "item_name": it.item_name,
                "item_type": it.item_type,
                "qty": str(_q2(to_decimal(it.qty))),
                "unit_price": str(_q2(to_decimal(it.unit_price))),
                "subtotal": str(_q2(to_decimal(it.subtotal))),
            }
            for it in (invoice.items or [])
        ],
    }

    target_branch_pub = payload.branch_id if payload.branch_id else invoice.branch_id
    branch = resolve_tenant_branch(db, tenant_id, current_user, target_branch_pub)
    default_wh = get_or_create_default_warehouse(db, tenant_id, branch.public_id)

    has_customer_input = bool(
        (payload.customer_id and payload.customer_id.strip())
        or (payload.customer_name and len(payload.customer_name.strip()) >= 2)
        or (payload.customer_whatsapp and len(payload.customer_whatsapp.strip()) >= 6)
    )
    auto_created_cust = False
    if has_customer_input:
        customer, auto_created_cust = _resolve_or_create_invoice_customer(
            db,
            tenant_id=tenant_id,
            branch_id=branch.public_id,
            customer_public_id=payload.customer_id,
            customer_name=payload.customer_name,
            customer_whatsapp=payload.customer_whatsapp,
            customer_address=payload.customer_address,
            user_id=current_user.id,
            ip_address=ip_address,
        )
    elif prev_customer is not None:
        customer = prev_customer
    else:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Pelanggan tagihan wajib dipilih atau diisi nama / nomor HP.",
        )

    eff_invoice_date = payload.invoice_date or invoice.invoice_date
    fields_set = getattr(payload, "model_fields_set", set())
    eff_due_date = payload.due_date if "due_date" in fields_set else invoice.due_date
    if eff_due_date is not None and eff_due_date < eff_invoice_date:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Tanggal jatuh tempo tidak boleh lebih awal dari tanggal tagihan.",
        )

    eff_billing_mode = payload.billing_mode or invoice.billing_mode
    eff_rec_freq = (
        payload.recurring_frequency
        if "recurring_frequency" in fields_set
        else invoice.recurring_frequency
    )
    eff_rec_interval = (
        payload.recurring_interval_days
        if "recurring_interval_days" in fields_set
        else invoice.recurring_interval_days
    )
    eff_next_run = payload.next_run_date if "next_run_date" in fields_set else invoice.next_run_date
    eff_rec_active = (
        bool(payload.is_recurring_active)
        if "is_recurring_active" in fields_set and payload.is_recurring_active is not None
        else bool(invoice.is_recurring_active)
    )

    if eff_billing_mode == "recurring":
        if eff_rec_freq is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Frekuensi tagihan rutin wajib dipilih.",
            )
        if eff_rec_freq == "custom" and not eff_rec_interval:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Interval hari wajib diisi untuk frekuensi tagihan rutin kustom.",
            )
        if eff_next_run is None:
            eff_next_run = advance_recurring_date(
                eff_invoice_date,
                eff_rec_freq,
                eff_rec_interval,
            )
        if eff_rec_freq != "custom":
            eff_rec_interval = None
    else:
        eff_rec_freq = None
        eff_rec_interval = None
        eff_next_run = None
        eff_rec_active = False

    new_total_amount = ZERO_MONEY
    for item_in in payload.items:
        new_total_amount += _q2(to_decimal(item_in.qty) * to_decimal(item_in.unit_price))
    new_total_amount = _q2(new_total_amount)
    if new_total_amount <= ZERO_MONEY:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Total nominal tagihan wajib lebih besar dari Rp 0.",
        )

    # 1. Balikkan mutasi stok lama & hapus item lama invoice
    _restore_and_clear_invoice_stock_movements(
        db,
        tenant_id=tenant_id,
        invoice_public_id=invoice.public_id,
    )
    for old_item in list(invoice.items or []):
        db.delete(old_item)
    db.flush()

    # 2. Balikkan jurnal SAK lama secara seimbang
    reversal_numbers = _reverse_and_supersede_invoice_journals(
        db,
        tenant_id=tenant_id,
        invoice=invoice,
        prev_customer_name=prev_customer_name,
        actor_user_id=current_user.id,
    )

    # 3. Proses item baru (gudang & HPP) serta pembaruan header invoice
    built_items: List[CustomerInvoiceItem] = []
    auto_in_cost_total = ZERO_MONEY
    cogs_out_total = ZERO_MONEY
    for item_in in payload.items:
        inv_item, in_cost, out_cost = _resolve_warehouse_and_process_item(
            db,
            tenant_id=tenant_id,
            branch_id=branch.public_id,
            default_wh=default_wh,
            invoice_public_id=invoice.public_id,
            invoice_no=invoice.invoice_no,
            item_input=item_in,
        )
        inv_item.invoice_id = invoice.id
        built_items.append(inv_item)
        db.add(inv_item)
        auto_in_cost_total = _q2(auto_in_cost_total + in_cost)
        cogs_out_total = _q2(cogs_out_total + out_cost)

    invoice.branch_id = branch.public_id
    invoice.customer_id = customer.id
    invoice.invoice_date = eff_invoice_date
    invoice.due_date = eff_due_date
    invoice.billing_mode = eff_billing_mode
    invoice.recurring_frequency = eff_rec_freq
    invoice.recurring_interval_days = eff_rec_interval
    invoice.next_run_date = eff_next_run
    invoice.is_recurring_active = eff_rec_active
    invoice.total_amount = new_total_amount
    invoice.paid_amount = ZERO_MONEY
    invoice.remaining_amount = new_total_amount
    invoice.overpaid_amount = ZERO_MONEY
    invoice.last_payment_method = None
    invoice.last_payment_method_label = None
    invoice.status = "unpaid"
    if "notes" in fields_set:
        invoice.notes = (payload.notes or "").strip() or None

    db.flush()

    # 4. Catat jurnal SAK baru yang seimbang
    new_journal = _post_customer_invoice_issue_journal(
        db,
        invoice=invoice,
        customer_name=customer.name,
        items=built_items,
        payment_method="cash",
        payment_method_label=None,
        payment_account_id=None,
        initial_received=ZERO_MONEY,
        overpaid_amount=ZERO_MONEY,
        auto_in_cost_total=auto_in_cost_total,
        cogs_out_total=cogs_out_total,
        attachment_url=None,
        created_by=current_user.id,
    )

    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=tenant_id,
        action="customer_invoice_updated",
        entity_type="customer_invoice",
        entity_public_id=invoice.public_id,
        before_data=before_snapshot,
        after_data={
            "invoice_no": invoice.invoice_no,
            "branch_id": invoice.branch_id,
            "customer_id": customer.public_id,
            "customer_name": customer.name,
            "invoice_date": invoice.invoice_date.isoformat(),
            "due_date": invoice.due_date.isoformat() if invoice.due_date else None,
            "billing_mode": invoice.billing_mode,
            "total_amount": str(invoice.total_amount),
            "remaining_amount": str(invoice.remaining_amount),
            "status": invoice.status,
            "notes": invoice.notes,
            "reversal_journal_numbers": reversal_numbers,
            "new_journal_number": new_journal.entry_number if new_journal else None,
            "items": [
                {
                    "item_name": it.item_name,
                    "item_type": it.item_type,
                    "qty": str(_q2(to_decimal(it.qty))),
                    "unit_price": str(_q2(to_decimal(it.unit_price))),
                    "subtotal": str(_q2(to_decimal(it.subtotal))),
                }
                for it in built_items
            ],
        },
        ip_address=ip_address,
    )
    db.commit()
    db.refresh(invoice)
    pub_map = build_payment_account_public_map(db, tenant_id, [invoice])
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
            branch_name=branch.name,
        )
    )
    return serialize_customer_invoice(
        invoice,
        customer=customer,
        auto_created_customer=auto_created_cust,
        account_pub_map=pub_map,
        signer_info=inv_signer,
    )


def process_due_recurring_invoices(
    db: Session,
    *,
    tenant_id: str,
    current_user: Optional[User] = None,
    as_of_date: Optional[date] = None,
    ip_address: Optional[str] = None,
) -> CustomerInvoiceProcessRecurringResponse:
    """
    Picu pembuatan tagihan rutin jatuh tempo (next_run_date <= today) tanpa cron job
    secara idempoten (anti-duplikat siklus) beserta stok gudang & jurnal SAK.
    """
    cutoff = as_of_date or utcnow().date()
    templates = db.execute(
        select(CustomerInvoice)
        .options(selectinload(CustomerInvoice.items))
        .where(
            CustomerInvoice.tenant_id == tenant_id,
            CustomerInvoice.billing_mode == "recurring",
            CustomerInvoice.is_recurring_active.is_(True),
            CustomerInvoice.parent_recurring_id.is_(None),
            CustomerInvoice.next_run_date.is_not(None),
            CustomerInvoice.next_run_date <= cutoff,
        )
        .order_by(CustomerInvoice.next_run_date.asc(), CustomerInvoice.id.asc())
    ).scalars().all()

    generated: List[CustomerInvoiceResponse] = []
    if not templates:
        return CustomerInvoiceProcessRecurringResponse(
            processed_as_of=cutoff,
            generated_count=0,
            generated_invoices=[],
        )

    user_id = current_user.id if current_user is not None else None
    cust_ids = {t.customer_id for t in templates}
    customers = {
        c.id: c
        for c in db.execute(
            select(Customer).where(Customer.tenant_id == tenant_id, Customer.id.in_(cust_ids))
        )
        .scalars()
        .all()
    }

    wh_cache: Dict[str, PondWarehouse] = {}

    for tpl in templates:
        customer = customers.get(tpl.customer_id)
        if customer is None:
            continue
        due_delta_days = (
            (tpl.due_date - tpl.invoice_date).days
            if tpl.due_date and tpl.due_date >= tpl.invoice_date
            else 0
        )
        freq = tpl.recurring_frequency if tpl.recurring_frequency in _RECURRING_FREQUENCIES else "monthly"

        cycles_processed = 0
        while tpl.next_run_date is not None and tpl.next_run_date <= cutoff and cycles_processed < 24:
            cycles_processed += 1
            cycle_date = tpl.next_run_date

            existing_child = db.execute(
                select(CustomerInvoice).where(
                    CustomerInvoice.tenant_id == tenant_id,
                    CustomerInvoice.parent_recurring_id == tpl.id,
                    CustomerInvoice.recurring_cycle_date == cycle_date,
                )
            ).scalar_one_or_none()

            if existing_child is not None:
                tpl.next_run_date = advance_recurring_date(
                    cycle_date, freq, tpl.recurring_interval_days
                )
                continue

            branch_key = tpl.branch_id or ""
            if branch_key not in wh_cache:
                if tpl.branch_id:
                    wh_cache[branch_key] = get_or_create_default_warehouse(
                        db, tenant_id, tpl.branch_id
                    )
                elif current_user is not None:
                    br = resolve_tenant_branch(db, tenant_id, current_user, None)
                    wh_cache[branch_key] = get_or_create_default_warehouse(
                        db, tenant_id, br.public_id
                    )
                else:
                    existing_wh = db.execute(
                        select(PondWarehouse)
                        .where(PondWarehouse.tenant_id == tenant_id)
                        .order_by(PondWarehouse.is_default_warehouse.desc(), PondWarehouse.id.asc())
                    ).scalars().first()
                    if existing_wh is None:
                        continue
                    wh_cache[branch_key] = existing_wh
            default_wh = wh_cache[branch_key]

            child_pub_id = str(uuid.uuid4())
            child_no = _next_customer_invoice_no(db, tenant_id, cycle_date)
            child_due = cycle_date + timedelta(days=due_delta_days) if due_delta_days > 0 else None

            child_items: List[CustomerInvoiceItem] = []
            auto_in_cost_total = ZERO_MONEY
            cogs_out_total = ZERO_MONEY
            child_total = ZERO_MONEY

            for tpl_item in tpl.items:
                item_in = CustomerInvoiceItemInput(
                    item_name=tpl_item.item_name,
                    item_notes=tpl_item.item_notes,
                    item_type=tpl_item.item_type,  # type: ignore[arg-type]
                    qty=to_decimal(tpl_item.qty),
                    unit=tpl_item.unit,
                    unit_price=to_decimal(tpl_item.unit_price),
                    unit_cost=ZERO_MONEY,
                )
                child_it, in_cost, out_cost = _resolve_warehouse_and_process_item(
                    db,
                    tenant_id=tenant_id,
                    branch_id=tpl.branch_id or default_wh.branch_id,
                    default_wh=default_wh,
                    invoice_public_id=child_pub_id,
                    invoice_no=child_no,
                    item_input=item_in,
                )
                child_items.append(child_it)
                child_total = _q2(child_total + to_decimal(child_it.subtotal))
                auto_in_cost_total = _q2(auto_in_cost_total + in_cost)
                cogs_out_total = _q2(cogs_out_total + out_cost)

            child_inv = CustomerInvoice(
                public_id=child_pub_id,
                tenant_id=tenant_id,
                branch_id=tpl.branch_id or default_wh.branch_id,
                invoice_no=child_no,
                customer_id=customer.id,
                invoice_date=cycle_date,
                due_date=child_due,
                billing_mode="recurring",
                recurring_frequency=freq,
                recurring_interval_days=tpl.recurring_interval_days,
                next_run_date=None,
                is_recurring_active=False,
                parent_recurring_id=tpl.id,
                recurring_cycle_date=cycle_date,
                total_amount=child_total,
                paid_amount=ZERO_MONEY,
                remaining_amount=child_total,
                status="unpaid",
                notes=tpl.notes,
                created_by=user_id,
                items=child_items,
            )
            try:
                with db.begin_nested():
                    db.add(child_inv)
                    db.flush()
            except IntegrityError:
                tpl.next_run_date = advance_recurring_date(
                    cycle_date, freq, tpl.recurring_interval_days
                )
                continue

            _post_customer_invoice_issue_journal(
                db,
                invoice=child_inv,
                customer_name=customer.name,
                items=child_items,
                payment_method="cash",
                payment_method_label=None,
                payment_account_id=None,
                initial_received=ZERO_MONEY,
                overpaid_amount=ZERO_MONEY,
                auto_in_cost_total=auto_in_cost_total,
                cogs_out_total=cogs_out_total,
                created_by=user_id,
            )

            log_audit(
                db,
                user_id=user_id,
                tenant_id=tenant_id,
                action="customer_invoice_recurring_generated",
                entity_type="customer_invoice",
                entity_public_id=child_inv.public_id,
                after_data={
                    "parent_recurring_id": tpl.id,
                    "cycle_date": str(cycle_date),
                    "invoice_no": child_inv.invoice_no,
                    "total_amount": str(child_inv.total_amount),
                },
                ip_address=ip_address,
            )
            rec_signer = SignerInfoResponse(
                **resolve_tenant_signer(
                    db,
                    tenant_id,
                    staff_user_id=child_inv.created_by,
                    doc_type="customer_invoice",
                    doc_number=child_inv.invoice_no,
                    doc_public_id=child_inv.public_id,
                    doc_date=child_inv.invoice_date.isoformat(),
                    branch_id=child_inv.branch_id,
                )
            )
            generated.append(
                serialize_customer_invoice(child_inv, customer=customer, signer_info=rec_signer)
            )
            tpl.next_run_date = advance_recurring_date(
                cycle_date, freq, tpl.recurring_interval_days
            )

    db.commit()
    return CustomerInvoiceProcessRecurringResponse(
        processed_as_of=cutoff,
        generated_count=len(generated),
        generated_invoices=generated,
    )


_WIB_TZ = timezone(timedelta(hours=7))


def get_customer_invoice_summary(
    db: Session,
    *,
    tenant_id: str,
    branch_public_id: Optional[str] = None,
) -> CustomerInvoiceSummaryResponse:
    """Hitung indikator ringkasan & pembayaran kuitansi (rutin & sekali bayar) terisolasi `tenant_id` memakai Decimal(18,2)."""
    stmt = select(CustomerInvoice).where(CustomerInvoice.tenant_id == tenant_id)
    if branch_public_id:
        stmt = stmt.where(CustomerInvoice.branch_id == branch_public_id)
    rows = db.execute(stmt).scalars().all()

    today = datetime.now(_WIB_TZ).date()
    month_start = date(today.year, today.month, 1)
    month_end = date(today.year, today.month, calendar.monthrange(today.year, today.month)[1])
    month_label = today.strftime("%Y-%m")

    active_recurring_count = 0
    total_invoices_count = 0
    total_invoices_amount = ZERO_MONEY
    paid_invoices_count = 0
    paid_invoices_amount = ZERO_MONEY
    unpaid_invoices_count = 0
    unpaid_invoices_amount = ZERO_MONEY
    collected_amount = ZERO_MONEY
    outstanding_amount = ZERO_MONEY

    unbilled_month_count = 0
    unbilled_month_amount = ZERO_MONEY

    recurring_collected_amount = ZERO_MONEY
    recurring_outstanding_amount = ZERO_MONEY
    recurring_paid_count = 0
    recurring_unpaid_count = 0

    one_time_collected_amount = ZERO_MONEY
    one_time_outstanding_amount = ZERO_MONEY
    one_time_paid_count = 0
    one_time_unpaid_count = 0

    inv_by_pub: Dict[str, CustomerInvoice] = {}
    generated_cycles: Set[Tuple[int, date]] = set()

    for row in rows:
        inv_by_pub[row.public_id] = row
        if row.parent_recurring_id is not None and row.recurring_cycle_date is not None:
            generated_cycles.add((int(row.parent_recurring_id), row.recurring_cycle_date))

        total_invoices_count += 1
        row_total = _q2(to_decimal(row.total_amount))
        row_paid = _q2(to_decimal(row.paid_amount))
        row_rem = _q2(to_decimal(row.remaining_amount))
        is_recurring = row.billing_mode == "recurring"

        total_invoices_amount += row_total
        collected_amount += row_paid
        outstanding_amount += row_rem

        if is_recurring:
            recurring_collected_amount += row_paid
            recurring_outstanding_amount += row_rem
        else:
            one_time_collected_amount += row_paid
            one_time_outstanding_amount += row_rem

        if (
            is_recurring
            and row.is_recurring_active
            and row.parent_recurring_id is None
        ):
            active_recurring_count += 1
            if (
                row.next_run_date is not None
                and month_start <= row.next_run_date <= month_end
                and (row.id, row.next_run_date) not in generated_cycles
            ):
                unbilled_month_count += 1
                unbilled_month_amount += row_total

        if row.status == "paid":
            paid_invoices_count += 1
            paid_invoices_amount += row_total
            if is_recurring:
                recurring_paid_count += 1
            else:
                one_time_paid_count += 1
        else:
            unpaid_invoices_count += 1
            unpaid_invoices_amount += row_rem
            if is_recurring:
                recurring_unpaid_count += 1
            else:
                one_time_unpaid_count += 1

    paid_customer_ids_month: Set[int] = set()
    paid_amount_this_month = ZERO_MONEY
    paid_amount_today = ZERO_MONEY
    recurring_paid_this_month = ZERO_MONEY
    recurring_paid_today = ZERO_MONEY
    one_time_paid_this_month = ZERO_MONEY
    one_time_paid_today = ZERO_MONEY
    journaled_issue_pubs: Set[str] = set()

    pay_rows = db.execute(
        select(
            JournalEntry.reference_type,
            JournalEntry.reference_id,
            JournalEntry.entry_date,
            JournalLine.debit,
        )
        .join(JournalLine, JournalLine.journal_entry_id == JournalEntry.id)
        .join(ChartOfAccount, ChartOfAccount.id == JournalLine.account_id)
        .where(
            JournalEntry.tenant_id == tenant_id,
            JournalEntry.reference_type.in_(["customer_invoice", "customer_invoice_payment"]),
            JournalEntry.entry_date >= month_start,
            JournalEntry.entry_date <= month_end,
            ChartOfAccount.code.in_(["1101", "1102"]),
            JournalLine.debit > ZERO_MONEY,
        )
    ).all()

    for ref_type, ref_id, entry_dt, debit_val in pay_rows:
        pub_key = (
            str(ref_id or "").split(":", 1)[0]
            if ref_type == "customer_invoice_payment"
            else str(ref_id or "")
        )
        matched_inv = inv_by_pub.get(pub_key)
        if branch_public_id and matched_inv is None:
            continue

        amt = _q2(to_decimal(debit_val))
        paid_amount_this_month += amt
        if entry_dt == today:
            paid_amount_today += amt

        if pub_key:
            journaled_issue_pubs.add(pub_key)
        if matched_inv is not None:
            paid_customer_ids_month.add(matched_inv.customer_id)
            if matched_inv.billing_mode == "recurring":
                recurring_paid_this_month += amt
                if entry_dt == today:
                    recurring_paid_today += amt
            else:
                one_time_paid_this_month += amt
                if entry_dt == today:
                    one_time_paid_today += amt
        else:
            one_time_paid_this_month += amt
            if entry_dt == today:
                one_time_paid_today += amt

    for row in rows:
        row_paid_amt = _q2(to_decimal(row.paid_amount))
        if (
            row.public_id not in journaled_issue_pubs
            and month_start <= row.invoice_date <= month_end
            and row_paid_amt > ZERO_MONEY
        ):
            paid_amount_this_month += row_paid_amt
            paid_customer_ids_month.add(row.customer_id)
            is_rec = row.billing_mode == "recurring"
            if is_rec:
                recurring_paid_this_month += row_paid_amt
            else:
                one_time_paid_this_month += row_paid_amt
            if row.invoice_date == today:
                paid_amount_today += row_paid_amt
                if is_rec:
                    recurring_paid_today += row_paid_amt
                else:
                    one_time_paid_today += row_paid_amt

    dep_stmt = select(func.coalesce(func.sum(Customer.deposit_balance), 0)).where(
        Customer.tenant_id == tenant_id
    )
    if branch_public_id:
        dep_stmt = dep_stmt.where(Customer.branch_id == branch_public_id)
    total_customer_deposit_balance = _q2(to_decimal(db.execute(dep_stmt).scalar_one()))

    return CustomerInvoiceSummaryResponse(
        active_recurring_count=active_recurring_count,
        total_invoices_count=total_invoices_count,
        total_invoices_amount=_q2(total_invoices_amount),
        paid_invoices_count=paid_invoices_count,
        paid_invoices_amount=_q2(paid_invoices_amount),
        unpaid_invoices_count=unpaid_invoices_count,
        unpaid_invoices_amount=_q2(unpaid_invoices_amount),
        collected_amount=_q2(collected_amount),
        outstanding_amount=_q2(outstanding_amount),
        month_label=month_label,
        unbilled_month_count=unbilled_month_count,
        unbilled_month_amount=_q2(unbilled_month_amount),
        paid_customers_this_month_count=len(paid_customer_ids_month),
        paid_amount_this_month=_q2(paid_amount_this_month),
        paid_amount_today=_q2(paid_amount_today),
        recurring_collected_amount=_q2(recurring_collected_amount),
        recurring_outstanding_amount=_q2(recurring_outstanding_amount),
        recurring_paid_this_month=_q2(recurring_paid_this_month),
        recurring_paid_today=_q2(recurring_paid_today),
        recurring_paid_count=recurring_paid_count,
        recurring_unpaid_count=recurring_unpaid_count,
        one_time_collected_amount=_q2(one_time_collected_amount),
        one_time_outstanding_amount=_q2(one_time_outstanding_amount),
        one_time_paid_this_month=_q2(one_time_paid_this_month),
        one_time_paid_today=_q2(one_time_paid_today),
        one_time_paid_count=one_time_paid_count,
        one_time_unpaid_count=one_time_unpaid_count,
        total_customer_deposit_balance=total_customer_deposit_balance,
    )
