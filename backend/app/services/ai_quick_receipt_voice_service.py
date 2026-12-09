import json
import re
import uuid
from datetime import date, timedelta
from decimal import Decimal
from typing import Any, Dict, List, Optional, Tuple

from fastapi import HTTPException, Request, status
from sqlalchemy.orm import Session

from app.models.user import User
from app.schemas.ai_quick_receipt_voice_schema import (
    VoiceQuickReceiptAgentRequest,
    VoiceQuickReceiptAgentResponse,
    VoiceQuickReceiptDraftState,
    VoiceQuickReceiptFieldKey,
)
from app.schemas.ai_sale_voice_schema import VoiceSaleStatusResponse
from app.schemas.invoice_schema import CustomerInvoiceCreate, CustomerInvoiceItemInput
from app.services.ai_recap_service import (
    _call_external_llm,
    _extract_json_dict,
    resolve_tenant_ai_credentials,
)
from app.services.ai_sale_voice_service import (
    DEFAULT_VOICE_CUSTOMER_NAME,
    _clean_text_field,
    _format_rupiah_id,
    _parse_indonesian_decimal,
    _q2,
    _resolve_tenant_customer_match,
)
from app.services.invoice_service import create_customer_invoice
from app.services.pos_finance_helpers import (
    client_ip,
    require_user_tenant_id,
    resolve_tenant_branch,
)
from app.services.security_utils import utcnow

_QUICK_RECEIPT_FIELD_LABELS_ID: Dict[VoiceQuickReceiptFieldKey, str] = {
    "customer_name": "nama pelanggan",
    "item_name": "uraian atau nama item kuitansi",
    "qty": "jumlah item",
    "unit_price": "harga / nominal kuitansi",
}


def _parse_voice_quick_receipt_deterministic(utterance: str) -> Dict[str, Any]:
    """Ekstraktor deterministik sesuai field Wizard Buat Kuitansi Cepat."""
    text = re.sub(r"\s+", " ", (utterance or "").strip())
    extracted: Dict[str, Any] = {}
    if not text:
        return extracted

    low = text.lower()
    if re.search(r"\b(?:rutin|bulanan)\b", low):
        extracted["billing_mode"] = "recurring"
        extracted["recurring_frequency"] = "monthly"
    elif re.search(r"\bmingguan\b", low):
        extracted["billing_mode"] = "recurring"
        extracted["recurring_frequency"] = "weekly"
    elif re.search(r"\btahunan\b", low):
        extracted["billing_mode"] = "recurring"
        extracted["recurring_frequency"] = "annual"

    if re.search(r"\btransfer\b", low):
        extracted["payment_method"] = "transfer"
    elif re.search(r"\bqris\b", low):
        extracted["payment_method"] = "qris"

    if re.search(r"\b(?:lunas|bayar\s+penuh|sudah\s+dibayar)\b", low):
        extracted["is_fully_paid"] = True

    if re.search(r"\b(?:jasa|perawatan|rawat|karantina|keeping|maintenance|tagihan|layanan)\b", low):
        extracted["item_type"] = "service"

    cust_patterns = (
        r"\b(?:pelanggan|pembeli|customer|atas\s+nama|untuk)\s*(?:nya|adalah|:)?\s*([A-Za-z0-9' ._-]{2,60}?)(?=\s*(?:,|;|\btagih\b|\bbuat\b|\bkuitansi\b|\bbeli\b|\bitem\b|\buraian\b|\bjasa\b|\bsewa\b|\bjumlah\b|\bqty\b|\bharga\b|\bnominal\b|\bsebesar\b|\bdp\b|\brp\b|\d|$))",
        r"\bnama\s*(?:pelanggan|pembeli|customer)?\s*(?:nya|adalah|:)?\s*([A-Za-z0-9' ._-]{2,60}?)(?=\s*(?:,|;|\bitem\b|\buraian\b|\bjumlah\b|\bharga\b|\bnominal\b|\brp\b|\d|$))",
        r"^\s*(?!buat\b|catat\b|tolong\b|kuitansi\b|tagihan\b|jasa\b|sewa\b|item\b|saya\b)([A-Za-z][A-Za-z0-9' ._-]{1,50}?)\s+(?:tagihan|kuitansi|beli|order|sewa)\b",
    )
    cleaned_no_cust = text
    for pat in cust_patterns:
        m = re.search(pat, text, flags=re.IGNORECASE)
        if m:
            cand = _clean_text_field(m.group(1), 120)
            if cand and cand.lower() not in {"kuitansi", "tagihan", "item", "uang", "lunas", "rutin"}:
                extracted["customer_name"] = cand
                cleaned_no_cust = (text[: m.start()] + " " + text[m.end() :]).strip()
                break

    dp_match = re.search(
        r"\b(?:dp|bayar\s+awal|uang\s+muka)\s*(?:nya|adalah|:)?\s*((?:rp\.?\s*)?\d[\d.,]*(?:\s*(?:ribu|rb|k|juta|jt))?)",
        text,
        flags=re.IGNORECASE,
    )
    dp_span: Optional[Tuple[int, int]] = None
    if dp_match:
        dp_val = _parse_indonesian_decimal(dp_match.group(1))
        if dp_val is not None and dp_val >= Decimal("0.00"):
            extracted["initial_paid_amount"] = dp_val
            dp_span = dp_match.span()

    text_no_dp = (
        (text[: dp_span[0]] + " " + text[dp_span[1] :]).strip() if dp_span is not None else text
    )

    qty_unit_match = re.search(
        r"\b(\d+(?:[.,]\d+)?)\s*(pcs|ekor|buah|unit|pack|dus|box|paket|bulan|kg)\b",
        text_no_dp,
        flags=re.IGNORECASE,
    )
    qty_explicit = re.search(
        r"\b(?:jumlah\s*(?:item)?|qty|sebanyak)\b\s*(?:nya|adalah|:)?\s*(\d+(?:[.,]\d+)?)",
        text_no_dp,
        flags=re.IGNORECASE,
    )
    qty_span: Optional[Tuple[int, int]] = None
    if qty_unit_match:
        q = _parse_indonesian_decimal(qty_unit_match.group(1))
        if q is not None and q > Decimal("0.00"):
            extracted["qty"] = q
            extracted["unit"] = qty_unit_match.group(2).lower()
            qty_span = qty_unit_match.span()
    elif qty_explicit:
        q = _parse_indonesian_decimal(qty_explicit.group(1))
        if q is not None and q > Decimal("0.00"):
            extracted["qty"] = q
            qty_span = qty_explicit.span()

    text_for_price = text_no_dp
    if qty_span is not None:
        text_for_price = (
            text_no_dp[: qty_span[0]] + " " + text_no_dp[qty_span[1] :]
        ).strip()

    price_patterns = (
        r"\b(?:harga(?:\s+satuan)?|nominal|tagihan|nilai|biaya|sebesar|senilai|rp\.?)\s*(?:nya|adalah|:)?\s*((?:rp\.?\s*)?\d[\d.,]*(?:\s*(?:ribu|rb|k|juta|jt|miliar))?)",
        r"((?:rp\.?\s*)?\d[\d.,]*\s*(?:ribu|rb|k|juta|jt|miliar))\b",
        r"\b(\d{3,12})\b",
    )
    price_span: Optional[Tuple[int, int]] = None
    for pat in price_patterns:
        m = re.search(pat, text_for_price, flags=re.IGNORECASE)
        if m:
            p = _parse_indonesian_decimal(m.group(1))
            if p is not None and p > Decimal("0.00"):
                extracted["unit_price"] = p
                price_span = m.span()
                break

    item_source = text_for_price
    if price_span is not None:
        item_source = (
            text_for_price[: price_span[0]] + " " + text_for_price[price_span[1] :]
        ).strip()
    if extracted.get("customer_name"):
        item_source = re.sub(
            re.escape(str(extracted["customer_name"])),
            " ",
            item_source,
            count=1,
            flags=re.IGNORECASE,
        )

    item_explicit = re.search(
        r"\b(?:uraian|nama\s+item|item|produk|paket|keperluan|kuitansi|tagihan)\b\s*(?:nya|adalah|:)?\s*([A-Za-z0-9' ._+/\-]{2,120})",
        item_source,
        flags=re.IGNORECASE,
    )
    cand_item: Optional[str] = None
    if item_explicit:
        cand_item = _clean_text_field(item_explicit.group(1), 150)
    if not cand_item:
        stripped = re.sub(
            r"\b(?:tolong\s+buat|buat|catat|kuitansi(?:\s+cepat)?|tagihan|pelanggan|pembeli|customer|atas\s+nama|untuk|lunas|bayar\s+penuh|rutin|bulanan|mingguan|tahunan|satu\s+kali|transfer|qris|tunai|cash|harga|nominal|sebesar|rp)\b",
            " ",
            item_source if item_source else cleaned_no_cust,
            flags=re.IGNORECASE,
        )
        stripped = re.sub(r"\s+", " ", stripped).strip(" .,:;-")
        if len(stripped) >= 2 and not re.fullmatch(r"[\d.,]+", stripped):
            cand_item = stripped[:150]
    if cand_item:
        extracted["item_name"] = cand_item

    return extracted


def _build_voice_quick_receipt_prompt(
    *,
    utterance: str,
    draft: VoiceQuickReceiptDraftState,
    history: List[Dict[str, str]],
) -> str:
    draft_dict = {
        "customer_name": draft.customer_name,
        "item_name": draft.item_name,
        "item_type": draft.item_type,
        "qty": str(draft.qty) if draft.qty is not None else "1.00",
        "unit": draft.unit,
        "unit_price": str(draft.unit_price) if draft.unit_price is not None else None,
        "billing_mode": draft.billing_mode,
        "recurring_frequency": draft.recurring_frequency,
        "initial_paid_amount": str(draft.initial_paid_amount),
        "is_fully_paid": draft.is_fully_paid,
        "payment_method": draft.payment_method,
        "notes": draft.notes,
    }
    return (
        "Kamu adalah asisten suara Wizard Buat Kuitansi Cepat Niatra.\n"
        "Tugasmu mengekstrak & menggabungkan data suara ke JSON sesuai form Kuitansi Cepat:\n"
        "1. customer_name (nama pelanggan; null bila tidak disebut -> default 'Walk-in Customer')\n"
        "2. item_name (uraian/nama item yang ditagihkan, wajib min 2 huruf)\n"
        "3. item_type ('goods' atau 'service')\n"
        "4. qty (angka string desimal, default '1.00')\n"
        "5. unit (satuan mis. 'unit', 'ekor', 'paket', 'bulan')\n"
        "6. unit_price (harga per satuan dalam rupiah string desimal)\n"
        "7. billing_mode ('one_time' atau 'recurring') dan recurring_frequency (null atau 'weekly'|'monthly'|'quarterly'|'semi_annual'|'annual')\n"
        "8. initial_paid_amount (DP/bayar awal string desimal, default '0.00') dan is_fully_paid (true jika user bilang lunas)\n"
        "9. payment_method ('cash'|'transfer'|'qris')\n"
        "10. notes (catatan singkat opsional atau null)\n\n"
        "Balas HANYA JSON valid dengan kunci di atas.\n"
        f"Draft saat ini: {json.dumps(draft_dict, ensure_ascii=False)}\n"
        f"Riwayat: {json.dumps(history[-6:], ensure_ascii=False)}\n"
        f"Ucapan terbaru: {utterance}\n"
    )


def _merge_quick_receipt_draft(
    *,
    base_draft: VoiceQuickReceiptDraftState,
    llm_payload: Optional[Dict[str, Any]],
    fallback_payload: Dict[str, Any],
) -> VoiceQuickReceiptDraftState:
    cust_name = base_draft.customer_name
    billing_mode = base_draft.billing_mode
    rec_freq = base_draft.recurring_frequency
    item_name = base_draft.item_name
    item_type = base_draft.item_type
    qty = base_draft.qty or Decimal("1.00")
    unit = base_draft.unit or "unit"
    unit_price = base_draft.unit_price
    init_paid = base_draft.initial_paid_amount or Decimal("0.00")
    is_fully_paid = base_draft.is_fully_paid
    pay_method = base_draft.payment_method or "cash"
    notes = base_draft.notes

    if isinstance(llm_payload, dict):
        c_llm = _clean_text_field(llm_payload.get("customer_name"), 120)
        if c_llm is not None and c_llm.lower() != DEFAULT_VOICE_CUSTOMER_NAME.lower():
            cust_name = c_llm
        i_llm = _clean_text_field(llm_payload.get("item_name"), 150)
        if i_llm is not None:
            item_name = i_llm
        it_llm = str(llm_payload.get("item_type") or "").strip().lower()
        if it_llm in ("goods", "service", "other"):
            item_type = it_llm  # type: ignore[assignment]
        q_llm = _parse_indonesian_decimal(llm_payload.get("qty"))
        if q_llm is not None and q_llm > Decimal("0.00"):
            qty = q_llm
        u_llm = _clean_text_field(llm_payload.get("unit"), 30)
        if u_llm is not None:
            unit = u_llm
        p_llm = _parse_indonesian_decimal(llm_payload.get("unit_price"))
        if p_llm is not None and p_llm > Decimal("0.00"):
            unit_price = p_llm
        bm_llm = str(llm_payload.get("billing_mode") or "").strip().lower()
        if bm_llm in ("one_time", "recurring"):
            billing_mode = bm_llm  # type: ignore[assignment]
        rf_llm = str(llm_payload.get("recurring_frequency") or "").strip().lower()
        if rf_llm in ("weekly", "monthly", "quarterly", "semi_annual", "annual", "custom"):
            rec_freq = rf_llm  # type: ignore[assignment]
        dp_llm = _parse_indonesian_decimal(llm_payload.get("initial_paid_amount"))
        if dp_llm is not None and dp_llm >= Decimal("0.00"):
            init_paid = dp_llm
        if isinstance(llm_payload.get("is_fully_paid"), bool):
            is_fully_paid = bool(llm_payload["is_fully_paid"])
        pm_llm = str(llm_payload.get("payment_method") or "").strip().lower()
        if pm_llm in ("cash", "transfer", "qris", "payment_gateway", "other"):
            pay_method = pm_llm  # type: ignore[assignment]
        n_llm = _clean_text_field(llm_payload.get("notes"), 500)
        if n_llm is not None:
            notes = n_llm

    allow_override = llm_payload is None
    is_default_walkin = (cust_name or "").strip().lower() == DEFAULT_VOICE_CUSTOMER_NAME.lower()
    if (allow_override or cust_name is None or is_default_walkin) and fallback_payload.get(
        "customer_name"
    ):
        cust_name = str(fallback_payload["customer_name"])
    if (allow_override or item_name is None) and fallback_payload.get("item_name"):
        item_name = str(fallback_payload["item_name"])
    if fallback_payload.get("item_type") and item_type == "goods":
        item_type = fallback_payload["item_type"]
    if (allow_override or base_draft.qty is None) and fallback_payload.get("qty") is not None:
        qty = fallback_payload["qty"]
    if fallback_payload.get("unit") and unit == "unit":
        unit = str(fallback_payload["unit"])
    if (allow_override or unit_price is None) and fallback_payload.get("unit_price") is not None:
        unit_price = fallback_payload["unit_price"]
    if fallback_payload.get("billing_mode") == "recurring":
        billing_mode = "recurring"
        rec_freq = fallback_payload.get("recurring_frequency") or "monthly"
    if fallback_payload.get("is_fully_paid"):
        is_fully_paid = True
    if fallback_payload.get("initial_paid_amount") is not None and init_paid == Decimal("0.00"):
        init_paid = fallback_payload["initial_paid_amount"]
    if fallback_payload.get("payment_method") and pay_method == "cash":
        pay_method = fallback_payload["payment_method"]

    return VoiceQuickReceiptDraftState(
        customer_name=cust_name,
        customer_public_id=base_draft.customer_public_id,
        customer_matched=base_draft.customer_matched,
        customer_similarity_pct=base_draft.customer_similarity_pct,
        customer_whatsapp=base_draft.customer_whatsapp,
        billing_mode=billing_mode,
        recurring_frequency=rec_freq if billing_mode == "recurring" else None,
        due_date=base_draft.due_date,
        item_name=item_name,
        item_type=item_type,
        qty=qty,
        unit=unit,
        unit_price=unit_price,
        initial_paid_amount=init_paid,
        is_fully_paid=is_fully_paid,
        payment_method=pay_method,
        notes=notes,
    )


def get_voice_quick_receipt_status(
    db: Session,
    *,
    current_user: User,
    branch_public_id: Optional[str] = None,
) -> VoiceSaleStatusResponse:
    """Periksa status API AI Pengaturan outlet/vendor aktif tanpa membocorkan API key."""
    tenant_id = require_user_tenant_id(current_user)
    branch = resolve_tenant_branch(db, tenant_id, current_user, branch_public_id)
    is_conn, provider, model, _, conn_msg = resolve_tenant_ai_credentials(db, tenant_id)
    return VoiceSaleStatusResponse(
        is_connected=is_conn,
        connection_message=conn_msg,
        ai_provider=provider,
        ai_model=model,
        branch_public_id=branch.public_id,
        branch_name=branch.name,
    )


def process_voice_quick_receipt_turn(
    db: Session,
    *,
    payload: VoiceQuickReceiptAgentRequest,
    request: Request,
    current_user: User,
) -> VoiceQuickReceiptAgentResponse:
    """
    Proses suara Wizard Buat Kuitansi Cepat:
    1) Default customer_name = 'Walk-in Customer' bila tidak disebut; bila disebut -> match DB >= 80%.
    2) Validasi field wajib kuitansi cepat (item_name min 2 huruf & unit_price > 0).
    3) Simpan atomik via create_customer_invoice + auto-member + Jurnal SAK.
    """
    tenant_id = require_user_tenant_id(current_user)
    branch = resolve_tenant_branch(db, tenant_id, current_user, payload.branch_public_id)

    is_connected, provider_code, model_name, api_key, conn_msg = resolve_tenant_ai_credentials(
        db, tenant_id
    )
    if not is_connected or not api_key or not provider_code:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=conn_msg,
        )

    history_dicts = [{"role": t.role, "text": t.text} for t in payload.history]
    prompt = _build_voice_quick_receipt_prompt(
        utterance=payload.utterance,
        draft=payload.draft,
        history=history_dicts,
    )
    llm_parsed: Optional[Dict[str, Any]] = None
    try:
        raw_llm = _call_external_llm(
            provider_code=provider_code,
            model_name=model_name or "",
            api_key=api_key,
            prompt=prompt,
        )
        llm_parsed = _extract_json_dict(raw_llm)
    except Exception:
        llm_parsed = None

    fallback_parsed = _parse_voice_quick_receipt_deterministic(payload.utterance)
    merged = _merge_quick_receipt_draft(
        base_draft=payload.draft,
        llm_payload=llm_parsed,
        fallback_payload=fallback_parsed,
    )

    resolved_cust_name, matched_cust_pub_id, cust_matched, cust_sim_pct = (
        _resolve_tenant_customer_match(
            db,
            tenant_id=tenant_id,
            spoken_customer=merged.customer_name,
        )
    )
    merged = VoiceQuickReceiptDraftState(
        customer_name=resolved_cust_name,
        customer_public_id=matched_cust_pub_id,
        customer_matched=cust_matched,
        customer_similarity_pct=cust_sim_pct,
        customer_whatsapp=merged.customer_whatsapp,
        billing_mode=merged.billing_mode,
        recurring_frequency=merged.recurring_frequency,
        due_date=merged.due_date,
        item_name=merged.item_name,
        item_type=merged.item_type,
        qty=merged.qty,
        unit=merged.unit,
        unit_price=merged.unit_price,
        initial_paid_amount=merged.initial_paid_amount,
        is_fully_paid=merged.is_fully_paid,
        payment_method=merged.payment_method,
        notes=merged.notes,
    )

    missing_fields: List[VoiceQuickReceiptFieldKey] = []
    if not merged.item_name or len(merged.item_name.strip()) < 2:
        missing_fields.append("item_name")
    if merged.qty is None or merged.qty <= Decimal("0.00"):
        missing_fields.append("qty")
    if merged.unit_price is None or merged.unit_price <= Decimal("0.00"):
        missing_fields.append("unit_price")
    missing_labels = [_QUICK_RECEIPT_FIELD_LABELS_ID[k] for k in missing_fields]

    est_total = _q2(
        (merged.qty or Decimal("1.00")) * (merged.unit_price or Decimal("0.00"))
    )

    if missing_fields:
        captured: List[str] = []
        if merged.customer_name:
            tag = (
                f" (cocok data customer {merged.customer_similarity_pct}%)"
                if merged.customer_matched and merged.customer_similarity_pct is not None
                else ""
            )
            captured.append(f"pelanggan {merged.customer_name}{tag}")
        if merged.item_name:
            captured.append(f"item '{merged.item_name}'")
        if merged.unit_price is not None:
            captured.append(f"harga {_format_rupiah_id(merged.unit_price)}")
        asked = (
            missing_labels[0]
            if len(missing_labels) == 1
            else ", ".join(missing_labels[:-1]) + f", dan {missing_labels[-1]}"
        )
        msg = (
            f"Baik, sudah dicatat {', '.join(captured)}. Tinggal sebutkan {asked} ya."
            if captured
            else f"Silakan sebutkan {asked} untuk membuat kuitansi cepat."
        )
        return VoiceQuickReceiptAgentResponse(
            status="needs_clarification",
            assistant_message=msg,
            missing_fields=missing_fields,
            missing_field_labels=missing_labels,
            draft=merged,
            total_amount=est_total,
            ai_provider_used=provider_code,
            ai_model_used=model_name,
            used_ai_setting=True,
            invoice=None,
        )

    assert merged.item_name is not None
    assert merged.qty is not None
    assert merged.unit_price is not None

    final_init_paid = est_total if merged.is_fully_paid else merged.initial_paid_amount
    inv_payload = CustomerInvoiceCreate(
        branch_id=branch.public_id,
        customer_id=merged.customer_public_id,
        customer_name=merged.customer_name or DEFAULT_VOICE_CUSTOMER_NAME,
        customer_whatsapp=merged.customer_whatsapp,
        due_date=merged.due_date,
        billing_mode=merged.billing_mode,
        recurring_frequency=(
            (merged.recurring_frequency or "monthly")
            if merged.billing_mode == "recurring"
            else None
        ),
        initial_paid_amount=final_init_paid,
        payment_method=merged.payment_method,
        notes=merged.notes or "Dibuat lewat Asisten AI Suara Kuitansi Cepat",
        client_request_id=(payload.client_request_id or "").strip() or str(uuid.uuid4()),
        items=[
            CustomerInvoiceItemInput(
                item_name=merged.item_name,
                item_type=merged.item_type,
                qty=merged.qty,
                unit=merged.unit,
                unit_price=merged.unit_price,
                unit_cost=Decimal("0.00"),
            )
        ],
    )

    saved_inv = create_customer_invoice(
        db,
        tenant_id=tenant_id,
        current_user=current_user,
        payload=inv_payload,
        ip_address=client_ip(request),
    )

    return VoiceQuickReceiptAgentResponse(
        status="saved",
        assistant_message=(
            f"Berhasil! Kuitansi {saved_inv.invoice_no} untuk {saved_inv.customer_name} "
            f"senilai {_format_rupiah_id(saved_inv.total_amount)} sudah dibuat."
        ),
        missing_fields=[],
        missing_field_labels=[],
        draft=merged,
        total_amount=_q2(saved_inv.total_amount),
        ai_provider_used=provider_code,
        ai_model_used=model_name,
        used_ai_setting=True,
        invoice=saved_inv,
    )
