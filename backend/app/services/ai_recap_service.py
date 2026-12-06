import json
import re
from datetime import date, datetime, time, timedelta, timezone
from decimal import Decimal
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import quote

import httpx
from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.crypto_vault import decrypt_secret
from app.models.ai_recap import AiDailyRecap
from app.models.core_operations import SalesItem, SalesTransaction
from app.models.tenant import Tenant
from app.models.tenant_integration import TenantAiProvider
from app.schemas.ai_recap_schema import AiRecapInsightsPayload, AiRecapItemResponse
from app.services.accounting_service import ZERO_MONEY, to_decimal
from app.services.audit_service import log_audit
from app.services.dashboard_service import WIB_TZ, build_owner_dashboard_summary
from app.services.integration_tester import (
    ALLOWED_AI_HOSTS,
    SAFE_MODEL_PATTERN,
    validate_whitelisted_url,
)
from app.services.security_utils import ensure_utc, utcnow

MAX_RECAPS_PER_DAY = 3
AI_RECAP_TIMEOUT_SECONDS = 15.0

DEFAULT_AI_MODELS: Dict[str, str] = {
    "gemini": "gemini-2.5-flash",
    "openai": "gpt-4o-mini",
    "anthropic": "claude-3-5-haiku-latest",
    "groq": "llama-3.3-70b-versatile",
    "deepseek": "deepseek-chat",
    "openrouter": "google/gemini-2.5-flash",
    "custom_compatible": "gpt-4o-mini",
}


def _wib_today() -> date:
    return datetime.now(WIB_TZ).date()


def _format_rp(val: object) -> str:
    dec = to_decimal(str(val or "0"))
    whole = int(dec)
    return f"Rp {whole:,}".replace(",", ".")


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
        decrypted = decrypt_secret(tenant.ai_api_key)
        if not decrypted and tenant.ai_api_key and not tenant.ai_api_key.startswith("gAAAAA"):
            decrypted = tenant.ai_api_key.strip()
        if decrypted:
            provider = (tenant.ai_provider or "gemini").strip().lower()
            model = (tenant.ai_model or DEFAULT_AI_MODELS.get(provider, "gemini-2.5-flash")).strip()
            return True, provider, model, decrypted, "API AI terkoneksi dan siap digunakan."
        return (
            False,
            tenant.ai_provider,
            tenant.ai_model,
            None,
            "API AI diaktifkan tetapi API Key belum diisi. Simpan API Key di Pengaturan Vendor.",
        )

    # Fallback baca penyedia aktif utama pada menu Integrasi AI bila diaktifkan di sana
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
        decrypted = decrypt_secret(provider_row.api_key_enc)
        if decrypted:
            provider = provider_row.provider_code.strip().lower()
            model = (
                provider_row.model_name or DEFAULT_AI_MODELS.get(provider, "gemini-2.5-flash")
            ).strip()
            return True, provider, model, decrypted, "API AI terkoneksi melalui Pengaturan Integrasi AI."

    return (
        False,
        tenant.ai_provider,
        tenant.ai_model,
        None,
        "API AI belum terkoneksi. Silakan aktifkan & hubungkan API Key AI di Pengaturan Vendor.",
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


def _build_llm_prompt(snapshot: Dict[str, Any]) -> str:
    compact_json = json.dumps(snapshot, ensure_ascii=False, separators=(",", ":"))
    return (
        "Kamu asisten pembukuan usaha ikan koi/outlet berbahasa Indonesia sederhana untuk petani. "
        "ATURAN KETAT: Gunakan HANYA angka fakta dari JSON berikut; dilarang mengarang angka apa pun. "
        "Balas HANYA JSON valid (tanpa markdown) dengan 5 kunci string singkat (maks 2 kalimat per kunci): "
        '{"sales_insight":"...","cashflow_insight":"...","receivables_insight":"...","farmer_advice":"...","summary_text":"..."}. '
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
    safe_model = (model_name or DEFAULT_AI_MODELS.get(provider_code, "gemini-2.5-flash")).strip()
    if not SAFE_MODEL_PATTERN.match(safe_model):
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
                    "generationConfig": {"maxOutputTokens": 450, "temperature": 0.2},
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
                    "max_tokens": 450,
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
                    "max_tokens": 450,
                    "temperature": 0.2,
                    "messages": [{"role": "user", "content": prompt}],
                },
            )

        if resp.status_code != 200:
            raise ValueError(f"Layanan AI merespons HTTP {resp.status_code}.")
        return _extract_llm_text(provider_code, resp.json())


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
            f"Pengeluaran hari ini melebihi pemasukan; periksa pos biaya terbesar dan dorong penjualan tunai/lunas."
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
    cleaned = raw_text.strip()
    cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\s*```$", "", cleaned).strip()

    parsed: Optional[Dict[str, Any]] = None
    try:
        candidate = json.loads(cleaned)
        if isinstance(candidate, dict):
            parsed = candidate
    except Exception:
        match = re.search(r"\{.*\}", cleaned, flags=re.DOTALL)
        if match:
            try:
                candidate = json.loads(match.group(0))
                if isinstance(candidate, dict):
                    parsed = candidate
            except Exception:
                parsed = None

    if parsed is None:
        summary = cleaned[:350] if cleaned else fallback_summary
        return fallback_insights, summary

    insights: Dict[str, str] = {}
    for key in ("sales_insight", "cashflow_insight", "receivables_insight", "farmer_advice"):
        val = str(parsed.get(key) or "").strip()
        insights[key] = val[:600] if val else fallback_insights[key]

    summary_text = str(parsed.get("summary_text") or "").strip()[:800] or fallback_summary
    return insights, summary_text


def serialize_ai_recap(row: AiDailyRecap) -> AiRecapItemResponse:
    raw_insights = row.insights_json if isinstance(row.insights_json, dict) else {}
    insights_model = AiRecapInsightsPayload(
        sales_insight=str(raw_insights.get("sales_insight") or "-"),
        cashflow_insight=str(raw_insights.get("cashflow_insight") or "-"),
        receivables_insight=str(raw_insights.get("receivables_insight") or "-"),
        farmer_advice=str(raw_insights.get("farmer_advice") or "-"),
    )
    return AiRecapItemResponse(
        public_id=row.public_id,
        recap_date=row.recap_date,
        run_sequence=row.run_sequence,
        provider_used=row.provider_used,
        model_used=row.model_used,
        snapshot_json=row.snapshot_json if isinstance(row.snapshot_json, dict) else {},
        insights_json=insights_model,
        summary_text=row.summary_text,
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
    db: Session, tenant_id: str, target_date: date
) -> Optional[AiDailyRecap]:
    return db.execute(
        select(AiDailyRecap)
        .where(
            AiDailyRecap.tenant_id == tenant_id,
            AiDailyRecap.recap_date == target_date,
        )
        .order_by(AiDailyRecap.run_sequence.desc(), AiDailyRecap.id.desc())
        .limit(1)
    ).scalar_one_or_none()


def generate_daily_recap(
    db: Session,
    *,
    tenant_id: str,
    user_id: int,
    target_date: Optional[date] = None,
    ip_address: Optional[str] = None,
) -> AiDailyRecap:
    """Buat & simpan Rekapitulasi AI harian terstruktur (maksimal 3x/hari per tenant)."""
    recap_day = target_date or _wib_today()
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

    snapshot = collect_recap_snapshot(db, tenant_id, recap_day)
    prompt = _build_llm_prompt(snapshot)

    try:
        raw_llm = _call_external_llm(
            provider_code=provider_code,
            model_name=model_name or DEFAULT_AI_MODELS.get(provider_code, "gemini-2.5-flash"),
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
            after_data={"provider": provider_code, "recap_date": recap_day.isoformat()},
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
            after_data={"provider": provider_code, "error": safe_msg},
            ip_address=ip_address,
        )
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Layanan AI gagal dihubungi ({safe_msg}). Pastikan API Key aktif & kuota tersedia; kuota harian Anda tidak berkurang.",
        ) from exc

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
        run_sequence=next_seq,
        provider_used=provider_code,
        model_used=model_name,
        snapshot_json=snapshot,
        insights_json=insights_dict,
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
            "run_sequence": recap.run_sequence,
            "provider_used": recap.provider_used,
            "model_used": recap.model_used,
        },
        ip_address=ip_address,
    )
    db.commit()
    db.refresh(recap)
    return recap
