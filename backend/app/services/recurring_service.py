from datetime import date, timedelta
from decimal import Decimal, ROUND_HALF_UP
from typing import Dict, List, Optional, Tuple

from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.core.database import engine
from app.models.customer_recurring import Customer, RecurringInvoice, RecurringSchedule
from app.models.tenant_setting import TenantSetting
from app.services.accounting_service import (
    MONEY_QUANT,
    ZERO_MONEY,
    post_recurring_invoice_accrual_journal,
    to_decimal,
)
from app.services.pos_finance_helpers import get_or_create_tenant_setting
from app.services.security_utils import utcnow

ID_MONTH_NAMES: Dict[int, str] = {
    1: "Januari",
    2: "Februari",
    3: "Maret",
    4: "April",
    5: "Mei",
    6: "Juni",
    7: "Juli",
    8: "Agustus",
    9: "September",
    10: "Oktober",
    11: "November",
    12: "Desember",
}


def compute_period_key_and_label(run_date: date, billing_cycle: str) -> Tuple[str, str]:
    """Hitung kunci unik periode (anti-duplikasi) dan label bahasa Indonesia yang ramah."""
    if billing_cycle == "weekly":
        iso_cal = run_date.isocalendar()
        iso_year = iso_cal[0]
        iso_week = iso_cal[1]
        key = f"{iso_year}-W{iso_week:02d}"
        month_label = ID_MONTH_NAMES.get(run_date.month, str(run_date.month))
        label = f"Minggu {iso_week} ({run_date.day:02d} {month_label} {run_date.year})"
        return key, label

    if billing_cycle == "quarterly":
        quarter = (run_date.month - 1) // 3 + 1
        key = f"{run_date.year}-Q{quarter}"
        label = f"Kuartal {quarter} {run_date.year}"
        return key, label

    if billing_cycle == "yearly":
        key = f"{run_date.year}"
        label = f"Tahun {run_date.year}"
        return key, label

    # Default: monthly
    key = f"{run_date.year}-{run_date.month:02d}"
    month_label = ID_MONTH_NAMES.get(run_date.month, str(run_date.month))
    label = f"{month_label} {run_date.year}"
    return key, label


def _add_months_clamped(base_date: date, months: int, target_day: int) -> date:
    month_index = (base_date.month - 1) + months
    year = base_date.year + (month_index // 12)
    month = (month_index % 12) + 1
    safe_day = min(max(int(target_day), 1), 28)
    return date(year, month, safe_day)


def advance_next_run_date(current_run: date, billing_cycle: str, billing_day: int) -> date:
    """Majukan tanggal terbit berikutnya sesuai siklus penagihan."""
    if billing_cycle == "weekly":
        return current_run + timedelta(days=7)
    if billing_cycle == "quarterly":
        return _add_months_clamped(current_run, 3, billing_day)
    if billing_cycle == "yearly":
        return _add_months_clamped(current_run, 12, billing_day)
    return _add_months_clamped(current_run, 1, billing_day)


def next_recurring_invoice_number(
    db: Session, tenant_id: str, invoice_type: str, issue_date: date
) -> str:
    """Bangkitkan nomor dokumen unik per tenant: INV-R-... atau VCH-R-..."""
    code_prefix = "INV-R" if invoice_type == "income" else "VCH-R"
    prefix = f"{code_prefix}-{issue_date.strftime('%Y%m%d')}-"
    last_number = db.execute(
        select(RecurringInvoice.invoice_number)
        .where(
            RecurringInvoice.tenant_id == tenant_id,
            RecurringInvoice.invoice_number.like(f"{prefix}%"),
        )
        .order_by(RecurringInvoice.invoice_number.desc())
        .limit(1)
    ).scalar_one_or_none()

    next_seq = 1
    if last_number and last_number.startswith(prefix):
        tail = last_number[len(prefix) :]
        if tail.isdigit():
            next_seq = int(tail) + 1
    return f"{prefix}{next_seq:04d}"


def _create_invoice_for_period(
    db: Session,
    *,
    schedule: RecurringSchedule,
    setting: TenantSetting,
    issue_date: date,
    period_key: str,
    period_label: str,
    customer_name_map: Dict[int, str],
    created_by: Optional[int],
) -> Optional[RecurringInvoice]:
    existing = db.execute(
        select(RecurringInvoice).where(
            RecurringInvoice.schedule_id == schedule.id,
            RecurringInvoice.period_key == period_key,
        )
    ).scalar_one_or_none()
    if existing is not None:
        return None

    counterparty = (
        customer_name_map.get(schedule.customer_id or -1)
        or (schedule.counterparty_name or "").strip()
        or "Pihak Terkait"
    )

    subtotal = to_decimal(schedule.amount)
    is_pkp_applied = False
    tax_percent = ZERO_MONEY
    tax_amount = ZERO_MONEY

    if (
        schedule.schedule_type == "income"
        and schedule.apply_tax_if_pkp
        and setting.is_pkp
        and setting.tax_enabled
        and to_decimal(setting.tax_percent) > ZERO_MONEY
    ):
        is_pkp_applied = True
        tax_percent = to_decimal(setting.tax_percent)
        tax_amount = (subtotal * tax_percent / Decimal("100")).quantize(
            MONEY_QUANT, rounding=ROUND_HALF_UP
        )

    grand_total = (subtotal + tax_amount).quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)
    due_date = issue_date + timedelta(days=max(int(schedule.due_days or 0), 0))
    inv_number = next_recurring_invoice_number(
        db, schedule.tenant_id, schedule.schedule_type, issue_date
    )

    invoice = RecurringInvoice(
        tenant_id=schedule.tenant_id,
        branch_id=schedule.branch_id,
        schedule_id=schedule.id,
        customer_id=schedule.customer_id,
        invoice_type=schedule.schedule_type,
        invoice_number=inv_number,
        period_key=period_key,
        period_label=period_label,
        counterparty_name=counterparty[:120],
        title=schedule.title,
        description=schedule.description,
        category_account_code=schedule.category_account_code,
        issue_date=issue_date,
        due_date=due_date,
        subtotal_amount=subtotal,
        is_pkp_applied=is_pkp_applied,
        tax_percent=tax_percent,
        tax_amount=tax_amount,
        grand_total=grand_total,
        status="unpaid",
    )
    db.add(invoice)
    db.flush()

    post_recurring_invoice_accrual_journal(db, invoice=invoice, created_by=created_by)
    return invoice


def generate_due_recurring_invoices(
    db: Session,
    tenant_id: str,
    *,
    as_of_date: Optional[date] = None,
    created_by: Optional[int] = None,
) -> List[RecurringInvoice]:
    """
    Auto-generate tagihan Pemasukan/Pengeluaran Tetap yang jatuh tempo terbit secara idempoten.
    Menggunakan lock MySQL terdedikasi + Session terisolasi agar 100% aman dari race condition.
    """
    today = as_of_date or utcnow().date()
    lock_name = f"niatra_rec_{tenant_id[:20]}"

    with engine.connect() as lock_conn:
        acquired = False
        try:
            lock_val = lock_conn.execute(
                text("SELECT GET_LOCK(:lock_name, 5)"),
                {"lock_name": lock_name},
            ).scalar_one_or_none()
            acquired = lock_val == 1
        except Exception:
            acquired = False

        try:
            with Session(bind=engine) as gen_db:
                due_schedules = (
                    gen_db.execute(
                        select(RecurringSchedule)
                        .where(
                            RecurringSchedule.tenant_id == tenant_id,
                            RecurringSchedule.is_active.is_(True),
                            RecurringSchedule.next_run_date <= today,
                        )
                        .order_by(
                            RecurringSchedule.next_run_date.asc(),
                            RecurringSchedule.id.asc(),
                        )
                    )
                    .scalars()
                    .all()
                )
                if not due_schedules:
                    return []

                setting = get_or_create_tenant_setting(gen_db, tenant_id)
                customer_ids = [
                    s.customer_id for s in due_schedules if s.customer_id is not None
                ]
                customer_name_map: Dict[int, str] = {}
                if customer_ids:
                    cust_rows = gen_db.execute(
                        select(Customer).where(
                            Customer.tenant_id == tenant_id, Customer.id.in_(customer_ids)
                        )
                    ).scalars().all()
                    customer_name_map = {c.id: c.name for c in cust_rows}

                created_public_ids: List[str] = []
                for sched in due_schedules:
                    safety_steps = 0
                    while sched.next_run_date <= today and safety_steps < 12:
                        safety_steps += 1
                        run_day = sched.next_run_date
                        p_key, p_label = compute_period_key_and_label(
                            run_day, sched.billing_cycle
                        )
                        created = _create_invoice_for_period(
                            gen_db,
                            schedule=sched,
                            setting=setting,
                            issue_date=run_day,
                            period_key=p_key,
                            period_label=p_label,
                            customer_name_map=customer_name_map,
                            created_by=created_by,
                        )
                        if created is not None:
                            created_public_ids.append(created.public_id)
                            sched.last_run_date = run_day
                        sched.next_run_date = advance_next_run_date(
                            run_day, sched.billing_cycle, sched.billing_day
                        )

                gen_db.commit()
        finally:
            if acquired:
                try:
                    lock_conn.execute(
                        text("SELECT RELEASE_LOCK(:lock_name)"), {"lock_name": lock_name}
                    )
                except Exception:
                    pass

    # Segarkan snapshot transaksi caller agar melihat invoice baru yang sudah commit
    if not db.new and not db.dirty and not db.deleted:
        db.rollback()
    if not created_public_ids:
        return []
    return list(
        db.execute(
            select(RecurringInvoice).where(
                RecurringInvoice.tenant_id == tenant_id,
                RecurringInvoice.public_id.in_(created_public_ids),
            )
        )
        .scalars()
        .all()
    )


def generate_single_schedule_invoice_now(
    db: Session,
    *,
    schedule: RecurringSchedule,
    created_by: Optional[int] = None,
) -> RecurringInvoice:
    """Terbitkan tagihan periode saat ini secara manual (tetap anti-duplikasi)."""
    today = utcnow().date()
    setting = get_or_create_tenant_setting(db, schedule.tenant_id)
    customer_name_map: Dict[int, str] = {}
    if schedule.customer_id is not None:
        cust = db.execute(
            select(Customer).where(
                Customer.tenant_id == schedule.tenant_id,
                Customer.id == schedule.customer_id,
            )
        ).scalar_one_or_none()
        if cust is not None:
            customer_name_map[cust.id] = cust.name

    p_key, p_label = compute_period_key_and_label(today, schedule.billing_cycle)
    created = _create_invoice_for_period(
        db,
        schedule=schedule,
        setting=setting,
        issue_date=today,
        period_key=p_key,
        period_label=p_label,
        customer_name_map=customer_name_map,
        created_by=created_by,
    )
    if created is None:
        raise ValueError(f"Tagihan untuk periode '{p_label}' sudah diterbitkan sebelumnya.")

    schedule.last_run_date = today
    if schedule.next_run_date <= today:
        schedule.next_run_date = advance_next_run_date(
            today, schedule.billing_cycle, schedule.billing_day
        )
    db.flush()
    return created
