import json
import re
import uuid
from datetime import date, timedelta
from decimal import Decimal
from typing import Any, Dict, List, Optional, Tuple

from fastapi import HTTPException, Request, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.customer_recurring import Customer
from app.models.user import User
from app.schemas.ai_expense_voice_schema import (
    VoiceExpenseAgentRequest,
    VoiceExpenseAgentResponse,
    VoiceExpenseDraftState,
    VoiceExpenseFieldKey,
)
from app.schemas.ai_sale_voice_schema import VoiceSaleStatusResponse
from app.schemas.finance_schema import OperationalExpenseCreate
from app.services.accounting_service import ALLOWED_EXPENSE_CATEGORY_CODES
from app.services.ai_recap_service import (
    _call_external_llm,
    _extract_json_dict,
    resolve_tenant_ai_credentials,
)
from app.services.ai_sale_voice_service import (
    CUSTOMER_MATCH_SIMILARITY_THRESHOLD,
    _clean_text_field,
    _compute_name_similarity_ratio,
    _format_rupiah_id,
    _parse_indonesian_decimal,
)
from app.services.customer_service import GENERIC_BUYER_NAMES
from app.services.pos_finance_helpers import require_user_tenant_id, resolve_tenant_branch
from app.services.security_utils import utcnow, wib_today

_EXPENSE_FIELD_LABELS_ID: Dict[VoiceExpenseFieldKey, str] = {
    "title": "keperluan pengeluaran",
    "amount": "nominal pengeluaran",
    "category_account_code": "kategori pengeluaran",
    "recipient_name": "penerima/vendor",
}


def _infer_expense_category_code(utterance: str, raw_code: Optional[str] = None) -> str:
    cleaned = str(raw_code or "").strip()
    if cleaned in ALLOWED_EXPENSE_CATEGORY_CODES:
        return cleaned
    low = (utterance or "").lower()
    if re.search(r"\b(?:setor\s+titipan|titipan\s+ongkir|bus\s+herona)\b", low):
        return "2103"
    if re.search(r"\b(?:gaji|upah|komisi|bonus|karyawan|helper)\b", low):
        return "6103"
    if re.search(r"\b(?:pakan|pelet|probiotik|kolam)\b", low):
        return "6102"
    if re.search(r"\b(?:plastik|oksigen|kardus|box|packing|kemasan|styrofoam)\b", low):
        return "6104"
    if re.search(r"\b(?:ongkir|ekspedisi|kirim|bensin|solar|transport)\b", low):
        return "6105"
    if re.search(r"\b(?:listrik|token|air|pdam|wifi|internet)\b", low):
        return "6106"
    if re.search(r"\b(?:obat|garam|karantina|vitamin)\b", low):
        return "6107"
    if re.search(r"\b(?:promosi|iklan|kontes|hadiah|banner)\b", low):
        return "6108"
    return "6101"


def _resolve_tenant_recipient_match(
    db: Session,
    *,
    tenant_id: str,
    spoken_recipient: Optional[str],
) -> Tuple[Optional[str], Optional[str], bool, Optional[int]]:
    """Cocokkan penerima/vendor/karyawan (opsional) ke data customer & user milik tenant_id (~80-90%+)."""
    clean_spoken = _clean_text_field(spoken_recipient, 120)
    if not clean_spoken:
        return None, None, False, None

    low = " ".join(clean_spoken.lower().split())
    if low in GENERIC_BUYER_NAMES or low in {"walk-in customer", "walk in customer", "vendor"}:
        return None, None, False, None

    customers = (
        db.execute(
            select(Customer)
            .where(Customer.tenant_id == tenant_id)
            .order_by(Customer.is_active.desc(), Customer.id.asc())
        )
        .scalars()
        .all()
    )
    users = (
        db.execute(
            select(User)
            .where(User.tenant_id == tenant_id)
            .order_by(User.is_active.desc(), User.id.asc())
        )
        .scalars()
        .all()
    )

    best_name: Optional[str] = None
    best_pub_id: Optional[str] = None
    best_score = 0.0

    for cust in customers:
        score = _compute_name_similarity_ratio(clean_spoken, cust.name)
        if cust.company_name:
            score = max(score, _compute_name_similarity_ratio(clean_spoken, cust.company_name))
        if score >= CUSTOMER_MATCH_SIMILARITY_THRESHOLD and score > best_score:
            best_score = score
            best_name = cust.name
            best_pub_id = cust.public_id

    for usr in users:
        if not usr.full_name:
            continue
        score = _compute_name_similarity_ratio(clean_spoken, usr.full_name)
        if score >= CUSTOMER_MATCH_SIMILARITY_THRESHOLD and score > best_score:
            best_score = score
            best_name = usr.full_name
            best_pub_id = None

    if best_name is not None:
        pct = min(100, max(80, int(round(best_score * 100))))
        return best_name, best_pub_id, True, pct

    return clean_spoken, None, False, None


def _parse_voice_expense_deterministic(utterance: str) -> Dict[str, Any]:
    """Ekstraktor deterministik perintah suara Catatan Pengeluaran."""
    text = re.sub(r"\s+", " ", (utterance or "").strip())
    extracted: Dict[str, Any] = {}
    if not text:
        return extracted

    extracted["category_account_code"] = _infer_expense_category_code(text)

    if re.search(r"\bkemarin\b", text, flags=re.IGNORECASE):
        extracted["expense_date"] = wib_today() - timedelta(days=1)

    rec_patterns = (
        r"\b(?:kepada|penerima|vendor|toko|supplier|sales|ke|untuk\s+(?:pak|bu|mas|mbak|cak|ning|toko|cv|pt))\s*(?:nya|adalah|:)?\s*([A-Za-z0-9' ._-]{2,60}?)(?=\s*(?:,|;|\bnominal\b|\bjumlah\b|\bsebesar\b|\bsebanyak\b|\bharga\b|\brp\b|\d|$))",
        r"\b(?:bayar|gaji|upah)\s+(?:pak|bu|mas|mbak|cak|ning)\s+([A-Za-z0-9' ._-]{2,50}?)(?=\s*(?:,|;|\bnominal\b|\bjumlah\b|\bsebesar\b|\brp\b|\d|$))",
    )
    for idx, pat in enumerate(rec_patterns):
        m = re.search(pat, text, flags=re.IGNORECASE)
        if m:
            raw_cand = m.group(1)
            if idx == 0 and re.search(r"untuk\s+(pak|bu|mas|mbak|cak|ning|toko|cv|pt)\b", m.group(0), re.IGNORECASE):
                pass
            cand = _clean_text_field(raw_cand, 120)
            if cand and cand.lower() not in {"kas", "usaha", "kolam", "rp", "uang", "toko"}:
                extracted["recipient_name"] = cand
                break

    amt_patterns = (
        r"\b(?:nominal|jumlah|sebesar|senilai|biaya|harga|rp\.?)\s*(?:nya|adalah|:)?\s*((?:rp\.?\s*)?\d[\d.,]*(?:\s*(?:ribu|rb|k|juta|jt|miliar))?)",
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
    title_source = re.sub(
        r"\b(?:tolong\s+catat|catat|pengeluaran|keluar\s+uang|kemarin|hari\s+ini|nominal|jumlah|sebesar|senilai|penerima|vendor|rp)\b",
        " ",
        title_source,
        flags=re.IGNORECASE,
    )
    title_source = re.sub(r"\s+", " ", title_source).strip(" .,:;-")
    if len(title_source) >= 2 and not re.fullmatch(r"[\d.,]+", title_source):
        extracted["title"] = title_source[:150]

    return extracted


def _build_voice_expense_prompt(
    *,
    utterance: str,
    draft: VoiceExpenseDraftState,
    history: List[Dict[str, str]],
) -> str:
    draft_dict = {
        "title": draft.title,
        "amount": str(draft.amount) if draft.amount is not None else None,
        "category_account_code": draft.category_account_code,
        "expense_date": draft.expense_date.isoformat() if draft.expense_date else None,
        "recipient_name": draft.recipient_name,
    }
    return (
        "Kamu adalah asisten input suara Catatan Pengeluaran Niatra untuk petani/admin awam.\n"
        "Tugasmu HANYA mengekstrak & menggabungkan data berikut ke JSON:\n"
        "1. title (keperluan/judul pengeluaran, mis. 'Beli pelet 2 sak')\n"
        "2. amount (nominal uang rupiah string desimal, mis. '150000.00')\n"
        "3. category_account_code (pilih satu: '6102' pakan/kolam, '6104' packing/oksigen, '6105' ongkir/transport, '6106' listrik/air/internet, '6103' gaji/komisi, '6107' obat/karantina, '6108' promosi/kontes, '6101' umum, '2103' setor titipan ongkir)\n"
        "4. expense_date (YYYY-MM-DD jika disebut mis. kemarin, atau null untuk hari ini)\n"
        "5. recipient_name (nama toko/vendor/penerima/karyawan jika disebut, atau null)\n\n"
        "ATURAN KETAT:\n"
        "- Pertahankan nilai pada draft saat ini kecuali perintah baru menambah/meralatnya.\n"
        "- Jangan mengarang angka atau nama.\n"
        "- Balas HANYA JSON valid:\n"
        '{"title": null, "amount": null, "category_account_code": "6101", "expense_date": null, "recipient_name": null}\n\n'
        f"Draft saat ini: {json.dumps(draft_dict, ensure_ascii=False)}\n"
        f"Riwayat: {json.dumps(history[-6:], ensure_ascii=False)}\n"
        f"Ucapan terbaru: {utterance}\n"
    )


def _merge_expense_draft(
    *,
    base_draft: VoiceExpenseDraftState,
    llm_payload: Optional[Dict[str, Any]],
    fallback_payload: Dict[str, Any],
    utterance: str,
) -> VoiceExpenseDraftState:
    merged_title = base_draft.title
    merged_amount = base_draft.amount
    merged_cat = base_draft.category_account_code or "6101"
    merged_date = base_draft.expense_date
    merged_rec = base_draft.recipient_name

    if isinstance(llm_payload, dict):
        t_llm = _clean_text_field(llm_payload.get("title"), 150)
        if t_llm is not None:
            merged_title = t_llm
        a_llm = _parse_indonesian_decimal(llm_payload.get("amount"))
        if a_llm is not None and a_llm > Decimal("0.00"):
            merged_amount = a_llm
        c_llm = str(llm_payload.get("category_account_code") or "").strip()
        if c_llm in ALLOWED_EXPENSE_CATEGORY_CODES:
            merged_cat = c_llm
        d_llm = str(llm_payload.get("expense_date") or "").strip()
        if d_llm:
            try:
                merged_date = date.fromisoformat(d_llm[:10])
            except ValueError:
                pass
        r_llm = _clean_text_field(llm_payload.get("recipient_name"), 120)
        if r_llm is not None:
            merged_rec = r_llm

    allow_override = llm_payload is None
    if (allow_override or merged_title is None) and fallback_payload.get("title"):
        merged_title = str(fallback_payload["title"])
    if (allow_override or merged_amount is None) and fallback_payload.get("amount") is not None:
        merged_amount = fallback_payload["amount"]
    if fallback_payload.get("category_account_code") and merged_cat == "6101":
        merged_cat = _infer_expense_category_code(utterance, fallback_payload["category_account_code"])
    if merged_date is None and fallback_payload.get("expense_date"):
        merged_date = fallback_payload["expense_date"]
    if (allow_override or merged_rec is None) and fallback_payload.get("recipient_name"):
        merged_rec = str(fallback_payload["recipient_name"])

    return VoiceExpenseDraftState(
        title=merged_title,
        amount=merged_amount,
        category_account_code=merged_cat,
        expense_date=merged_date,
        recipient_name=merged_rec,
        recipient_public_id=base_draft.recipient_public_id,
        recipient_matched=base_draft.recipient_matched,
        recipient_similarity_pct=base_draft.recipient_similarity_pct,
        notes=base_draft.notes,
    )


def get_voice_expense_status(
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


def process_voice_expense_turn(
    db: Session,
    *,
    payload: VoiceExpenseAgentRequest,
    request: Request,
    current_user: User,
) -> VoiceExpenseAgentResponse:
    """
    Proses satu giliran suara admin Catatan Pengeluaran:
    1) Ekstrak keperluan/judul, nominal (Decimal(18,2)), kategori SAK otomatis, tanggal, & penerima/vendor opsional.
    2) Bila menyebut nama penerima/vendor -> cocokkan ke customer/karyawan DB tenant_id (~80-90%+).
    3) Bila keperluan & nominal lengkap -> simpan atomik lewat create_operational_expense + SAK.
    """
    from app.controllers.finance_controller import create_operational_expense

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
    prompt = _build_voice_expense_prompt(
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

    fallback_parsed = _parse_voice_expense_deterministic(payload.utterance)
    merged = _merge_expense_draft(
        base_draft=payload.draft,
        llm_payload=llm_parsed,
        fallback_payload=fallback_parsed,
        utterance=payload.utterance,
    )

    rec_name, rec_pub_id, rec_matched, rec_pct = _resolve_tenant_recipient_match(
        db,
        tenant_id=tenant_id,
        spoken_recipient=merged.recipient_name,
    )
    merged = VoiceExpenseDraftState(
        title=merged.title,
        amount=merged.amount,
        category_account_code=merged.category_account_code,
        expense_date=merged.expense_date,
        recipient_name=rec_name,
        recipient_public_id=rec_pub_id,
        recipient_matched=rec_matched,
        recipient_similarity_pct=rec_pct,
        notes=merged.notes,
    )

    missing_fields: List[VoiceExpenseFieldKey] = []
    if not merged.title:
        missing_fields.append("title")
    if merged.amount is None or merged.amount <= Decimal("0.00"):
        missing_fields.append("amount")
    missing_labels = [_EXPENSE_FIELD_LABELS_ID[k] for k in missing_fields]

    if missing_fields:
        captured: List[str] = []
        if merged.title:
            captured.append(f"keperluan '{merged.title}'")
        if merged.amount is not None:
            captured.append(f"nominal {_format_rupiah_id(merged.amount)}")
        if merged.recipient_name:
            tag = (
                f" (cocok data {merged.recipient_similarity_pct}%)"
                if merged.recipient_matched and merged.recipient_similarity_pct is not None
                else ""
            )
            captured.append(f"penerima {merged.recipient_name}{tag}")
        asked = missing_labels[0] if len(missing_labels) == 1 else f"{missing_labels[0]} dan {missing_labels[1]}"
        msg = (
            f"Baik, sudah dicatat {', '.join(captured)}. Tinggal sebutkan {asked} ya."
            if captured
            else f"Silakan sebutkan {asked} untuk mencatat pengeluaran."
        )
        return VoiceExpenseAgentResponse(
            status="needs_clarification",
            assistant_message=msg,
            missing_fields=missing_fields,
            missing_field_labels=missing_labels,
            draft=merged,
            ai_provider_used=provider_code,
            ai_model_used=model_name,
            used_ai_setting=True,
            expense=None,
        )

    assert merged.title is not None
    assert merged.amount is not None

    note_parts = ["Dicatat lewat Asisten AI Suara Catatan Pengeluaran"]
    if merged.recipient_name:
        note_parts.append(f"Penerima/Vendor: {merged.recipient_name}")
    if merged.notes:
        note_parts.append(merged.notes)

    exp_payload = OperationalExpenseCreate(
        client_request_id=(payload.client_request_id or "").strip() or str(uuid.uuid4()),
        branch_public_id=branch.public_id,
        expense_date=merged.expense_date,
        category_account_code=merged.category_account_code,
        title=merged.title,
        amount=merged.amount,
        payment_method=payload.payment_method,
        notes=" | ".join(note_parts),
        source_module="core" if merged.recipient_public_id else None,
        source_ref_id=merged.recipient_public_id,
    )

    internal_resp = Response()
    saved_expense = create_operational_expense(
        payload=exp_payload,
        request=request,
        response=internal_resp,
        current_user=current_user,
        db=db,
    )

    return VoiceExpenseAgentResponse(
        status="saved",
        assistant_message=(
            f"Berhasil! Pengeluaran '{saved_expense.title}' senilai "
            f"{_format_rupiah_id(saved_expense.amount)} sudah tersimpan ({saved_expense.category_account_code})."
        ),
        missing_fields=[],
        missing_field_labels=[],
        draft=merged,
        ai_provider_used=provider_code,
        ai_model_used=model_name,
        used_ai_setting=True,
        expense=saved_expense,
    )
