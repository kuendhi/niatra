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
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP
from typing import Any, Dict, List, Optional, Tuple

from sqlalchemy import inspect, select, text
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
from app.services.entitlement_service import (
    ensure_tenant_addons,
    get_active_addons_summary,
    get_addon_code_variants,
    normalize_addon_code,
)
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
VALID_ORDER_CREATE_STATUSES: Tuple[str, ...] = ("pending", "waiting_verification", "paid", "active")
_EXPIRING_SOON_DAYS = 7


def _ensure_addon_order_verification_columns(db: Session) -> None:
    """Pastikan kolom tanggal mulai & verifikasi Superadmin ada aman jika AUTO_MIGRATE=false."""
    bind = db.get_bind()
    inspector = inspect(bind)
    if not inspector.has_table("addon_purchase_orders"):
        return
    cols = {col["name"] for col in inspector.get_columns("addon_purchase_orders")}
    stmts: List[str] = []
    if "requested_start_date" not in cols:
        stmts.append("ALTER TABLE addon_purchase_orders ADD COLUMN requested_start_date DATE NULL")
    if "verified_at" not in cols:
        stmts.append("ALTER TABLE addon_purchase_orders ADD COLUMN verified_at DATETIME NULL")
    if "verified_by_user_id" not in cols:
        stmts.append("ALTER TABLE addon_purchase_orders ADD COLUMN verified_by_user_id INT NULL")
    if "verification_notes" not in cols:
        stmts.append("ALTER TABLE addon_purchase_orders ADD COLUMN verification_notes TEXT NULL")
    for s in stmts:
        db.execute(text(s))
    if stmts:
        db.flush()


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
    duration_days: Optional[int] = None,
) -> Optional[RentalPricingRule]:
    stmt = select(RentalPricingRule).where(
        RentalPricingRule.scope_type == "addon",
        RentalPricingRule.scope_target == addon_code,
        RentalPricingRule.duration_code == duration_code,
        RentalPricingRule.is_active.is_(True),
        (RentalPricingRule.tenant_id == tenant_id) | (RentalPricingRule.tenant_id.is_(None)),
    )
    if duration_code == "custom" and duration_days is not None:
        stmt = stmt.where(RentalPricingRule.duration_days == int(duration_days))
    rows = db.execute(stmt.order_by(RentalPricingRule.id.desc())).scalars().all()
    if not rows:
        return None
    for row in rows:
        if row.tenant_id == tenant_id:
            return row
    return rows[0]


def compute_effective_monthly_price(
    final_price: Decimal,
    duration_code: str,
    duration_days: int,
) -> Decimal:
    """Hitung harga efektif per bulan presisi Decimal(18,2) dengan ROUND_HALF_UP."""
    safe_final = _q2(final_price)
    if safe_final <= ZERO_MONEY:
        return ZERO_MONEY
    months_divisor_map: Dict[str, Decimal] = {
        "1_month": Decimal("1"),
        "3_months": Decimal("3"),
        "6_months": Decimal("6"),
        "1_year": Decimal("12"),
    }
    divisor = months_divisor_map.get(duration_code)
    if divisor is not None:
        return _q2(safe_final / divisor)
    safe_days = max(1, int(duration_days or 30))
    return _q2((safe_final * Decimal("30")) / Decimal(safe_days))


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
        duration_days=norm_days,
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
    effective_monthly_price = compute_effective_monthly_price(
        final_price, norm_dur, norm_days
    )

    label_map = {d["duration_code"]: str(d["label"]) for d in RENTAL_DURATION_CATALOG}
    if norm_dur == "custom":
        custom_rule_title = (rule.rule_name or "").strip() if rule is not None else ""
        label = (
            custom_rule_title
            if custom_rule_title and len(custom_rule_title) <= 36
            else f"Paket {norm_days} Hari"
        )
    else:
        label = label_map.get(norm_dur, f"{norm_days} Hari")
    return {
        "duration_code": norm_dur,
        "label": label,
        "duration_days": norm_days,
        "unit_monthly_price": monthly_base,
        "effective_monthly_price": effective_monthly_price,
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
    tenant_name: Optional[str] = None,
    branch_name: Optional[str] = None,
    now: Optional[datetime] = None,
) -> Dict[str, Any]:
    countdown = evaluate_addon_countdown(addon_row, now=now) if addon_row is not None else None
    return {
        "public_id": order.public_id,
        "tenant_id": order.tenant_id,
        "tenant_name": tenant_name,
        "branch_public_id": order.branch_public_id,
        "branch_name": branch_name,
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
        "requested_start_date": getattr(order, "requested_start_date", None),
        "verified_at": ensure_utc(getattr(order, "verified_at", None)),
        "verified_by_user_id": getattr(order, "verified_by_user_id", None),
        "verification_notes": getattr(order, "verification_notes", None),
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
    _ensure_addon_order_verification_columns(db)
    ensure_default_rental_rules(db)
    branch, effective_mode = resolve_tenant_outlet_and_mode(
        db, tenant=tenant, branch_public_id=branch_public_id
    )
    active_addon_codes, _, addon_rows = get_active_addons_summary(
        db, tenant, branch_business_mode=getattr(branch, "business_mode", None)
    )
    row_by_code: Dict[str, TenantAddon] = {r.addon_code: r for r in addon_rows}
    active_addon_set = set(active_addon_codes)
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
        target_code = normalize_addon_code(str(cat.runtime_addon_code or cat.addon_code))
        relevant = is_addon_allowed_for_business_mode(effective_mode, normalize_addon_code(cat.addon_code)) and (
            is_addon_allowed_for_business_mode(effective_mode, target_code)
        )
        if not include_irrelevant and not relevant:
            continue

        runtime_row = row_by_code.get(target_code)
        is_effectively_active = bool(
            relevant and (cat.is_core or (target_code in active_addon_set))
        )
        countdown = evaluate_addon_countdown(
            runtime_row if (is_effectively_active or cat.is_core) else None,
            now=ref_now,
        )
        purchasable = bool(
            relevant and (not cat.is_core) and (cat.availability_status == "tersedia")
        )

        custom_addon_rules = (
            db.execute(
                select(RentalPricingRule)
                .where(
                    RentalPricingRule.scope_type == "addon",
                    RentalPricingRule.scope_target == cat.addon_code,
                    RentalPricingRule.duration_code == "custom",
                    RentalPricingRule.is_active.is_(True),
                    (RentalPricingRule.tenant_id == tenant.public_id)
                    | (RentalPricingRule.tenant_id.is_(None)),
                )
                .order_by(RentalPricingRule.duration_days.asc(), RentalPricingRule.id.desc())
            )
            .scalars()
            .all()
        )
        duration_pairs: List[Tuple[str, int]] = [
            (str(dur["duration_code"]), int(dur["days"]))
            for dur in STANDARD_ADDON_DURATIONS
        ]
        seen_pairs = set(duration_pairs)
        for c_rule in custom_addon_rules:
            pair = (str(c_rule.duration_code), max(1, int(c_rule.duration_days or 30)))
            if pair not in seen_pairs:
                seen_pairs.add(pair)
                duration_pairs.append(pair)

        duration_options = [
            compute_addon_price_for_duration(
                db,
                tenant=tenant,
                addon_item=cat,
                duration_code=dur_code,
                duration_days=dur_days,
            )
            for dur_code, dur_days in duration_pairs
        ]
        cheapest_opt = min(
            duration_options,
            key=lambda opt: Decimal(str(opt["effective_monthly_price"])),
        )
        max_discount = max(
            (Decimal(str(opt["discount_amount"])) for opt in duration_options),
            default=ZERO_MONEY,
        )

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
                "lowest_monthly_price": _q2(cheapest_opt["effective_monthly_price"]),
                "lowest_monthly_duration_label": str(cheapest_opt["label"]),
                "max_discount_amount": _q2(max_discount),
                "summary": cat.summary,
                "description": cat.description,
                "is_enabled": bool(cat.is_core or target_code in active_addon_set),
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
    raw_runtime = str(order.runtime_addon_code or order.addon_code)
    norm_runtime = normalize_addon_code(raw_runtime)
    runtime_code = norm_runtime if norm_runtime in row_by_code else raw_runtime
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
        req_start = getattr(order, "requested_start_date", None)
        if req_start is not None:
            wib_tz = timezone(timedelta(hours=7))
            req_dt_utc = datetime(
                req_start.year, req_start.month, req_start.day, 0, 0, 0, tzinfo=wib_tz
            ).astimezone(timezone.utc)
            period_start = req_dt_utc if req_dt_utc > payment_at else payment_at
        else:
            period_start = payment_at
        period_end = period_start + timedelta(days=int(order.duration_days))
        addon_row.started_at = period_start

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
    requested_start_date: Optional[date] = None,
    billing_channel: Optional[str] = None,
    product_ref: Optional[str] = None,
    external_tx_ref: Optional[str] = None,
    payment_notes: str = "",
    client_request_id: Optional[str] = None,
    paid_at: Optional[datetime] = None,
    actor_is_superadmin: bool = True,
) -> Dict[str, Any]:
    """Buat pesanan pembelian/perpanjangan add-on dan aktifkan hanya bila lolos verifikasi/kanal resmi."""
    if ensure_default_packages_and_addons(db):
        db.flush()
    _ensure_addon_order_verification_columns(db)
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

    raw_code = (addon_code or "").strip().lower()
    canon_code = normalize_addon_code(raw_code)
    lookup_codes = get_addon_code_variants(canon_code or raw_code)
    matched_items = (
        db.execute(
            select(AddonCatalogItem).where(
                AddonCatalogItem.addon_code.in_(lookup_codes),
                AddonCatalogItem.is_active.is_(True),
            )
        )
        .scalars()
        .all()
    )
    cat_item = next(
        (m for m in matched_items if m.addon_code == raw_code),
        next(
            (m for m in matched_items if m.addon_code == canon_code),
            matched_items[0] if matched_items else None,
        ),
    )
    if cat_item is None:
        raise LookupError(f"Add-On '{addon_code}' tidak ditemukan di katalog.")
    if cat_item.is_core:
        raise ValueError("Fitur inti Core ERP sudah otomatis termasuk pada paket utama.")
    if cat_item.availability_status != "tersedia":
        raise ValueError("Add-On ini masih berstatus Rencana dan belum tersedia untuk dibeli.")

    runtime_code = normalize_addon_code(str(cat_item.runtime_addon_code or cat_item.addon_code))
    if not (
        is_addon_allowed_for_business_mode(effective_mode, normalize_addon_code(cat_item.addon_code))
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

    norm_method = (payment_method or "transfer").strip().lower()[:40]
    norm_channel = billing_channel.strip()[:40] if billing_channel else "outlet_settings"
    requires_superadmin_acc = bool(
        (not actor_is_superadmin)
        and norm_method in ("transfer", "cash")
        and norm_channel in ("outlet_settings", "manual_transfer")
    )

    effective_status = norm_status
    if requires_superadmin_acc and norm_status in VALID_ORDER_CONFIRM_STATUSES:
        effective_status = "waiting_verification"

    if norm_status in VALID_ORDER_CONFIRM_STATUSES or effective_status == "waiting_verification":
        if paid_amount is not None:
            checked_paid = _q2(paid_amount)
            if checked_paid < server_total:
                raise ValueError(
                    f"Nominal pembayaran ({checked_paid}) kurang dari total harga add-on ({server_total})."
                )
        resolved_paid = server_total if effective_status in VALID_ORDER_CONFIRM_STATUSES else ZERO_MONEY
        if paid_amount is not None and effective_status in VALID_ORDER_CONFIRM_STATUSES:
            resolved_paid = _q2(paid_amount)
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
        payment_status=effective_status,
        payment_method=norm_method,
        billing_channel=norm_channel,
        product_ref=(product_ref.strip()[:120] if product_ref else str(pricing["product_ref"])),
        external_tx_ref=(external_tx_ref.strip()[:120] if external_tx_ref else None),
        payment_notes=(payment_notes or "").strip(),
        requested_start_date=requested_start_date,
        created_by_user_id=actor_user_id,
        client_request_id=clean_req_id,
    )
    db.add(order)
    db.flush()

    payment_at = ensure_utc(paid_at) or utcnow()
    addon_row: Optional[TenantAddon] = None
    if effective_status in VALID_ORDER_CONFIRM_STATUSES:
        addon_row = _activate_addon_from_order(
            db,
            tenant=tenant,
            order=order,
            payment_at=payment_at,
            confirmed_by_user_id=actor_user_id,
            target_status=effective_status,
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
    actor_is_superadmin: bool = True,
) -> Dict[str, Any]:
    """Konfirmasi pembayaran order add-on (`paid`/`active`) atau teruskan transfer manual ke antrean ACC Superadmin."""
    _ensure_addon_order_verification_columns(db)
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

    eff_channel = (billing_channel or order.billing_channel or "outlet_settings").strip()
    is_manual_transfer = (order.payment_method or "").lower() in ("transfer", "cash") and (
        eff_channel in ("outlet_settings", "manual_transfer")
    )
    if (not actor_is_superadmin) and is_manual_transfer:
        order.payment_status = "waiting_verification"
        order.billing_channel = eff_channel[:40]
        if external_tx_ref:
            order.external_tx_ref = external_tx_ref.strip()[:120]
        if payment_notes:
            order.payment_notes = payment_notes.strip()
        db.flush()
        rows = ensure_tenant_addons(db, tenant)
        a_row = next(
            (r for r in rows if r.addon_code == str(order.runtime_addon_code or order.addon_code)),
            None,
        )
        return {
            "order": serialize_addon_purchase_order(order, addon_row=a_row, now=payment_at),
            "addon_row": a_row,
            "countdown": evaluate_addon_countdown(a_row, now=payment_at),
            "already_confirmed": False,
        }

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


def list_superadmin_addon_orders(
    db: Session,
    *,
    status_filter: Optional[str] = None,
    tenant_id_filter: Optional[str] = None,
    q: Optional[str] = None,
) -> Dict[str, Any]:
    """Daftar seluruh pesanan add-on lintas vendor beserta status verifikasi & ACC (Superadmin only)."""
    _ensure_addon_order_verification_columns(db)
    all_orders = list(
        db.execute(select(AddonPurchaseOrder).order_by(AddonPurchaseOrder.id.desc()).limit(200))
        .scalars()
        .all()
    )
    tenants = {
        t.public_id: t
        for t in db.execute(select(Tenant)).scalars().all()
    }
    branches = {
        b.public_id: b
        for b in db.execute(select(Branch)).scalars().all()
    }

    counts = {
        "waiting_verification": 0,
        "verified": 0,
        "pending": 0,
        "paid": 0,
        "rejected": 0,
    }
    for ord_row in all_orders:
        st = (ord_row.payment_status or "pending").lower()
        if st in ("paid", "active"):
            counts["paid"] += 1
        elif st in counts:
            counts[st] += 1

    kw = (q or "").strip().lower()
    st_filter = (status_filter or "").strip().lower()
    tid_filter = (tenant_id_filter or "").strip()

    filtered: List[Dict[str, Any]] = []
    for ord_row in all_orders:
        if tid_filter and ord_row.tenant_id != tid_filter:
            continue
        st = (ord_row.payment_status or "pending").lower()
        if st_filter and st_filter != "all":
            if st_filter == "paid":
                if st not in ("paid", "active"):
                    continue
            elif st != st_filter:
                continue

        tenant_obj = tenants.get(ord_row.tenant_id)
        t_name = tenant_obj.name if tenant_obj is not None else ord_row.tenant_id
        branch_obj = branches.get(ord_row.branch_public_id or "")
        b_name = branch_obj.name if branch_obj is not None else None
        if kw:
            haystack = " ".join(
                [
                    t_name or "",
                    b_name or "",
                    ord_row.addon_name or "",
                    ord_row.addon_code or "",
                    ord_row.external_tx_ref or "",
                    ord_row.payment_notes or "",
                ]
            ).lower()
            if kw not in haystack:
                continue

        filtered.append(
            serialize_addon_purchase_order(
                ord_row,
                tenant_name=t_name,
                branch_name=b_name,
            )
        )

    return {
        "items": filtered,
        "waiting_verification_count": counts["waiting_verification"],
        "verified_count": counts["verified"],
        "pending_count": counts["pending"],
        "paid_count": counts["paid"],
        "rejected_count": counts["rejected"],
    }


def _load_superadmin_target_order(
    db: Session,
    order_public_id: str,
) -> Tuple[AddonPurchaseOrder, Tenant]:
    _ensure_addon_order_verification_columns(db)
    order = db.execute(
        select(AddonPurchaseOrder).where(AddonPurchaseOrder.public_id == order_public_id)
    ).scalar_one_or_none()
    if order is None:
        raise LookupError("Pesanan add-on tidak ditemukan.")
    tenant = db.execute(
        select(Tenant).where(Tenant.public_id == order.tenant_id)
    ).scalar_one_or_none()
    if tenant is None:
        raise LookupError("Vendor/tenant pemilik pesanan add-on tidak ditemukan.")
    return order, tenant


def superadmin_verify_addon_order(
    db: Session,
    *,
    order_public_id: str,
    admin_user_id: int,
    verified_amount: Optional[Decimal] = None,
    external_tx_ref: Optional[str] = None,
    verification_notes: Optional[str] = None,
    activate_now: bool = False,
) -> Dict[str, Any]:
    """Verifikasi pembayaran transfer pesanan add-on tenant (`verified` atau langsung ACC)."""
    order, tenant = _load_superadmin_target_order(db, order_public_id)
    if order.payment_status in VALID_ORDER_CONFIRM_STATUSES and order.activated_at is not None:
        raise ValueError("Pesanan add-on ini sudah diverifikasi dan aktif.")

    expected_total = _q2(order.total_price)
    checked_amount = _q2(verified_amount) if verified_amount is not None else expected_total
    if checked_amount < expected_total:
        raise ValueError(
            f"Nominal verifikasi ({checked_amount}) kurang dari total tagihan ({expected_total})."
        )

    now_ts = utcnow()
    order.verified_at = now_ts
    order.verified_by_user_id = admin_user_id
    order.paid_amount = checked_amount
    if external_tx_ref:
        order.external_tx_ref = external_tx_ref.strip()[:120]
    if verification_notes:
        order.verification_notes = verification_notes.strip()

    addon_row: Optional[TenantAddon] = None
    if activate_now:
        addon_row = _activate_addon_from_order(
            db,
            tenant=tenant,
            order=order,
            payment_at=now_ts,
            confirmed_by_user_id=admin_user_id,
            target_status="paid",
            paid_amount=checked_amount,
            external_tx_ref=external_tx_ref,
        )
    else:
        order.payment_status = "verified"
        db.flush()
        rows = ensure_tenant_addons(db, tenant)
        addon_row = next(
            (r for r in rows if r.addon_code == str(order.runtime_addon_code or order.addon_code)),
            None,
        )

    return {
        "order": serialize_addon_purchase_order(
            order,
            addon_row=addon_row,
            tenant_name=tenant.name,
            now=now_ts,
        ),
        "countdown": evaluate_addon_countdown(addon_row, now=now_ts),
        "tenant": tenant,
    }


def superadmin_approve_addon_order(
    db: Session,
    *,
    order_public_id: str,
    admin_user_id: int,
    paid_amount: Optional[Decimal] = None,
    external_tx_ref: Optional[str] = None,
    verification_notes: Optional[str] = None,
    start_date: Optional[date] = None,
) -> Dict[str, Any]:
    """ACC & aktifkan pesanan add-on milik tenant oleh Super Admin."""
    order, tenant = _load_superadmin_target_order(db, order_public_id)
    now_ts = utcnow()
    if order.payment_status in VALID_ORDER_CONFIRM_STATUSES and order.activated_at is not None:
        rows = ensure_tenant_addons(db, tenant)
        a_row = next(
            (r for r in rows if r.addon_code == str(order.runtime_addon_code or order.addon_code)),
            None,
        )
        return {
            "order": serialize_addon_purchase_order(
                order, addon_row=a_row, tenant_name=tenant.name, now=now_ts
            ),
            "countdown": evaluate_addon_countdown(a_row, now=now_ts),
            "already_confirmed": True,
            "tenant": tenant,
        }

    expected_total = _q2(order.total_price)
    resolved_paid = _q2(paid_amount) if paid_amount is not None else (
        _q2(order.paid_amount) if _q2(order.paid_amount) >= expected_total else expected_total
    )
    if resolved_paid < expected_total:
        raise ValueError(
            f"Nominal ACC ({resolved_paid}) kurang dari total tagihan ({expected_total})."
        )

    if start_date is not None:
        order.requested_start_date = start_date
    if order.verified_at is None:
        order.verified_at = now_ts
        order.verified_by_user_id = admin_user_id
    if verification_notes:
        order.verification_notes = verification_notes.strip()

    addon_row = _activate_addon_from_order(
        db,
        tenant=tenant,
        order=order,
        payment_at=now_ts,
        confirmed_by_user_id=admin_user_id,
        target_status="paid",
        paid_amount=resolved_paid,
        external_tx_ref=external_tx_ref,
    )
    return {
        "order": serialize_addon_purchase_order(
            order, addon_row=addon_row, tenant_name=tenant.name, now=now_ts
        ),
        "countdown": evaluate_addon_countdown(addon_row, now=now_ts),
        "already_confirmed": False,
        "tenant": tenant,
    }


def superadmin_reject_addon_order(
    db: Session,
    *,
    order_public_id: str,
    admin_user_id: int,
    verification_notes: str,
) -> Dict[str, Any]:
    """Tolak pesanan add-on yang bukti transfernya tidak valid tanpa mengaktifkan add-on tenant."""
    order, tenant = _load_superadmin_target_order(db, order_public_id)
    if order.payment_status in VALID_ORDER_CONFIRM_STATUSES and order.activated_at is not None:
        raise ValueError("Pesanan yang sudah aktif tidak bisa ditolak.")
    now_ts = utcnow()
    order.payment_status = "rejected"
    order.verified_at = now_ts
    order.verified_by_user_id = admin_user_id
    order.verification_notes = verification_notes.strip()
    order.paid_amount = ZERO_MONEY
    db.flush()
    return {
        "order": serialize_addon_purchase_order(order, tenant_name=tenant.name, now=now_ts),
        "tenant": tenant,
    }
