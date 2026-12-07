"""Layanan Siklus Tagihan Sewa, Masa Tenggang (Grace Period), Auto-Disable & Auto-Reaktif.

Seluruh perhitungan nominal uang wajib memakai `Decimal(18, 2)` dengan `ROUND_HALF_UP`
dan pengetikan ketat Python 3.9 (`Optional`, `List`, `Dict`, `Tuple`).
"""

import math
from datetime import datetime, timedelta
from decimal import Decimal, ROUND_HALF_UP
from typing import Any, Dict, List, Optional

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.models.branch import Branch
from app.models.refresh_token import RefreshToken
from app.models.tenant import Tenant
from app.models.tenant_entitlement import (
    SubscriptionPlan,
    TenantAddon,
    TenantBillingPayment,
    VendorRentalContract,
)
from app.services.business_mode_service import (
    is_addon_allowed_for_business_mode,
    normalize_business_mode,
    sync_addons_with_business_mode,
)
from app.services.package_catalog_service import normalize_plan_code
from app.services.rental_package_service import (
    compute_rental_quote,
    normalize_duration,
    serialize_rental_contract,
)
from app.services.security_utils import ensure_utc, utcnow

DEFAULT_GRACE_PERIOD_DAYS = 3
DEFAULT_SOON_DAYS = 7
ZERO_MONEY = Decimal("0.00")


def _q2(val: Any) -> Decimal:
    return Decimal(str(val or "0.00")).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def evaluate_tenant_billing_status(
    tenant: Tenant,
    *,
    now: Optional[datetime] = None,
    soon_days: int = DEFAULT_SOON_DAYS,
) -> Dict[str, Any]:
    """
    Hitung status siklus jatuh tempo & masa tenggang tenant secara deterministik:
    - `active`: sisa > `soon_days` hari
    - `due_soon`: sisa `1..soon_days` hari (Segera Jatuh Tempo)
    - `grace_period`: lewat jatuh tempo, namun masih dalam batas `grace_period_days`
    - `expired_disabled`: lewat masa tenggang / EXPIRED / SUSPENDED / nonaktif
    """
    ref_now = ensure_utc(now) or utcnow()
    exp = ensure_utc(tenant.subscription_expires_at)
    grace_days = max(0, int(getattr(tenant, "grace_period_days", DEFAULT_GRACE_PERIOD_DAYS) or 0))
    grace_until = (exp + timedelta(days=grace_days)) if exp is not None else None

    if not tenant.is_active or tenant.subscription_status == "SUSPENDED":
        days_overdue = (
            max(1, math.ceil((ref_now - exp).total_seconds() / 86400))
            if exp is not None and exp < ref_now
            else 0
        )
        return {
            "lifecycle_status": "expired_disabled",
            "login_allowed": False,
            "in_grace_period": False,
            "days_remaining": 0,
            "days_overdue": days_overdue,
            "grace_period_days": grace_days,
            "grace_days_remaining": 0,
            "grace_expires_at": grace_until,
            "notice": (
                "Akun usaha sedang nonaktif/suspended. Hubungi Admin Niatra atau lakukan pembayaran sewa."
            ),
        }

    if exp is None or tenant.subscription_status == "EXPIRED":
        days_overdue = (
            max(1, math.ceil((ref_now - exp).total_seconds() / 86400))
            if exp is not None and exp < ref_now
            else 0
        )
        return {
            "lifecycle_status": "expired_disabled",
            "login_allowed": False,
            "in_grace_period": False,
            "days_remaining": 0,
            "days_overdue": days_overdue,
            "grace_period_days": grace_days,
            "grace_days_remaining": 0,
            "grace_expires_at": grace_until,
            "notice": (
                "Masa sewa dan masa tenggang telah berakhir. Lakukan konfirmasi pembayaran untuk mengaktifkan kembali."
            ),
        }

    if exp > ref_now:
        rem_days = max(1, math.ceil((exp - ref_now).total_seconds() / 86400))
        is_soon = rem_days <= max(1, int(soon_days))
        notice = (
            f"Masa sewa segera jatuh tempo dalam {rem_days} hari. Siapkan perpanjangan agar operasional tetap lancar."
            if is_soon
            else None
        )
        return {
            "lifecycle_status": "due_soon" if is_soon else "active",
            "login_allowed": True,
            "in_grace_period": False,
            "days_remaining": rem_days,
            "days_overdue": 0,
            "grace_period_days": grace_days,
            "grace_days_remaining": 0,
            "grace_expires_at": grace_until,
            "notice": notice,
        }

    # exp <= ref_now (sudah melewati tanggal jatuh tempo)
    days_overdue = max(1, math.ceil((ref_now - exp).total_seconds() / 86400))
    if grace_until is not None and ref_now <= grace_until and grace_days > 0:
        grace_rem = max(1, math.ceil((grace_until - ref_now).total_seconds() / 86400))
        return {
            "lifecycle_status": "grace_period",
            "login_allowed": True,
            "in_grace_period": True,
            "days_remaining": 0,
            "days_overdue": days_overdue,
            "grace_period_days": grace_days,
            "grace_days_remaining": grace_rem,
            "grace_expires_at": grace_until,
            "notice": (
                f"Masa sewa telah jatuh tempo. Anda berada di Masa Tenggang (sisa {grace_rem} hari) — "
                "segera lakukan pembayaran agar akses login tidak terkunci otomatis."
            ),
        }

    return {
        "lifecycle_status": "expired_disabled",
        "login_allowed": False,
        "in_grace_period": False,
        "days_remaining": 0,
        "days_overdue": days_overdue,
        "grace_period_days": grace_days,
        "grace_days_remaining": 0,
        "grace_expires_at": grace_until,
        "notice": (
            f"Masa sewa dan masa tenggang ({grace_days} hari) sudah berakhir. Akun dinonaktifkan otomatis; "
            "lakukan pembayaran/perpanjangan agar aktif kembali."
        ),
    }


def sync_tenant_auto_disable_if_past_grace(
    db: Session,
    tenant: Tenant,
    *,
    now: Optional[datetime] = None,
) -> Dict[str, Any]:
    """
    Nonaktifkan tenant otomatis (`subscription_status='EXPIRED'`, `is_active=False`, revoke refresh token)
    bila sudah melewati batas hari masa tenggang.
    """
    info = evaluate_tenant_billing_status(tenant, now=now)
    if info["lifecycle_status"] == "expired_disabled" and (
        tenant.subscription_status != "EXPIRED" or tenant.is_active
    ):
        if tenant.subscription_status != "SUSPENDED":
            tenant.subscription_status = "EXPIRED"
        tenant.is_active = False
        db.execute(
            update(RefreshToken)
            .where(
                RefreshToken.tenant_id == tenant.public_id,
                RefreshToken.revoked_at.is_(None),
            )
            .values(revoked_at=ensure_utc(now) or utcnow())
        )
        db.flush()
    return info


def resolve_tenant_due_amount(db: Session, tenant: Tenant) -> Decimal:
    """Ambil tagihan nominal Decimal(18,2) dari kontrak terbaru, billing_amount tenant, atau harga paket."""
    stored = _q2(getattr(tenant, "billing_amount", ZERO_MONEY))
    if stored > ZERO_MONEY:
        return stored

    latest_contract = db.execute(
        select(VendorRentalContract)
        .where(VendorRentalContract.tenant_id == tenant.public_id)
        .order_by(VendorRentalContract.id.desc())
        .limit(1)
    ).scalars().first()
    if latest_contract is not None and _q2(latest_contract.final_total_price) > ZERO_MONEY:
        return _q2(latest_contract.final_total_price)

    plan_code = normalize_plan_code(tenant.subscription_plan, db=db)
    plan = db.execute(
        select(SubscriptionPlan).where(SubscriptionPlan.plan_code == plan_code)
    ).scalar_one_or_none()
    if plan is not None:
        return _q2(plan.monthly_price)
    return Decimal("99000.00")


def serialize_billing_payment(row: TenantBillingPayment) -> Dict[str, Any]:
    return {
        "public_id": row.public_id,
        "tenant_id": row.tenant_id,
        "branch_public_id": row.branch_public_id,
        "plan_code": row.plan_code,
        "duration_code": row.duration_code,
        "duration_days": int(row.duration_days),
        "amount_paid": _q2(row.amount_paid),
        "payment_method": row.payment_method,
        "payment_notes": row.payment_notes or "",
        "period_start_at": ensure_utc(row.period_start_at),
        "period_end_at": ensure_utc(row.period_end_at),
        "created_at": ensure_utc(row.created_at),
    }


def confirm_tenant_billing_payment(
    db: Session,
    *,
    tenant: Tenant,
    admin_user_id: int,
    amount_paid: Decimal,
    duration_code: str = "1_month",
    duration_days: Optional[int] = None,
    plan_code: Optional[str] = None,
    branch_public_id: Optional[str] = None,
    payment_method: str = "transfer",
    payment_notes: str = "",
    grace_period_days: Optional[int] = None,
) -> Dict[str, Any]:
    """
    Konfirmasi pembayaran/perpanjangan tagihan vendor (Decimal 18,2):
    - Perpanjang masa berlaku sewa sesuai durasi
    - Otomatis aktifkan kembali status login (`subscription_status='AKTIF'`, `is_active=True`)
    - Sinkronkan add-on mode & catat riwayat pembayaran + kontrak
    """
    norm_dur, norm_days = normalize_duration(duration_code, duration_days)
    quantized_paid = _q2(amount_paid)
    if quantized_paid < ZERO_MONEY:
        raise ValueError("Nominal pembayaran tidak boleh negatif.")

    if branch_public_id:
        branch_row = db.execute(
            select(Branch).where(
                Branch.public_id == branch_public_id,
                Branch.tenant_id == tenant.public_id,
            )
        ).scalar_one_or_none()
        if branch_row is None:
            raise LookupError("Outlet tidak ditemukan pada vendor ini.")

    now = utcnow()
    current_exp = ensure_utc(tenant.subscription_expires_at)
    period_start = current_exp if (current_exp is not None and current_exp > now) else now
    period_end = period_start + timedelta(days=norm_days)

    resolved_plan = normalize_plan_code(plan_code or tenant.subscription_plan, db=db)
    tenant.subscription_plan = resolved_plan
    tenant.subscription_expires_at = period_end
    if not tenant.subscription_start_at:
        tenant.subscription_start_at = now
    tenant.subscription_status = "AKTIF"
    tenant.is_active = True
    tenant.billing_amount = quantized_paid
    if grace_period_days is not None:
        tenant.grace_period_days = max(0, min(30, int(grace_period_days)))

    # Perpanjang juga masa aktif add-on yang memang diizinkan mode usaha
    addon_rows = (
        db.execute(select(TenantAddon).where(TenantAddon.tenant_id == tenant.public_id))
        .scalars()
        .all()
    )
    for a_row in addon_rows:
        if a_row.is_enabled and is_addon_allowed_for_business_mode(
            tenant.business_mode, a_row.addon_code
        ):
            a_row.expires_at = period_end
    sync_addons_with_business_mode(db, tenant, enable_recommended=False)

    quote = compute_rental_quote(
        db,
        tenant=tenant,
        plan_code=resolved_plan,
        duration_code=norm_dur,
        duration_days=norm_days,
        branch_public_id=branch_public_id,
        start_at=period_start,
        custom_override_total=quantized_paid,
        custom_terms_notes=payment_notes or "Perpanjangan & pelunasan sewa terkonfirmasi",
    )

    payment_row = TenantBillingPayment(
        tenant_id=tenant.public_id,
        branch_public_id=branch_public_id or None,
        plan_code=resolved_plan,
        duration_code=norm_dur,
        duration_days=norm_days,
        amount_paid=quantized_paid,
        payment_method=(payment_method or "transfer").strip().lower()[:40],
        payment_notes=(payment_notes or "").strip(),
        period_start_at=period_start,
        period_end_at=period_end,
        confirmed_by_user_id=admin_user_id,
    )
    db.add(payment_row)

    contract = VendorRentalContract(
        tenant_id=tenant.public_id,
        branch_public_id=branch_public_id or None,
        plan_code=resolved_plan,
        business_mode=normalize_business_mode(getattr(tenant, "business_mode", None)),
        addon_codes_json="[]",
        duration_code=norm_dur,
        duration_days=norm_days,
        start_at=period_start,
        end_at=period_end,
        base_plan_price=quote["base_plan_price"],
        mode_adjustment_price=quote["mode_adjustment_price"],
        addons_total_price=quote["addons_total_price"],
        outlet_adjustment_price=quote["outlet_adjustment_price"],
        vendor_adjustment_price=quote["vendor_adjustment_price"],
        final_total_price=quantized_paid,
        terms_notes=payment_notes or "Konfirmasi bayar & reaktivasi otomatis",
        status="AKTIF",
        created_by_user_id=admin_user_id,
    )
    db.add(contract)
    db.flush()

    return {
        "payment": serialize_billing_payment(payment_row),
        "contract": serialize_rental_contract(contract),
        "billing_status": evaluate_tenant_billing_status(tenant, now=now),
    }


def build_due_monitoring_payload(
    db: Session, *, soon_days: int = DEFAULT_SOON_DAYS
) -> Dict[str, Any]:
    """Kelompokkan seluruh vendor berdasarkan kondisi jatuh tempo & masa tenggang secara langsung."""
    now = utcnow()
    tenants = db.execute(select(Tenant).order_by(Tenant.subscription_expires_at.asc())).scalars().all()
    any_auto_disabled = False
    items: List[Dict[str, Any]] = []

    counts = {
        "due_soon": 0,
        "grace_period": 0,
        "expired_disabled": 0,
        "active": 0,
    }
    due_soon_amount = ZERO_MONEY
    grace_amount = ZERO_MONEY
    expired_amount = ZERO_MONEY

    for t in tenants:
        prev_status = t.subscription_status
        prev_active = t.is_active
        info = sync_tenant_auto_disable_if_past_grace(db, t, now=now)
        if t.subscription_status != prev_status or t.is_active != prev_active:
            any_auto_disabled = True

        due_amt = resolve_tenant_due_amount(db, t)
        branches = (
            db.execute(
                select(Branch)
                .where(Branch.tenant_id == t.public_id)
                .order_by(Branch.is_main.desc(), Branch.id.asc())
            )
            .scalars()
            .all()
        )
        payments = (
            db.execute(
                select(TenantBillingPayment)
                .where(TenantBillingPayment.tenant_id == t.public_id)
                .order_by(TenantBillingPayment.id.desc())
                .limit(5)
            )
            .scalars()
            .all()
        )

        st = str(info["lifecycle_status"])
        if st in counts:
            counts[st] += 1
        if st == "due_soon":
            due_soon_amount += due_amt
        elif st == "grace_period":
            grace_amount += due_amt
        elif st == "expired_disabled":
            expired_amount += due_amt

        items.append(
            {
                "tenant_public_id": t.public_id,
                "tenant_name": t.name,
                "city": t.city,
                "phone_wa": t.phone_wa,
                "business_mode": normalize_business_mode(getattr(t, "business_mode", None)),
                "subscription_plan": t.subscription_plan,
                "subscription_status": t.subscription_status,
                "is_active": bool(t.is_active),
                "subscription_expires_at": ensure_utc(t.subscription_expires_at),
                "grace_period_days": int(info["grace_period_days"]),
                "grace_expires_at": info["grace_expires_at"],
                "lifecycle_status": st,
                "login_allowed": bool(info["login_allowed"]),
                "in_grace_period": bool(info["in_grace_period"]),
                "days_remaining": int(info["days_remaining"]),
                "days_overdue": int(info["days_overdue"]),
                "grace_days_remaining": int(info["grace_days_remaining"]),
                "due_amount": _q2(due_amt),
                "notice": info["notice"],
                "branch_count": len(branches),
                "branch_names": [b.name for b in branches],
                "recent_payments": [serialize_billing_payment(p) for p in payments],
            }
        )

    if any_auto_disabled:
        db.commit()

    return {
        "generated_at": now,
        "soon_days": max(1, int(soon_days)),
        "counts": counts,
        "totals": {
            "due_soon_amount": _q2(due_soon_amount),
            "grace_period_amount": _q2(grace_amount),
            "expired_disabled_amount": _q2(expired_amount),
        },
        "items": items,
    }
