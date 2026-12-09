import json
import re
from datetime import date, datetime, time, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import quote

import httpx
from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.crypto_vault import decrypt_secret
from app.models.accounting import ChartOfAccount, JournalEntry, JournalLine
from app.models.ai_recap import AiDailyRecap
from app.models.branch import Branch
from app.models.core_operations import (
    OperationalExpense,
    OperationalIncome,
    SalesItem,
    SalesTransaction,
)
from app.models.tenant import Tenant
from app.models.tenant_integration import TenantAiProvider
from app.models.user import User
from app.schemas.auth_schema import SignerInfoResponse
from app.schemas.ai_recap_schema import (
    AiRecapInsightsPayload,
    AiRecapItemResponse,
    AiRecapVendorInfo,
    SpendingExpansionMeta,
)
from app.services.accounting_service import MONEY_QUANT, ZERO_MONEY, to_decimal
from app.services.audit_service import log_audit
from app.services.dashboard_service import WIB_TZ, build_owner_dashboard_summary
from app.services.integration_tester import (
    ALLOWED_AI_HOSTS,
    DEFAULT_GEMINI_MODEL,
    SAFE_MODEL_PATTERN,
    normalize_ai_model_name,
    validate_whitelisted_url,
)
from app.services.pos_finance_helpers import resolve_effective_logo_url
from app.services.security_utils import ensure_utc, utcnow

MAX_RECAPS_PER_DAY = 3
AI_RECAP_TIMEOUT_SECONDS = 15.0

DEFAULT_AI_MODELS: Dict[str, str] = {
    "gemini": DEFAULT_GEMINI_MODEL,
    "openai": "gpt-4o-mini",
    "anthropic": "claude-3-5-haiku-latest",
    "groq": "llama-3.3-70b-versatile",
    "deepseek": "deepseek-chat",
    "openrouter": "google/gemini-3.5-flash-lite",
    "custom_compatible": "gpt-4o-mini",
}


def _wib_today() -> date:
    return datetime.now(WIB_TZ).date()


def _qmoney(val: Decimal) -> Decimal:
    return val.quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)


def _format_rp(val: object) -> str:
    dec = to_decimal(str(val or "0"))
    whole = int(dec)
    return f"Rp {whole:,}".replace(",", ".")


def get_tenant_vendor_info(
    db: Session,
    tenant_id: str,
    branch: Optional[Branch] = None,
) -> Optional[AiRecapVendorInfo]:
    """Ambil identitas resmi perusahaan/vendor/outlet untuk Kop Surat A4 (prioritas logo outlet -> vendor)."""
    tenant = db.execute(
        select(Tenant).where(Tenant.public_id == tenant_id)
    ).scalar_one_or_none()
    if tenant is None:
        return None
    owner_email = db.execute(
        select(User.email)
        .where(
            User.tenant_id == tenant_id,
            User.role == "owner",
            User.email.is_not(None),
        )
        .limit(1)
    ).scalar_one_or_none()

    active_branch = branch if (branch is not None and branch.tenant_id == tenant_id) else None
    display_name = (
        f"{tenant.name} — {active_branch.name}"
        if active_branch is not None and not active_branch.is_main and active_branch.name
        else tenant.name
    )
    address = (
        (active_branch.address.strip() if active_branch and active_branch.address and active_branch.address.strip() else None)
        or tenant.farm_address
        or tenant.address
    )
    phone_wa = (
        (active_branch.phone.strip() if active_branch and active_branch.phone and active_branch.phone.strip() else None)
        or tenant.store_whatsapp
        or tenant.phone_wa
    )
    logo_url = resolve_effective_logo_url(tenant, active_branch)
    return AiRecapVendorInfo(
        name=display_name,
        address=address,
        city=tenant.store_city or tenant.city,
        phone_wa=phone_wa,
        email=owner_email,
        logo_url=logo_url,
    )


def resolve_tenant_ai_credentials(
    db: Session, tenant_id: str
) -> Tuple[bool, Optional[str], Optional[str], Optional[str], str]:
    """
    Cek koneksi API AI vendor terisolasi tenant_id.
    Mengembalikan: (is_connected, provider_code, model_name, plain_api_key, message).
    """
    tenant = db.execute(
        select(Tenant).where(Tenant.public_id == tenant_id)
    ).scalar_one_or_none()
    if tenant is None:
        return False, None, None, None, "Tenant farm tidak ditemukan."

    if tenant.ai_api_enabled:
        decrypted = (decrypt_secret(tenant.ai_api_key) or "").strip()
        if not decrypted and tenant.ai_api_key and not tenant.ai_api_key.startswith("gAAAAA"):
            decrypted = tenant.ai_api_key.strip()
        if decrypted:
            provider = (tenant.ai_provider or "gemini").strip().lower()
            raw_model = tenant.ai_model or DEFAULT_AI_MODELS.get(provider, DEFAULT_GEMINI_MODEL)
            model = normalize_ai_model_name(provider, raw_model)
            return True, provider, model, decrypted, "API AI terkoneksi dan siap digunakan."

    provider_row = db.execute(
        select(TenantAiProvider)
        .where(
            TenantAiProvider.tenant_id == tenant_id,
            TenantAiProvider.is_active.is_(True),
            TenantAiProvider.api_key_enc.is_not(None),
        )
        .order_by(TenantAiProvider.is_primary.desc(), TenantAiProvider.priority_order.asc())
        .limit(1)
    ).scalar_one_or_none()
    if provider_row is not None and provider_row.api_key_enc:
        decrypted = (decrypt_secret(provider_row.api_key_enc) or "").strip()
        if decrypted:
            provider = provider_row.provider_code.strip().lower()
            raw_model = provider_row.model_name or DEFAULT_AI_MODELS.get(
                provider, DEFAULT_GEMINI_MODEL
            )
            model = normalize_ai_model_name(provider, raw_model)
            return True, provider, model, decrypted, "API AI terkoneksi melalui Pengaturan Integrasi AI."

    return (
        False,
        tenant.ai_provider,
        normalize_ai_model_name(tenant.ai_provider or "gemini", tenant.ai_model)
        if tenant.ai_model
        else None,
        None,
        "Isi kunci API dulu di pengaturan agar fitur suara dan AI bisa dipakai.",
    )


def collect_recap_snapshot(
    db: Session, tenant_id: str, target_date: date
) -> Dict[str, Any]:
    """Kumpulkan fakta DB hari target berbasis Decimal sebagai sumber kebenaran tunggal anti-halu."""
    summary = build_owner_dashboard_summary(db, tenant_id, reference_date=target_date)

    dt_lower_utc = (
        datetime.combine(target_date - timedelta(days=1), time(0, 0), tzinfo=WIB_TZ)
        .astimezone(timezone.utc)
        .replace(tzinfo=None)
    )
    dt_upper_utc = (
        datetime.combine(target_date + timedelta(days=2), time(0, 0), tzinfo=WIB_TZ)
        .astimezone(timezone.utc)
        .replace(tzinfo=None)
    )

    top_items: List[str] = []
    sales_today_ids: List[int] = []
    for sale in db.execute(
        select(SalesTransaction).where(
            SalesTransaction.tenant_id == tenant_id,
            SalesTransaction.sale_date >= dt_lower_utc,
            SalesTransaction.sale_date < dt_upper_utc,
        )
    ).scalars().all():
        sale_wib = (ensure_utc(sale.sale_date) or utcnow()).astimezone(WIB_TZ).date()
        if sale_wib == target_date:
            sales_today_ids.append(sale.id)

    if sales_today_ids:
        item_rows = db.execute(
            select(SalesItem.item_name, func.sum(SalesItem.qty))
            .where(
                SalesItem.tenant_id == tenant_id,
                SalesItem.sale_id.in_(sales_today_ids),
            )
            .group_by(SalesItem.item_name)
            .order_by(func.sum(SalesItem.qty).desc())
            .limit(3)
        ).all()
        top_items = [f"{name} ({int(qty)} ekor/unit)" for name, qty in item_rows]

    top_debtors: List[Dict[str, str]] = []
    for debt_sale in db.execute(
        select(SalesTransaction)
        .where(
            SalesTransaction.tenant_id == tenant_id,
            SalesTransaction.remaining_debt > ZERO_MONEY,
        )
        .order_by(SalesTransaction.remaining_debt.desc())
        .limit(3)
    ).scalars().all():
        top_debtors.append(
            {
                "customer_name": debt_sale.customer_name,
                "remaining_debt": str(to_decimal(debt_sale.remaining_debt)),
                "due_date": debt_sale.due_date.isoformat() if debt_sale.due_date else "-",
            }
        )

    return {
        "recap_date": target_date.isoformat(),
        "transaksi_hari_ini": summary.today_transactions_count,
        "total_transaksi_hari_ini": str(summary.today_transactions_total),
        "pemasukan_cash_hari_ini": str(summary.today_cash_inflow),
        "total_pemasukan_hari_ini": str(summary.today_income_total),
        "total_pengeluaran_hari_ini": str(summary.today_expense_total),
        "laba_rugi_hari_ini": str(summary.today_net_result),
        "status_hari_ini": summary.today_net_status,
        "piutang_aktif_total": str(summary.total_receivables_debt),
        "jumlah_pelanggan_hutang": summary.receivable_customers_count,
        "jumlah_pelanggan_telat_tempo": summary.overdue_customers_count,
        "tanggungan_bulanan_tetap": str(summary.monthly_fixed_obligations_total),
        "jumlah_jadwal_tetap": summary.active_fixed_expense_count,
        "item_terlaris_hari_ini": top_items,
        "piutang_teratas": top_debtors,
    }


def collect_multi_period_spending_snapshot(
    db: Session, tenant_id: str, target_date: date
) -> Tuple[Dict[str, Any], SpendingExpansionMeta]:
    """Kumpulkan fakta multi-hari & multi-bulan serta hitung batas aman belanja berbasis Decimal."""
    daily_summary = build_owner_dashboard_summary(db, tenant_id, reference_date=target_date)

    # 1. Saldo Kas & Bank (COA 1101 & 1102 hingga tanggal analisa)
    cash_rows = db.execute(
        select(
            func.coalesce(func.sum(JournalLine.debit), 0),
            func.coalesce(func.sum(JournalLine.credit), 0),
        )
        .join(JournalEntry, JournalEntry.id == JournalLine.journal_entry_id)
        .join(ChartOfAccount, ChartOfAccount.id == JournalLine.account_id)
        .where(
            JournalEntry.tenant_id == tenant_id,
            JournalEntry.entry_date <= target_date,
            ChartOfAccount.code.in_(("1101", "1102")),
        )
    ).all()
    if cash_rows:
        tot_deb = to_decimal(cash_rows[0][0])
        tot_cred = to_decimal(cash_rows[0][1])
        cash_bank_balance = _qmoney(tot_deb - tot_cred)
    else:
        cash_bank_balance = ZERO_MONEY

    if cash_bank_balance == ZERO_MONEY and daily_summary.today_cash_inflow > ZERO_MONEY:
        cash_bank_balance = _qmoney(
            max(ZERO_MONEY, daily_summary.today_cash_inflow - daily_summary.today_expense_total)
        )

    # 2. Penjualan & Pendapatan Multi-Periode (7 hari, 30 hari, 90 hari, 180 hari)
    day_7 = target_date - timedelta(days=6)
    day_30 = target_date - timedelta(days=29)
    day_90 = target_date - timedelta(days=89)
    day_180 = target_date - timedelta(days=179)

    dt_180_lower = (
        datetime.combine(day_180 - timedelta(days=1), time(0, 0), tzinfo=WIB_TZ)
        .astimezone(timezone.utc)
        .replace(tzinfo=None)
    )
    dt_upper = (
        datetime.combine(target_date + timedelta(days=2), time(0, 0), tzinfo=WIB_TZ)
        .astimezone(timezone.utc)
        .replace(tzinfo=None)
    )

    sales_rows = db.execute(
        select(SalesTransaction).where(
            SalesTransaction.tenant_id == tenant_id,
            SalesTransaction.sale_date >= dt_180_lower,
            SalesTransaction.sale_date < dt_upper,
        )
    ).scalars().all()

    sales_7d = ZERO_MONEY
    sales_30d = ZERO_MONEY
    sales_90d = ZERO_MONEY
    sales_180d = ZERO_MONEY
    paid_30d = ZERO_MONEY
    sales_ids_30d: List[int] = []
    tx_count_30d = 0

    for sale in sales_rows:
        wib_day = (ensure_utc(sale.sale_date) or utcnow()).astimezone(WIB_TZ).date()
        if wib_day < day_180 or wib_day > target_date:
            continue
        grand = to_decimal(sale.grand_total)
        paid = min(max(to_decimal(sale.paid_amount), ZERO_MONEY), grand)
        sales_180d += grand
        if wib_day >= day_90:
            sales_90d += grand
        if wib_day >= day_30:
            sales_30d += grand
            paid_30d += paid
            sales_ids_30d.append(sale.id)
            tx_count_30d += 1
        if wib_day >= day_7:
            sales_7d += grand

    # Pemasukan & Pengeluaran Operasional 30 hari & 90 hari
    op_inc_90d = ZERO_MONEY
    op_inc_30d = ZERO_MONEY
    for inc in db.execute(
        select(OperationalIncome).where(
            OperationalIncome.tenant_id == tenant_id,
            OperationalIncome.income_date >= day_90,
            OperationalIncome.income_date <= target_date,
        )
    ).scalars().all():
        if inc.category_account_code == "3101":
            continue
        amt = to_decimal(inc.amount)
        op_inc_90d += amt
        if inc.income_date >= day_30:
            op_inc_30d += amt

    exp_90d = ZERO_MONEY
    exp_30d = ZERO_MONEY
    for exp in db.execute(
        select(OperationalExpense).where(
            OperationalExpense.tenant_id == tenant_id,
            OperationalExpense.expense_date >= day_90,
            OperationalExpense.expense_date <= target_date,
        )
    ).scalars().all():
        if exp.category_account_code == "2103":
            continue
        amt = to_decimal(exp.amount)
        exp_90d += amt
        if exp.expense_date >= day_30:
            exp_30d += amt

    net_30d = _qmoney((sales_30d + op_inc_30d) - exp_30d)
    net_90d = _qmoney((sales_90d + op_inc_90d) - exp_90d)
    avg_monthly_sales_3m = _qmoney(sales_90d / Decimal("3"))
    avg_monthly_net_3m = _qmoney(net_90d / Decimal("3"))

    top_fast_items_30d: List[str] = []
    if sales_ids_30d:
        fast_rows = db.execute(
            select(SalesItem.item_name, func.sum(SalesItem.qty))
            .where(
                SalesItem.tenant_id == tenant_id,
                SalesItem.sale_id.in_(sales_ids_30d),
            )
            .group_by(SalesItem.item_name)
            .order_by(func.sum(SalesItem.qty).desc())
            .limit(3)
        ).all()
        top_fast_items_30d = [f"{n} ({int(q)} unit)" for n, q in fast_rows]

    # 3. Kalkulasi Konservatif Batas Belanja Maksimal Dana Aman
    liquid_cash = max(ZERO_MONEY, cash_bank_balance)
    monthly_fixed = to_decimal(daily_summary.monthly_fixed_obligations_total)
    total_debt = to_decimal(daily_summary.total_receivables_debt)
    overdue_cnt = int(daily_summary.overdue_customers_count)

    cushion_20 = _qmoney(liquid_cash * Decimal("0.20"))
    safe_reserve_required = _qmoney(monthly_fixed + cushion_20)
    raw_headroom = _qmoney(max(ZERO_MONEY, liquid_cash - safe_reserve_required))

    if raw_headroom > ZERO_MONEY and (overdue_cnt > 0 or total_debt > liquid_cash):
        raw_headroom = _qmoney(raw_headroom * Decimal("0.70"))

    max_safe_spend = _qmoney(max(ZERO_MONEY, raw_headroom))

    if max_safe_spend <= ZERO_MONEY:
        stance_code = "HOLD_SPENDING"
        stance_label = "Tahan / Batasi Belanja Dulu"
        stance_reason = (
            f"Saldo kas/bank saat ini ({_format_rp(liquid_cash)}) belum mencukupi di atas cadangan "
            f"wajib tanggungan bulanan + pengaman 20% ({_format_rp(safe_reserve_required)}). Prioritaskan pengamanan arus kas."
        )
        max_spend_reason = (
            f"Batas belanja aman Rp 0 karena kas likuid ({_format_rp(liquid_cash)}) masih dibutuhkan "
            f"untuk menutup tanggungan tetap bulanan ({_format_rp(monthly_fixed)}) & dana cadangan minimal."
        )
        strategy_text = (
            "Fokus jual stok/ikan yang sudah tersedia, tagih piutang aktif agar kas cair, dan tunda belanja modal atau restok besar."
        )
        expansion_text = (
            "Belum disarankan ekspansi dulu. Stabilkan likuiditas kas dan tekan piutang jatuh tempo sebelum membuka kolam/cabang baru."
        )
    elif overdue_cnt > 0 or net_30d < ZERO_MONEY:
        stance_code = "CAUTIOUS_LIMITED"
        stance_label = "Belanja Terbatas & Selektif"
        stance_reason = (
            f"Dana aman maksimal {_format_rp(max_safe_spend)} tersedia setelah mencadangkan {_format_rp(safe_reserve_required)}, "
            f"namun terdapat {overdue_cnt} pelanggan telat tempo / tekanan margin sehingga belanja wajib selektif."
        )
        max_spend_reason = (
            f"Dari saldo kas {_format_rp(liquid_cash)} dikurangi cadangan tanggungan + buffer ({_format_rp(safe_reserve_required)}) "
            f"serta faktor kehati-hatian piutang {_format_rp(total_debt)}, tersisa batas aman {_format_rp(max_safe_spend)}."
        )
        strategy_text = (
            f"Belanjakan bertahap paling banyak {_format_rp(max_safe_spend)} hanya untuk pakan & item paling cepat laku; hindari belanja dari dana piutang belum cair."
        )
        expansion_text = (
            f"Tunda ekspansi besar; fokus ke efisiensi stok 30 hari terakhir (omzet 30 hari {_format_rp(sales_30d)}) sampai penagihan piutang tuntas."
        )
    else:
        stance_code = "CAN_SPEND_PRIORITY"
        stance_label = "Bisa Belanja Terukur & Sehat"
        stance_reason = (
            f"Likuiditas kas ({_format_rp(liquid_cash)}) dan kinerja 30 hari ({_format_rp(sales_30d)}) sehat serta aman melampaui tanggungan bulanan ({_format_rp(monthly_fixed)})."
        )
        max_spend_reason = (
            f"Dihitung konservatif dari kas {_format_rp(liquid_cash)} dikurangi cadangan tanggungan bulanan + 20% pengaman ({_format_rp(safe_reserve_required)})."
        )
        fast_label = ", ".join(top_fast_items_30d) if top_fast_items_30d else "varietas/pakan utama"
        strategy_text = (
            f"Belanjakan maksimal {_format_rp(max_safe_spend)} secara bertahap dengan memprioritaskan stok cepat putar ({fast_label}) agar portofolio kas tetap surplus."
        )
        if tx_count_30d >= 5 and avg_monthly_net_3m > ZERO_MONEY:
            expansion_text = (
                f"Peluang ekspansi kecil/terukur terbuka (rata-rata omzet 3 bulan {_format_rp(avg_monthly_sales_3m)}/bln, laba bersih 30 hari {_format_rp(net_30d)}). Alokasikan maksimal sebagian kecil dari {_format_rp(max_safe_spend)} tanpa mengganggu modal kerja."
            )
        else:
            expansion_text = (
                f"Usaha aman untuk restok rutin, namun siapkan histori transaksi lebih konsisten sebelum menambah investasi kolam/cabang baru."
            )

    meta = SpendingExpansionMeta(
        max_safe_spend_amount=max_safe_spend,
        cash_bank_balance=liquid_cash,
        monthly_fixed_obligations=monthly_fixed,
        total_receivables_debt=total_debt,
        safe_reserve_required=safe_reserve_required,
        stance_code=stance_code,
        stance_label=stance_label,
        max_safe_spend_reason=max_spend_reason,
        spend_decision_stance=stance_reason,
        safe_shopping_strategy=strategy_text,
        expansion_analysis=expansion_text,
    )

    snapshot: Dict[str, Any] = {
        "recap_date": target_date.isoformat(),
        "recap_type": "spending_expansion",
        "transaksi_hari_ini": daily_summary.today_transactions_count,
        "total_transaksi_hari_ini": str(daily_summary.today_transactions_total),
        "pemasukan_cash_hari_ini": str(daily_summary.today_cash_inflow),
        "saldo_kas_bank": str(liquid_cash),
        "tanggungan_bulanan_tetap": str(monthly_fixed),
        "cadangan_wajib_aman": str(safe_reserve_required),
        "rekomendasi_belanja_maksimal": str(max_safe_spend),
        "status_keputusan_belanja": stance_label,
        "piutang_aktif_total": str(total_debt),
        "jumlah_pelanggan_telat_tempo": overdue_cnt,
        "omzet_7_hari": str(_qmoney(sales_7d)),
        "omzet_30_hari": str(_qmoney(sales_30d)),
        "kas_masuk_penjualan_30_hari": str(_qmoney(paid_30d)),
        "pengeluaran_30_hari": str(_qmoney(exp_30d)),
        "laba_operasional_30_hari": str(net_30d),
        "omzet_90_hari": str(_qmoney(sales_90d)),
        "omzet_180_hari": str(_qmoney(sales_180d)),
        "rata_rata_omzet_bulanan_3m": str(avg_monthly_sales_3m),
        "rata_rata_laba_bulanan_3m": str(avg_monthly_net_3m),
        "item_cepat_laku_30_hari": top_fast_items_30d,
    }
    return snapshot, meta


def _build_llm_prompt(snapshot: Dict[str, Any]) -> str:
    compact_json = json.dumps(snapshot, ensure_ascii=False, separators=(",", ":"))
    return (
        "Kamu asisten pembukuan usaha ikan koi/outlet berbahasa Indonesia sederhana untuk petani. "
        "ATURAN KETAT: Gunakan HANYA angka fakta dari JSON berikut; dilarang mengarang angka apa pun. "
        "Balas HANYA JSON valid (tanpa markdown) dengan 5 kunci string singkat (maks 2 kalimat per kunci): "
        '{"sales_insight":"...","cashflow_insight":"...","receivables_insight":"...","farmer_advice":"...","summary_text":"..."}. '
        f"FAKTA:{compact_json}"
    )


def _build_spending_prompt(snapshot: Dict[str, Any]) -> str:
    compact_json = json.dumps(snapshot, ensure_ascii=False, separators=(",", ":"))
    return (
        "Kamu penasihat keuangan & stok usaha ikan koi/outlet berbahasa Indonesia sederhana. "
        "ATURAN KETAT: Pakai HANYA angka fakta pada JSON berikut (termasuk rekomendasi_belanja_maksimal); dilarang mengarang angka baru. "
        "Balas HANYA JSON valid (tanpa markdown) berisi 9 kunci singkat (1-2 kalimat per kunci): "
        '{"max_safe_spend_reason":"...","spend_decision_stance":"...","safe_shopping_strategy":"...",'
        '"expansion_analysis":"...","sales_insight":"...","cashflow_insight":"...",'
        '"receivables_insight":"...","farmer_advice":"...","summary_text":"..."}. '
        f"FAKTA:{compact_json}"
    )


def _extract_llm_text(provider_code: str, payload_json: Dict[str, Any]) -> str:
    if provider_code == "gemini":
        candidates = payload_json.get("candidates")
        if isinstance(candidates, list) and candidates:
            parts = candidates[0].get("content", {}).get("parts", [])
            if isinstance(parts, list) and parts:
                return str(parts[0].get("text") or "").strip()
    elif provider_code == "anthropic":
        content = payload_json.get("content")
        if isinstance(content, list) and content:
            return str(content[0].get("text") or "").strip()
    else:
        choices = payload_json.get("choices")
        if isinstance(choices, list) and choices:
            msg = choices[0].get("message", {})
            return str(msg.get("content") or "").strip()
    raise ValueError("Format jawaban layanan AI kosong atau tidak dapat dibaca.")


def _call_external_llm(
    *,
    provider_code: str,
    model_name: str,
    api_key: str,
    prompt: str,
) -> str:
    """Panggil endpoint LLM eksternal secara aman & hemat token tanpa mengekspos API key."""
    safe_model = normalize_ai_model_name(
        provider_code,
        model_name or DEFAULT_AI_MODELS.get(provider_code, DEFAULT_GEMINI_MODEL),
    )
    if not safe_model or not SAFE_MODEL_PATTERN.match(safe_model):
        raise ValueError("Nama model AI tidak valid.")

    with httpx.Client(timeout=AI_RECAP_TIMEOUT_SECONDS, follow_redirects=False) as client:
        if provider_code == "gemini":
            encoded_model = quote(safe_model, safe="._-")
            url = validate_whitelisted_url(
                f"https://generativelanguage.googleapis.com/v1beta/models/{encoded_model}:generateContent",
                allowed_exact_hosts=ALLOWED_AI_HOSTS["gemini"],
            )
            resp = client.post(
                url,
                headers={"x-goog-api-key": api_key, "Content-Type": "application/json"},
                json={
                    "contents": [{"parts": [{"text": prompt}]}],
                    "generationConfig": {"maxOutputTokens": 550, "temperature": 0.2},
                },
            )
        elif provider_code == "anthropic":
            url = validate_whitelisted_url(
                "https://api.anthropic.com/v1/messages",
                allowed_exact_hosts=ALLOWED_AI_HOSTS["anthropic"],
            )
            resp = client.post(
                url,
                headers={
                    "x-api-key": api_key,
                    "anthropic-version": "2023-06-01",
                    "Content-Type": "application/json",
                },
                json={
                    "model": safe_model,
                    "max_tokens": 550,
                    "temperature": 0.2,
                    "messages": [{"role": "user", "content": prompt}],
                },
            )
        else:
            default_endpoints = {
                "openai": "https://api.openai.com/v1/chat/completions",
                "groq": "https://api.groq.com/openai/v1/chat/completions",
                "deepseek": "https://api.deepseek.com/chat/completions",
                "openrouter": "https://openrouter.ai/api/v1/chat/completions",
                "custom_compatible": "https://api.openai.com/v1/chat/completions",
            }
            raw_url = default_endpoints.get(provider_code)
            if not raw_url:
                raise ValueError(f"Provider AI '{provider_code}' belum didukung.")
            host_key = "openai" if provider_code == "custom_compatible" else provider_code
            url = validate_whitelisted_url(
                raw_url,
                allowed_exact_hosts=ALLOWED_AI_HOSTS.get(host_key, ()),
            )
            resp = client.post(
                url,
                headers={
                    "Authorization": f"Bearer {api_key}",
                    "Content-Type": "application/json",
                },
                json={
                    "model": safe_model,
                    "max_tokens": 550,
                    "temperature": 0.2,
                    "messages": [{"role": "user", "content": prompt}],
                },
            )

        if resp.status_code != 200:
            if resp.status_code in (401, 403):
                raise ValueError("Kunci API AI tidak valid atau belum aktif di penyedia layanan.")
            if resp.status_code == 404:
                raise ValueError(
                    f"Model AI '{safe_model}' tidak ditemukan. Perbarui model ke '{DEFAULT_GEMINI_MODEL}' di Pengaturan AI."
                )
            if resp.status_code == 429:
                raise ValueError("Batas pemakaian / kuota API AI sedang penuh. Coba lagi sebentar.")
            raise ValueError(f"Layanan AI gagal merespons (HTTP {resp.status_code}).")
        return _extract_llm_text(provider_code, resp.json())


def _extract_json_dict(raw_text: str) -> Optional[Dict[str, Any]]:
    cleaned = raw_text.strip()
    cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\s*```$", "", cleaned).strip()
    try:
        candidate = json.loads(cleaned)
        if isinstance(candidate, dict):
            return candidate
    except Exception:
        match = re.search(r"\{.*\}", cleaned, flags=re.DOTALL)
        if match:
            try:
                candidate = json.loads(match.group(0))
                if isinstance(candidate, dict):
                    return candidate
            except Exception:
                return None
    return None


def _factual_fallback_insights(snapshot: Dict[str, Any]) -> Tuple[Dict[str, str], str]:
    tx_count = int(snapshot.get("transaksi_hari_ini", 0))
    tx_total = _format_rp(snapshot.get("total_transaksi_hari_ini"))
    cash_in = _format_rp(snapshot.get("pemasukan_cash_hari_ini"))
    inc_tot = _format_rp(snapshot.get("total_pemasukan_hari_ini"))
    exp_tot = _format_rp(snapshot.get("total_pengeluaran_hari_ini"))
    net_val = to_decimal(str(snapshot.get("laba_rugi_hari_ini") or "0"))
    debt_tot = _format_rp(snapshot.get("piutang_aktif_total"))
    debt_cnt = int(snapshot.get("jumlah_pelanggan_hutang", 0))
    overdue_cnt = int(snapshot.get("jumlah_pelanggan_telat_tempo", 0))
    fixed_tot = _format_rp(snapshot.get("tanggungan_bulanan_tetap"))

    sales_msg = (
        f"Hari ini tercatat {tx_count} transaksi penjualan dengan total nilai {tx_total}."
        if tx_count > 0
        else "Belum ada transaksi penjualan yang tercatat hari ini."
    )
    cash_msg = (
        f"Uang tunai/cash masuk nyata hari ini {cash_in}, total pemasukan {inc_tot}, pengeluaran {exp_tot}, "
        f"dan akumulasi tanggungan tetap bulanan {fixed_tot}."
    )
    recv_msg = (
        f"Total piutang aktif sebesar {debt_tot} dari {debt_cnt} pelanggan ({overdue_cnt} pelanggan lewat jatuh tempo)."
        if debt_cnt > 0
        else "Tidak ada piutang aktif maupun tagihan lewat jatuh tempo."
    )
    if overdue_cnt > 0:
        advice_msg = (
            f"Prioritaskan menagih {overdue_cnt} pelanggan yang sudah lewat jatuh tempo dan sisihkan kas untuk tanggungan bulanan {fixed_tot}."
        )
    elif net_val < ZERO_MONEY:
        advice_msg = (
            "Pengeluaran hari ini melebihi pemasukan; periksa pos biaya terbesar dan dorong penjualan tunai/lunas."
        )
    else:
        advice_msg = (
            f"Pertahankan pencatatan kasir hari ini dan sisihkan sebagian kas masuk ({cash_in}) untuk tanggungan tetap bulanan."
        )
    summary_msg = f"Ringkasan {snapshot.get('recap_date')}: {tx_count} transaksi ({tx_total}), cash masuk {cash_in}, selisih harian {_format_rp(net_val)}."

    return {
        "sales_insight": sales_msg,
        "cashflow_insight": cash_msg,
        "receivables_insight": recv_msg,
        "farmer_advice": advice_msg,
    }, summary_msg


def _parse_ai_json_response(
    raw_text: str, snapshot: Dict[str, Any]
) -> Tuple[Dict[str, str], str]:
    fallback_insights, fallback_summary = _factual_fallback_insights(snapshot)
    parsed = _extract_json_dict(raw_text)

    if parsed is None:
        cleaned = raw_text.strip()
        summary = cleaned[:350] if cleaned else fallback_summary
        return fallback_insights, summary

    insights: Dict[str, str] = {}
    for key in ("sales_insight", "cashflow_insight", "receivables_insight", "farmer_advice"):
        val = str(parsed.get(key) or "").strip()
        insights[key] = val[:600] if val else fallback_insights[key]

    summary_text = str(parsed.get("summary_text") or "").strip()[:800] or fallback_summary
    return insights, summary_text


def _parse_spending_ai_response(
    raw_text: str,
    snapshot: Dict[str, Any],
    base_meta: SpendingExpansionMeta,
) -> Tuple[Dict[str, str], SpendingExpansionMeta, str]:
    parsed = _extract_json_dict(raw_text) or {}

    updated_meta = SpendingExpansionMeta(
        max_safe_spend_amount=base_meta.max_safe_spend_amount,
        cash_bank_balance=base_meta.cash_bank_balance,
        monthly_fixed_obligations=base_meta.monthly_fixed_obligations,
        total_receivables_debt=base_meta.total_receivables_debt,
        safe_reserve_required=base_meta.safe_reserve_required,
        stance_code=base_meta.stance_code,
        stance_label=base_meta.stance_label,
        max_safe_spend_reason=(
            str(parsed.get("max_safe_spend_reason") or "").strip()[:600]
            or base_meta.max_safe_spend_reason
        ),
        spend_decision_stance=(
            str(parsed.get("spend_decision_stance") or "").strip()[:600]
            or base_meta.spend_decision_stance
        ),
        safe_shopping_strategy=(
            str(parsed.get("safe_shopping_strategy") or "").strip()[:600]
            or base_meta.safe_shopping_strategy
        ),
        expansion_analysis=(
            str(parsed.get("expansion_analysis") or "").strip()[:600]
            or base_meta.expansion_analysis
        ),
    )

    fallback_sales = (
        f"Omzet 30 hari terakhir {_format_rp(snapshot.get('omzet_30_hari'))} dan 7 hari {_format_rp(snapshot.get('omzet_7_hari'))}."
    )
    fallback_cash = (
        f"Kas likuid {_format_rp(base_meta.cash_bank_balance)}, tanggungan tetap {_format_rp(base_meta.monthly_fixed_obligations)}/bulan; batas belanja aman {_format_rp(base_meta.max_safe_spend_amount)}."
    )
    fallback_recv = (
        f"Piutang aktif {_format_rp(base_meta.total_receivables_debt)} ({int(snapshot.get('jumlah_pelanggan_telat_tempo', 0))} pelanggan telat tempo)."
    )
    fallback_advice = updated_meta.safe_shopping_strategy

    insights: Dict[str, str] = {
        "sales_insight": str(parsed.get("sales_insight") or "").strip()[:600] or fallback_sales,
        "cashflow_insight": str(parsed.get("cashflow_insight") or "").strip()[:600] or fallback_cash,
        "receivables_insight": str(parsed.get("receivables_insight") or "").strip()[:600] or fallback_recv,
        "farmer_advice": str(parsed.get("farmer_advice") or "").strip()[:600] or fallback_advice,
    }
    fallback_summary = (
        f"[{base_meta.stance_label}] Batas belanja aman: {_format_rp(base_meta.max_safe_spend_amount)} "
        f"(Kas {_format_rp(base_meta.cash_bank_balance)} vs tanggungan {_format_rp(base_meta.monthly_fixed_obligations)}/bln)."
    )
    summary_text = str(parsed.get("summary_text") or "").strip()[:800] or fallback_summary
    return insights, updated_meta, summary_text


def serialize_ai_recap(
    row: AiDailyRecap,
    *,
    vendor_info: Optional[AiRecapVendorInfo] = None,
    signer_info: Optional[Dict[str, Any]] = None,
) -> AiRecapItemResponse:
    raw_insights = row.insights_json if isinstance(row.insights_json, dict) else {}
    insights_model = AiRecapInsightsPayload(
        sales_insight=str(raw_insights.get("sales_insight") or "-"),
        cashflow_insight=str(raw_insights.get("cashflow_insight") or "-"),
        receivables_insight=str(raw_insights.get("receivables_insight") or "-"),
        farmer_advice=str(raw_insights.get("farmer_advice") or "-"),
    )

    spending_meta_obj: Optional[SpendingExpansionMeta] = None
    if row.spending_meta_json:
        try:
            loaded_meta = json.loads(row.spending_meta_json)
            if isinstance(loaded_meta, dict):
                spending_meta_obj = SpendingExpansionMeta(**loaded_meta)
        except Exception:
            spending_meta_obj = None

    return AiRecapItemResponse(
        public_id=row.public_id,
        recap_date=row.recap_date,
        recap_type=row.recap_type or "daily_summary",
        run_sequence=row.run_sequence,
        provider_used=row.provider_used,
        model_used=row.model_used,
        snapshot_json=row.snapshot_json if isinstance(row.snapshot_json, dict) else {},
        insights_json=insights_model,
        spending_meta=spending_meta_obj,
        summary_text=row.summary_text,
        vendor_info=vendor_info,
        signer_info=SignerInfoResponse(**signer_info) if signer_info else None,
        created_at=ensure_utc(row.created_at) or utcnow(),
    )


def get_recap_daily_count(db: Session, tenant_id: str, target_date: date) -> int:
    cnt = db.execute(
        select(func.count(AiDailyRecap.id)).where(
            AiDailyRecap.tenant_id == tenant_id,
            AiDailyRecap.recap_date == target_date,
        )
    ).scalar_one()
    return int(cnt or 0)


def get_latest_recap_for_date(
    db: Session,
    tenant_id: str,
    target_date: date,
    *,
    recap_type: Optional[str] = None,
) -> Optional[AiDailyRecap]:
    stmt = select(AiDailyRecap).where(
        AiDailyRecap.tenant_id == tenant_id,
        AiDailyRecap.recap_date == target_date,
    )
    if recap_type:
        stmt = stmt.where(AiDailyRecap.recap_type == recap_type)
    return db.execute(
        stmt.order_by(AiDailyRecap.run_sequence.desc(), AiDailyRecap.id.desc()).limit(1)
    ).scalar_one_or_none()


def generate_daily_recap(
    db: Session,
    *,
    tenant_id: str,
    user_id: int,
    target_date: Optional[date] = None,
    recap_type: str = "daily_summary",
    ip_address: Optional[str] = None,
) -> AiDailyRecap:
    """Buat & simpan analisa AI harian/belanja terstruktur (maksimal 3x/hari per tenant)."""
    recap_day = target_date or _wib_today()
    norm_type = (
        "spending_expansion" if recap_type == "spending_expansion" else "daily_summary"
    )
    is_connected, provider_code, model_name, api_key, conn_msg = resolve_tenant_ai_credentials(
        db, tenant_id
    )
    if not is_connected or not api_key or not provider_code:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=conn_msg,
        )

    used_count = get_recap_daily_count(db, tenant_id, recap_day)
    if used_count >= MAX_RECAPS_PER_DAY:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=(
                "Kuota maksimal 3 kali Rekapitulasi AI per hari sudah tercapai. "
                "Silakan buka Log Rekapitulasi untuk membaca analisa yang sudah tersimpan."
            ),
        )

    base_spending_meta: Optional[SpendingExpansionMeta] = None
    if norm_type == "spending_expansion":
        snapshot, base_spending_meta = collect_multi_period_spending_snapshot(
            db, tenant_id, recap_day
        )
        prompt = _build_spending_prompt(snapshot)
    else:
        snapshot = collect_recap_snapshot(db, tenant_id, recap_day)
        prompt = _build_llm_prompt(snapshot)

    try:
        raw_llm = _call_external_llm(
            provider_code=provider_code,
            model_name=model_name or DEFAULT_AI_MODELS.get(provider_code, DEFAULT_GEMINI_MODEL),
            api_key=api_key,
            prompt=prompt,
        )
    except HTTPException:
        raise
    except httpx.TimeoutException as exc:
        log_audit(
            db,
            user_id=user_id,
            tenant_id=tenant_id,
            action="AI_RECAP_PROVIDER_TIMEOUT",
            entity_type="ai_daily_recap",
            after_data={
                "provider": provider_code,
                "recap_date": recap_day.isoformat(),
                "recap_type": norm_type,
            },
            ip_address=ip_address,
        )
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Koneksi ke layanan AI melebihi batas waktu (timeout). Kuota harian Anda tidak berkurang.",
        ) from exc
    except Exception as exc:
        safe_msg = str(exc).replace(api_key, "***")[:180]
        log_audit(
            db,
            user_id=user_id,
            tenant_id=tenant_id,
            action="AI_RECAP_PROVIDER_ERROR",
            entity_type="ai_daily_recap",
            after_data={
                "provider": provider_code,
                "recap_type": norm_type,
                "error": safe_msg,
            },
            ip_address=ip_address,
        )
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Layanan AI gagal dihubungi ({safe_msg}). Pastikan API Key aktif & kuota tersedia; kuota harian Anda tidak berkurang.",
        ) from exc

    spending_meta_text: Optional[str] = None
    if norm_type == "spending_expansion" and base_spending_meta is not None:
        insights_dict, final_meta, summary_text = _parse_spending_ai_response(
            raw_llm, snapshot, base_spending_meta
        )
        spending_meta_text = json.dumps(final_meta.model_dump(mode="json"), ensure_ascii=False)
    else:
        insights_dict, summary_text = _parse_ai_json_response(raw_llm, snapshot)

    next_seq = used_count + 1
    if next_seq > MAX_RECAPS_PER_DAY:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Kuota maksimal 3 kali Rekapitulasi AI per hari sudah tercapai.",
        )

    recap = AiDailyRecap(
        tenant_id=tenant_id,
        recap_date=recap_day,
        recap_type=norm_type,
        run_sequence=next_seq,
        provider_used=provider_code,
        model_used=model_name,
        snapshot_json=snapshot,
        insights_json=insights_dict,
        spending_meta_json=spending_meta_text,
        summary_text=summary_text,
    )
    try:
        with db.begin_nested():
            db.add(recap)
            db.flush()
    except IntegrityError as exc:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Kuota maksimal 3 kali Rekapitulasi AI per hari sudah tercapai.",
        ) from exc

    log_audit(
        db,
        user_id=user_id,
        tenant_id=tenant_id,
        action="AI_DAILY_RECAP_GENERATED",
        entity_type="ai_daily_recap",
        entity_public_id=recap.public_id,
        after_data={
            "recap_date": recap.recap_date.isoformat(),
            "recap_type": recap.recap_type,
            "run_sequence": recap.run_sequence,
            "provider_used": recap.provider_used,
            "model_used": recap.model_used,
        },
        ip_address=ip_address,
    )
    db.commit()
    db.refresh(recap)
    return recap
