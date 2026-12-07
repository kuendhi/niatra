"""Layanan Belanja Add-On & Durasi per Outlet + Hitung Mundur Masa Aktif Mulai Hari Bayar.

Menyediakan:
1) Katalog Add-On per outlet/vendor sesuai `business_mode` & status (`tersedia` vs `rencana_addon`)
   beserta variasi opsi durasi & harga `Decimal(18, 2)` (`ROUND_HALF_UP`).
2) Pembuatan pesanan add-on (`pending`) & konfirmasi aktivasi (`paid`/`active`) dengan penetapan
   waktu mulai aktif pada hari pembayaran, perhitungan kedaluwarsa, perpanjangan tanpa mengurangi
   sisa hari aktif, dan hitung mundur `days_remaining`.
3) Metadata netral (`billing_channel`, `product_ref`, `external_tx_ref`) siap integrasi kanal bayar
   di masa depan tanpa ketergantungan SDK Google Play.
"""

import re
from datetime import datetime, timedelta
from decimal import Decimal, ROUND_HALF_UP
from typing import Any, Dict, List, Optional, Tuple

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.branch import Branch
from app.models.tenant import Tenant
from app.models.tenant_entitlement import (
    AddonCatalogItem,
    AddonPurchaseOrder,
    RentalPricingRule,
    TenantAddon,
)
from app.services.business_mode_service import (
    is_addon_allowed_for_business_mode,
    normalize_business_mode,
    resolve_effective_business_mode,
)
from app.services.entitlement_service import ensure_tenant_addons
from app.services.package_catalog_service import ensure_default_packages_and_addons
from app.services.rental_package_service import (
    RENTAL_DURATION_CATALOG,
    ensure_default_rental_rules,
    normalize_duration,
)
from app.services.security_utils import ensure_utc, utcnow

ZERO_MONEY = Decimal("0.00")
STANDARD_ADDON_DURATIONS: Tuple[Dict[str, Any], ...] = tuple(
    d for d in RENTAL_DURATION_CATALOG if d["duration_code"] != "custom"
)
VALID_ORDER_CONFIRM_STATUSES: Tuple[str, ...] = ("paid", "active")
VALID_ORDER_CREATE_STATUSES: Tuple[str, ...] = ("pending", "paid", "active")
_EXPIRING_SOON_DAYS = 7


def _q2(val: Any) -> Decimal:
    return Decimal(str(val or "0.00")).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def build_neutral_addon_product_ref(addon_code: str, duration_code: str) -> str:
    """Bangun referensi SKU netral siap-pakai untuk kanal tagihan manual maupun digital."""
    clean_addon = re.sub(r"[^a-z0-9_]+", "_", (addon_code or "").strip().lower()).strip("_")
    clean_dur = re.sub(r"[^a-z0-9_]+", "_", (duration_code or "1_month").strip().lower()).strip("_")
    return f"niatra.addon.{clean_addon}.{clean_dur}"[:120]


def evaluate_addon_countdown(
    row: Optional[TenantAddon],
    *,
    now: Optional[datetime] = None,
) -> Dict[str, Any]:
    """
    Hitung mundur sisa hari add-on secara deterministik tanpa floating-point uang.
    `days_remaining` bernilai `0` saat nonaktif atau kedaluwarsa, `None` bila aktif tanpa kedaluwarsa.
    """
    ref_now = ensure_utc(now) or utcnow()
    if row is None or not bool(row.is_enabled):
        return {
            "started_at": None,
            "expires_at": None,
            "days_remaining": 0,
            "total_duration_days": 0,
            "countdown_status": "inactive",
            "is_expired": False,
        }

    raw_started = getattr(row, "started_at", None)
    started_at = ensure_utc(raw_started) or ensure_utc(row.updated_at)
    expires_at = ensure_utc(row.expires_at)

    if expires_at is None:
        return {
            "started_at": started_at,
            "expires_at": None,
            "days_remaining": None,
            "total_duration_days": None,
            "countdown_status": "included_no_expiry",
            "is_expired": False,
        }

    delta_sec = int((expires_at - ref_now).total_seconds())
    if delta_sec <= 0:
        return {
            "started_at": started_at,
            "expires_at": expires_at,
            "days_remaining": 0,
            "total_duration_days": (
                max(1, (int((expires_at - started_at).total_seconds()) + 86399) // 86400)
                if started_at and expires_at > started_at
                else 0
            ),
            "countdown_status": "expired",
            "is_expired": True,
        }

    days_remaining = max(1, (delta_sec + 86399) // 86400)
    if started_at and expires_at > started_at:
        span_sec = int((expires_at - started_at).total_seconds())
        total_duration_days = max(days_remaining, (span_sec + 86399) // 86400)
    else:
        total_duration_days = days_remaining

    countdown_status = "expiring_soon" if days_remaining <= _EXPIRING_SOON_DAYS else "active"
    return {
        "started_at": started_at,
        "expires_at": expires_at,
        "days_remaining": days_remaining,
        "total_duration_days": total_duration_days,
        "countdown_status": countdown_status,
        "is_expired": False,
    }


def resolve_tenant_outlet_and_mode(
    db: Session,
    *,
    tenant: Tenant,
    branch_public_id: Optional[str] = None,
) -> Tuple[Optional[Branch], str]:
    """Pastikan outlet target milik tenant & kembalikan mode usaha efektifnya."""
    branch: Optional[Branch] = None
    if branch_public_id and branch_public_id.strip():
        clean_bid = branch_public_id.strip()
        branch = db.execute(
            select(Branch).where(
                Branch.public_id == clean_bid,
                Branch.tenant_id == tenant.public_id,
            )
        ).scalar_one_or_none()
        if branch is None:
            raise LookupError("Outlet / cabang tidak ditemukan pada usaha Anda.")
    else:
        branch = (
            db.execute(
                select(Branch)
                .where(
                    Branch.tenant_id == tenant.public_id,
                    Branch.is_active.is_(True),
                )
                .order_by(Branch.is_main.desc(), Branch.id.asc())
                .limit(1)
            )
            .scalars()
            .first()
        )

    effective_mode = resolve_effective_business_mode(
        getattr(tenant, "business_mode", None),
        getattr(branch, "business_mode", None) if branch is not None else None,
    )
    return branch, normalize_business_mode(effective_mode)


def _find_addon_pricing_rule(
    db: Session,
    *,
    tenant_id: str,
    addon_code: str,
    duration_code: str,
) -> Optional[RentalPricingRule]:
    rows = (
        db.execute(
            select(RentalPricingRule).where(
                RentalPricingRule.scope_type == "addon",
                RentalPricingRule.scope_target == addon_code,
                RentalPricingRule.duration_code == duration_code,
                RentalPricingRule.is_active.is_(True),
                (RentalPricingRule.tenant_id == tenant_id) | (RentalPricingRule.tenant_id.is_(None)),
            )
        )
        .scalars()
        .all()
    )
    if not rows:
        return None
    for row in rows:
        if row.tenant_id == tenant_id:
            return row
    return rows[0]


def compute_addon_price_for_duration(
    db: Session,
    *,
    tenant: Tenant,
    addon_item: AddonCatalogItem,
    duration_code: str,
    duration_days: Optional[int] = None,
) -> Dict[str, Any]:
    """Hitung tarif add-on presisi Decimal(18,2) dengan ROUND_HALF_UP sesuai durasi & aturan sewa."""
    norm_dur, norm_days = normalize_duration(duration_code, duration_days)
    monthly_base = _q2(addon_item.monthly_price)

    if norm_dur == "1_month":
        list_price = monthly_base
    elif norm_dur == "3_months":
        list_price = _q2(monthly_base * Decimal("3"))
    elif norm_dur == "6_months":
        list_price = _q2(monthly_base * Decimal("6"))
    elif norm_dur == "1_year":
        list_price = _q2(monthly_base * Decimal("12"))
    else:
        list_price = _q2((monthly_base * Decimal(norm_days)) / Decimal("30"))

    rule = _find_addon_pricing_rule(
        db,
        tenant_id=tenant.public_id,
        addon_code=addon_item.addon_code,
        duration_code=norm_dur,
    )
    if rule is not None and (norm_dur != "custom" or int(rule.duration_days) == norm_days):
        final_price = _q2(rule.price_amount)
        if final_price < ZERO_MONEY:
            final_price = ZERO_MONEY
        terms_note = (rule.terms_note or rule.rule_name or "").strip()
    else:
        final_price = list_price
        terms_note = f"Tarif normal {norm_days} hari"

    discount_amount = (
        _q2(list_price - final_price) if list_price > final_price else ZERO_MONEY
    )

    label_map = {d["duration_code"]: str(d["label"]) for d in RENTAL_DURATION_CATALOG}
    label = (
        f"{norm_days} Hari"
        if norm_dur == "custom"
        else label_map.get(norm_dur, f"{norm_days} Hari")
    )
    return {
        "duration_code": norm_dur,
        "label": label,
        "duration_days": norm_days,
        "unit_monthly_price": monthly_base,
        "list_price": list_price,
        "discount_amount": discount_amount,
        "final_price": final_price,
        "terms_note": terms_note,
        "product_ref": build_neutral_addon_product_ref(addon_item.addon_code, norm_dur),
    }


def serialize_addon_purchase_order(
    order: AddonPurchaseOrder,
    *,
    addon_row: Optional[TenantAddon] = None,
    now: Optional[datetime] = None,
) -> Dict[str, Any]:
    countdown = evaluate_addon_countdown(addon_row, now=now) if addon_row is not None else None
    return {
        "public_id": order.public_id,
        "tenant_id": order.tenant_id,
        "branch_public_id": order.branch_public_id,
        "addon_code": order.addon_code,
        "runtime_addon_code": order.runtime_addon_code,
        "addon_name": order.addon_name,
        "business_mode": order.business_mode,
        "duration_code": order.duration_code,
        "duration_days": int(order.duration_days),
        "unit_monthly_price": _q2(order.unit_monthly_price),
        "total_price": _q2(order.total_price),
        "paid_amount": _q2(order.paid_amount),
        "payment_status": order.payment_status,
        "payment_method": order.payment_method,
        "billing_channel": order.billing_channel,
        "product_ref": order.product_ref,
        "external_tx_ref": order.external_tx_ref,
        "payment_notes": order.payment_notes or "",
        "activated_at": ensure_utc(order.activated_at),
        "period_start_at": ensure_utc(order.period_start_at),
        "period_end_at": ensure_utc(order.period_end_at),
        "days_remaining": countdown["days_remaining"] if countdown is not None else None,
        "countdown_status": countdown["countdown_status"] if countdown is not None else None,
        "created_at": ensure_utc(order.created_at),
    }


def get_outlet_addon_store_catalog(
    db: Session,
    *,
    tenant: Tenant,
    branch_public_id: Optional[str] = None,
    include_irrelevant: bool = False,
    now: Optional[datetime] = None,
) -> Dict[str, Any]:
    """Katalog belanja add-on per outlet dengan opsi durasi/harga Decimal(18,2) & sisa hari aktif."""
    if ensure_default_packages_and_addons(db):
        db.flush()
    ensure_default_rental_rules(db)
    addon_rows = ensure_tenant_addons(db, tenant)
    row_by_code: Dict[str, TenantAddon] = {r.addon_code: r for r in addon_rows}

    branch, effective_mode = resolve_tenant_outlet_and_mode(
        db, tenant=tenant, branch_public_id=branch_public_id
    )
    ref_now = ensure_utc(now) or utcnow()

    catalog_rows = list(
        db.execute(
            select(AddonCatalogItem)
            .where(AddonCatalogItem.is_active.is_(True))
            .order_by(AddonCatalogItem.sort_order.asc(), AddonCatalogItem.id.asc())
        )
        .scalars()
        .all()
    )

    items: List[Dict[str, Any]] = []
    for cat in catalog_rows:
        target_code = str(cat.runtime_addon_code or cat.addon_code)
        relevant = is_addon_allowed_for_business_mode(effective_mode, cat.addon_code) and (
            is_addon_allowed_for_business_mode(effective_mode, target_code)
        )
        if not include_irrelevant and not relevant:
            continue

        runtime_row = row_by_code.get(target_code)
        countdown = evaluate_addon_countdown(runtime_row, now=ref_now)
        is_effectively_active = bool(
            relevant
            and (
                cat.is_core
                or (
                    runtime_row is not None
                    and runtime_row.is_enabled
                    and not countdown["is_expired"]
                )
            )
        )
        purchasable = bool(
            relevant and (not cat.is_core) and (cat.availability_status == "tersedia")
        )

        duration_options = [
            compute_addon_price_for_duration(
                db,
                tenant=tenant,
                addon_item=cat,
                duration_code=str(dur["duration_code"]),
                duration_days=int(dur["days"]),
            )
            for dur in STANDARD_ADDON_DURATIONS
        ]

        items.append(
            {
                "addon_code": cat.addon_code,
                "runtime_addon_code": cat.runtime_addon_code,
                "name": cat.name,
                "category": cat.category,
                "availability_status": cat.availability_status,
                "is_core": bool(cat.is_core),
                "is_relevant_for_mode": relevant,
                "purchasable": purchasable,
                "monthly_price": _q2(cat.monthly_price),
                "summary": cat.summary,
                "description": cat.description,
                "is_enabled": bool(runtime_row.is_enabled) if runtime_row is not None else bool(cat.is_core),
                "is_effectively_active": is_effectively_active,
                "started_at": countdown["started_at"],
                "expires_at": countdown["expires_at"],
                "days_remaining": countdown["days_remaining"],
                "total_duration_days": countdown["total_duration_days"],
                "countdown_status": countdown["countdown_status"],
                "is_expired": bool(countdown["is_expired"]),
                "duration_options": duration_options,
            }
        )

    recent_orders_rows = (
        db.execute(
            select(AddonPurchaseOrder)
            .where(AddonPurchaseOrder.tenant_id == tenant.public_id)
            .order_by(AddonPurchaseOrder.id.desc())
            .limit(20)
        )
        .scalars()
        .all()
    )
    recent_orders = [
        serialize_addon_purchase_order(
            ord_row,
            addon_row=row_by_code.get(str(ord_row.runtime_addon_code or ord_row.addon_code)),
            now=ref_now,
        )
        for ord_row in recent_orders_rows
    ]

    effective_max_branches = max(
        int(tenant.max_branches or 1),
        int(row_by_code["multi_branch"].max_branches or 1)
        if "multi_branch" in row_by_code and row_by_code["multi_branch"].is_enabled
        else 1,
    )

    return {
        "tenant_public_id": tenant.public_id,
        "branch_public_id": branch.public_id if branch is not None else None,
        "branch_name": branch.name if branch is not None else tenant.name,
        "business_mode": effective_mode,
        "effective_max_branches": effective_max_branches,
        "items": items,
        "recent_orders": recent_orders,
    }


def _activate_addon_from_order(
    db: Session,
    *,
    tenant: Tenant,
    order: AddonPurchaseOrder,
    payment_at: datetime,
    confirmed_by_user_id: Optional[int],
    target_status: str,
    paid_amount: Decimal,
    billing_channel: Optional[str] = None,
    external_tx_ref: Optional[str] = None,
    payment_notes: Optional[str] = None,
) -> TenantAddon:
    """Aktifkan / perpanjang TenantAddon mulai hari pembayaran tanpa memotong sisa hari aktif."""
    rows = ensure_tenant_addons(db, tenant)
    row_by_code = {r.addon_code: r for r in rows}
    runtime_code = str(order.runtime_addon_code or order.addon_code)
    addon_row = row_by_code.get(runtime_code)
    if addon_row is None:
        raise ValueError(f"Add-On runtime '{runtime_code}' belum terdaftar untuk aktivasi mandiri.")

    current_exp = ensure_utc(addon_row.expires_at)
    is_still_active_dated = bool(
        addon_row.is_enabled and current_exp is not None and current_exp > payment_at
    )

    if is_still_active_dated and current_exp is not None:
        period_start = current_exp
        period_end = current_exp + timedelta(days=int(order.duration_days))
        if getattr(addon_row, "started_at", None) is None:
            addon_row.started_at = ensure_utc(addon_row.updated_at) or payment_at
    else:
        period_start = payment_at
        period_end = payment_at + timedelta(days=int(order.duration_days))
        addon_row.started_at = payment_at

    addon_row.is_enabled = True
    addon_row.expires_at = period_end

    if runtime_code == "multi_branch":
        next_max = max(
            3,
            int(addon_row.max_branches or 1),
            int(tenant.max_branches or 1),
        )
        addon_row.max_branches = next_max
        tenant.max_branches = next_max

    order.payment_status = target_status
    order.paid_amount = _q2(paid_amount)
    order.activated_at = payment_at
    order.period_start_at = period_start
    order.period_end_at = period_end
    order.confirmed_by_user_id = confirmed_by_user_id
    if billing_channel:
        order.billing_channel = billing_channel.strip()[:40]
    if external_tx_ref:
        order.external_tx_ref = external_tx_ref.strip()[:120]
    if payment_notes:
        order.payment_notes = payment_notes.strip()

    db.flush()
    return addon_row


def purchase_outlet_addon(
    db: Session,
    *,
    tenant: Tenant,
    actor_user_id: int,
    addon_code: str,
    duration_code: str = "1_month",
    duration_days: Optional[int] = None,
    branch_public_id: Optional[str] = None,
    payment_status: str = "pending",
    payment_method: str = "transfer",
    paid_amount: Optional[Decimal] = None,
    billing_channel: Optional[str] = None,
    product_ref: Optional[str] = None,
    external_tx_ref: Optional[str] = None,
    payment_notes: str = "",
    client_request_id: Optional[str] = None,
    paid_at: Optional[datetime] = None,
) -> Dict[str, Any]:
    """Buat pesanan pembelian/perpanjangan add-on dan aktifkan bila statusnya `paid` / `active`."""
    if ensure_default_packages_and_addons(db):
        db.flush()
    ensure_default_rental_rules(db)

    clean_req_id = (client_request_id or "").strip()[:64] or None
    if clean_req_id:
        existing_idemp = db.execute(
            select(AddonPurchaseOrder).where(
                AddonPurchaseOrder.tenant_id == tenant.public_id,
                AddonPurchaseOrder.client_request_id == clean_req_id,
            )
        ).scalar_one_or_none()
        if existing_idemp is not None:
            rows = ensure_tenant_addons(db, tenant)
            row_by_code = {r.addon_code: r for r in rows}
            a_row = row_by_code.get(str(existing_idemp.runtime_addon_code or existing_idemp.addon_code))
            return {
                "order": serialize_addon_purchase_order(existing_idemp, addon_row=a_row, now=paid_at),
                "addon_row": a_row,
                "countdown": evaluate_addon_countdown(a_row, now=paid_at),
                "idempotent_reused": True,
            }

    norm_status = (payment_status or "pending").strip().lower()
    if norm_status not in VALID_ORDER_CREATE_STATUSES:
        raise ValueError("Status pembelian add-on wajib salah satu dari: pending, paid, active.")

    branch, effective_mode = resolve_tenant_outlet_and_mode(
        db, tenant=tenant, branch_public_id=branch_public_id
    )

    clean_code = (addon_code or "").strip().lower()
    cat_item = db.execute(
        select(AddonCatalogItem).where(
            AddonCatalogItem.addon_code == clean_code,
            AddonCatalogItem.is_active.is_(True),
        )
    ).scalar_one_or_none()
    if cat_item is None:
        raise LookupError(f"Add-On '{addon_code}' tidak ditemukan di katalog.")
    if cat_item.is_core:
        raise ValueError("Fitur inti Core ERP sudah otomatis termasuk pada paket utama.")
    if cat_item.availability_status != "tersedia":
        raise ValueError("Add-On ini masih berstatus Rencana dan belum tersedia untuk dibeli.")

    runtime_code = str(cat_item.runtime_addon_code or cat_item.addon_code)
    if not (
        is_addon_allowed_for_business_mode(effective_mode, cat_item.addon_code)
        and is_addon_allowed_for_business_mode(effective_mode, runtime_code)
    ):
        raise ValueError(
            f"Add-On '{cat_item.name}' tidak sesuai dengan mode usaha outlet ({effective_mode})."
        )

    pricing = compute_addon_price_for_duration(
        db,
        tenant=tenant,
        addon_item=cat_item,
        duration_code=duration_code,
        duration_days=duration_days,
    )
    server_total = _q2(pricing["final_price"])

    if norm_status in VALID_ORDER_CONFIRM_STATUSES:
        resolved_paid = _q2(paid_amount) if paid_amount is not None else server_total
        if resolved_paid < server_total:
            raise ValueError(
                f"Nominal pembayaran ({resolved_paid}) kurang dari total harga add-on ({server_total})."
            )
    else:
        resolved_paid = ZERO_MONEY

    order = AddonPurchaseOrder(
        tenant_id=tenant.public_id,
        branch_public_id=branch.public_id if branch is not None else None,
        addon_code=cat_item.addon_code,
        runtime_addon_code=runtime_code,
        addon_name=cat_item.name,
        business_mode=effective_mode,
        duration_code=str(pricing["duration_code"]),
        duration_days=int(pricing["duration_days"]),
        unit_monthly_price=_q2(pricing["unit_monthly_price"]),
        total_price=server_total,
        paid_amount=resolved_paid,
        payment_status=norm_status,
        payment_method=(payment_method or "transfer").strip().lower()[:40],
        billing_channel=(billing_channel.strip()[:40] if billing_channel else "outlet_settings"),
        product_ref=(product_ref.strip()[:120] if product_ref else str(pricing["product_ref"])),
        external_tx_ref=(external_tx_ref.strip()[:120] if external_tx_ref else None),
        payment_notes=(payment_notes or "").strip(),
        created_by_user_id=actor_user_id,
        client_request_id=clean_req_id,
    )
    db.add(order)
    db.flush()

    payment_at = ensure_utc(paid_at) or utcnow()
    addon_row: Optional[TenantAddon] = None
    if norm_status in VALID_ORDER_CONFIRM_STATUSES:
        addon_row = _activate_addon_from_order(
            db,
            tenant=tenant,
            order=order,
            payment_at=payment_at,
            confirmed_by_user_id=actor_user_id,
            target_status=norm_status,
            paid_amount=resolved_paid,
        )
    else:
        rows = ensure_tenant_addons(db, tenant)
        addon_row = next((r for r in rows if r.addon_code == runtime_code), None)

    return {
        "order": serialize_addon_purchase_order(order, addon_row=addon_row, now=payment_at),
        "addon_row": addon_row,
        "countdown": evaluate_addon_countdown(addon_row, now=payment_at),
        "idempotent_reused": False,
    }


def confirm_addon_purchase_payment(
    db: Session,
    *,
    tenant: Tenant,
    order_public_id: str,
    actor_user_id: int,
    payment_status: str = "paid",
    paid_amount: Optional[Decimal] = None,
    billing_channel: Optional[str] = None,
    external_tx_ref: Optional[str] = None,
    payment_notes: Optional[str] = None,
    paid_at: Optional[datetime] = None,
) -> Dict[str, Any]:
    """Konfirmasi pembayaran order add-on (`paid`/`active`) dan mulai hitung mundur sejak hari bayar."""
    norm_status = (payment_status or "paid").strip().lower()
    if norm_status not in VALID_ORDER_CONFIRM_STATUSES:
        raise ValueError("Status konfirmasi pembayaran add-on wajib 'paid' atau 'active'.")

    order = db.execute(
        select(AddonPurchaseOrder).where(
            AddonPurchaseOrder.public_id == order_public_id,
            AddonPurchaseOrder.tenant_id == tenant.public_id,
        )
    ).scalar_one_or_none()
    if order is None:
        raise LookupError("Pesanan add-on tidak ditemukan pada usaha Anda.")

    payment_at = ensure_utc(paid_at) or utcnow()
    if order.payment_status in VALID_ORDER_CONFIRM_STATUSES and order.activated_at is not None:
        rows = ensure_tenant_addons(db, tenant)
        a_row = next(
            (r for r in rows if r.addon_code == str(order.runtime_addon_code or order.addon_code)),
            None,
        )
        return {
            "order": serialize_addon_purchase_order(order, addon_row=a_row, now=payment_at),
            "addon_row": a_row,
            "countdown": evaluate_addon_countdown(a_row, now=payment_at),
            "already_confirmed": True,
        }

    expected_total = _q2(order.total_price)
    resolved_paid = _q2(paid_amount) if paid_amount is not None else expected_total
    if resolved_paid < expected_total:
        raise ValueError(
            f"Nominal pembayaran ({resolved_paid}) kurang dari total tagihan ({expected_total})."
        )

    addon_row = _activate_addon_from_order(
        db,
        tenant=tenant,
        order=order,
        payment_at=payment_at,
        confirmed_by_user_id=actor_user_id,
        target_status=norm_status,
        paid_amount=resolved_paid,
        billing_channel=billing_channel,
        external_tx_ref=external_tx_ref,
        payment_notes=payment_notes,
    )
    return {
        "order": serialize_addon_purchase_order(order, addon_row=addon_row, now=payment_at),
        "addon_row": addon_row,
        "countdown": evaluate_addon_countdown(addon_row, now=payment_at),
        "already_confirmed": False,
    }
