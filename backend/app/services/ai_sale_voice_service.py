import json
import re
import uuid
from decimal import Decimal, InvalidOperation, ROUND_CEILING, ROUND_HALF_UP
from difflib import SequenceMatcher
from typing import Any, Dict, List, Optional, Tuple

from fastapi import HTTPException, Request, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.customer_recurring import Customer
from app.models.user import User
from app.schemas.ai_sale_voice_schema import (
    MONEY_QUANT,
    VoiceSaleAgentRequest,
    VoiceSaleAgentResponse,
    VoiceSaleDraftState,
    VoiceSaleFieldKey,
    VoiceSaleStatusResponse,
)
from app.schemas.pos_schema import PosSaleCreate, PosSaleItemCreate
from app.services.ai_recap_service import (
    _call_external_llm,
    _extract_json_dict,
    resolve_tenant_ai_credentials,
)
from app.services.customer_service import GENERIC_BUYER_NAMES
from app.services.pos_finance_helpers import (
    get_user_can_view_cost,
    require_user_tenant_id,
    resolve_tenant_branch,
)

_ANTI_LOSS_MULTIPLIER = Decimal("1.02")
DEFAULT_VOICE_CUSTOMER_NAME = "Walk-in Customer"
CUSTOMER_MATCH_SIMILARITY_THRESHOLD = 0.80
_VOICE_HONORIFIC_TOKENS = frozenset(
    {
        "pak",
        "bapak",
        "bp",
        "bpk",
        "bu",
        "ibu",
        "mas",
        "mbak",
        "mba",
        "cak",
        "ning",
        "om",
        "tante",
        "bang",
        "abang",
        "kak",
        "kakak",
        "koh",
        "ko",
        "ci",
        "cik",
        "h",
        "hj",
        "dr",
        "drs",
        "ir",
    }
)
_FIELD_LABELS_ID: Dict[VoiceSaleFieldKey, str] = {
    "customer_name": "nama pembeli",
    "item_name": "nama item",
    "qty": "jumlah item",
    "unit_hpp": "HPP",
    "unit_price": "harga jual",
}

_UNIT_MULTIPLIERS: Dict[str, Decimal] = {
    "ribu": Decimal("1000"),
    "rb": Decimal("1000"),
    "k": Decimal("1000"),
    "juta": Decimal("1000000"),
    "jt": Decimal("1000000"),
    "miliar": Decimal("1000000000"),
}


def _q2(val: Decimal) -> Decimal:
    return val.quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)


def _format_rupiah_id(amount: Decimal) -> str:
    whole = _q2(amount).quantize(Decimal("1"), rounding=ROUND_HALF_UP)
    return f"Rp {int(whole):,}".replace(",", ".")


def _parse_indonesian_decimal(raw_val: Any) -> Optional[Decimal]:
    """Konversi teks/angka Indonesia ('150 ribu', '1,5 juta', 'Rp 250.000', '3') ke Decimal(18,2)."""
    if raw_val is None or isinstance(raw_val, bool):
        return None
    if isinstance(raw_val, Decimal):
        return _q2(raw_val)
    if isinstance(raw_val, int):
        return _q2(Decimal(raw_val))

    text = str(raw_val).strip().lower()
    if not text:
        return None

    text = text.replace("rp", "").replace("idr", "").strip()
    multiplier = Decimal("1")
    for unit_word, unit_mult in _UNIT_MULTIPLIERS.items():
        pat = rf"(?:^|\s|\d){re.escape(unit_word)}\b"
        if re.search(pat, text):
            multiplier = unit_mult
            text = re.sub(rf"\s*{re.escape(unit_word)}\b", "", text).strip()
            break

    num_token_match = re.search(r"[-+]?\d[\d.,]*", text)
    if not num_token_match:
        return None
    num_str = num_token_match.group(0)

    if "." in num_str and "," in num_str:
        if num_str.rfind(",") > num_str.rfind("."):
            num_str = num_str.replace(".", "").replace(",", ".")
        else:
            num_str = num_str.replace(",", "")
    elif "." in num_str:
        parts = num_str.split(".")
        if len(parts) > 2 or (len(parts) == 2 and len(parts[1]) == 3 and multiplier == Decimal("1")):
            num_str = num_str.replace(".", "")
    elif "," in num_str:
        parts = num_str.split(",")
        if len(parts) > 2 or (len(parts) == 2 and len(parts[1]) == 3 and multiplier == Decimal("1")):
            num_str = num_str.replace(",", "")
        else:
            num_str = num_str.replace(",", ".")

    try:
        dec = Decimal(num_str) * multiplier
    except InvalidOperation:
        return None
    if not dec.is_finite():
        return None
    return _q2(dec)


def _clean_text_field(raw_val: Any, max_len: int) -> Optional[str]:
    if raw_val is None or isinstance(raw_val, (bool, dict, list)):
        return None
    cleaned = re.sub(r"\s+", " ", str(raw_val)).strip(" .,:;-")
    if not cleaned or cleaned.lower() in {"null", "none", "kosong", "-", "n/a"}:
        return None
    return cleaned[:max_len]


def _parse_voice_fields_deterministic(utterance: str) -> Dict[str, Any]:
    """Ekstraktor deterministik bahasa Indonesia sebagai pengaman hasil LLM."""
    text = re.sub(r"\s+", " ", (utterance or "").strip())
    extracted: Dict[str, Any] = {}
    if not text:
        return extracted

    cust_patterns = (
        r"\b(?:pembeli|pelanggan|customer|atas nama|untuk(?:\s+pembeli)?|ke)\s*(?:nya|adalah|:)?\s*([A-Za-z0-9' ._-]{2,60}?)(?=\s*(?:,|;|\bbeli\b|\bmembeli\b|\bitem\b|\bproduk\b|\bbarang\b|\bjumlah\b|\bqty\b|\bhpp\b|\bmodal\b|\bharga\b|$))",
        r"\bnama\s*(?:pembeli|pelanggan)?\s*(?:nya|adalah|:)?\s*([A-Za-z0-9' ._-]{2,60}?)(?=\s*(?:,|;|\bbeli\b|\bmembeli\b|\bitem\b|\bproduk\b|\bbarang\b|\bjumlah\b|\bqty\b|\bhpp\b|\bmodal\b|\bharga\b|$))",
        r"^\s*(?!catat\b|tolong\b|penjualan\b|jual\b|terjual\b|saya\b|aku\b|admin\b)([A-Za-z][A-Za-z0-9' ._-]{1,50}?)\s+(?:beli|membeli|ambil|order|pesan)\b",
    )
    for pat in cust_patterns:
        m = re.search(pat, text, flags=re.IGNORECASE)
        if m:
            cand = _clean_text_field(m.group(1), 120)
            if cand and cand.lower() not in {"item", "produk", "barang"}:
                extracted["customer_name"] = cand
                break

    item_patterns = (
        r"\b(?:nama\s+item|item|produk|barang|beli|membeli)\b\s*(?:nya|adalah|:)?\s*([A-Za-z0-9' ._+/\-]{2,80}?)(?=\s*(?:,|;|\bjumlah\b|\bqty\b|\bsebanyak\b|\bhpp\b|\bmodal\b|\bharga\b|\d+\s*(?:pcs|ekor|buah|unit|pack|dus|box|kg)\b|$))",
        r"^\s*(?:tolong\s+catat\s+|catat\s+|penjualan\s+|jual\s+|terjual\s+)?(?!hpp\b|modal\b|harga\b|pembeli\b|pelanggan\b|customer\b)([A-Za-z][A-Za-z0-9' ._+/\-]{1,70}?)(?=\s*(?:,|;|\bjumlah\b|\bqty\b|\bsebanyak\b|\d+\s*(?:pcs|ekor|buah|unit|pack|dus|box|botol|kg)\b))",
    )
    for pat in item_patterns:
        m = re.search(pat, text, flags=re.IGNORECASE)
        if m:
            cand = _clean_text_field(m.group(1), 150)
            if cand and not re.fullmatch(r"\d+(?:[.,]\d+)?", cand):
                extracted["item_name"] = cand
                break

    qty_patterns = (
        r"\b(?:jumlah\s*(?:item)?|qty|sebanyak)\b\s*(?:nya|adalah|:)?\s*(\d+(?:[.,]\d+)?)",
        r"\b(\d+(?:[.,]\d+)?)\s*(?:pcs|ekor|buah|unit|pack|dus|box|botol|kg)\b",
    )
    for pat in qty_patterns:
        m = re.search(pat, text, flags=re.IGNORECASE)
        if m:
            q = _parse_indonesian_decimal(m.group(1))
            if q is not None and q > Decimal("0.00"):
                extracted["qty"] = q
                break

    hpp_match = re.search(
        r"\b(?:hpp|harga\s+modal|modal)\b\s*(?:nya|per\s*item|satuan|adalah|:)?\s*((?:rp\.?\s*)?\d[\d.,]*(?:\s*(?:ribu|rb|k|juta|jt))?)",
        text,
        flags=re.IGNORECASE,
    )
    if hpp_match:
        h = _parse_indonesian_decimal(hpp_match.group(1))
        if h is not None and h >= Decimal("0.00"):
            extracted["unit_hpp"] = h

    price_match = re.search(
        r"\b(?:harga\s+jual|dijual|jualnya|jual)\b\s*(?:nya|per\s*item|satuan|adalah|:)?\s*((?:rp\.?\s*)?\d[\d.,]*(?:\s*(?:ribu|rb|k|juta|jt))?)",
        text,
        flags=re.IGNORECASE,
    )
    if price_match:
        p = _parse_indonesian_decimal(price_match.group(1))
        if p is not None and p > Decimal("0.00"):
            extracted["unit_price"] = p

    return extracted


def _build_voice_extraction_prompt(
    *,
    utterance: str,
    draft: VoiceSaleDraftState,
    history: List[Dict[str, str]],
) -> str:
    draft_dict = {
        "customer_name": draft.customer_name,
        "item_name": draft.item_name,
        "qty": str(draft.qty) if draft.qty is not None else None,
        "unit_hpp": str(draft.unit_hpp) if draft.unit_hpp is not None else None,
        "unit_price": str(draft.unit_price) if draft.unit_price is not None else None,
    }
    history_json = json.dumps(history[-6:], ensure_ascii=False)
    draft_json = json.dumps(draft_dict, ensure_ascii=False)
    return (
        "Kamu adalah asisten input suara Penjualan Hari Ini Niatra untuk admin/petani awam.\n"
        "Tugasmu HANYA mengekstrak & menggabungkan 5 data wajib berikut ke JSON:\n"
        "1. customer_name (nama pembeli/pelanggan)\n"
        "2. item_name (nama item yang dijual)\n"
        "3. qty (jumlah item sebagai string desimal, contoh '3.00')\n"
        "4. unit_hpp (HPP / modal per item dalam rupiah, contoh '80000.00')\n"
        "5. unit_price (harga jual per item dalam rupiah, contoh '120000.00')\n\n"
        "ATURAN KETAT:\n"
        "- Pertahankan nilai pada draft saat ini kecuali perintah suara baru menambah atau meralatnya.\n"
        "- Jika nama pembeli tidak disebut oleh user, isi customer_name dengan null (sistem otomatis memakai 'Walk-in Customer').\n"
        "- Jika draft saat ini customer_name = 'Walk-in Customer' dan ucapan admin terbaru menyebut nama pembeli asli, ganti customer_name dengan nama pembeli tersebut.\n"
        "- JANGAN pernah mengarang angka atau nama orang jika tidak disebut user; isi null jika belum disebut.\n"
        "- DILARANG menanyakan atau meminta data lain di luar 5 data wajib tersebut (jangan tanya ongkir, metode bayar, alamat, WA, pajak, diskon, atau tanggal).\n"
        "- Balas HANYA JSON valid dengan format persis:\n"
        '{"customer_name": null, "item_name": null, "qty": null, "unit_hpp": null, "unit_price": null}\n\n'
        f"Draft saat ini: {draft_json}\n"
        f"Riwayat singkat: {history_json}\n"
        f"Ucapan admin terbaru: {utterance}\n"
    )


def _merge_draft_from_sources(
    *,
    base_draft: VoiceSaleDraftState,
    llm_payload: Optional[Dict[str, Any]],
    fallback_payload: Dict[str, Any],
) -> VoiceSaleDraftState:
    merged_cust = base_draft.customer_name
    merged_item = base_draft.item_name
    merged_qty = base_draft.qty
    merged_hpp = base_draft.unit_hpp
    merged_price = base_draft.unit_price

    if isinstance(llm_payload, dict):
        c_llm = _clean_text_field(llm_payload.get("customer_name"), 120)
        if c_llm is not None and c_llm.lower() != DEFAULT_VOICE_CUSTOMER_NAME.lower():
            merged_cust = c_llm
        i_llm = _clean_text_field(llm_payload.get("item_name"), 150)
        if i_llm is not None:
            merged_item = i_llm
        q_llm = _parse_indonesian_decimal(llm_payload.get("qty"))
        if q_llm is not None and q_llm > Decimal("0.00"):
            merged_qty = q_llm
        h_llm = _parse_indonesian_decimal(llm_payload.get("unit_hpp"))
        if h_llm is not None and h_llm >= Decimal("0.00"):
            merged_hpp = h_llm
        p_llm = _parse_indonesian_decimal(llm_payload.get("unit_price"))
        if p_llm is not None and p_llm > Decimal("0.00"):
            merged_price = p_llm

    allow_override = llm_payload is None
    is_default_walkin = (merged_cust or "").strip().lower() == DEFAULT_VOICE_CUSTOMER_NAME.lower()
    if (allow_override or merged_cust is None or is_default_walkin) and fallback_payload.get(
        "customer_name"
    ):
        merged_cust = str(fallback_payload["customer_name"])
    if (allow_override or merged_item is None) and fallback_payload.get("item_name"):
        merged_item = str(fallback_payload["item_name"])
    if (allow_override or merged_qty is None) and fallback_payload.get("qty") is not None:
        merged_qty = fallback_payload["qty"]
    if (allow_override or merged_hpp is None) and fallback_payload.get("unit_hpp") is not None:
        merged_hpp = fallback_payload["unit_hpp"]
    if (allow_override or merged_price is None) and fallback_payload.get("unit_price") is not None:
        merged_price = fallback_payload["unit_price"]

    return VoiceSaleDraftState(
        customer_name=merged_cust,
        customer_public_id=base_draft.customer_public_id,
        customer_matched=base_draft.customer_matched,
        customer_similarity_pct=base_draft.customer_similarity_pct,
        item_name=merged_item,
        qty=merged_qty,
        unit_hpp=merged_hpp,
        unit_price=merged_price,
    )


def _normalize_name_for_similarity(raw_name: Optional[str]) -> Tuple[str, str]:
    """Rapikan huruf kecil/tanda baca dan siapkan versi tanpa sapaan umum (pak/bu/mas/mbak/cak/ning)."""
    cleaned = re.sub(r"[^a-z0-9\s]", " ", (raw_name or "").strip().lower())
    tokens = [tok for tok in cleaned.split() if tok]
    if not tokens:
        return "", ""
    full_norm = " ".join(tokens)
    stripped_tokens = [tok for tok in tokens if tok not in _VOICE_HONORIFIC_TOKENS]
    if not stripped_tokens:
        stripped_tokens = tokens
    return full_norm, " ".join(stripped_tokens)


def _compute_name_similarity_ratio(spoken_name: str, candidate_name: str) -> float:
    """Hitung rasio kemiripan nama (~0.00-1.00) dengan prioritas kecocokan kata & karakter."""
    q_full, q_core = _normalize_name_for_similarity(spoken_name)
    c_full, c_core = _normalize_name_for_similarity(candidate_name)
    if not q_core or not c_core:
        return 0.0
    if q_full == c_full or q_core == c_core:
        return 1.0
    if len(q_core) < 3 or len(c_core) < 3:
        return 0.0

    ratio_full = SequenceMatcher(None, q_full, c_full).ratio()
    ratio_core = SequenceMatcher(None, q_core, c_core).ratio()
    q_sorted = " ".join(sorted(q_core.split()))
    c_sorted = " ".join(sorted(c_core.split()))
    ratio_sorted = SequenceMatcher(None, q_sorted, c_sorted).ratio()
    return max(ratio_full, ratio_core, ratio_sorted)


def _resolve_tenant_customer_match(
    db: Session,
    *,
    tenant_id: str,
    spoken_customer: Optional[str],
) -> Tuple[str, Optional[str], bool, Optional[int]]:
    """
    Cocokkan nama pembeli hasil ekstraksi ke master pelanggan milik tenant (~80%-90%+).
    Jika nama tidak disebut -> tetap DEFAULT_VOICE_CUSTOMER_NAME ('Walk-in Customer').
    Jika ada pelanggan database >= 80% mirip -> pilih skor tertinggi dan ganti nama ke nama database.
    """
    clean_spoken = _clean_text_field(spoken_customer, 120)
    if not clean_spoken:
        return DEFAULT_VOICE_CUSTOMER_NAME, None, False, None

    norm_lower = " ".join(clean_spoken.lower().split())
    if (
        norm_lower == DEFAULT_VOICE_CUSTOMER_NAME.lower()
        or norm_lower in GENERIC_BUYER_NAMES
    ):
        return DEFAULT_VOICE_CUSTOMER_NAME, None, False, None

    tenant_customers = (
        db.execute(
            select(Customer)
            .where(Customer.tenant_id == tenant_id)
            .order_by(Customer.is_active.desc(), Customer.id.asc())
        )
        .scalars()
        .all()
    )

    best_cust: Optional[Customer] = None
    best_score: float = 0.0
    for cust in tenant_customers:
        score = _compute_name_similarity_ratio(clean_spoken, cust.name)
        if cust.company_name:
            comp_score = _compute_name_similarity_ratio(clean_spoken, cust.company_name)
            if comp_score > score:
                score = comp_score
        if score >= CUSTOMER_MATCH_SIMILARITY_THRESHOLD:
            if score > best_score or (
                abs(score - best_score) < 1e-6
                and best_cust is not None
                and cust.is_active
                and not best_cust.is_active
            ):
                best_score = score
                best_cust = cust

    if best_cust is not None:
        pct = min(100, max(80, int(round(best_score * 100))))
        return best_cust.name, best_cust.public_id, True, pct

    return clean_spoken, None, False, None


def _compute_missing_required(draft: VoiceSaleDraftState) -> Tuple[List[VoiceSaleFieldKey], List[str]]:
    missing: List[VoiceSaleFieldKey] = []
    if not draft.customer_name:
        missing.append("customer_name")
    if not draft.item_name:
        missing.append("item_name")
    if draft.qty is None or draft.qty <= Decimal("0.00"):
        missing.append("qty")
    if draft.unit_hpp is None or draft.unit_hpp < Decimal("0.00"):
        missing.append("unit_hpp")
    if draft.unit_price is None or draft.unit_price <= Decimal("0.00"):
        missing.append("unit_price")
    labels = [_FIELD_LABELS_ID[k] for k in missing]
    return missing, labels


def _format_missing_question(
    draft: VoiceSaleDraftState,
    labels: List[str],
) -> str:
    captured_parts: List[str] = []
    if draft.customer_name:
        if draft.customer_matched and draft.customer_similarity_pct is not None:
            captured_parts.append(
                f"pembeli {draft.customer_name} (cocok data pelanggan {draft.customer_similarity_pct}%)"
            )
        else:
            captured_parts.append(f"pembeli {draft.customer_name}")
    if draft.item_name:
        qty_txt = (
            f" ({int(draft.qty)}x)"
            if draft.qty is not None and draft.qty == draft.qty.to_integral_value()
            else (f" ({draft.qty})" if draft.qty is not None else "")
        )
        captured_parts.append(f"item {draft.item_name}{qty_txt}")
    if draft.unit_hpp is not None:
        captured_parts.append(f"HPP {_format_rupiah_id(draft.unit_hpp)}")
    if draft.unit_price is not None:
        captured_parts.append(f"harga jual {_format_rupiah_id(draft.unit_price)}")

    if len(labels) == 1:
        asked = labels[0]
    elif len(labels) == 2:
        asked = f"{labels[0]} dan {labels[1]}"
    else:
        asked = ", ".join(labels[:-1]) + f", dan {labels[-1]}"

    if captured_parts:
        summary = ", ".join(captured_parts)
        return f"Baik, sudah dicatat {summary}. Tinggal sebutkan {asked} ya."
    return f"Silakan sebutkan {asked} untuk mencatat penjualan hari ini."


def get_voice_sale_status(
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


def process_voice_sale_turn(
    db: Session,
    *,
    payload: VoiceSaleAgentRequest,
    request: Request,
    current_user: User,
) -> VoiceSaleAgentResponse:
    """
    Proses satu giliran suara admin Wizard Penjualan Hari Ini:
    1) Ambil konfigurasi AI dari Pengaturan outlet/vendor aktif (terisolasi tenant_id).
    2) Ekstrak hanya 5 data wajib (`nama pembeli`, `nama item`, `jumlah item`, `HPP`, `harga jual`).
    3) Bila belum lengkap -> kembalikan `needs_clarification` (tanpa menanyakan field opsional).
    4) Bila lengkap -> simpan otomatis ke transaksi POS / stok / SAK atomik dan kembalikan `saved`.
    """
    from app.controllers.pos_controller import create_pos_sale

    tenant_id = require_user_tenant_id(current_user)
    branch = resolve_tenant_branch(db, tenant_id, current_user, payload.branch_public_id)
    can_view_cost = get_user_can_view_cost(db, current_user, "pos")

    is_connected, provider_code, model_name, api_key, conn_msg = resolve_tenant_ai_credentials(
        db, tenant_id
    )
    if not is_connected or not api_key or not provider_code:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=conn_msg,
        )

    history_dicts = [{"role": t.role, "text": t.text} for t in payload.history]
    prompt = _build_voice_extraction_prompt(
        utterance=payload.utterance,
        draft=payload.draft,
        history=history_dicts,
    )
    llm_parsed: Optional[Dict[str, Any]] = None
    try:
        raw_llm_text = _call_external_llm(
            provider_code=provider_code,
            model_name=model_name or "",
            api_key=api_key,
            prompt=prompt,
        )
        llm_parsed = _extract_json_dict(raw_llm_text)
    except Exception:
        llm_parsed = None

    fallback_parsed = _parse_voice_fields_deterministic(payload.utterance)
    merged_draft = _merge_draft_from_sources(
        base_draft=payload.draft,
        llm_payload=llm_parsed,
        fallback_payload=fallback_parsed,
    )
    resolved_cust_name, matched_cust_pub_id, cust_matched, cust_sim_pct = (
        _resolve_tenant_customer_match(
            db,
            tenant_id=tenant_id,
            spoken_customer=merged_draft.customer_name,
        )
    )
    merged_draft = VoiceSaleDraftState(
        customer_name=resolved_cust_name,
        customer_public_id=matched_cust_pub_id,
        customer_matched=cust_matched,
        customer_similarity_pct=cust_sim_pct,
        item_name=merged_draft.item_name,
        qty=merged_draft.qty,
        unit_hpp=merged_draft.unit_hpp,
        unit_price=merged_draft.unit_price,
    )

    missing_fields, missing_labels = _compute_missing_required(merged_draft)
    est_qty = merged_draft.qty or Decimal("0.00")
    est_hpp = merged_draft.unit_hpp or Decimal("0.00")
    est_price = merged_draft.unit_price or Decimal("0.00")
    total_amount_est = _q2(est_qty * est_price)
    total_hpp_est = _q2(est_qty * est_hpp) if can_view_cost else Decimal("0.00")

    if missing_fields:
        return VoiceSaleAgentResponse(
            status="needs_clarification",
            assistant_message=_format_missing_question(merged_draft, missing_labels),
            missing_fields=missing_fields,
            missing_field_labels=missing_labels,
            draft=merged_draft,
            total_amount=total_amount_est,
            total_hpp=total_hpp_est,
            ai_provider_used=provider_code,
            ai_model_used=model_name,
            used_ai_setting=True,
            sale=None,
        )

    assert merged_draft.customer_name is not None
    assert merged_draft.item_name is not None
    assert merged_draft.qty is not None
    assert merged_draft.unit_hpp is not None
    assert merged_draft.unit_price is not None

    if (
        merged_draft.qty != merged_draft.qty.to_integral_value()
        or merged_draft.qty < Decimal("1.00")
    ):
        return VoiceSaleAgentResponse(
            status="needs_clarification",
            assistant_message="Jumlah item harus angka bulat minimal 1 (misal 1, 2, atau 5). Berapa jumlah itemnya?",
            missing_fields=["qty"],
            missing_field_labels=[_FIELD_LABELS_ID["qty"]],
            draft=VoiceSaleDraftState(
                customer_name=merged_draft.customer_name,
                customer_public_id=merged_draft.customer_public_id,
                customer_matched=merged_draft.customer_matched,
                customer_similarity_pct=merged_draft.customer_similarity_pct,
                item_name=merged_draft.item_name,
                qty=None,
                unit_hpp=merged_draft.unit_hpp,
                unit_price=merged_draft.unit_price,
            ),
            total_amount=Decimal("0.00"),
            total_hpp=Decimal("0.00"),
            ai_provider_used=provider_code,
            ai_model_used=model_name,
            used_ai_setting=True,
            sale=None,
        )

    if merged_draft.unit_hpp > Decimal("0.00"):
        min_safe_price = (merged_draft.unit_hpp * _ANTI_LOSS_MULTIPLIER).quantize(
            MONEY_QUANT, rounding=ROUND_CEILING
        )
        if merged_draft.unit_price < min_safe_price:
            return VoiceSaleAgentResponse(
                status="needs_clarification",
                assistant_message=(
                    f"Harga jual terlalu rendah di bawah batas aman HPP. "
                    f"Minimal harga jual {_format_rupiah_id(min_safe_price) if can_view_cost else 'di atas HPP'}. "
                    f"Berapa harga jual per itemnya?"
                ),
                missing_fields=["unit_price"],
                missing_field_labels=[_FIELD_LABELS_ID["unit_price"]],
                draft=VoiceSaleDraftState(
                    customer_name=merged_draft.customer_name,
                    customer_public_id=merged_draft.customer_public_id,
                    customer_matched=merged_draft.customer_matched,
                    customer_similarity_pct=merged_draft.customer_similarity_pct,
                    item_name=merged_draft.item_name,
                    qty=merged_draft.qty,
                    unit_hpp=merged_draft.unit_hpp,
                    unit_price=None,
                ),
                total_amount=Decimal("0.00"),
                total_hpp=total_hpp_est,
                ai_provider_used=provider_code,
                ai_model_used=model_name,
                used_ai_setting=True,
                sale=None,
            )

    qty_int = int(merged_draft.qty.to_integral_value())
    pos_payload = PosSaleCreate(
        client_request_id=(payload.client_request_id or "").strip() or str(uuid.uuid4()),
        branch_public_id=branch.public_id,
        customer_public_id=merged_draft.customer_public_id,
        customer_name=merged_draft.customer_name,
        payment_method=payload.payment_method,
        notes="Dicatat lewat Asisten AI Suara Penjualan Hari Ini",
        items=[
            PosSaleItemCreate(
                source_mode="direct",
                item_name=merged_draft.item_name,
                qty=qty_int,
                unit_hpp=merged_draft.unit_hpp,
                unit_price=merged_draft.unit_price,
                use_existing_stock=False,
            )
        ],
    )

    internal_resp = Response()
    saved_sale = create_pos_sale(
        payload=pos_payload,
        request=request,
        response=internal_resp,
        current_user=current_user,
        db=db,
    )

    saved_total_amount = _q2(Decimal(str(saved_sale.grand_total)))
    saved_total_hpp = (
        _q2(Decimal(str(saved_sale.total_hpp)))
        if (can_view_cost and saved_sale.total_hpp is not None)
        else Decimal("0.00")
    )
    return VoiceSaleAgentResponse(
        status="saved",
        assistant_message=(
            f"Berhasil! Penjualan {saved_sale.items[0].item_name} ({qty_int}x) "
            f"untuk {saved_sale.customer_name} senilai {_format_rupiah_id(saved_total_amount)} "
            f"sudah tersimpan ({saved_sale.invoice_number})."
        ),
        missing_fields=[],
        missing_field_labels=[],
        draft=merged_draft,
        total_amount=saved_total_amount,
        total_hpp=saved_total_hpp,
        ai_provider_used=provider_code,
        ai_model_used=model_name,
        used_ai_setting=True,
        sale=saved_sale,
    )
