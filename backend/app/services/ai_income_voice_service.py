import json
import re
import uuid
from decimal import Decimal
from typing import Any, Dict, List, Optional, Tuple

from fastapi import HTTPException, Request, Response, status
from sqlalchemy.orm import Session

from app.models.user import User
from app.schemas.ai_income_voice_schema import (
    VoiceIncomeAgentRequest,
    VoiceIncomeAgentResponse,
    VoiceIncomeDraftState,
    VoiceIncomeFieldKey,
)
from app.schemas.ai_sale_voice_schema import VoiceSaleStatusResponse
from app.schemas.finance_schema import OperationalIncomeCreate
from app.services.accounting_service import ALLOWED_INCOME_CATEGORY_CODES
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
    _resolve_tenant_customer_match,
)
from app.services.pos_finance_helpers import require_user_tenant_id, resolve_tenant_branch

_INCOME_FIELD_LABELS_ID: Dict[VoiceIncomeFieldKey, str] = {
    "payer_name": "nama customer",
    "title": "keterangan pemasukan",
    "amount": "nominal uang",
}


def _infer_income_category_code(utterance: str, raw_code: Optional[str] = None) -> str:
    cleaned = str(raw_code or "").strip()
    if cleaned in ALLOWED_INCOME_CATEGORY_CODES:
        return cleaned
    low = (utterance or "").lower()
    if re.search(r"\b(?:setor\s+modal|tambah(?:an)?\s+modal|modal\s+sendiri)\b", low):
        return "3101"
    if re.search(r"\b(?:komisi|lelang|kontes|hadiah)\b", low):
        return "4104"
    if re.search(r"\b(?:borongan|non[\s-]?kasir)\b", low):
        return "4105"
    if re.search(r"\b(?:lain[\s-]?lain|non[\s-]?operasional|bunga)\b", low):
        return "4109"
    return "4103"


def _parse_voice_income_deterministic(utterance: str) -> Dict[str, Any]:
    """Ekstraktor deterministik perintah suara Pemasukan Hari Ini."""
    text = re.sub(r"\s+", " ", (utterance or "").strip())
    extracted: Dict[str, Any] = {}
    if not text:
        return extracted

    extracted["category_account_code"] = _infer_income_category_code(text)

    cust_patterns = (
        r"\b(?:pembeli|pelanggan|customer|pembayar|atas\s+nama|dari)\s*(?:nya|adalah|:)?\s*([A-Za-z0-9' ._-]{2,60}?)(?=\s*(?:,|;|\bbayar\b|\bmembayar\b|\btransfer\b|\bkirim\b|\bnominal\b|\bjumlah\b|\bsebesar\b|\bsebanyak\b|\bjasa\b|\bkomisi\b|\blelang\b|\buntuk\b|\buang\b|\brp\b|\d|$))",
        r"\bnama\s*(?:customer|pelanggan|pembeli|pembayar)?\s*(?:nya|adalah|:)?\s*([A-Za-z0-9' ._-]{2,60}?)(?=\s*(?:,|;|\bbayar\b|\bmembayar\b|\btransfer\b|\bkirim\b|\bnominal\b|\bjumlah\b|\bsebesar\b|\bsebanyak\b|\buntuk\b|\brp\b|\d|$))",
        r"^\s*(?!catat\b|tolong\b|terima\b|dapat\b|masuk\b|pemasukan\b|uang\b|saya\b|aku\b|admin\b|jasa\b|komisi\b|lelang\b)([A-Za-z][A-Za-z0-9' ._-]{1,50}?)\s+(?:bayar|membayar|transfer|setor|kirim)\b",
    )
    cleaned_without_cust = text
    for pat in cust_patterns:
        m = re.search(pat, text, flags=re.IGNORECASE)
        if m:
            cand = _clean_text_field(m.group(1), 120)
            if cand and cand.lower() not in {"uang", "kas", "bank", "pemasukan", "modal", "jasa"}:
                extracted["payer_name"] = cand
                cleaned_without_cust = (
                    text[: m.start()] + " " + text[m.end() :]
                ).strip()
                break

    amt_patterns = (
        r"\b(?:nominal|jumlah|sebesar|senilai|uang(?:\s+masuk)?|terima)\s*(?:nya|adalah|:)?\s*((?:rp\.?\s*)?\d[\d.,]*(?:\s*(?:ribu|rb|k|juta|jt|miliar))?)",
        r"((?:rp\.?\s*)?\d[\d.,]*\s*(?:ribu|rb|k|juta|jt|miliar))\b",
        r"\b(?:rp\.?\s*)(\d[\d.,]{2,})\b",
        r"\b(\d{3,12})\b",
    )
    amt_span: Optional[Tuple[int, int]] = None
    for pat in amt_patterns:
        m = re.search(pat, text, flags=re.IGNORECASE)
        if m:
            amt_val = _parse_indonesian_decimal(m.group(1))
            if amt_val is not None and amt_val > Decimal("0.00"):
                extracted["amount"] = amt_val
                amt_span = m.span()
                break

    title_source = text
    if amt_span is not None:
        title_source = (text[: amt_span[0]] + " " + text[amt_span[1] :]).strip()
    if extracted.get("payer_name"):
        title_source = re.sub(
            re.escape(str(extracted["payer_name"])),
            " ",
            title_source,
            count=1,
            flags=re.IGNORECASE,
        )

    title_explicit = re.search(
        r"\b(?:keterangan|judul|perihal|untuk\s+pembayaran|untuk|bayar|membayar)\b\s*(?:nya|adalah|:)?\s*([A-Za-z0-9' ._+/\-]{3,120})",
        title_source,
        flags=re.IGNORECASE,
    )
    cand_title: Optional[str] = None
    if title_explicit:
        cand_title = _clean_text_field(title_explicit.group(1), 150)
    if not cand_title:
        stripped = re.sub(
            r"\b(?:tolong\s+catat|catat|pemasukan|terima\s+uang|uang\s+masuk|nominal|jumlah|sebesar|senilai|pembeli|pelanggan|customer|pembayar|atas\s+nama|dari|bayar|membayar|transfer|rp)\b",
            " ",
            cleaned_without_cust if amt_span is None else title_source,
            flags=re.IGNORECASE,
        )
        stripped = re.sub(r"\s+", " ", stripped).strip(" .,:;-")
        if len(stripped) >= 3 and not re.fullmatch(r"[\d.,]+", stripped):
            cand_title = stripped[:150]
    if cand_title:
        extracted["title"] = cand_title

    return extracted


def _build_voice_income_prompt(
    *,
    utterance: str,
    draft: VoiceIncomeDraftState,
    history: List[Dict[str, str]],
) -> str:
    draft_dict = {
        "payer_name": draft.payer_name,
        "title": draft.title,
        "amount": str(draft.amount) if draft.amount is not None else None,
        "category_account_code": draft.category_account_code,
    }
    return (
        "Kamu adalah asisten input suara Pemasukan Hari Ini Niatra untuk admin/petani awam.\n"
        "Tugasmu HANYA mengekstrak & menggabungkan data berikut ke JSON:\n"
        "1. payer_name (nama customer/pembayar/pemberi uang; isi null jika tidak disebut agar otomatis memakai 'Walk-in Customer')\n"
        "2. title (keterangan singkat sumber pemasukan, contoh 'Jasa rawat kolam')\n"
        "3. amount (nominal uang rupiah sebagai string desimal, contoh '250000.00')\n"
        "4. category_account_code (pilih satu: '4103' jasa/tagihan, '4104' komisi/lelang, '4105' jual non-kasir, '4109' lain-lain, '3101' tambah modal; default '4103')\n\n"
        "ATURAN KETAT:\n"
        "- Pertahankan draft yang sudah ada kecuali suara terbaru menambah atau mengubahnya.\n"
        "- Jika draft saat ini payer_name = 'Walk-in Customer' dan suara terbaru menyebut nama orang/pelanggan asli, ganti payer_name dengan nama tersebut.\n"
        "- Jangan mengarang angka atau nama jika user tidak menyebutkannya.\n"
        "- Balas HANYA JSON valid:\n"
        '{"payer_name": null, "title": null, "amount": null, "category_account_code": "4103"}\n\n'
        f"Draft saat ini: {json.dumps(draft_dict, ensure_ascii=False)}\n"
        f"Riwayat singkat: {json.dumps(history[-6:], ensure_ascii=False)}\n"
        f"Ucapan terbaru: {utterance}\n"
    )


def _merge_income_draft(
    *,
    base_draft: VoiceIncomeDraftState,
    llm_payload: Optional[Dict[str, Any]],
    fallback_payload: Dict[str, Any],
    utterance: str,
) -> VoiceIncomeDraftState:
    merged_payer = base_draft.payer_name
    merged_title = base_draft.title
    merged_amount = base_draft.amount
    merged_cat = base_draft.category_account_code or "4103"

    if isinstance(llm_payload, dict):
        p_llm = _clean_text_field(llm_payload.get("payer_name"), 120)
        if p_llm is not None and p_llm.lower() != DEFAULT_VOICE_CUSTOMER_NAME.lower():
            merged_payer = p_llm
        t_llm = _clean_text_field(llm_payload.get("title"), 150)
        if t_llm is not None:
            merged_title = t_llm
        a_llm = _parse_indonesian_decimal(llm_payload.get("amount"))
        if a_llm is not None and a_llm > Decimal("0.00"):
            merged_amount = a_llm
        c_llm = str(llm_payload.get("category_account_code") or "").strip()
        if c_llm in ALLOWED_INCOME_CATEGORY_CODES:
            merged_cat = c_llm

    allow_override = llm_payload is None
    is_default_walkin = (merged_payer or "").strip().lower() == DEFAULT_VOICE_CUSTOMER_NAME.lower()
    if (allow_override or merged_payer is None or is_default_walkin) and fallback_payload.get(
        "payer_name"
    ):
        merged_payer = str(fallback_payload["payer_name"])
    if (allow_override or merged_title is None) and fallback_payload.get("title"):
        merged_title = str(fallback_payload["title"])
    if (allow_override or merged_amount is None) and fallback_payload.get("amount") is not None:
        merged_amount = fallback_payload["amount"]
    if fallback_payload.get("category_account_code") and merged_cat == "4103":
        merged_cat = _infer_income_category_code(utterance, fallback_payload["category_account_code"])

    return VoiceIncomeDraftState(
        payer_name=merged_payer,
        customer_public_id=base_draft.customer_public_id,
        customer_matched=base_draft.customer_matched,
        customer_similarity_pct=base_draft.customer_similarity_pct,
        title=merged_title,
        amount=merged_amount,
        category_account_code=merged_cat,
    )


def _compute_missing_income_fields(
    draft: VoiceIncomeDraftState,
) -> Tuple[List[VoiceIncomeFieldKey], List[str]]:
    missing: List[VoiceIncomeFieldKey] = []
    if not draft.title:
        missing.append("title")
    if draft.amount is None or draft.amount <= Decimal("0.00"):
        missing.append("amount")
    return missing, [_INCOME_FIELD_LABELS_ID[k] for k in missing]


def _format_income_missing_question(draft: VoiceIncomeDraftState, labels: List[str]) -> str:
    captured: List[str] = []
    if draft.payer_name:
        if draft.customer_matched and draft.customer_similarity_pct is not None:
            captured.append(
                f"customer {draft.payer_name} (cocok data customer {draft.customer_similarity_pct}%)"
            )
        else:
            captured.append(f"customer {draft.payer_name}")
    if draft.title:
        captured.append(f"keterangan '{draft.title}'")
    if draft.amount is not None:
        captured.append(f"nominal {_format_rupiah_id(draft.amount)}")

    asked = labels[0] if len(labels) == 1 else f"{labels[0]} dan {labels[1]}"
    if captured:
        return f"Baik, sudah dicatat {', '.join(captured)}. Tinggal sebutkan {asked} ya."
    return f"Silakan sebutkan {asked} untuk mencatat pemasukan hari ini."


def get_voice_income_status(
    db: Session,
    *,
    current_user: User,
    branch_public_id: Optional[str] = None,
) -> VoiceSaleStatusResponse:
    """Periksa status API AI pengaturan outlet/vendor terisolasi tenant_id tanpa membuka API key."""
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


def process_voice_income_turn(
    db: Session,
    *,
    payload: VoiceIncomeAgentRequest,
    request: Request,
    current_user: User,
) -> VoiceIncomeAgentResponse:
    """
    Proses satu giliran suara admin Wizard Pemasukan Hari Ini:
    1) Default payer_name = 'Walk-in Customer' bila tidak disebut.
    2) Bila menyebut nama customer -> prioritaskan customer database tenant_id mirip >= 80%.
    3) Bila keterangan & nominal valid (Decimal(18,2)) -> simpan via create_operational_income + SAK.
    """
    from app.controllers.finance_controller import create_operational_income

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
    prompt = _build_voice_income_prompt(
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

    fallback_parsed = _parse_voice_income_deterministic(payload.utterance)
    merged = _merge_income_draft(
        base_draft=payload.draft,
        llm_payload=llm_parsed,
        fallback_payload=fallback_parsed,
        utterance=payload.utterance,
    )
    resolved_payer, matched_pub_id, is_matched, sim_pct = _resolve_tenant_customer_match(
        db,
        tenant_id=tenant_id,
        spoken_customer=merged.payer_name,
    )
    merged = VoiceIncomeDraftState(
        payer_name=resolved_payer,
        customer_public_id=matched_pub_id,
        customer_matched=is_matched,
        customer_similarity_pct=sim_pct,
        title=merged.title,
        amount=merged.amount,
        category_account_code=merged.category_account_code,
    )

    missing_fields, missing_labels = _compute_missing_income_fields(merged)
    if missing_fields:
        return VoiceIncomeAgentResponse(
            status="needs_clarification",
            assistant_message=_format_income_missing_question(merged, missing_labels),
            missing_fields=missing_fields,
            missing_field_labels=missing_labels,
            draft=merged,
            ai_provider_used=provider_code,
            ai_model_used=model_name,
            used_ai_setting=True,
            income=None,
        )

    assert merged.title is not None
    assert merged.amount is not None

    inc_payload = OperationalIncomeCreate(
        client_request_id=(payload.client_request_id or "").strip() or str(uuid.uuid4()),
        branch_public_id=branch.public_id,
        category_account_code=merged.category_account_code,
        title=merged.title,
        payer_name=merged.payer_name or DEFAULT_VOICE_CUSTOMER_NAME,
        amount=merged.amount,
        payment_method=payload.payment_method,
        source_module="core" if matched_pub_id else None,
        source_ref_id=matched_pub_id,
        notes="Dicatat lewat Asisten AI Suara Pemasukan Hari Ini",
    )

    internal_resp = Response()
    saved_income = create_operational_income(
        payload=inc_payload,
        request=request,
        response=internal_resp,
        current_user=current_user,
        db=db,
    )

    return VoiceIncomeAgentResponse(
        status="saved",
        assistant_message=(
            f"Berhasil! Pemasukan '{saved_income.title}' dari {saved_income.payer_name or DEFAULT_VOICE_CUSTOMER_NAME} "
            f"senilai {_format_rupiah_id(saved_income.amount)} sudah tersimpan."
        ),
        missing_fields=[],
        missing_field_labels=[],
        draft=merged,
        ai_provider_used=provider_code,
        ai_model_used=model_name,
        used_ai_setting=True,
        income=saved_income,
    )
