"""Layanan Paket Sewa Fleksibel, Variasi Durasi & Harga Per Mode / Add-On / Outlet / Vendor.

Seluruh perhitungan harga memakai `Decimal(18, 2)` dengan `ROUND_HALF_UP` (dilarang `float`)
dan pengetikan ketat Python 3.9 (`Optional`, `List`, `Dict`, `Tuple`).
"""

import json
from datetime import datetime, timedelta
from decimal import Decimal, ROUND_HALF_UP
from typing import Any, Dict, List, Optional, Tuple

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.models.branch import Branch
from app.models.tenant import Tenant
from app.models.tenant_entitlement import (
    AddonCatalogItem,
    RentalPricingRule,
    SubscriptionPlan,
    TenantAddon,
    VendorRentalContract,
)
from app.services.business_mode_service import (
    is_addon_allowed_for_business_mode,
    normalize_business_mode,
    resolve_effective_business_mode,
    sync_addons_with_business_mode,
    validate_business_mode,
)
from app.services.entitlement_service import ensure_tenant_addons
from app.services.package_catalog_service import (
    apply_package_to_tenant,
    ensure_default_packages_and_addons,
    normalize_plan_code,
)
from app.services.security_utils import ensure_utc, utcnow

ZERO_MONEY = Decimal("0.00")
VALID_SCOPE_TYPES: Tuple[str, ...] = ("mode", "addon", "outlet", "vendor")
VALID_DURATION_CODES: Tuple[str, ...] = (
    "1_month",
    "3_months",
    "6_months",
    "1_year",
    "custom",
)

RENTAL_DURATION_CATALOG: List[Dict[str, Any]] = [
    {"duration_code": "1_month", "label": "1 Bulan", "days": 30, "months": 1},
    {"duration_code": "3_months", "label": "3 Bulan", "days": 90, "months": 3},
    {"duration_code": "6_months", "label": "6 Bulan", "days": 180, "months": 6},
    {"duration_code": "1_year", "label": "1 Tahun", "days": 365, "months": 12},
    {"duration_code": "custom", "label": "Durasi Kustom", "days": 30, "months": 1},
]

_DURATION_DEFAULT_DAYS: Dict[str, int] = {
    "1_month": 30,
    "3_months": 90,
    "6_months": 180,
    "1_year": 365,
    "custom": 30,
}

DEFAULT_RENTAL_RULES_SEED: List[Dict[str, Any]] = [
    {
        "scope_type": "mode",
        "scope_target": "grocery_store",
        "rule_name": "Tarif Khusus Mode Toko Kelontong (1 Bulan)",
        "duration_code": "1_month",
        "duration_days": 30,
        "price_amount": Decimal("-20000.00"),
        "terms_note": "Penyesuaian hemat paket kasir ritel Toko Kelontong tanpa modul budidaya.",
    },
    {
        "scope_type": "mode",
        "scope_target": "koi_farm",
        "rule_name": "Paket Lengkap Petani Koi (1 Tahun Hemat)",
        "duration_code": "1_year",
        "duration_days": 365,
        "price_amount": Decimal("-150000.00"),
        "terms_note": "Potongan berlangganan tahunan untuk Petani Koi aktif.",
    },
    {
        "scope_type": "addon",
        "scope_target": "multi_branch",
        "rule_name": "Bundel Multi-Cabang (3 Bulan)",
        "duration_code": "3_months",
        "duration_days": 90,
        "price_amount": Decimal("200000.00"),
        "terms_note": "Tarif bundel hemat Add-On Multi-Cabang per 3 bulan.",
    },
]


def _q2(val: Any) -> Decimal:
    return Decimal(str(val or "0.00")).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def normalize_duration(
    duration_code: Optional[str], duration_days: Optional[int] = None
) -> Tuple[str, int]:
    code = (duration_code or "1_month").strip().lower()
    if code not in VALID_DURATION_CODES:
        allowed = ", ".join(VALID_DURATION_CODES)
        raise ValueError(f"Durasi sewa '{code}' tidak dikenal. Pilihan: {allowed}.")
    if code == "custom":
        days = int(duration_days or 30)
        if days < 1 or days > 3650:
            raise ValueError("Durasi sewa kustom wajib antara 1 sampai 3650 hari.")
        return code, days
    resolved_days = int(duration_days) if duration_days and duration_days > 0 else _DURATION_DEFAULT_DAYS[code]
    return code, resolved_days


def ensure_default_rental_rules(db: Session) -> None:
    """Isi contoh aturan harga sewa default secara idempoten bila tabel masih kosong."""
    existing_any = db.execute(select(RentalPricingRule.id).limit(1)).scalar_one_or_none()
    if existing_any is not None:
        return
    for spec in DEFAULT_RENTAL_RULES_SEED:
        db.add(
            RentalPricingRule(
                scope_type=spec["scope_type"],
                scope_target=spec["scope_target"],
                tenant_id=None,
                rule_name=spec["rule_name"],
                duration_code=spec["duration_code"],
                duration_days=spec["duration_days"],
                price_amount=_q2(spec["price_amount"]),
                terms_note=spec["terms_note"],
                is_active=True,
            )
        )
    db.flush()


def serialize_rental_rule(rule: RentalPricingRule) -> Dict[str, Any]:
    return {
        "public_id": rule.public_id,
        "scope_type": rule.scope_type,
        "scope_target": rule.scope_target,
        "tenant_id": rule.tenant_id,
        "rule_name": rule.rule_name,
        "duration_code": rule.duration_code,
        "duration_days": int(rule.duration_days),
        "price_amount": _q2(rule.price_amount),
        "terms_note": rule.terms_note or "",
        "is_active": bool(rule.is_active),
        "updated_at": ensure_utc(rule.updated_at),
    }


def serialize_rental_contract(contract: VendorRentalContract) -> Dict[str, Any]:
    try:
        addon_codes = json.loads(contract.addon_codes_json or "[]")
        if not isinstance(addon_codes, list):
            addon_codes = []
    except Exception:
        addon_codes = []
    return {
        "public_id": contract.public_id,
        "tenant_id": contract.tenant_id,
        "branch_public_id": contract.branch_public_id,
        "plan_code": contract.plan_code,
        "business_mode": contract.business_mode,
        "addon_codes": [str(c) for c in addon_codes],
        "duration_code": contract.duration_code,
        "duration_days": int(contract.duration_days),
        "start_at": ensure_utc(contract.start_at),
        "end_at": ensure_utc(contract.end_at),
        "base_plan_price": _q2(contract.base_plan_price),
        "mode_adjustment_price": _q2(contract.mode_adjustment_price),
        "addons_total_price": _q2(contract.addons_total_price),
        "outlet_adjustment_price": _q2(contract.outlet_adjustment_price),
        "vendor_adjustment_price": _q2(contract.vendor_adjustment_price),
        "final_total_price": _q2(contract.final_total_price),
        "terms_notes": contract.terms_notes or "",
        "status": contract.status,
        "created_at": ensure_utc(contract.created_at),
    }


def upsert_rental_pricing_rule(
    db: Session,
    *,
    scope_type: str,
    scope_target: str,
    tenant_id: Optional[str],
    rule_name: str,
    duration_code: str,
    duration_days: Optional[int],
    price_amount: Decimal,
    terms_note: str = "",
    is_active: bool = True,
) -> RentalPricingRule:
    clean_scope = (scope_type or "").strip().lower()
    if clean_scope not in VALID_SCOPE_TYPES:
        raise ValueError("Cakupan aturan wajib salah satu dari: mode, addon, outlet, vendor.")

    clean_target = (scope_target or "").strip()
    if not clean_target:
        raise ValueError("Target cakupan aturan wajib diisi.")

    resolved_tenant_id: Optional[str] = None
    if clean_scope == "vendor":
        tenant = db.execute(
            select(Tenant).where(Tenant.public_id == clean_target)
        ).scalar_one_or_none()
        if tenant is None:
            raise LookupError("Vendor target aturan harga tidak ditemukan.")
        resolved_tenant_id = tenant.public_id
    elif clean_scope == "outlet":
        if not tenant_id:
            raise ValueError("Parameter tenant_id wajib diisi untuk aturan tingkat outlet.")
        branch = db.execute(
            select(Branch).where(
                Branch.public_id == clean_target,
                Branch.tenant_id == tenant_id,
            )
        ).scalar_one_or_none()
        if branch is None:
            raise LookupError("Outlet/cabang tidak ditemukan pada vendor tersebut.")
        resolved_tenant_id = branch.tenant_id
    elif clean_scope == "mode":
        clean_target = validate_business_mode(clean_target)
    else:
        clean_target = clean_target.lower()

    norm_dur, norm_days = normalize_duration(duration_code, duration_days)
    quantized_price = _q2(price_amount)

    existing = db.execute(
        select(RentalPricingRule).where(
            RentalPricingRule.scope_type == clean_scope,
            RentalPricingRule.scope_target == clean_target,
            RentalPricingRule.duration_code == norm_dur,
        )
    ).scalar_one_or_none()

    if existing is not None:
        existing.tenant_id = resolved_tenant_id
        existing.rule_name = rule_name.strip()
        existing.duration_days = norm_days
        existing.price_amount = quantized_price
        existing.terms_note = (terms_note or "").strip()
        existing.is_active = bool(is_active)
        db.flush()
        return existing

    rule = RentalPricingRule(
        scope_type=clean_scope,
        scope_target=clean_target,
        tenant_id=resolved_tenant_id,
        rule_name=rule_name.strip(),
        duration_code=norm_dur,
        duration_days=norm_days,
        price_amount=quantized_price,
        terms_note=(terms_note or "").strip(),
        is_active=bool(is_active),
    )
    db.add(rule)
    db.flush()
    return rule


def _find_active_rule(
    db: Session, scope_type: str, scope_target: str, duration_code: str
) -> Optional[RentalPricingRule]:
    return db.execute(
        select(RentalPricingRule).where(
            RentalPricingRule.scope_type == scope_type,
            RentalPricingRule.scope_target == scope_target,
            RentalPricingRule.duration_code == duration_code,
            RentalPricingRule.is_active.is_(True),
        )
    ).scalar_one_or_none()


def compute_rental_quote(
    db: Session,
    *,
    tenant: Tenant,
    plan_code: str,
    duration_code: str,
    duration_days: Optional[int] = None,
    business_mode: Optional[str] = None,
    branch_public_id: Optional[str] = None,
    addon_codes: Optional[List[str]] = None,
    start_at: Optional[datetime] = None,
    custom_override_total: Optional[Decimal] = None,
    extra_adjustment: Decimal = ZERO_MONEY,
    custom_terms_notes: Optional[str] = None,
) -> Dict[str, Any]:
    """Hitung rincian harga & ketentuan sewa multi-durasi dengan presisi mutlak Decimal(18,2)."""
    ensure_default_packages_and_addons(db)
    ensure_default_rental_rules(db)

    canonical_plan = normalize_plan_code(plan_code, db=db)
    plan = db.execute(
        select(SubscriptionPlan)
        .options(selectinload(SubscriptionPlan.features))
        .where(SubscriptionPlan.plan_code == canonical_plan)
    ).scalar_one_or_none()
    if plan is None:
        raise LookupError(f"Paket '{plan_code}' tidak ditemukan.")

    branch_row: Optional[Branch] = None
    if branch_public_id:
        branch_row = db.execute(
            select(Branch).where(
                Branch.public_id == branch_public_id,
                Branch.tenant_id == tenant.public_id,
            )
        ).scalar_one_or_none()
        if branch_row is None:
            raise LookupError("Outlet target tidak ditemukan pada vendor ini.")

    effective_mode = (
        validate_business_mode(business_mode)
        if business_mode
        else resolve_effective_business_mode(
            getattr(tenant, "business_mode", None),
            getattr(branch_row, "business_mode", None) if branch_row is not None else None,
        )
    )

    norm_dur, norm_days = normalize_duration(duration_code, duration_days)
    duration_months_factor = Decimal(norm_days) / Decimal("30")

    # 1. Harga dasar paket sesuai durasi
    monthly_base = _q2(plan.monthly_price)
    yearly_base = _q2(plan.yearly_price)
    if norm_dur == "1_month":
        base_plan_price = monthly_base
    elif norm_dur == "3_months":
        base_plan_price = _q2(monthly_base * Decimal("3"))
    elif norm_dur == "6_months":
        base_plan_price = _q2(monthly_base * Decimal("6"))
    elif norm_dur == "1_year":
        base_plan_price = yearly_base if yearly_base > ZERO_MONEY else _q2(monthly_base * Decimal("12"))
    else:
        base_plan_price = _q2(monthly_base * duration_months_factor)

    applied_rules: List[str] = []
    notes_parts: List[str] = []

    # 2. Variasi harga & ketentuan per Mode Usaha
    mode_adj = ZERO_MONEY
    mode_rule = _find_active_rule(db, "mode", effective_mode, norm_dur)
    if mode_rule is not None:
        mode_adj = _q2(mode_rule.price_amount)
        applied_rules.append(f"{mode_rule.rule_name} ({mode_adj})")
        if mode_rule.terms_note:
            notes_parts.append(mode_rule.terms_note)

    # 3. Variasi harga Add-On terpilih (yang diizinkan oleh mode usaha aktif)
    if addon_codes is not None:
        raw_addons = [str(c).strip().lower() for c in addon_codes if str(c).strip()]
    else:
        raw_addons = [
            str(f.addon_code)
            for f in plan.features
            if not f.is_inherited_core and f.availability_status == "tersedia"
        ]
    filtered_addons: List[str] = []
    for code in raw_addons:
        if code in ("core_erp", "finance_sak_reports", "team_rbac"):
            continue
        if is_addon_allowed_for_business_mode(effective_mode, code) and code not in filtered_addons:
            filtered_addons.append(code)

    catalog_rows = (
        db.execute(
            select(AddonCatalogItem).where(AddonCatalogItem.addon_code.in_(filtered_addons))
        )
        .scalars()
        .all()
        if filtered_addons
        else []
    )
    catalog_by_code = {row.addon_code: row for row in catalog_rows}

    addons_total = ZERO_MONEY
    for code in filtered_addons:
        addon_rule = _find_active_rule(db, "addon", code, norm_dur)
        if addon_rule is not None:
            part = _q2(addon_rule.price_amount)
            addons_total += part
            applied_rules.append(f"{addon_rule.rule_name} ({part})")
            if addon_rule.terms_note:
                notes_parts.append(addon_rule.terms_note)
        elif code in catalog_by_code:
            cat = catalog_by_code[code]
            part = _q2(_q2(cat.monthly_price) * duration_months_factor)
            addons_total += part

    addons_total = _q2(addons_total)

    # 4. Variasi harga per Outlet (terisolasi tenant_id)
    outlet_adj = ZERO_MONEY
    if branch_row is not None:
        outlet_rule = _find_active_rule(db, "outlet", branch_row.public_id, norm_dur)
        if outlet_rule is not None and outlet_rule.tenant_id == tenant.public_id:
            outlet_adj = _q2(outlet_rule.price_amount)
            applied_rules.append(f"{outlet_rule.rule_name} ({outlet_adj})")
            if outlet_rule.terms_note:
                notes_parts.append(outlet_rule.terms_note)

    # 5. Variasi harga per Vendor
    vendor_adj = _q2(extra_adjustment)
    vendor_rule = _find_active_rule(db, "vendor", tenant.public_id, norm_dur)
    if vendor_rule is not None and vendor_rule.tenant_id == tenant.public_id:
        vendor_adj = _q2(vendor_adj + _q2(vendor_rule.price_amount))
        applied_rules.append(f"{vendor_rule.rule_name} ({vendor_rule.price_amount})")
        if vendor_rule.terms_note:
            notes_parts.append(vendor_rule.terms_note)

    computed_sum = _q2(base_plan_price + mode_adj + addons_total + outlet_adj + vendor_adj)
    if custom_override_total is not None:
        final_total = _q2(custom_override_total)
    else:
        final_total = computed_sum if computed_sum >= ZERO_MONEY else ZERO_MONEY

    resolved_start = ensure_utc(start_at) if start_at is not None else utcnow()
    resolved_end = resolved_start + timedelta(days=norm_days)

    if custom_terms_notes and custom_terms_notes.strip():
        notes_parts.append(custom_terms_notes.strip())
    merged_terms = " | ".join(notes_parts) if notes_parts else f"Paket {plan.name} durasi {norm_days} hari ({normalize_business_mode(effective_mode)})."

    return {
        "tenant_public_id": tenant.public_id,
        "branch_public_id": branch_row.public_id if branch_row is not None else None,
        "plan_code": canonical_plan,
        "plan_name": plan.name,
        "business_mode": effective_mode,
        "addon_codes": filtered_addons,
        "duration_code": norm_dur,
        "duration_days": norm_days,
        "start_at": resolved_start,
        "end_at": resolved_end,
        "base_plan_price": base_plan_price,
        "mode_adjustment_price": mode_adj,
        "addons_total_price": addons_total,
        "outlet_adjustment_price": outlet_adj,
        "vendor_adjustment_price": vendor_adj,
        "final_total_price": final_total,
        "terms_notes": merged_terms,
        "applied_rules": applied_rules,
    }


def assign_vendor_rental_contract(
    db: Session,
    *,
    tenant: Tenant,
    admin_user_id: int,
    plan_code: str,
    duration_code: str,
    duration_days: Optional[int] = None,
    business_mode: Optional[str] = None,
    branch_public_id: Optional[str] = None,
    addon_codes: Optional[List[str]] = None,
    start_at: Optional[datetime] = None,
    override_max_branches: Optional[int] = None,
    custom_override_total: Optional[Decimal] = None,
    extra_adjustment: Decimal = ZERO_MONEY,
    custom_terms_notes: Optional[str] = None,
) -> VendorRentalContract:
    """Tetapkan paket sewa, durasi & ketentuan bervariasi ke vendor/outlet secara atomik."""
    quote = compute_rental_quote(
        db,
        tenant=tenant,
        plan_code=plan_code,
        duration_code=duration_code,
        duration_days=duration_days,
        business_mode=business_mode,
        branch_public_id=branch_public_id,
        addon_codes=addon_codes,
        start_at=start_at,
        custom_override_total=custom_override_total,
        extra_adjustment=extra_adjustment,
        custom_terms_notes=custom_terms_notes,
    )

    if branch_public_id and business_mode:
        branch_row = db.execute(
            select(Branch).where(
                Branch.public_id == branch_public_id,
                Branch.tenant_id == tenant.public_id,
            )
        ).scalar_one_or_none()
        if branch_row is not None:
            branch_row.business_mode = quote["business_mode"]
    elif business_mode:
        tenant.business_mode = quote["business_mode"]

    apply_package_to_tenant(
        db,
        tenant=tenant,
        plan_code=quote["plan_code"],
        override_max_branches=override_max_branches,
    )

    # Sinkronkan add-on tambahan yang dipilih pada kontrak (jika valid untuk mode)
    ensure_tenant_addons(db, tenant)
    addon_rows = (
        db.execute(select(TenantAddon).where(TenantAddon.tenant_id == tenant.public_id))
        .scalars()
        .all()
    )
    selected_set = set(quote["addon_codes"])
    for row in addon_rows:
        if row.addon_code in selected_set and is_addon_allowed_for_business_mode(
            tenant.business_mode, row.addon_code
        ):
            row.is_enabled = True
            row.expires_at = quote["end_at"]
            if row.addon_code == "multi_branch" and override_max_branches:
                row.max_branches = max(1, int(override_max_branches))
    sync_addons_with_business_mode(db, tenant, enable_recommended=False)

    tenant.subscription_start_at = quote["start_at"]
    tenant.subscription_expires_at = quote["end_at"]
    tenant.subscription_status = "AKTIF"
    tenant.is_active = True

    contract = VendorRentalContract(
        tenant_id=tenant.public_id,
        branch_public_id=quote["branch_public_id"],
        plan_code=quote["plan_code"],
        business_mode=quote["business_mode"],
        addon_codes_json=json.dumps(quote["addon_codes"]),
        duration_code=quote["duration_code"],
        duration_days=quote["duration_days"],
        start_at=quote["start_at"],
        end_at=quote["end_at"],
        base_plan_price=quote["base_plan_price"],
        mode_adjustment_price=quote["mode_adjustment_price"],
        addons_total_price=quote["addons_total_price"],
        outlet_adjustment_price=quote["outlet_adjustment_price"],
        vendor_adjustment_price=quote["vendor_adjustment_price"],
        final_total_price=quote["final_total_price"],
        terms_notes=quote["terms_notes"],
        status="AKTIF",
        created_by_user_id=admin_user_id,
    )
    db.add(contract)
    db.flush()
    return contract
