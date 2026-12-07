from typing import Dict, Optional, Sequence, Tuple

# Sumber kebenaran tunggal kanonikalisasi jenis pembayaran & pemetaan akun SAK (Python 3.9 strict)

CANONICAL_CASH = "cash"
CANONICAL_TRANSFER = "transfer"
CANONICAL_QRIS = "qris"
CANONICAL_PAYMENT_GATEWAY = "payment_gateway"
CANONICAL_TEMPO = "tempo"
CANONICAL_OTHER = "other"

CANONICAL_LABELS: Dict[str, str] = {
    CANONICAL_CASH: "Tunai",
    CANONICAL_TRANSFER: "Transfer Bank",
    CANONICAL_QRIS: "QRIS",
    CANONICAL_PAYMENT_GATEWAY: "Payment Gateway",
    CANONICAL_TEMPO: "Tempo / DP",
    CANONICAL_OTHER: "Lainnya",
}

_PAYMENT_METHOD_ALIASES: Dict[str, str] = {
    # cash
    "cash": CANONICAL_CASH,
    "tunai": CANONICAL_CASH,
    "kas": CANONICAL_CASH,
    "kas_tunai": CANONICAL_CASH,
    "uang_tunai": CANONICAL_CASH,
    # transfer
    "transfer": CANONICAL_TRANSFER,
    "transfer_bank": CANONICAL_TRANSFER,
    "bank_transfer": CANONICAL_TRANSFER,
    "bank": CANONICAL_TRANSFER,
    "tf": CANONICAL_TRANSFER,
    "wire": CANONICAL_TRANSFER,
    # qris
    "qris": CANONICAL_QRIS,
    "qr": CANONICAL_QRIS,
    "qris_statis": CANONICAL_QRIS,
    "qr_code": CANONICAL_QRIS,
    # payment_gateway
    "payment_gateway": CANONICAL_PAYMENT_GATEWAY,
    "paymentgateway": CANONICAL_PAYMENT_GATEWAY,
    "gateway": CANONICAL_PAYMENT_GATEWAY,
    "pg": CANONICAL_PAYMENT_GATEWAY,
    "online_payment": CANONICAL_PAYMENT_GATEWAY,
    "midtrans": CANONICAL_PAYMENT_GATEWAY,
    "xendit": CANONICAL_PAYMENT_GATEWAY,
    "duitku": CANONICAL_PAYMENT_GATEWAY,
    "tripay": CANONICAL_PAYMENT_GATEWAY,
    "virtual_account": CANONICAL_PAYMENT_GATEWAY,
    "va": CANONICAL_PAYMENT_GATEWAY,
    # tempo
    "tempo": CANONICAL_TEMPO,
    "kasbon": CANONICAL_TEMPO,
    "kredit": CANONICAL_TEMPO,
    "credit": CANONICAL_TEMPO,
    "dp": CANONICAL_TEMPO,
    # other
    "other": CANONICAL_OTHER,
    "lainnya": CANONICAL_OTHER,
    "lain": CANONICAL_OTHER,
    "ewallet": CANONICAL_OTHER,
    "e_wallet": CANONICAL_OTHER,
    "ovo": CANONICAL_OTHER,
    "dana": CANONICAL_OTHER,
    "gopay": CANONICAL_OTHER,
    "shopeepay": CANONICAL_OTHER,
    "linkaja": CANONICAL_OTHER,
}

_DIGITAL_OTHER_HINTS: Tuple[str, ...] = (
    "transfer",
    "bank",
    "qris",
    "qr",
    "gateway",
    "midtrans",
    "xendit",
    "duitku",
    "tripay",
    "virtual account",
    "va ",
    "ovo",
    "dana",
    "gopay",
    "shopeepay",
    "linkaja",
    "ewallet",
    "e-wallet",
)


def _clean_key(raw: Optional[str]) -> str:
    return (raw or "").strip().lower().replace("-", "_").replace(" ", "_")


def normalize_payment_method(
    raw_method: Optional[str],
    *,
    allowed: Optional[Sequence[str]] = None,
    default: Optional[str] = CANONICAL_CASH,
) -> str:
    """Normalisasi variasi/alias penulisan metode bayar ke bentuk kanonik tunggal."""
    cleaned = _clean_key(raw_method)
    if not cleaned:
        if default is not None:
            return default
        raise ValueError("Metode pembayaran wajib dipilih.")

    canonical = _PAYMENT_METHOD_ALIASES.get(cleaned, cleaned)
    if allowed is not None and canonical not in allowed:
        raise ValueError(
            f"Metode pembayaran '{raw_method}' tidak didukung. Pilih salah satu: {', '.join(allowed)}."
        )
    return canonical


def normalize_payment_method_label(
    canonical_method: str, raw_label: Optional[str]
) -> Optional[str]:
    """Pertahankan keterangan tambahan hanya untuk metode 'other' atau 'payment_gateway'."""
    if canonical_method not in (CANONICAL_OTHER, CANONICAL_PAYMENT_GATEWAY):
        return None
    cleaned = (raw_label or "").strip()[:80]
    return cleaned or None


def format_payment_method_label(
    method: Optional[str], custom_label: Optional[str] = None
) -> str:
    """Label bahasa Indonesia seragam untuk UI, jurnal, CSV, dan PDF A4."""
    canonical = normalize_payment_method(method, allowed=None, default=CANONICAL_CASH)
    base = CANONICAL_LABELS.get(canonical, canonical.replace("_", " ").title())
    cleaned_custom = (custom_label or "").strip()
    if canonical in (CANONICAL_OTHER, CANONICAL_PAYMENT_GATEWAY) and cleaned_custom:
        return f"{base} ({cleaned_custom})"
    return base


def resolve_sak_cash_bank_code(
    payment_method: Optional[str],
    *,
    payment_account_id: Optional[int] = None,
    dp_payment_channel: Optional[str] = None,
    custom_label: Optional[str] = None,
    raw_method_hint: Optional[str] = None,
) -> str:
    """
    Petakan metode pembayaran kanonik ke akun SAK yang konsisten:
    - 1101 (Kas): Tunai / Kas fisik
    - 1102 (Bank / QRIS): Transfer Bank, QRIS, Payment Gateway, DP non-tunai, maupun Lainnya digital/rekening
    """
    canonical = normalize_payment_method(payment_method, allowed=None, default=CANONICAL_CASH)
    if canonical == CANONICAL_CASH:
        return "1101"
    if canonical in (CANONICAL_TRANSFER, CANONICAL_QRIS, CANONICAL_PAYMENT_GATEWAY):
        return "1102"
    if canonical == CANONICAL_TEMPO:
        channel = normalize_payment_method(
            dp_payment_channel, allowed=None, default=CANONICAL_CASH
        )
        if channel in (CANONICAL_TRANSFER, CANONICAL_QRIS, CANONICAL_PAYMENT_GATEWAY) or (
            payment_account_id is not None
        ):
            return "1102"
        return "1101"
    if canonical == CANONICAL_OTHER:
        if payment_account_id is not None:
            return "1102"
        hint_text = f"{custom_label or ''} {raw_method_hint or ''}".strip().lower()
        if any(tok in hint_text for tok in _DIGITAL_OTHER_HINTS):
            return "1102"
        return "1101"
    raise ValueError(f"Metode pembayaran tidak dikenali untuk pemetaan SAK: {payment_method}")
