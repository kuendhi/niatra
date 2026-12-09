import re
from datetime import date, datetime
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from typing import Any, Dict, List, Optional, Sequence, Tuple, Union

from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from app.models.accounting import ChartOfAccount, JournalEntry, JournalLine
from app.models.core_operations import (
    InventoryMovement,
    OperationalExpense,
    OperationalIncome,
    ReceivablePayment,
    SalesItem,
    SalesTransaction,
    TaxRecord,
)
from app.models.customer_recurring import RecurringInvoice
from app.models.koi_item import KoiItem
from app.models.pond_warehouse import PondWarehouse
from app.models.stock_opname import StockOpnameItem, StockOpnameSession
from app.services.inventory_service import get_or_create_default_warehouse
from app.services.payment_method_service import resolve_sak_cash_bank_code

ZERO_MONEY = Decimal("0.00")
MONEY_QUANT = Decimal("0.01")
JOURNAL_NUMBER_PATTERN = re.compile(r"^JRN-\d{8}-\d{4,}$")

# Akun standar SAK otomatis per tenant (idempoten, aman ditambah tanpa menimpa akun existing)
STANDARD_SAK_COA: List[Tuple[str, str, str, str]] = [
    ("1101", "Kas", "asset", "debit"),
    ("1102", "Bank / QRIS", "asset", "debit"),
    ("1103", "Piutang Usaha", "asset", "debit"),
    ("1104", "Persediaan Barang & Ikan", "asset", "debit"),
    ("2101", "Utang Usaha", "liability", "credit"),
    ("2102", "Utang PPN Keluaran", "liability", "credit"),
    ("2103", "Titipan Ongkir (Pass-Through)", "liability", "credit"),
    ("2104", "Titipan / Uang Muka Pelanggan", "liability", "credit"),
    ("3101", "Modal Pemilik", "equity", "credit"),
    ("4101", "Pendapatan Penjualan", "revenue", "credit"),
    ("4102", "Pendapatan Packing & Kemasan", "revenue", "credit"),
    ("4103", "Pendapatan Jasa & Perawatan", "revenue", "credit"),
    ("4104", "Pendapatan Komisi, Lelang & Kontes", "revenue", "credit"),
    ("4105", "Pendapatan Penjualan Non-Kasir", "revenue", "credit"),
    ("4109", "Pendapatan Lain-Lain", "revenue", "credit"),
    ("5101", "Harga Pokok Penjualan (HPP)", "cogs", "debit"),
    ("6101", "Beban Operasional Umum", "expense", "debit"),
    ("6102", "Beban Pakan & Perawatan", "expense", "debit"),
    ("6103", "Beban Gaji & Komisi", "expense", "debit"),
    ("6104", "Beban Packing & Kemasan", "expense", "debit"),
    ("6105", "Beban Ongkos Kirim / Ekspedisi", "expense", "debit"),
    ("6106", "Beban Listrik, Air & Utilitas", "expense", "debit"),
    ("6107", "Beban Obat, Karantina & Kesehatan", "expense", "debit"),
    ("6108", "Beban Pemasaran, Kontes & Promosi", "expense", "debit"),
    ("6109", "Beban Pajak & PPh Final UMKM", "expense", "debit"),
]

ALLOWED_EXPENSE_CATEGORY_CODES: Tuple[str, ...] = (
    "6101",
    "6102",
    "6103",
    "6104",
    "6105",
    "6106",
    "6107",
    "6108",
    "2103",
)

ALLOWED_INCOME_CATEGORY_CODES: Tuple[str, ...] = (
    "4103",
    "4104",
    "4105",
    "4109",
    "3101",
)

NON_POS_REVENUE_CODES: Tuple[str, ...] = (
    "4103",
    "4104",
    "4105",
    "4109",
)

RECURRING_EXPENSE_CODES: Tuple[str, ...] = (
    "6101",
    "6102",
    "6103",
    "6104",
    "6105",
    "6106",
    "6107",
    "6108",
)

FINANCE_CATEGORY_CATALOG: Dict[str, Dict[str, str]] = {
    "6101": {
        "friendly_name": "Operasional Umum",
        "sak_note": "Masuk Beban Operasional (mengurangi Laba Bersih SAK).",
    },
    "6102": {
        "friendly_name": "Pakan & Perawatan Kolam",
        "sak_note": "Masuk Beban Pakan & Kolam (mengurangi Laba Bersih SAK).",
    },
    "6103": {
        "friendly_name": "Gaji & Komisi Karyawan",
        "sak_note": "Masuk Beban Gaji (mengurangi Laba Bersih SAK).",
    },
    "6104": {
        "friendly_name": "Packing & Kemasan",
        "sak_note": "Biaya plastik, oksigen, kardus, & box styrofoam (mengurangi Laba Bersih SAK).",
    },
    "6105": {
        "friendly_name": "Ongkos Kirim / Ekspedisi",
        "sak_note": "Biaya kirim ditanggung farm/vendor (mengurangi Laba Bersih SAK).",
    },
    "6106": {
        "friendly_name": "Listrik, Air & Utilitas",
        "sak_note": "Listrik pompa, aerator, air, & internet farm (mengurangi Laba Bersih SAK).",
    },
    "6107": {
        "friendly_name": "Obat, Karantina & Kesehatan",
        "sak_note": "Obat ikan, garam, & perawatan karantina (mengurangi Laba Bersih SAK).",
    },
    "6108": {
        "friendly_name": "Pemasaran, Kontes & Promosi",
        "sak_note": "Biaya pendaftaran kontes, iklan, & promosi (mengurangi Laba Bersih SAK).",
    },
    "2103": {
        "friendly_name": "Setor Titipan Ongkir Ekspedisi",
        "sak_note": "Mengurangi saldo Utang Titipan Ongkir (bukan beban Laba Rugi).",
    },
    "4103": {
        "friendly_name": "Jasa, Perawatan & Tagihan Langsung",
        "sak_note": "Pendapatan jasa kolam/karantina/keeping serta tagihan & kuitansi langsung non-barang (masuk Pendapatan Usaha Laba Rugi & Omzet Pajak).",
    },
    "4104": {
        "friendly_name": "Komisi, Lelang & Kontes",
        "sak_note": "Hadiah kontes, komisi makelar, & fee lelang (masuk Laba Rugi & Omzet Pajak).",
    },
    "4105": {
        "friendly_name": "Penjualan Barang Non-Kasir",
        "sak_note": "Penjualan barang/ikan langsung di luar nota kasir POS & tagihan jasa 4103 (masuk Pendapatan Usaha Laba Rugi & Omzet Pajak).",
    },
    "4109": {
        "friendly_name": "Pendapatan Lain-Lain (Non-Operasional)",
        "sak_note": "Pemasukan non-operasional di luar usaha utama (disajikan terpisah pada kelompok Pendapatan/Beban Lain-Lain setelah Laba Usaha).",
    },
    "3101": {
        "friendly_name": "Tambahan Modal Pemilik",
        "sak_note": "Menambah Kas/Bank & Modal Pemilik di Neraca (BUKAN omzet Laba Rugi/Pajak).",
    },
}


def to_decimal(value: Union[Decimal, int, str]) -> Decimal:
    """Konversi nominal uang ke Decimal(18,2) secara ketat (dilarang float/bool)."""
    if isinstance(value, (bool, float)):
        raise TypeError("Nominal keuangan dilarang menggunakan tipe float atau bool; wajib Decimal.")
    try:
        dec = value if isinstance(value, Decimal) else Decimal(str(value).strip())
    except (InvalidOperation, ValueError) as exc:
        raise ValueError(f"Nominal keuangan tidak valid: {value}") from exc
    if not dec.is_finite():
        raise ValueError(f"Nominal keuangan harus bernilai hingga (finite): {value}")
    return dec.quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)


def format_compact_items_summary(
    names: Sequence[Optional[str]],
    *,
    max_len: int = 48,
) -> Optional[str]:
    """Ringkas daftar nama item terjual agar rapi & kompak di HP maupun PDF A4."""
    unique_names: List[str] = []
    seen_lower: set = set()
    for raw in names:
        cleaned = " ".join(str(raw or "").split())
        if not cleaned:
            continue
        key = cleaned.lower()
        if key in seen_lower:
            continue
        seen_lower.add(key)
        unique_names.append(cleaned)

    if not unique_names:
        return None
    if len(unique_names) == 1:
        single = unique_names[0]
        if len(single) <= max_len:
            return single
        cut = max(5, max_len - 3)
        return f"{single[:cut].rstrip()}..."
    if len(unique_names) == 2:
        combined = f"{unique_names[0]}, {unique_names[1]}"
        if len(combined) <= max_len:
            return combined

    suffix = f" (+{len(unique_names) - 1} item)"
    avail = max(8, max_len - len(suffix))
    first = unique_names[0]
    if len(first) > avail:
        first_cut = max(5, avail - 3)
        first = f"{first[:first_cut].rstrip()}..."
    return f"{first}{suffix}"


def strip_items_summary_from_description(
    description: str,
    items_summary: Optional[str],
) -> str:
    """Hapus suffix ` | <items_summary>` dari deskripsi jurnal saat badge item ditampilkan terpisah."""
    base = (description or "").strip()
    if items_summary:
        marker = f" | {items_summary}"
        if base.endswith(marker):
            return base[: -len(marker)].strip()
    return base


def resolve_journal_items_summary_map(
    db: Session,
    tenant_id: str,
    refs: Sequence[Tuple[str, Optional[str]]],
    *,
    max_len: int = 56,
) -> Dict[Tuple[str, str], str]:
    """
    Ambil ringkasan item terjual secara batch & terisolasi ketat `tenant_id`
    berdasarkan pasangan `(reference_type, reference_id)` pada jurnal (baru maupun historis).
    """
    pos_ids: List[str] = []
    rec_pay_ids: List[str] = []
    inv_ids: List[str] = []
    inv_pay_ids: List[str] = []

    for ref_type, ref_id in refs:
        clean_id = (ref_id or "").strip()
        if not clean_id:
            continue
        if ref_type == "pos_sale" and clean_id not in pos_ids:
            pos_ids.append(clean_id)
        elif ref_type == "receivable_payment" and clean_id not in rec_pay_ids:
            rec_pay_ids.append(clean_id)
        elif ref_type == "customer_invoice" and clean_id not in inv_ids:
            inv_ids.append(clean_id)
        elif ref_type == "customer_invoice_payment" and clean_id not in inv_pay_ids:
            inv_pay_ids.append(clean_id)

    grouped: Dict[Tuple[str, str], List[str]] = {}

    if pos_ids:
        pos_rows = db.execute(
            select(SalesTransaction.public_id, SalesItem.item_name)
            .join(SalesItem, SalesItem.sale_id == SalesTransaction.id)
            .where(
                SalesTransaction.tenant_id == tenant_id,
                SalesItem.tenant_id == tenant_id,
                SalesTransaction.public_id.in_(pos_ids),
            )
            .order_by(SalesItem.id.asc())
        ).all()
        for pub_id, item_name in pos_rows:
            grouped.setdefault(("pos_sale", str(pub_id)), []).append(str(item_name or ""))

    if rec_pay_ids:
        rec_rows = db.execute(
            select(ReceivablePayment.public_id, SalesItem.item_name)
            .join(SalesTransaction, SalesTransaction.id == ReceivablePayment.sale_id)
            .join(SalesItem, SalesItem.sale_id == SalesTransaction.id)
            .where(
                ReceivablePayment.tenant_id == tenant_id,
                SalesTransaction.tenant_id == tenant_id,
                SalesItem.tenant_id == tenant_id,
                ReceivablePayment.public_id.in_(rec_pay_ids),
            )
            .order_by(SalesItem.id.asc())
        ).all()
        for pay_pub_id, item_name in rec_rows:
            grouped.setdefault(("receivable_payment", str(pay_pub_id)), []).append(
                str(item_name or "")
            )

    if inv_ids or inv_pay_ids:
        from app.models.customer_invoice import (
            CustomerInvoice,
            CustomerInvoiceItem,
            CustomerInvoicePayment,
        )

        if inv_ids:
            inv_rows = db.execute(
                select(CustomerInvoice.public_id, CustomerInvoiceItem.item_name)
                .join(CustomerInvoiceItem, CustomerInvoiceItem.invoice_id == CustomerInvoice.id)
                .where(
                    CustomerInvoice.tenant_id == tenant_id,
                    CustomerInvoiceItem.tenant_id == tenant_id,
                    CustomerInvoice.public_id.in_(inv_ids),
                )
                .order_by(CustomerInvoiceItem.id.asc())
            ).all()
            for inv_pub_id, item_name in inv_rows:
                grouped.setdefault(("customer_invoice", str(inv_pub_id)), []).append(
                    str(item_name or "")
                )

        if inv_pay_ids:
            inv_pay_rows = db.execute(
                select(CustomerInvoicePayment.public_id, CustomerInvoiceItem.item_name)
                .join(
                    CustomerInvoice,
                    CustomerInvoice.id == CustomerInvoicePayment.invoice_id,
                )
                .join(
                    CustomerInvoiceItem,
                    CustomerInvoiceItem.invoice_id == CustomerInvoice.id,
                )
                .where(
                    CustomerInvoicePayment.tenant_id == tenant_id,
                    CustomerInvoice.tenant_id == tenant_id,
                    CustomerInvoiceItem.tenant_id == tenant_id,
                    CustomerInvoicePayment.public_id.in_(inv_pay_ids),
                )
                .order_by(CustomerInvoiceItem.id.asc())
            ).all()
            for pay_pub_id, item_name in inv_pay_rows:
                grouped.setdefault(("customer_invoice_payment", str(pay_pub_id)), []).append(
                    str(item_name or "")
                )

    result: Dict[Tuple[str, str], str] = {}
    for key, names in grouped.items():
        summary = format_compact_items_summary(names, max_len=max_len)
        if summary:
            result[key] = summary
    return result


def ensure_tenant_coa(db: Session, tenant_id: str) -> Dict[str, ChartOfAccount]:
    """Pastikan 15 akun standar SAK tersedia secara idempoten untuk tenant terkait."""
    existing_rows = (
        db.execute(
            select(ChartOfAccount)
            .where(ChartOfAccount.tenant_id == tenant_id)
            .order_by(ChartOfAccount.code.asc())
        )
        .scalars()
        .all()
    )
    coa_map: Dict[str, ChartOfAccount] = {row.code: row for row in existing_rows}

    added = False
    for code, name, account_type, normal_balance in STANDARD_SAK_COA:
        if code not in coa_map:
            acc = ChartOfAccount(
                tenant_id=tenant_id,
                code=code,
                name=name,
                account_type=account_type,
                normal_balance=normal_balance,
                is_system=True,
                is_active=True,
            )
            db.add(acc)
            coa_map[code] = acc
            added = True

    if added:
        db.flush()
    return coa_map


def _next_entry_number(db: Session, tenant_id: str, entry_date: date) -> str:
    """Bangkitkan nomor jurnal unik per tenant (format JRN-YYYYMMDD-XXXX)."""
    prefix = f"JRN-{entry_date.strftime('%Y%m%d')}-"
    last_number = db.execute(
        select(JournalEntry.entry_number)
        .where(
            JournalEntry.tenant_id == tenant_id,
            JournalEntry.entry_number.like(f"{prefix}%"),
        )
        .order_by(JournalEntry.entry_number.desc())
        .limit(1)
    ).scalar_one_or_none()

    next_seq = 1
    if last_number and last_number.startswith(prefix):
        tail = last_number[len(prefix) :]
        if tail.isdigit():
            next_seq = int(tail) + 1
    return f"{prefix}{next_seq:04d}"


def create_balanced_journal(
    db: Session,
    *,
    tenant_id: str,
    branch_id: str,
    entry_date: date,
    reference_type: str,
    reference_id: Optional[str],
    description: str,
    lines: Sequence[Dict[str, Any]],
    created_by: Optional[int] = None,
    entry_number: Optional[str] = None,
    attachment_url: Optional[str] = None,
) -> JournalEntry:
    """Validasi ketat keseimbangan Debit == Kredit (Decimal) dan simpan Jurnal Umum SAK."""
    if not lines or len(lines) < 2:
        raise ValueError("Jurnal SAK wajib memiliki minimal 2 baris (Debit dan Kredit).")

    coa_map = ensure_tenant_coa(db, tenant_id)
    prepared_lines: List[Tuple[ChartOfAccount, Decimal, Decimal, Optional[str]]] = []
    total_debit = ZERO_MONEY
    total_credit = ZERO_MONEY

    for idx, line in enumerate(lines, start=1):
        account_code = str(line.get("account_code") or "").strip()
        if account_code not in coa_map:
            raise ValueError(
                f"Akun COA '{account_code}' pada baris {idx} tidak ditemukan untuk tenant ini."
            )
        account = coa_map[account_code]
        if not account.is_active:
            raise ValueError(f"Akun COA '{account_code}' sedang nonaktif.")

        raw_debit = line.get("debit", ZERO_MONEY)
        raw_credit = line.get("credit", ZERO_MONEY)
        debit = to_decimal(raw_debit)
        credit = to_decimal(raw_credit)

        if debit < ZERO_MONEY or credit < ZERO_MONEY:
            raise ValueError(f"Nilai Debit/Kredit pada baris {idx} tidak boleh negatif.")
        if debit > ZERO_MONEY and credit > ZERO_MONEY:
            raise ValueError(
                f"Baris jurnal {idx} tidak boleh mengisi Debit dan Kredit secara bersamaan."
            )
        if debit == ZERO_MONEY and credit == ZERO_MONEY:
            raise ValueError(f"Baris jurnal {idx} wajib memiliki nominal Debit atau Kredit > 0.")

        memo_raw = line.get("memo")
        memo = str(memo_raw).strip()[:255] if memo_raw else None
        prepared_lines.append((account, debit, credit, memo))
        total_debit += debit
        total_credit += credit

    total_debit = total_debit.quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)
    total_credit = total_credit.quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)

    if total_debit <= ZERO_MONEY:
        raise ValueError("Total nominal jurnal harus lebih besar dari 0.00.")
    if total_debit != total_credit:
        raise ValueError(
            f"Jurnal SAK tidak seimbang: Total Debit ({total_debit}) != Total Kredit ({total_credit})."
        )

    cleaned_custom_no = entry_number.strip() if entry_number and entry_number.strip() else ""
    final_entry_number = (
        cleaned_custom_no
        if cleaned_custom_no and JOURNAL_NUMBER_PATTERN.match(cleaned_custom_no)
        else _next_entry_number(db, tenant_id, entry_date)
    )
    entry = JournalEntry(
        tenant_id=tenant_id,
        branch_id=branch_id,
        entry_number=final_entry_number,
        entry_date=entry_date,
        reference_type=reference_type,
        reference_id=reference_id,
        description=description.strip()[:255],
        total_debit=total_debit,
        total_credit=total_credit,
        attachment_url=attachment_url,
        created_by=created_by,
    )
    db.add(entry)
    db.flush()

    for account, debit, credit, memo in prepared_lines:
        db.add(
            JournalLine(
                tenant_id=tenant_id,
                journal_entry_id=entry.id,
                account_id=account.id,
                debit=debit,
                credit=credit,
                memo=memo,
            )
        )

    db.flush()
    return entry


def _resolve_cash_or_bank_code(
    payment_method: str,
    *,
    payment_account_id: Optional[int] = None,
    dp_payment_channel: Optional[str] = None,
    payment_method_label: Optional[str] = None,
) -> str:
    """Tentukan kode akun Kas (1101) atau Bank / QRIS / Payment Gateway (1102) dari metode bayar."""
    return resolve_sak_cash_bank_code(
        payment_method,
        payment_account_id=payment_account_id,
        dp_payment_channel=dp_payment_channel,
        custom_label=payment_method_label,
    )


def _resolve_catalog_warehouse_id(
    db: Session,
    *,
    tenant_id: str,
    branch_id: str,
    koi: Optional[KoiItem],
    default_warehouse: PondWarehouse,
) -> int:
    """Cari ID kolam/gudang sumber item katalog, fallback ke Gudang Default bila kosong."""
    if koi is not None and koi.pond_id:
        pond_row = db.execute(
            select(PondWarehouse).where(
                PondWarehouse.tenant_id == tenant_id,
                PondWarehouse.public_id == koi.pond_id,
            )
        ).scalar_one_or_none()
        if pond_row is not None:
            return pond_row.id
    return default_warehouse.id


def post_pos_sale_journal(
    db: Session,
    *,
    sale: SalesTransaction,
    items: Optional[Sequence[SalesItem]] = None,
    dp_payment_channel: Optional[str] = None,
    created_by: Optional[int] = None,
) -> JournalEntry:
    """
    Catat pergerakan Gudang Fallback/Katalog dan bentuk Jurnal Umum SAK seimbang
    untuk transaksi POS Sales-First (termasuk Titipan Ongkir Opsi A, Packing, PPN, & Tempo).
    """
    sale_items = list(items) if items is not None else list(sale.items)
    if not sale_items:
        raise ValueError("Transaksi penjualan wajib memiliki minimal 1 item.")

    if sale.public_id:
        existing_journal = db.execute(
            select(JournalEntry).where(
                JournalEntry.tenant_id == sale.tenant_id,
                JournalEntry.reference_type == "pos_sale",
                JournalEntry.reference_id == sale.public_id,
            )
        ).scalar_one_or_none()
        if existing_journal is not None:
            return existing_journal

    subtotal_sales = to_decimal(sale.subtotal_sales)
    discount_amount = to_decimal(sale.discount_amount)
    packing_fee = to_decimal(sale.packing_fee)
    shipping_fee = to_decimal(sale.shipping_fee)
    shipping_payer = getattr(sale, "shipping_payer", "buyer") or "buyer"
    packing_payer = getattr(sale, "packing_payer", "buyer") or "buyer"
    buyer_packing_fee = packing_fee if packing_payer == "buyer" else ZERO_MONEY
    vendor_packing_fee = packing_fee if packing_payer == "vendor" else ZERO_MONEY
    buyer_shipping_fee = shipping_fee if shipping_payer == "buyer" else ZERO_MONEY
    vendor_shipping_fee = shipping_fee if shipping_payer == "vendor" else ZERO_MONEY
    tax_amount = to_decimal(sale.tax_amount)
    paid_amount = to_decimal(sale.paid_amount)
    remaining_debt = to_decimal(sale.remaining_debt)
    grand_total = to_decimal(sale.grand_total)

    dpp_sales = (subtotal_sales - discount_amount).quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)
    if dpp_sales < ZERO_MONEY:
        raise ValueError("Diskon tidak boleh melebihi subtotal penjualan.")

    expected_grand_total = (
        dpp_sales + buyer_packing_fee + buyer_shipping_fee + tax_amount
    ).quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)
    if expected_grand_total != grand_total:
        raise ValueError(
            f"Grand total tidak konsisten ({grand_total} != {expected_grand_total})."
        )
    if (paid_amount + remaining_debt).quantize(MONEY_QUANT, rounding=ROUND_HALF_UP) != grand_total:
        raise ValueError("Jumlah dibayar + sisa piutang harus sama dengan grand total.")

    journal_lines: List[Dict[str, Any]] = []

    # A. Pembayaran (Kas/Bank) & Piutang Usaha
    if paid_amount > ZERO_MONEY:
        cash_bank_code = _resolve_cash_or_bank_code(
            sale.payment_method,
            payment_account_id=sale.payment_account_id,
            dp_payment_channel=dp_payment_channel,
        )
        journal_lines.append(
            {
                "account_code": cash_bank_code,
                "debit": paid_amount,
                "credit": ZERO_MONEY,
                "memo": f"Penerimaan penjualan {sale.invoice_number}",
            }
        )
    if remaining_debt > ZERO_MONEY:
        journal_lines.append(
            {
                "account_code": "1103",
                "debit": remaining_debt,
                "credit": ZERO_MONEY,
                "memo": f"Piutang penjualan {sale.invoice_number} ({sale.customer_name})",
            }
        )

    # B. Pendapatan Penjualan, Packing, Titipan Ongkir (Pembeli) & Beban Pengiriman/Packing (Vendor)
    if dpp_sales > ZERO_MONEY:
        journal_lines.append(
            {
                "account_code": "4101",
                "debit": ZERO_MONEY,
                "credit": dpp_sales,
                "memo": f"Pendapatan penjualan bersih {sale.invoice_number}",
            }
        )
    if buyer_packing_fee > ZERO_MONEY:
        journal_lines.append(
            {
                "account_code": "4102",
                "debit": ZERO_MONEY,
                "credit": buyer_packing_fee,
                "memo": f"Pendapatan packing ({sale.packing_name or sale.invoice_number})",
            }
        )
    if buyer_shipping_fee > ZERO_MONEY:
        journal_lines.append(
            {
                "account_code": "2103",
                "debit": ZERO_MONEY,
                "credit": buyer_shipping_fee,
                "memo": f"Titipan ongkir pass-through ({sale.shipping_provider or 'Ekspedisi'})",
            }
        )
    if vendor_packing_fee > ZERO_MONEY or vendor_shipping_fee > ZERO_MONEY:
        vendor_payout_code = _resolve_cash_or_bank_code(
            sale.payment_method,
            payment_account_id=sale.payment_account_id,
            dp_payment_channel=dp_payment_channel,
        )
        if vendor_packing_fee > ZERO_MONEY:
            journal_lines.append(
                {
                    "account_code": "6104",
                    "debit": vendor_packing_fee,
                    "credit": ZERO_MONEY,
                    "memo": f"Beban packing ditanggung vendor ({sale.packing_name or sale.invoice_number})",
                }
            )
            journal_lines.append(
                {
                    "account_code": vendor_payout_code,
                    "debit": ZERO_MONEY,
                    "credit": vendor_packing_fee,
                    "memo": f"Pembayaran beban packing vendor ({sale.invoice_number})",
                }
            )
        if vendor_shipping_fee > ZERO_MONEY:
            journal_lines.append(
                {
                    "account_code": "6105",
                    "debit": vendor_shipping_fee,
                    "credit": ZERO_MONEY,
                    "memo": f"Beban ongkir ditanggung vendor ({sale.shipping_provider or sale.invoice_number})",
                }
            )
            journal_lines.append(
                {
                    "account_code": vendor_payout_code,
                    "debit": ZERO_MONEY,
                    "credit": vendor_shipping_fee,
                    "memo": f"Pembayaran ongkir ekspedisi vendor ({sale.invoice_number})",
                }
            )
    if tax_amount > ZERO_MONEY:
        journal_lines.append(
            {
                "account_code": "2102",
                "debit": ZERO_MONEY,
                "credit": tax_amount,
                "memo": f"PPN Keluaran {sale.tax_percent}% ({sale.invoice_number})",
            }
        )

    # C. Gudang Fallback (auto_in untuk penjualan langsung) & Pengurangan Stok/HPP (sale_out)
    default_warehouse = get_or_create_default_warehouse(db, sale.tenant_id, sale.branch_id)
    direct_hpp_total = ZERO_MONEY
    all_hpp_total = ZERO_MONEY

    for item in sale_items:
        if item.qty <= 0:
            raise ValueError(f"Qty item '{item.item_name}' harus lebih dari 0.")
        unit_hpp = to_decimal(item.unit_hpp)
        subtotal_hpp = to_decimal(item.subtotal_hpp)
        if unit_hpp < ZERO_MONEY or subtotal_hpp < ZERO_MONEY:
            raise ValueError(f"HPP item '{item.item_name}' tidak boleh negatif.")

        use_existing_stock = bool(getattr(item, "_use_existing_stock", False))
        item_listed_online = bool(getattr(item, "_is_listed_online", True))
        item_source_module = getattr(item, "source_module", None)
        item_source_ref_id = getattr(item, "source_ref_id", None)

        if item.source_mode == "direct" and not use_existing_stock:
            target_wh_id = item.warehouse_id or default_warehouse.id
            if item.warehouse_id is None:
                item.warehouse_id = target_wh_id

            db.add(
                InventoryMovement(
                    tenant_id=sale.tenant_id,
                    branch_id=sale.branch_id,
                    warehouse_id=target_wh_id,
                    koi_item_id=item.koi_item_id,
                    item_name=item.item_name,
                    movement_type="auto_in",
                    qty=item.qty,
                    unit_cost=unit_hpp,
                    total_cost=subtotal_hpp,
                    reference_type="pos_sale",
                    reference_id=sale.public_id,
                    source_module=item_source_module,
                    source_ref_id=item_source_ref_id,
                    is_listed_online=item_listed_online,
                    notes=f"Auto-In Gudang Fallback POS Sales-First ({sale.invoice_number})",
                )
            )
            direct_hpp_total += subtotal_hpp
        elif item.source_mode == "direct" and use_existing_stock:
            target_wh_id = item.warehouse_id or default_warehouse.id
            if item.warehouse_id is None:
                item.warehouse_id = target_wh_id
        else:
            koi_row: Optional[KoiItem] = None
            if item.koi_item_id is not None:
                koi_row = db.execute(
                    select(KoiItem).where(
                        KoiItem.id == item.koi_item_id,
                        KoiItem.tenant_id == sale.tenant_id,
                    )
                ).scalar_one_or_none()
                if koi_row is None:
                    raise ValueError(
                        f"Item katalog ID {item.koi_item_id} tidak ditemukan pada tenant ini."
                    )
                if koi_row.stock_qty < item.qty:
                    raise ValueError(
                        f"Stok item katalog '{koi_row.name}' tidak mencukupi (tersisa {koi_row.stock_qty})."
                    )
                koi_row.stock_qty -= item.qty
                if koi_row.stock_qty == 0:
                    koi_row.status = "sold"

            target_wh_id = item.warehouse_id or _resolve_catalog_warehouse_id(
                db,
                tenant_id=sale.tenant_id,
                branch_id=sale.branch_id,
                koi=koi_row,
                default_warehouse=default_warehouse,
            )
            if item.warehouse_id is None:
                item.warehouse_id = target_wh_id

        db.add(
            InventoryMovement(
                tenant_id=sale.tenant_id,
                branch_id=sale.branch_id,
                warehouse_id=target_wh_id,
                koi_item_id=item.koi_item_id,
                item_name=item.item_name,
                movement_type="sale_out",
                qty=item.qty,
                unit_cost=unit_hpp,
                total_cost=subtotal_hpp,
                reference_type="pos_sale",
                reference_id=sale.public_id,
                source_module=item_source_module,
                source_ref_id=item_source_ref_id,
                is_listed_online=item_listed_online,
                notes=f"Penjualan POS {sale.invoice_number}",
            )
        )
        all_hpp_total += subtotal_hpp

    direct_hpp_total = direct_hpp_total.quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)
    all_hpp_total = all_hpp_total.quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)

    if all_hpp_total > ZERO_MONEY:
        journal_lines.append(
            {
                "account_code": "5101",
                "debit": all_hpp_total,
                "credit": ZERO_MONEY,
                "memo": f"HPP penjualan {sale.invoice_number}",
            }
        )
        journal_lines.append(
            {
                "account_code": "1104",
                "debit": ZERO_MONEY,
                "credit": all_hpp_total,
                "memo": f"Keluar persediaan penjualan {sale.invoice_number}",
            }
        )

    db.flush()
    sale_entry_date = (
        sale.sale_date.date() if isinstance(sale.sale_date, datetime) else sale.sale_date
    )
    journal_attachment = (
        sale.attachment_url
        or getattr(sale, "shipping_receipt_url", None)
        or next(
            (it.attachment_url for it in sale_items if getattr(it, "attachment_url", None)),
            None,
        )
    )
    items_summary = format_compact_items_summary(
        [it.item_name for it in sale_items], max_len=56
    )
    base_desc = f"Penjualan POS {sale.invoice_number} - {sale.customer_name}"
    sale_desc = (
        f"{base_desc} | {items_summary}" if items_summary else base_desc
    )[:255]
    return create_balanced_journal(
        db,
        tenant_id=sale.tenant_id,
        branch_id=sale.branch_id,
        entry_date=sale_entry_date,
        reference_type="pos_sale",
        reference_id=sale.public_id,
        description=sale_desc,
        lines=journal_lines,
        created_by=created_by if created_by is not None else sale.created_by,
        attachment_url=journal_attachment,
    )


def post_pos_return_journal(
    db: Session,
    *,
    ret_sale: SalesTransaction,
    items: Optional[Sequence[SalesItem]] = None,
    created_by: Optional[int] = None,
) -> JournalEntry:
    """Buat jurnal SAK seimbang untuk transaksi retur penjualan POS (`transaction_kind='return'`)."""
    ret_items = list(items) if items is not None else list(ret_sale.items)
    if not ret_items:
        raise ValueError("Transaksi retur wajib memiliki minimal 1 item.")

    dpp_amount = to_decimal(ret_sale.dpp_amount)
    grand_total = to_decimal(ret_sale.grand_total)
    total_hpp = to_decimal(ret_sale.total_hpp)

    if grand_total <= ZERO_MONEY:
        raise ValueError("Nominal retur wajib lebih besar dari Rp 0.")

    journal_lines: List[Dict[str, Any]] = []
    if dpp_amount > ZERO_MONEY:
        journal_lines.append(
            {
                "account_code": "4101",
                "debit": dpp_amount,
                "credit": ZERO_MONEY,
                "memo": f"Retur penjualan {ret_sale.invoice_number}",
            }
        )
    if ret_sale.payment_method == "tempo":
        refund_credit_code = "1103"
    else:
        refund_credit_code = _resolve_cash_or_bank_code(
            ret_sale.payment_method,
            payment_account_id=ret_sale.payment_account_id,
        )
    journal_lines.append(
        {
            "account_code": refund_credit_code,
            "debit": ZERO_MONEY,
            "credit": grand_total,
            "memo": f"Pengembalian / pengurangan piutang retur {ret_sale.invoice_number}",
        }
    )

    if total_hpp > ZERO_MONEY:
        journal_lines.append(
            {
                "account_code": "1104",
                "debit": total_hpp,
                "credit": ZERO_MONEY,
                "memo": f"Masuk kembali persediaan retur {ret_sale.invoice_number}",
            }
        )
        journal_lines.append(
            {
                "account_code": "5101",
                "debit": ZERO_MONEY,
                "credit": total_hpp,
                "memo": f"Pemulihan HPP retur {ret_sale.invoice_number}",
            }
        )

    entry_dt = ret_sale.sale_date.date() if isinstance(ret_sale.sale_date, datetime) else ret_sale.sale_date
    items_summary = format_compact_items_summary([it.item_name for it in ret_items], max_len=56)
    base_desc = f"Retur Penjualan {ret_sale.invoice_number} - {ret_sale.customer_name}"
    desc = (f"{base_desc} | {items_summary}" if items_summary else base_desc)[:255]
    return create_balanced_journal(
        db,
        tenant_id=ret_sale.tenant_id,
        branch_id=ret_sale.branch_id,
        entry_date=entry_dt,
        reference_type="pos_return",
        reference_id=ret_sale.public_id,
        description=desc,
        lines=journal_lines,
        created_by=created_by if created_by is not None else ret_sale.created_by,
    )


def post_receivable_payment_journal(
    db: Session,
    *,
    payment: ReceivablePayment,
    invoice_number: Optional[str] = None,
    items_summary: Optional[str] = None,
    created_by: Optional[int] = None,
) -> JournalEntry:
    """Buat jurnal pelunasan piutang usaha: Debit Kas/Bank & Kredit Piutang Usaha."""
    amount = to_decimal(payment.amount)
    if amount <= ZERO_MONEY:
        raise ValueError("Nominal pelunasan piutang harus lebih besar dari 0.")

    cash_bank_code = _resolve_cash_or_bank_code(
        payment.payment_method, payment_account_id=payment.payment_account_id
    )
    ref_label = invoice_number or f"Sale#{payment.sale_id}"
    pay_date = (
        payment.payment_date.date()
        if isinstance(payment.payment_date, datetime)
        else payment.payment_date
    )
    base_rec_desc = f"Pelunasan piutang {ref_label}"
    rec_desc = (
        f"{base_rec_desc} | {items_summary}" if items_summary else base_rec_desc
    )[:255]
    return create_balanced_journal(
        db,
        tenant_id=payment.tenant_id,
        branch_id=payment.branch_id,
        entry_date=pay_date,
        reference_type="receivable_payment",
        reference_id=payment.public_id,
        description=rec_desc,
        lines=[
            {
                "account_code": cash_bank_code,
                "debit": amount,
                "credit": ZERO_MONEY,
                "memo": f"Penerimaan cicilan piutang {ref_label}",
            },
            {
                "account_code": "1103",
                "debit": ZERO_MONEY,
                "credit": amount,
                "memo": f"Pengurangan piutang {ref_label}",
            },
        ],
        attachment_url=payment.attachment_url,
        created_by=created_by if created_by is not None else payment.created_by,
    )


def post_operational_expense_journal(
    db: Session,
    *,
    expense: OperationalExpense,
    created_by: Optional[int] = None,
    use_existing_stock: bool = False,
) -> JournalEntry:
    """
    Buat jurnal pengeluaran operasional harian (6101..6108) maupun
    penyetoran Titipan Ongkir (2103) ke ekspedisi.
    Jika `use_existing_stock=True`, kredit diarahkan ke Persediaan (1104) agar kas tidak terpotong ganda.
    """
    amount = to_decimal(expense.amount)
    if amount <= ZERO_MONEY:
        raise ValueError("Nominal pengeluaran harus lebih besar dari 0.")

    coa_map = ensure_tenant_coa(db, expense.tenant_id)
    target_code = expense.category_account_code.strip()
    if target_code not in ALLOWED_EXPENSE_CATEGORY_CODES:
        raise ValueError(
            f"Kode akun pengeluaran '{target_code}' tidak termasuk kategori yang diizinkan "
            f"({', '.join(ALLOWED_EXPENSE_CATEGORY_CODES)})."
        )
    if target_code not in coa_map:
        raise ValueError(f"Kode akun beban/tujuan '{target_code}' tidak ditemukan pada COA tenant.")
    target_acc = coa_map[target_code]
    if target_acc.account_type not in ("expense", "liability", "cogs", "asset"):
        raise ValueError(
            f"Akun '{target_code}' ({target_acc.name}) tidak valid untuk pengeluaran kas/bank."
        )

    credit_account_code = (
        "1104"
        if use_existing_stock and target_code != "2103"
        else _resolve_cash_or_bank_code(
            expense.payment_method, payment_account_id=expense.payment_account_id
        )
    )
    credit_memo = (
        f"Pemakaian stok gudang/panen: {expense.title}"
        if use_existing_stock and target_code != "2103"
        else f"Pembayaran {expense.title}"
    )
    ref_type = "shipping_settlement" if target_code == "2103" else "operational_expense"
    return create_balanced_journal(
        db,
        tenant_id=expense.tenant_id,
        branch_id=expense.branch_id,
        entry_date=expense.expense_date,
        reference_type=ref_type,
        reference_id=expense.public_id,
        description=expense.title,
        lines=[
            {
                "account_code": target_code,
                "debit": amount,
                "credit": ZERO_MONEY,
                "memo": expense.notes or expense.title,
            },
            {
                "account_code": credit_account_code,
                "debit": ZERO_MONEY,
                "credit": amount,
                "memo": credit_memo[:255],
            },
        ],
        created_by=created_by if created_by is not None else expense.created_by,
        attachment_url=expense.attachment_url,
    )


def post_operational_income_journal(
    db: Session,
    *,
    income: OperationalIncome,
    created_by: Optional[int] = None,
    cogs_amount: Decimal = ZERO_MONEY,
) -> JournalEntry:
    """
    Buat jurnal pemasukan operasional non-POS (4103..4109) maupun
    Tambahan Modal Pemilik (3101) secara seimbang: Debit Kas/Bank, Kredit akun tujuan,
    serta catat HPP (5101 / 1104) bila mengambil stok gudang/panen.
    """
    amount = to_decimal(income.amount)
    if amount <= ZERO_MONEY:
        raise ValueError("Nominal pemasukan harus lebih besar dari 0.")

    coa_map = ensure_tenant_coa(db, income.tenant_id)
    target_code = income.category_account_code.strip()
    if target_code not in ALLOWED_INCOME_CATEGORY_CODES:
        raise ValueError(
            f"Kode akun pemasukan '{target_code}' tidak termasuk kategori yang diizinkan "
            f"({', '.join(ALLOWED_INCOME_CATEGORY_CODES)})."
        )
    if target_code not in coa_map:
        raise ValueError(f"Kode akun pemasukan '{target_code}' tidak ditemukan pada COA tenant.")
    target_acc = coa_map[target_code]
    if target_acc.account_type not in ("revenue", "equity"):
        raise ValueError(
            f"Akun '{target_code}' ({target_acc.name}) tidak valid untuk pemasukan SAK."
        )

    cash_bank_code = _resolve_cash_or_bank_code(
        income.payment_method, payment_account_id=income.payment_account_id
    )
    credit_memo = (
        f"Dari: {income.payer_name} — {income.title}" if income.payer_name else income.title
    )
    lines: List[Dict[str, Any]] = [
        {
            "account_code": cash_bank_code,
            "debit": amount,
            "credit": ZERO_MONEY,
            "memo": income.notes or income.title,
        },
        {
            "account_code": target_code,
            "debit": ZERO_MONEY,
            "credit": amount,
            "memo": credit_memo[:255],
        },
    ]
    cogs_val = to_decimal(cogs_amount)
    if cogs_val > ZERO_MONEY and target_code != "3101":
        lines.append(
            {
                "account_code": "5101",
                "debit": cogs_val,
                "credit": ZERO_MONEY,
                "memo": f"HPP stok keluar ({income.title})"[:255],
            }
        )
        lines.append(
            {
                "account_code": "1104",
                "debit": ZERO_MONEY,
                "credit": cogs_val,
                "memo": f"Pengurangan persediaan ({income.title})"[:255],
            }
        )

    return create_balanced_journal(
        db,
        tenant_id=income.tenant_id,
        branch_id=income.branch_id,
        entry_date=income.income_date,
        reference_type="operational_income",
        reference_id=income.public_id,
        description=income.title,
        lines=lines,
        created_by=created_by if created_by is not None else income.created_by,
        attachment_url=income.attachment_url,
    )


def post_recurring_invoice_accrual_journal(
    db: Session,
    *,
    invoice: RecurringInvoice,
    created_by: Optional[int] = None,
) -> JournalEntry:
    """
    Buat Jurnal Akrual SAK otomatis saat tagihan Pemasukan/Pengeluaran Tetap diterbitkan:
    - Income: Debit 1103 Piutang Usaha (grand_total), Kredit 4103..4109 (subtotal) & Kredit 2102 Utang PPN (tax_amount).
    - Expense: Debit 6101..6108 (subtotal), Kredit 2101 Utang Usaha (grand_total).
    """
    subtotal = to_decimal(invoice.subtotal_amount)
    tax_amount = to_decimal(invoice.tax_amount)
    grand_total = to_decimal(invoice.grand_total)
    if subtotal <= ZERO_MONEY or grand_total <= ZERO_MONEY:
        raise ValueError("Nominal tagihan berulang harus lebih besar dari 0.")
    if (subtotal + tax_amount).quantize(MONEY_QUANT, rounding=ROUND_HALF_UP) != grand_total:
        raise ValueError("Subtotal + pajak tidak sama dengan grand total tagihan berulang.")

    coa_map = ensure_tenant_coa(db, invoice.tenant_id)
    target_code = invoice.category_account_code.strip()

    if invoice.invoice_type == "income":
        if target_code not in NON_POS_REVENUE_CODES or target_code not in coa_map:
            raise ValueError(
                f"Kode akun pemasukan tetap '{target_code}' tidak valid (gunakan 4103..4109)."
            )
        lines: List[Dict[str, Any]] = [
            {
                "account_code": "1103",
                "debit": grand_total,
                "credit": ZERO_MONEY,
                "memo": f"Piutang tagihan {invoice.invoice_number} ({invoice.counterparty_name})",
            },
            {
                "account_code": target_code,
                "debit": ZERO_MONEY,
                "credit": subtotal,
                "memo": f"{invoice.title} ({invoice.period_label})",
            },
        ]
        if tax_amount > ZERO_MONEY:
            lines.append(
                {
                    "account_code": "2102",
                    "debit": ZERO_MONEY,
                    "credit": tax_amount,
                    "memo": f"PPN Keluaran {invoice.invoice_number}",
                }
            )
        ref_type = "recurring_income_accrual"
        desc = f"Akrual Pemasukan Tetap {invoice.invoice_number} - {invoice.title}"
    elif invoice.invoice_type == "expense":
        if target_code not in RECURRING_EXPENSE_CODES or target_code not in coa_map:
            raise ValueError(
                f"Kode akun pengeluaran tetap '{target_code}' tidak valid (gunakan 6101..6108)."
            )
        lines = [
            {
                "account_code": target_code,
                "debit": subtotal,
                "credit": ZERO_MONEY,
                "memo": f"{invoice.title} ({invoice.period_label})",
            },
            {
                "account_code": "2101",
                "debit": ZERO_MONEY,
                "credit": grand_total,
                "memo": f"Utang tagihan {invoice.invoice_number} ({invoice.counterparty_name})",
            },
        ]
        ref_type = "recurring_expense_accrual"
        desc = f"Akrual Pengeluaran Tetap {invoice.invoice_number} - {invoice.title}"
    else:
        raise ValueError(f"Tipe invoice berulang tidak valid: {invoice.invoice_type}")

    return create_balanced_journal(
        db,
        tenant_id=invoice.tenant_id,
        branch_id=invoice.branch_id,
        entry_date=invoice.issue_date,
        reference_type=ref_type,
        reference_id=invoice.public_id,
        description=desc,
        lines=lines,
        attachment_url=invoice.attachment_url,
        created_by=created_by,
    )


def post_recurring_invoice_payment_journal(
    db: Session,
    *,
    invoice: RecurringInvoice,
    payment_method: str,
    payment_account_id: Optional[int] = None,
    payment_date: Optional[date] = None,
    created_by: Optional[int] = None,
) -> JournalEntry:
    """
    Buat Jurnal Pelunasan Tagihan Tetap:
    - Income: Debit 1101/1102 Kas/Bank, Kredit 1103 Piutang Usaha.
    - Expense: Debit 2101 Utang Usaha, Kredit 1101/1102 Kas/Bank.
    """
    amount = to_decimal(invoice.grand_total)
    if amount <= ZERO_MONEY:
        raise ValueError("Nominal pelunasan tagihan harus lebih besar dari 0.")

    cash_bank_code = _resolve_cash_or_bank_code(
        payment_method, payment_account_id=payment_account_id
    )
    entry_day = payment_date or (
        invoice.paid_at.date() if isinstance(invoice.paid_at, datetime) else invoice.issue_date
    )

    if invoice.invoice_type == "income":
        lines: List[Dict[str, Any]] = [
            {
                "account_code": cash_bank_code,
                "debit": amount,
                "credit": ZERO_MONEY,
                "memo": f"Penerimaan {invoice.invoice_number} ({invoice.counterparty_name})",
            },
            {
                "account_code": "1103",
                "debit": ZERO_MONEY,
                "credit": amount,
                "memo": f"Pelunasan piutang {invoice.invoice_number}",
            },
        ]
        ref_type = "recurring_income_payment"
        desc = f"Pelunasan Pemasukan Tetap {invoice.invoice_number}"
    elif invoice.invoice_type == "expense":
        lines = [
            {
                "account_code": "2101",
                "debit": amount,
                "credit": ZERO_MONEY,
                "memo": f"Pelunasan utang {invoice.invoice_number} ({invoice.counterparty_name})",
            },
            {
                "account_code": cash_bank_code,
                "debit": ZERO_MONEY,
                "credit": amount,
                "memo": f"Pembayaran {invoice.invoice_number} ({invoice.counterparty_name})",
            },
        ]
        ref_type = "recurring_expense_payment"
        desc = f"Pembayaran Pengeluaran Tetap {invoice.invoice_number}"
    else:
        raise ValueError(f"Tipe invoice berulang tidak valid: {invoice.invoice_type}")

    return create_balanced_journal(
        db,
        tenant_id=invoice.tenant_id,
        branch_id=invoice.branch_id,
        entry_date=entry_day,
        reference_type=ref_type,
        reference_id=invoice.public_id,
        description=desc,
        lines=lines,
        attachment_url=invoice.attachment_url,
        created_by=created_by,
    )


def post_tax_payment_journal(
    db: Session,
    *,
    tax_record: TaxRecord,
    payment_method: str,
    payment_account_id: Optional[int] = None,
    created_by: Optional[int] = None,
) -> JournalEntry:
    """
    Buat jurnal SAK seimbang pelunasan/penyetoran pajak periode:
    - Mode PKP (PPN): Debit 2102 Utang PPN Keluaran, Kredit 1101/1102 Kas/Bank.
    - Mode UMKM / Non-PKP: Debit 6109 Beban Pajak & PPh Final UMKM, Kredit 1101/1102 Kas/Bank.
    """
    amount = to_decimal(tax_record.paid_amount if tax_record.paid_amount is not None else tax_record.tax_due_amount)
    if amount <= ZERO_MONEY:
        raise ValueError("Nominal pembayaran pajak harus lebih besar dari 0.")

    cash_bank_code = _resolve_cash_or_bank_code(
        payment_method, payment_account_id=payment_account_id
    )
    debit_code = "2102" if tax_record.tax_type == "PPN" else "6109"
    debit_label = (
        f"Penyetoran Utang PPN Keluaran ({tax_record.period_key})"
        if tax_record.tax_type == "PPN"
        else f"Pembayaran PPh Final UMKM ({tax_record.period_key})"
    )
    entry_day = (
        tax_record.paid_at.date()
        if isinstance(tax_record.paid_at, datetime)
        else tax_record.due_date
    )

    return create_balanced_journal(
        db,
        tenant_id=tax_record.tenant_id,
        branch_id=tax_record.branch_id,
        entry_date=entry_day,
        reference_type="tax_payment",
        reference_id=tax_record.public_id,
        description=debit_label,
        lines=[
            {
                "account_code": debit_code,
                "debit": amount,
                "credit": ZERO_MONEY,
                "memo": debit_label,
            },
            {
                "account_code": cash_bank_code,
                "debit": ZERO_MONEY,
                "credit": amount,
                "memo": f"Pembayaran pajak periode {tax_record.period_key}",
            },
        ],
        created_by=created_by if created_by is not None else tax_record.paid_by,
        attachment_url=tax_record.payment_proof_url,
    )


def post_stock_opname_journal(
    db: Session,
    *,
    session: StockOpnameSession,
    items: Sequence[StockOpnameItem],
    created_by: Optional[int] = None,
) -> Optional[JournalEntry]:
    """
    Buat Jurnal Penyesuaian SAK seimbang dari hasil Stock Opname:
    - Selisih Kurang (shortage > 0): Debit 6101 Beban Operasional / Selisih Stok, Kredit 1104 Persediaan Barang & Ikan.
    - Selisih Lebih (surplus > 0): Debit 1104 Persediaan Barang & Ikan, Kredit 4109 Pendapatan Lain-Lain / Penyesuaian Opname.
    """
    total_surplus = ZERO_MONEY
    total_shortage = ZERO_MONEY
    unrecorded_names: List[str] = []
    for item in items:
        unit_cost_val = to_decimal(item.unit_cost)
        if getattr(item, "hpp_missing", False) or unit_cost_val <= ZERO_MONEY:
            unrecorded_names.append(item.item_name)
            continue
        dv = to_decimal(item.diff_value)
        if dv > ZERO_MONEY:
            total_surplus += dv
        elif dv < ZERO_MONEY:
            total_shortage += abs(dv)

    total_surplus = total_surplus.quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)
    total_shortage = total_shortage.quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)

    if total_surplus <= ZERO_MONEY and total_shortage <= ZERO_MONEY:
        return None

    ensure_tenant_coa(db, session.tenant_id)
    lines: List[Dict[str, Any]] = []
    if total_shortage > ZERO_MONEY:
        lines.append(
            {
                "account_code": "6101",
                "debit": total_shortage,
                "credit": ZERO_MONEY,
                "memo": f"Selisih kurang Stock Opname ({session.source_module})",
            }
        )
        lines.append(
            {
                "account_code": "1104",
                "debit": ZERO_MONEY,
                "credit": total_shortage,
                "memo": f"Penurunan nilai persediaan Stock Opname ({session.source_module})",
            }
        )

    if total_surplus > ZERO_MONEY:
        lines.append(
            {
                "account_code": "1104",
                "debit": total_surplus,
                "credit": ZERO_MONEY,
                "memo": f"Penambahan nilai persediaan Stock Opname ({session.source_module})",
            }
        )
        lines.append(
            {
                "account_code": "4109",
                "debit": ZERO_MONEY,
                "credit": total_surplus,
                "memo": f"Selisih lebih Stock Opname ({session.source_module})",
            }
        )

    desc_text = f"Penyesuaian Stock Opname ({session.source_module}) tgl {session.opname_date.isoformat()}"
    if unrecorded_names:
        desc_text = f"{desc_text} [Sebagian item HPP kosong belum dijurnal]"

    return create_balanced_journal(
        db,
        tenant_id=session.tenant_id,
        branch_id=session.branch_id,
        entry_date=session.opname_date,
        reference_type="stock_opname",
        reference_id=session.public_id,
        description=desc_text[:255],
        lines=lines,
        created_by=created_by if created_by is not None else session.created_by,
    )


def reconcile_sak_journals_task46a(db: Session) -> Dict[str, int]:
    """
    Rekonsiliasi & pembersihan idempoten TASK_46A:
    1. Hapus duplikat jurnal customer_invoice & pos_sale (pertahankan id terendah).
    2. Hapus jurnal customer_invoice yatim (orphan) yang tagihannya tidak ada.
    3. Hapus pasangan Gudang Fallback Dr 1104 / Cr 3102 dari jurnal pos_sale & customer_invoice.
    4. Reklasifikasi baris akun 3102 yang tersisa (mis. manual_stock) ke 2101 Utang Usaha,
       lalu nonaktifkan akun 3102 jika sudah bersih.
    5. Seragamkan seluruh entry_number yang tidak sesuai pola JRN-YYYYMMDD-XXXX.
    """
    from app.models.customer_invoice import CustomerInvoice, CustomerInvoicePayment

    stats: Dict[str, int] = {
        "duplicates_removed": 0,
        "orphans_removed": 0,
        "fallback_3102_cleaned": 0,
        "manual_3102_reclassified": 0,
        "entry_numbers_fixed": 0,
    }

    # 1. Deduplikasi customer_invoice & pos_sale
    dup_groups = db.execute(
        select(
            JournalEntry.tenant_id,
            JournalEntry.reference_type,
            JournalEntry.reference_id,
        )
        .where(
            JournalEntry.reference_type.in_(["customer_invoice", "pos_sale"]),
            JournalEntry.reference_id.is_not(None),
        )
        .group_by(
            JournalEntry.tenant_id,
            JournalEntry.reference_type,
            JournalEntry.reference_id,
        )
        .having(func.count(JournalEntry.id) > 1)
    ).all()

    for t_id, ref_type, ref_id in dup_groups:
        entries = (
            db.execute(
                select(JournalEntry)
                .where(
                    JournalEntry.tenant_id == t_id,
                    JournalEntry.reference_type == ref_type,
                    JournalEntry.reference_id == ref_id,
                )
                .order_by(JournalEntry.id.asc())
            )
            .scalars()
            .all()
        )
        if len(entries) <= 1:
            continue
        keep_entry = entries[0]
        for extra in entries[1:]:
            linked_payments = (
                db.execute(
                    select(CustomerInvoicePayment).where(
                        CustomerInvoicePayment.journal_entry_id == extra.id
                    )
                )
                .scalars()
                .all()
            )
            for pay in linked_payments:
                pay.journal_entry_id = keep_entry.id
            db.delete(extra)
            stats["duplicates_removed"] += 1
    db.flush()

    # 2. Hapus jurnal customer_invoice orphan
    inv_journals = (
        db.execute(
            select(JournalEntry).where(
                JournalEntry.reference_type == "customer_invoice",
                JournalEntry.reference_id.is_not(None),
            )
        )
        .scalars()
        .all()
    )
    if inv_journals:
        valid_inv_keys = set(
            db.execute(select(CustomerInvoice.tenant_id, CustomerInvoice.public_id)).all()
        )
        for je in inv_journals:
            if (je.tenant_id, je.reference_id) not in valid_inv_keys:
                linked_payments = (
                    db.execute(
                        select(CustomerInvoicePayment).where(
                            CustomerInvoicePayment.journal_entry_id == je.id
                        )
                    )
                    .scalars()
                    .all()
                )
                for pay in linked_payments:
                    pay.journal_entry_id = None
                db.delete(je)
                stats["orphans_removed"] += 1
        db.flush()

    # 3. Bersihkan pasangan Gudang Fallback Dr 1104 / Cr 3102 pada pos_sale & customer_invoice
    coa_3102_ids = (
        db.execute(
            select(ChartOfAccount.id).where(ChartOfAccount.code == "3102")
        )
        .scalars()
        .all()
    )
    if coa_3102_ids:
        candidate_entry_ids = (
            db.execute(
                select(JournalEntry.id)
                .join(JournalLine, JournalLine.journal_entry_id == JournalEntry.id)
                .where(
                    JournalEntry.reference_type.in_(["pos_sale", "customer_invoice"]),
                    JournalLine.account_id.in_(coa_3102_ids),
                )
                .distinct()
            )
            .scalars()
            .all()
        )
        if candidate_entry_ids:
            entries_with_3102 = (
                db.execute(
                    select(JournalEntry)
                    .options(selectinload(JournalEntry.lines).selectinload(JournalLine.account))
                    .where(JournalEntry.id.in_(candidate_entry_ids))
                )
                .scalars()
                .all()
            )
            for je in entries_with_3102:
                lines_all = list(je.lines)
                lines_3102 = [
                    ln for ln in lines_all if ln.account and ln.account.code == "3102"
                ]
                if not lines_3102:
                    continue

                removed_ids = set()
                for ln3102 in lines_3102:
                    amt = to_decimal(ln3102.credit)
                    if amt <= ZERO_MONEY or to_decimal(ln3102.debit) > ZERO_MONEY:
                        continue
                    match_1104 = None
                    for ln in lines_all:
                        if ln.id in removed_ids or not ln.account or ln.account.code != "1104":
                            continue
                        if to_decimal(ln.debit) != amt or to_decimal(ln.credit) != ZERO_MONEY:
                            continue
                        memo_low = (ln.memo or "").lower()
                        if "gudang fallback" in memo_low or "aset gudang otomatis" in memo_low:
                            match_1104 = ln
                            break
                        if match_1104 is None:
                            match_1104 = ln
                    if match_1104 is not None:
                        removed_ids.add(ln3102.id)
                        removed_ids.add(match_1104.id)

                if not removed_ids:
                    continue

                remaining = [ln for ln in lines_all if ln.id not in removed_ids]
                new_deb = sum((to_decimal(ln.debit) for ln in remaining), ZERO_MONEY).quantize(
                    MONEY_QUANT, rounding=ROUND_HALF_UP
                )
                new_cred = sum((to_decimal(ln.credit) for ln in remaining), ZERO_MONEY).quantize(
                    MONEY_QUANT, rounding=ROUND_HALF_UP
                )
                if remaining and new_deb == new_cred and new_deb > ZERO_MONEY:
                    for ln in lines_all:
                        if ln.id in removed_ids:
                            db.delete(ln)
                    je.total_debit = new_deb
                    je.total_credit = new_cred
                    db.flush()
                    db.expire(je, ["lines"])
                    stats["fallback_3102_cleaned"] += 1
            db.flush()

        # 4. Reklasifikasi baris 3102 tersisa (misal manual_stock) ke 2101 Utang Usaha
        remaining_3102_lines = (
            db.execute(
                select(JournalLine)
                .join(ChartOfAccount, ChartOfAccount.id == JournalLine.account_id)
                .where(ChartOfAccount.code == "3102")
            )
            .scalars()
            .all()
        )
        coa_cache: Dict[str, Dict[str, ChartOfAccount]] = {}
        for ln in remaining_3102_lines:
            if ln.tenant_id not in coa_cache:
                coa_cache[ln.tenant_id] = ensure_tenant_coa(db, ln.tenant_id)
            acc_2101 = coa_cache[ln.tenant_id].get("2101")
            if acc_2101 is not None:
                ln.account_id = acc_2101.id
                if ln.memo:
                    ln.memo = (
                        ln.memo.replace("3102", "2101")
                        .replace("Penyesuaian persediaan", "Pengadaan stok utang usaha")
                    )[:255]
                stats["manual_3102_reclassified"] += 1
        db.flush()

        # Nonaktifkan akun 3102 yang sudah bersih dari mutasi
        acc_3102_rows = (
            db.execute(select(ChartOfAccount).where(ChartOfAccount.code == "3102"))
            .scalars()
            .all()
        )
        for acc_3102 in acc_3102_rows:
            used_cnt = int(
                db.execute(
                    select(func.count(JournalLine.id)).where(
                        JournalLine.account_id == acc_3102.id
                    )
                ).scalar_one()
                or 0
            )
            if used_cnt == 0 and acc_3102.is_active:
                acc_3102.is_active = False
        db.flush()

    # 5. Seragamkan nomor jurnal ke JRN-YYYYMMDD-XXXX
    all_entries_for_no = (
        db.execute(
            select(JournalEntry).order_by(
                JournalEntry.tenant_id.asc(),
                JournalEntry.entry_date.asc(),
                JournalEntry.id.asc(),
            )
        )
        .scalars()
        .all()
    )
    for je in all_entries_for_no:
        curr_no = (je.entry_number or "").strip()
        if not JOURNAL_NUMBER_PATTERN.match(curr_no):
            je.entry_number = _next_entry_number(db, je.tenant_id, je.entry_date)
            db.flush()
            stats["entry_numbers_fixed"] += 1

    db.flush()
    return stats


def _post_pos_sale_journal_lines_only(
    db: Session,
    *,
    sale: SalesTransaction,
    created_by: Optional[int] = None,
) -> Optional[JournalEntry]:
    """Lengkapi jurnal SAK untuk SalesTransaction yang sudah punya InventoryMovement tanpa menggandakan stok."""
    sale_items = list(sale.items or [])
    if not sale_items:
        return None

    subtotal_sales = to_decimal(sale.subtotal_sales)
    discount_amount = to_decimal(sale.discount_amount)
    packing_fee = to_decimal(sale.packing_fee)
    shipping_fee = to_decimal(sale.shipping_fee)
    shipping_payer = getattr(sale, "shipping_payer", "buyer") or "buyer"
    packing_payer = getattr(sale, "packing_payer", "buyer") or "buyer"
    buyer_packing_fee = packing_fee if packing_payer == "buyer" else ZERO_MONEY
    vendor_packing_fee = packing_fee if packing_payer == "vendor" else ZERO_MONEY
    buyer_shipping_fee = shipping_fee if shipping_payer == "buyer" else ZERO_MONEY
    vendor_shipping_fee = shipping_fee if shipping_payer == "vendor" else ZERO_MONEY
    tax_amount = to_decimal(sale.tax_amount)
    paid_amount = to_decimal(sale.paid_amount)
    remaining_debt = to_decimal(sale.remaining_debt)
    grand_total = to_decimal(sale.grand_total)
    dpp_sales = (subtotal_sales - discount_amount).quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)
    expected_gt = (dpp_sales + buyer_packing_fee + buyer_shipping_fee + tax_amount).quantize(
        MONEY_QUANT, rounding=ROUND_HALF_UP
    )
    if expected_gt != grand_total or (paid_amount + remaining_debt).quantize(MONEY_QUANT, rounding=ROUND_HALF_UP) != grand_total:
        return None

    journal_lines: List[Dict[str, Any]] = []
    if paid_amount > ZERO_MONEY:
        cash_code = _resolve_cash_or_bank_code(
            sale.payment_method, payment_account_id=sale.payment_account_id
        )
        journal_lines.append(
            {
                "account_code": cash_code,
                "debit": paid_amount,
                "credit": ZERO_MONEY,
                "memo": f"Penerimaan penjualan {sale.invoice_number}",
            }
        )
    if remaining_debt > ZERO_MONEY:
        journal_lines.append(
            {
                "account_code": "1103",
                "debit": remaining_debt,
                "credit": ZERO_MONEY,
                "memo": f"Piutang penjualan {sale.invoice_number} ({sale.customer_name})",
            }
        )
    if dpp_sales > ZERO_MONEY:
        journal_lines.append(
            {
                "account_code": "4101",
                "debit": ZERO_MONEY,
                "credit": dpp_sales,
                "memo": f"Pendapatan penjualan bersih {sale.invoice_number}",
            }
        )
    if buyer_packing_fee > ZERO_MONEY:
        journal_lines.append(
            {
                "account_code": "4102",
                "debit": ZERO_MONEY,
                "credit": buyer_packing_fee,
                "memo": f"Pendapatan packing ({sale.packing_name or sale.invoice_number})",
            }
        )
    if buyer_shipping_fee > ZERO_MONEY:
        journal_lines.append(
            {
                "account_code": "2103",
                "debit": ZERO_MONEY,
                "credit": buyer_shipping_fee,
                "memo": f"Titipan ongkir pass-through ({sale.shipping_provider or 'Ekspedisi'})",
            }
        )
    if vendor_packing_fee > ZERO_MONEY or vendor_shipping_fee > ZERO_MONEY:
        vendor_payout_code = _resolve_cash_or_bank_code(
            sale.payment_method, payment_account_id=sale.payment_account_id
        )
        if vendor_packing_fee > ZERO_MONEY:
            journal_lines.append(
                {
                    "account_code": "6104",
                    "debit": vendor_packing_fee,
                    "credit": ZERO_MONEY,
                    "memo": f"Beban packing ditanggung vendor ({sale.invoice_number})",
                }
            )
            journal_lines.append(
                {
                    "account_code": vendor_payout_code,
                    "debit": ZERO_MONEY,
                    "credit": vendor_packing_fee,
                    "memo": f"Pembayaran beban packing vendor ({sale.invoice_number})",
                }
            )
        if vendor_shipping_fee > ZERO_MONEY:
            journal_lines.append(
                {
                    "account_code": "6105",
                    "debit": vendor_shipping_fee,
                    "credit": ZERO_MONEY,
                    "memo": f"Beban ongkir ditanggung vendor ({sale.invoice_number})",
                }
            )
            journal_lines.append(
                {
                    "account_code": vendor_payout_code,
                    "debit": ZERO_MONEY,
                    "credit": vendor_shipping_fee,
                    "memo": f"Pembayaran ongkir ekspedisi vendor ({sale.invoice_number})",
                }
            )
    if tax_amount > ZERO_MONEY:
        journal_lines.append(
            {
                "account_code": "2102",
                "debit": ZERO_MONEY,
                "credit": tax_amount,
                "memo": f"PPN Keluaran {sale.tax_percent}% ({sale.invoice_number})",
            }
        )

    all_hpp_total = sum(
        (to_decimal(it.subtotal_hpp) for it in sale_items), ZERO_MONEY
    ).quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)
    if all_hpp_total > ZERO_MONEY:
        journal_lines.append(
            {
                "account_code": "5101",
                "debit": all_hpp_total,
                "credit": ZERO_MONEY,
                "memo": f"HPP penjualan {sale.invoice_number}",
            }
        )
        journal_lines.append(
            {
                "account_code": "1104",
                "debit": ZERO_MONEY,
                "credit": all_hpp_total,
                "memo": f"Keluar persediaan penjualan {sale.invoice_number}",
            }
        )

    if len(journal_lines) < 2:
        return None
    sale_entry_date = (
        sale.sale_date.date() if isinstance(sale.sale_date, datetime) else sale.sale_date
    )
    items_summary = format_compact_items_summary(
        [it.item_name for it in sale_items], max_len=56
    )
    base_desc = f"Penjualan POS {sale.invoice_number} - {sale.customer_name}"
    sale_desc = (
        f"{base_desc} | {items_summary}" if items_summary else base_desc
    )[:255]
    return create_balanced_journal(
        db,
        tenant_id=sale.tenant_id,
        branch_id=sale.branch_id,
        entry_date=sale_entry_date,
        reference_type="pos_sale",
        reference_id=sale.public_id,
        description=sale_desc,
        lines=journal_lines,
        created_by=created_by if created_by is not None else sale.created_by,
        attachment_url=sale.attachment_url or getattr(sale, "shipping_receipt_url", None),
    )


def reconcile_tenant_sak_journals(
    db: Session,
    tenant_id: str,
    *,
    dry_run: bool = False,
    actor_user_id: Optional[int] = None,
) -> Dict[str, Any]:
    """
    Sinkronisasi & rekonsiliasi jurnal SAK secara idempoten khusus untuk satu `tenant_id`.
    Aman dari double-counting, membersihkan duplikat/orphan/3102, melengkapi transaksi
    yang belum berjurnal, menyeragamkan nomor jurnal, & merapikan catatan pajak.
    """
    from types import SimpleNamespace
    from app.models.core_operations import TaxRecord
    from app.models.customer_invoice import CustomerInvoice, CustomerInvoicePayment
    from app.models.customer_recurring import Customer
    from app.services.invoice_service import (
        _post_customer_invoice_issue_journal,
        _post_customer_invoice_payment_journal,
    )
    from app.services.pos_finance_helpers import get_or_create_tenant_setting
    from app.services.tax_record_service import reconcile_tax_records_task46b

    details: Dict[str, int] = {
        "duplicates_removed": 0,
        "orphans_removed": 0,
        "fallback_3102_cleaned": 0,
        "manual_3102_reclassified": 0,
        "missing_journals_added": 0,
        "entry_numbers_fixed": 0,
        "header_totals_fixed": 0,
        "tax_records_reconciled": 0,
    }

    sp = db.begin_nested()
    try:
        ensure_tenant_coa(db, tenant_id)
        db.flush()

        # 1. Deduplikasi jurnal milik tenant_id
        dedup_ref_types = (
            "customer_invoice",
            "pos_sale",
            "operational_income",
            "operational_expense",
            "shipping_settlement",
            "receivable_payment",
            "tax_payment",
        )
        dup_groups = db.execute(
            select(JournalEntry.reference_type, JournalEntry.reference_id)
            .where(
                JournalEntry.tenant_id == tenant_id,
                JournalEntry.reference_type.in_(dedup_ref_types),
                JournalEntry.reference_id.is_not(None),
            )
            .group_by(JournalEntry.reference_type, JournalEntry.reference_id)
            .having(func.count(JournalEntry.id) > 1)
        ).all()

        for ref_type, ref_id in dup_groups:
            entries = (
                db.execute(
                    select(JournalEntry)
                    .where(
                        JournalEntry.tenant_id == tenant_id,
                        JournalEntry.reference_type == ref_type,
                        JournalEntry.reference_id == ref_id,
                    )
                    .order_by(JournalEntry.id.asc())
                )
                .scalars()
                .all()
            )
            if len(entries) <= 1:
                continue
            keep_entry = entries[0]
            for extra in entries[1:]:
                for pay in (
                    db.execute(
                        select(CustomerInvoicePayment).where(
                            CustomerInvoicePayment.tenant_id == tenant_id,
                            CustomerInvoicePayment.journal_entry_id == extra.id,
                        )
                    )
                    .scalars()
                    .all()
                ):
                    pay.journal_entry_id = keep_entry.id
                for tr in (
                    db.execute(
                        select(TaxRecord).where(
                            TaxRecord.tenant_id == tenant_id,
                            TaxRecord.journal_entry_id == extra.id,
                        )
                    )
                    .scalars()
                    .all()
                ):
                    tr.journal_entry_id = keep_entry.id
                db.delete(extra)
                details["duplicates_removed"] += 1
        db.flush()

        # 2. Hapus jurnal customer_invoice orphan milik tenant_id
        inv_journals = (
            db.execute(
                select(JournalEntry).where(
                    JournalEntry.tenant_id == tenant_id,
                    JournalEntry.reference_type == "customer_invoice",
                    JournalEntry.reference_id.is_not(None),
                )
            )
            .scalars()
            .all()
        )
        if inv_journals:
            valid_inv_pubs = set(
                db.execute(
                    select(CustomerInvoice.public_id).where(
                        CustomerInvoice.tenant_id == tenant_id
                    )
                )
                .scalars()
                .all()
            )
            for je in inv_journals:
                if je.reference_id not in valid_inv_pubs:
                    for pay in (
                        db.execute(
                            select(CustomerInvoicePayment).where(
                                CustomerInvoicePayment.tenant_id == tenant_id,
                                CustomerInvoicePayment.journal_entry_id == je.id,
                            )
                        )
                        .scalars()
                        .all()
                    ):
                        pay.journal_entry_id = None
                    db.delete(je)
                    details["orphans_removed"] += 1
            db.flush()

        # 3. Bersihkan pasangan 1104/3102 Gudang Fallback & reklasifikasi 3102 tersisa ke 2101
        coa_3102 = db.execute(
            select(ChartOfAccount).where(
                ChartOfAccount.tenant_id == tenant_id,
                ChartOfAccount.code == "3102",
            )
        ).scalar_one_or_none()
        if coa_3102 is not None:
            cand_ids = (
                db.execute(
                    select(JournalEntry.id)
                    .join(JournalLine, JournalLine.journal_entry_id == JournalEntry.id)
                    .where(
                        JournalEntry.tenant_id == tenant_id,
                        JournalEntry.reference_type.in_(["pos_sale", "customer_invoice"]),
                        JournalLine.account_id == coa_3102.id,
                    )
                    .distinct()
                )
                .scalars()
                .all()
            )
            if cand_ids:
                cand_entries = (
                    db.execute(
                        select(JournalEntry)
                        .options(selectinload(JournalEntry.lines).selectinload(JournalLine.account))
                        .where(
                            JournalEntry.tenant_id == tenant_id,
                            JournalEntry.id.in_(cand_ids),
                        )
                    )
                    .scalars()
                    .all()
                )
                for je in cand_entries:
                    lines_all = list(je.lines)
                    lines_3102 = [
                        ln for ln in lines_all if ln.account and ln.account.code == "3102"
                    ]
                    removed_ids = set()
                    for ln3102 in lines_3102:
                        amt = to_decimal(ln3102.credit)
                        if amt <= ZERO_MONEY or to_decimal(ln3102.debit) > ZERO_MONEY:
                            continue
                        match_1104 = None
                        for ln in lines_all:
                            if ln.id in removed_ids or not ln.account or ln.account.code != "1104":
                                continue
                            if to_decimal(ln.debit) != amt or to_decimal(ln.credit) != ZERO_MONEY:
                                continue
                            memo_low = (ln.memo or "").lower()
                            if "gudang fallback" in memo_low or "aset gudang otomatis" in memo_low:
                                match_1104 = ln
                                break
                            if match_1104 is None:
                                match_1104 = ln
                        if match_1104 is not None:
                            removed_ids.add(ln3102.id)
                            removed_ids.add(match_1104.id)
                    if removed_ids:
                        remaining = [ln for ln in lines_all if ln.id not in removed_ids]
                        new_deb = sum((to_decimal(ln.debit) for ln in remaining), ZERO_MONEY).quantize(
                            MONEY_QUANT, rounding=ROUND_HALF_UP
                        )
                        new_cred = sum((to_decimal(ln.credit) for ln in remaining), ZERO_MONEY).quantize(
                            MONEY_QUANT, rounding=ROUND_HALF_UP
                        )
                        if remaining and new_deb == new_cred and new_deb > ZERO_MONEY:
                            for ln in lines_all:
                                if ln.id in removed_ids:
                                    db.delete(ln)
                            je.total_debit = new_deb
                            je.total_credit = new_cred
                            db.flush()
                            db.expire(je, ["lines"])
                            details["fallback_3102_cleaned"] += 1
                db.flush()

            coa_map_now = ensure_tenant_coa(db, tenant_id)
            acc_2101 = coa_map_now.get("2101")
            if acc_2101 is not None:
                rem_3102 = (
                    db.execute(
                        select(JournalLine).where(
                            JournalLine.tenant_id == tenant_id,
                            JournalLine.account_id == coa_3102.id,
                        )
                    )
                    .scalars()
                    .all()
                )
                for ln in rem_3102:
                    ln.account_id = acc_2101.id
                    if ln.memo:
                        ln.memo = (
                            ln.memo.replace("3102", "2101")
                            .replace("Penyesuaian persediaan", "Pengadaan stok utang usaha")
                        )[:255]
                    details["manual_3102_reclassified"] += 1
                db.flush()

            used_3102 = int(
                db.execute(
                    select(func.count(JournalLine.id)).where(
                        JournalLine.tenant_id == tenant_id,
                        JournalLine.account_id == coa_3102.id,
                    )
                ).scalar_one()
                or 0
            )
            if used_3102 == 0 and coa_3102.is_active:
                coa_3102.is_active = False
            db.flush()

        # 4. Lengkapi jurnal tagihan pelanggan & pembayarannya yang belum berjurnal
        existing_inv_jrn_pubs = set(
            db.execute(
                select(JournalEntry.reference_id).where(
                    JournalEntry.tenant_id == tenant_id,
                    JournalEntry.reference_type == "customer_invoice",
                    JournalEntry.reference_id.is_not(None),
                )
            )
            .scalars()
            .all()
        )
        cust_invoices = (
            db.execute(
                select(CustomerInvoice)
                .options(
                    selectinload(CustomerInvoice.items),
                    selectinload(CustomerInvoice.payments),
                )
                .where(CustomerInvoice.tenant_id == tenant_id)
                .order_by(CustomerInvoice.invoice_date.asc(), CustomerInvoice.id.asc())
            )
            .scalars()
            .all()
        )
        cust_name_map = {
            c.id: c.name
            for c in db.execute(
                select(Customer).where(Customer.tenant_id == tenant_id)
            )
            .scalars()
            .all()
        }

        for inv in cust_invoices:
            total_amt = to_decimal(inv.total_amount)
            if total_amt <= ZERO_MONEY:
                continue
            c_name = cust_name_map.get(inv.customer_id, "Pelanggan")
            if inv.public_id not in existing_inv_jrn_pubs:
                # Hitung pembayaran yang mungkin sudah punya jurnal terpisah agar tidak dobel
                existing_pay_deb = ZERO_MONEY
                pay_ref_prefix = f"{inv.public_id}:"
                existing_pay_jrns = (
                    db.execute(
                        select(JournalEntry).where(
                            JournalEntry.tenant_id == tenant_id,
                            JournalEntry.reference_type == "customer_invoice_payment",
                            JournalEntry.reference_id.like(f"{pay_ref_prefix}%"),
                        )
                    )
                    .scalars()
                    .all()
                )
                for pj in existing_pay_jrns:
                    existing_pay_deb += to_decimal(pj.total_debit)
                paid_plus_over = (
                    to_decimal(inv.paid_amount) + to_decimal(inv.overpaid_amount or ZERO_MONEY)
                ).quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)
                init_recv = max(ZERO_MONEY, (paid_plus_over - existing_pay_deb).quantize(MONEY_QUANT, rounding=ROUND_HALF_UP))
                overpaid_val = to_decimal(inv.overpaid_amount or ZERO_MONEY)
                inv_items_for_jrn: List[Any] = list(inv.items or [])
                items_sum = sum((to_decimal(it.subtotal) for it in inv_items_for_jrn), ZERO_MONEY).quantize(
                    MONEY_QUANT, rounding=ROUND_HALF_UP
                )
                if not inv_items_for_jrn or items_sum != total_amt:
                    inv_items_for_jrn = [
                        SimpleNamespace(item_type="service", subtotal=total_amt)
                    ]
                issue_jrn = _post_customer_invoice_issue_journal(
                    db,
                    invoice=inv,
                    customer_name=c_name,
                    items=inv_items_for_jrn,
                    payment_method=inv.last_payment_method or "cash",
                    payment_method_label=inv.last_payment_method_label,
                    payment_account_id=None,
                    initial_received=init_recv,
                    overpaid_amount=overpaid_val,
                    auto_in_cost_total=ZERO_MONEY,
                    cogs_out_total=ZERO_MONEY,
                    created_by=actor_user_id if actor_user_id is not None else inv.created_by,
                )
                if issue_jrn is not None:
                    existing_inv_jrn_pubs.add(inv.public_id)
                    details["missing_journals_added"] += 1
                    # Tautkan CustomerInvoicePayment awal yang sudah tercakup dalam issue_jrn
                    running_covered = ZERO_MONEY
                    for pay in sorted(inv.payments or [], key=lambda p: (p.payment_date, p.id)):
                        if pay.journal_entry_id is not None:
                            continue
                        p_recv = to_decimal(pay.amount_received)
                        if (running_covered + p_recv) <= init_recv:
                            pay.journal_entry_id = issue_jrn.id
                            running_covered = (running_covered + p_recv).quantize(
                                MONEY_QUANT, rounding=ROUND_HALF_UP
                            )

        # Backfill CustomerInvoicePayment yang masih yatim tanpa journal_entry_id
        valid_jrn_ids = set(
            db.execute(
                select(JournalEntry.id).where(JournalEntry.tenant_id == tenant_id)
            )
            .scalars()
            .all()
        )
        inv_by_id = {inv.id: inv for inv in cust_invoices}
        all_inv_payments = (
            db.execute(
                select(CustomerInvoicePayment)
                .where(CustomerInvoicePayment.tenant_id == tenant_id)
                .order_by(CustomerInvoicePayment.payment_date.asc(), CustomerInvoicePayment.id.asc())
            )
            .scalars()
            .all()
        )
        for pay in all_inv_payments:
            if pay.journal_entry_id is not None and pay.journal_entry_id in valid_jrn_ids:
                continue
            parent_inv = inv_by_id.get(pay.invoice_id)
            if parent_inv is None or parent_inv.public_id not in existing_inv_jrn_pubs:
                continue
            # Cek apakah sudah dibukukan pada jurnal penerbitan
            already_cash_for_inv = ZERO_MONEY
            cash_rows = db.execute(
                select(func.coalesce(func.sum(JournalLine.debit), 0))
                .join(JournalEntry, JournalEntry.id == JournalLine.journal_entry_id)
                .join(ChartOfAccount, ChartOfAccount.id == JournalLine.account_id)
                .where(
                    JournalEntry.tenant_id == tenant_id,
                    ChartOfAccount.code.in_(("1101", "1102")),
                    (
                        (
                            (JournalEntry.reference_type == "customer_invoice")
                            & (JournalEntry.reference_id == parent_inv.public_id)
                        )
                        | (
                            (JournalEntry.reference_type == "customer_invoice_payment")
                            & (JournalEntry.reference_id.like(f"{parent_inv.public_id}:%"))
                        )
                    ),
                )
            ).scalar_one()
            already_cash_for_inv = to_decimal(cash_rows)
            expected_total_paid = (
                to_decimal(parent_inv.paid_amount)
                + to_decimal(parent_inv.overpaid_amount or ZERO_MONEY)
            ).quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)
            p_recv = to_decimal(pay.amount_received)
            if p_recv > ZERO_MONEY and (already_cash_for_inv + p_recv) <= expected_total_paid:
                pay_jrn = _post_customer_invoice_payment_journal(
                    db,
                    invoice=parent_inv,
                    customer_name=cust_name_map.get(parent_inv.customer_id, "Pelanggan"),
                    amount_received=p_recv,
                    applied_amount=to_decimal(pay.applied_amount),
                    overpaid_amount=to_decimal(pay.overpaid_amount),
                    payment_method=pay.payment_method or "cash",
                    payment_method_label=pay.payment_method_label,
                    payment_account_id=pay.payment_account_id,
                    payment_date=pay.payment_date,
                    pay_ref_id=f"{parent_inv.public_id}:rcn-{pay.id}"[:36],
                    created_by=actor_user_id if actor_user_id is not None else pay.created_by,
                )
                pay.journal_entry_id = pay_jrn.id
                valid_jrn_ids.add(pay_jrn.id)
                details["missing_journals_added"] += 1

        # 5. Lengkapi jurnal POS SalesTransaction yang belum berjurnal
        existing_pos_jrn_pubs = set(
            db.execute(
                select(JournalEntry.reference_id).where(
                    JournalEntry.tenant_id == tenant_id,
                    JournalEntry.reference_type == "pos_sale",
                    JournalEntry.reference_id.is_not(None),
                )
            )
            .scalars()
            .all()
        )
        pos_sales = (
            db.execute(
                select(SalesTransaction)
                .options(selectinload(SalesTransaction.items))
                .where(SalesTransaction.tenant_id == tenant_id)
                .order_by(SalesTransaction.sale_date.asc(), SalesTransaction.id.asc())
            )
            .scalars()
            .all()
        )
        for sale in pos_sales:
            if getattr(sale, "transaction_kind", "sale") == "return":
                continue
            if sale.public_id in existing_pos_jrn_pubs or not sale.items:
                continue
            has_mov = (
                db.execute(
                    select(InventoryMovement.id)
                    .where(
                        InventoryMovement.tenant_id == tenant_id,
                        InventoryMovement.reference_type == "pos_sale",
                        InventoryMovement.reference_id == sale.public_id,
                    )
                    .limit(1)
                ).scalar_one_or_none()
                is not None
            )
            if has_mov:
                jrn_new = _post_pos_sale_journal_lines_only(
                    db, sale=sale, created_by=actor_user_id
                )
            else:
                jrn_new = post_pos_sale_journal(
                    db, sale=sale, items=sale.items, created_by=actor_user_id
                )
            if jrn_new is not None:
                existing_pos_jrn_pubs.add(sale.public_id)
                details["missing_journals_added"] += 1

        # 6. Lengkapi jurnal OperationalIncome & OperationalExpense yang belum berjurnal
        existing_inc_pubs = set(
            db.execute(
                select(JournalEntry.reference_id).where(
                    JournalEntry.tenant_id == tenant_id,
                    JournalEntry.reference_type == "operational_income",
                    JournalEntry.reference_id.is_not(None),
                )
            )
            .scalars()
            .all()
        )
        for inc in (
            db.execute(
                select(OperationalIncome)
                .where(OperationalIncome.tenant_id == tenant_id)
                .order_by(OperationalIncome.income_date.asc(), OperationalIncome.id.asc())
            )
            .scalars()
            .all()
        ):
            if inc.public_id not in existing_inc_pubs and to_decimal(inc.amount) > ZERO_MONEY:
                post_operational_income_journal(db, income=inc, created_by=actor_user_id)
                existing_inc_pubs.add(inc.public_id)
                details["missing_journals_added"] += 1

        existing_exp_pubs = set(
            db.execute(
                select(JournalEntry.reference_id).where(
                    JournalEntry.tenant_id == tenant_id,
                    JournalEntry.reference_type.in_(["operational_expense", "shipping_settlement"]),
                    JournalEntry.reference_id.is_not(None),
                )
            )
            .scalars()
            .all()
        )
        for exp in (
            db.execute(
                select(OperationalExpense)
                .where(OperationalExpense.tenant_id == tenant_id)
                .order_by(OperationalExpense.expense_date.asc(), OperationalExpense.id.asc())
            )
            .scalars()
            .all()
        ):
            if exp.public_id not in existing_exp_pubs and to_decimal(exp.amount) > ZERO_MONEY:
                post_operational_expense_journal(db, expense=exp, created_by=actor_user_id)
                existing_exp_pubs.add(exp.public_id)
                details["missing_journals_added"] += 1
        db.flush()

        # 7. Seragamkan nomor jurnal & sinkronkan total header dari baris
        tenant_entries = (
            db.execute(
                select(JournalEntry)
                .options(selectinload(JournalEntry.lines))
                .where(JournalEntry.tenant_id == tenant_id)
                .order_by(JournalEntry.entry_date.asc(), JournalEntry.id.asc())
                .execution_options(populate_existing=True)
            )
            .scalars()
            .all()
        )
        for je in tenant_entries:
            curr_no = (je.entry_number or "").strip()
            if not JOURNAL_NUMBER_PATTERN.match(curr_no):
                je.entry_number = _next_entry_number(db, tenant_id, je.entry_date)
                db.flush()
                details["entry_numbers_fixed"] += 1
            line_deb = sum((to_decimal(ln.debit) for ln in je.lines), ZERO_MONEY).quantize(
                MONEY_QUANT, rounding=ROUND_HALF_UP
            )
            line_cred = sum((to_decimal(ln.credit) for ln in je.lines), ZERO_MONEY).quantize(
                MONEY_QUANT, rounding=ROUND_HALF_UP
            )
            if (
                line_deb > ZERO_MONEY
                and line_deb == line_cred
                and (to_decimal(je.total_debit) != line_deb or to_decimal(je.total_credit) != line_cred)
            ):
                je.total_debit = line_deb
                je.total_credit = line_cred
                details["header_totals_fixed"] += 1
        db.flush()

        # 8. Rekonsiliasi TaxRecord milik tenant_id
        get_or_create_tenant_setting(db, tenant_id)
        db.flush()
        tax_stats = reconcile_tax_records_task46b(db, tenant_id=tenant_id)
        details["tax_records_reconciled"] = (
            tax_stats["settings_umkm_enabled"]
            + tax_stats["overlapping_records_removed"]
            + tax_stats["umkm_due_recomputed"]
        )

        # 9. Hitung ringkasan akhir langsung dari journal_lines tenant_id
        sum_row = db.execute(
            select(
                func.coalesce(func.sum(JournalLine.debit), 0),
                func.coalesce(func.sum(JournalLine.credit), 0),
            )
            .join(JournalEntry, JournalEntry.id == JournalLine.journal_entry_id)
            .where(JournalEntry.tenant_id == tenant_id)
        ).one()
        balanced_debit = to_decimal(sum_row[0]).quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)
        balanced_credit = to_decimal(sum_row[1]).quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)
        is_balanced = balanced_debit == balanced_credit

        final_entry_count = int(
            db.execute(
                select(func.count(JournalEntry.id)).where(JournalEntry.tenant_id == tenant_id)
            ).scalar_one()
            or 0
        )
        removed_duplicates_count = (
            details["duplicates_removed"] + details["orphans_removed"]
        )
        fixed_or_added_count = (
            details["fallback_3102_cleaned"]
            + details["manual_3102_reclassified"]
            + details["missing_journals_added"]
            + details["entry_numbers_fixed"]
            + details["header_totals_fixed"]
            + details["tax_records_reconciled"]
        )
        checked_count = final_entry_count + removed_duplicates_count

        if dry_run:
            if removed_duplicates_count == 0 and fixed_or_added_count == 0:
                msg = (
                    f"Pratinjau selesai: {checked_count} jurnal sudah rapi dan seimbang "
                    f"(Debit = Kredit Rp {balanced_debit:,.2f}).".replace(",", ".")
                )
            else:
                msg = (
                    f"Pratinjau menemukan {removed_duplicates_count} entri ganda/yatim dan "
                    f"{fixed_or_added_count} penyesuaian jurnal yang siap dirapikan."
                )
            sp.rollback()
        else:
            if removed_duplicates_count == 0 and fixed_or_added_count == 0:
                msg = (
                    f"Semua pembukuan sudah rapi & seimbang ({checked_count} jurnal diperiksa, "
                    f"tidak ada data yang perlu diubah)."
                )
            else:
                msg = (
                    f"Sinkronisasi selesai: {removed_duplicates_count} duplikat dibersihkan, "
                    f"{fixed_or_added_count} jurnal/pajak dirapikan, dan seluruh saldo seimbang."
                )
            sp.commit()

        return {
            "dry_run": dry_run,
            "checked_count": checked_count,
            "fixed_or_added_count": fixed_or_added_count,
            "removed_duplicates_count": removed_duplicates_count,
            "balanced_debit": balanced_debit,
            "balanced_credit": balanced_credit,
            "is_balanced": is_balanced,
            "message": msg,
            "details": details,
        }
    except Exception:
        if sp.is_active:
            sp.rollback()
        raise


def reverse_entries_by_reference(
    db: Session,
    *,
    tenant_id: str,
    reference_type: str,
    reference_id: str,
    superseded_reference_type: str,
    reversal_reference_type: str,
    memo_label: str,
    description_tag: str,
    actor_user_id: Optional[int],
) -> List[str]:
    """
    Balikkan seluruh Jurnal Umum SAK seimbang berdasarkan reference_type & reference_id
    lalu tandai entri lama (`superseded_reference_type`) agar tidak memicu jurnal ulang.
    """
    old_entries = (
        db.execute(
            select(JournalEntry)
            .options(selectinload(JournalEntry.lines))
            .where(
                JournalEntry.tenant_id == tenant_id,
                JournalEntry.reference_type == reference_type,
                JournalEntry.reference_id == reference_id,
            )
            .order_by(JournalEntry.id.asc())
        )
        .scalars()
        .all()
    )
    if not old_entries:
        return []

    coa_rows = db.execute(
        select(ChartOfAccount.id, ChartOfAccount.code).where(ChartOfAccount.tenant_id == tenant_id)
    ).all()
    coa_id_to_code: Dict[int, str] = {int(cid): str(ccode) for cid, ccode in coa_rows}

    reversal_numbers: List[str] = []
    for old_je in old_entries:
        rev_lines: List[Dict[str, Any]] = []
        for ln in old_je.lines or []:
            acc_code = coa_id_to_code.get(int(ln.account_id))
            if not acc_code:
                continue
            d_val = to_decimal(ln.debit)
            c_val = to_decimal(ln.credit)
            if d_val <= ZERO_MONEY and c_val <= ZERO_MONEY:
                continue
            rev_lines.append(
                {
                    "account_code": acc_code,
                    "debit": c_val,
                    "credit": d_val,
                    "memo": memo_label[:255],
                }
            )
        old_je.reference_type = superseded_reference_type[:40]
        old_je.reference_id = f"old-{old_je.id}:{reference_id}"[:36]
        old_je.description = f"{old_je.description} [{description_tag}]"[:255]
        if len(rev_lines) >= 2:
            rev_entry = create_balanced_journal(
                db,
                tenant_id=tenant_id,
                branch_id=old_je.branch_id,
                entry_date=old_je.entry_date,
                reference_type=reversal_reference_type[:40],
                reference_id=f"rev-{old_je.id}:{reference_id}"[:36],
                description=f"{memo_label} ({old_je.entry_number})"[:255],
                lines=rev_lines,
                created_by=actor_user_id,
            )
            reversal_numbers.append(rev_entry.entry_number)
    db.flush()
    return reversal_numbers
