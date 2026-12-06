import csv
import hashlib
import html
import io
import json
import zipfile
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from typing import Any, Dict, List, Optional, Set, Tuple

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.customer_invoice import CustomerInvoice
from app.models.customer_recurring import Customer
from app.models.user import User
from app.schemas.invoice_schema import (
    BillingMode,
    CustomerInvoiceCreate,
    CustomerInvoiceImportResponse,
    CustomerInvoiceImportRowError,
    CustomerInvoiceItemInput,
    RecurringFrequency,
)
from app.services.accounting_service import MONEY_QUANT, ZERO_MONEY
from app.services.audit_service import log_audit
from app.services.customer_service import clean_customer_display_name, normalize_customer_name
from app.services.invoice_service import create_customer_invoice
from app.services.master_item_import_service import iter_xlsx_rows, parse_money_decimal

WIB_TZ = timezone(timedelta(hours=7))
MAX_INVOICE_IMPORT_BYTES = 5 * 1024 * 1024
MAX_INVOICE_IMPORT_ROWS = 2000

INVOICE_HEADER_ALIASES: Dict[str, Set[str]] = {
    "customer_name": {
        "nama",
        "nama anggota",
        "nama pelanggan",
        "nama member",
        "pelanggan",
        "anggota",
        "member",
        "customer",
        "customer name",
        "name",
    },
    "customer_whatsapp": {
        "wa",
        "whatsapp",
        "no wa",
        "hp",
        "no hp",
        "telepon",
        "telp",
        "phone",
        "customer whatsapp",
    },
    "customer_address": {
        "alamat",
        "address",
        "customer address",
    },
    "item_name": {
        "paket",
        "item",
        "nama item",
        "nama paket",
        "produk",
        "jasa",
        "layanan",
        "paket wifi",
        "item name",
        "paket item",
    },
    "item_notes": {
        "keterangan item",
        "catatan item",
        "detail",
        "deskripsi",
        "item notes",
    },
    "item_type": {
        "jenis",
        "jenis item",
        "tipe",
        "item type",
    },
    "qty": {
        "qty",
        "jumlah",
        "banyak",
        "quantity",
    },
    "unit": {
        "satuan",
        "unit",
    },
    "unit_price": {
        "unit price",
        "harga satuan",
        "price",
        "amount",
        "nominal",
        "harga",
        "tarif",
        "tagihan",
        "jumlah tagihan",
        "total",
        "subtotal",
        "biaya",
    },
    "billing_mode": {
        "mode",
        "mode tagihan",
        "siklus",
        "jenis tagihan",
        "billing mode",
        "rutin",
    },
    "recurring_frequency": {
        "frekuensi",
        "periode ulang",
        "frequency",
        "recurring frequency",
    },
    "invoice_date": {
        "tanggal",
        "tgl",
        "tanggal tagihan",
        "tgl tagihan",
        "invoice date",
        "periode",
    },
    "due_date": {
        "jatuh tempo",
        "tgl jatuh tempo",
        "due date",
    },
    "status": {
        "status",
        "status bayar",
        "status tagihan",
    },
    "notes": {
        "catatan",
        "catatan tagihan",
        "keterangan",
        "notes",
    },
}

_UNIT_PRICE_PRIORITY_TOKENS = frozenset(
    {"unit price", "harga satuan", "price", "nominal", "harga", "tarif", "tagihan", "jumlah tagihan"}
)


def _norm_header_token(raw: Any) -> str:
    return " ".join(_clean_text(raw, 80).lower().replace("_", " ").replace("-", " ").split())


def _parse_invoice_money_decimal(raw: Any) -> Decimal:
    """Konversi nominal tagihan (angka biasa, 150000.00, Rp 150.000, maupun notasi E Excel) ke Decimal(18,2)."""
    if raw is None:
        return ZERO_MONEY
    if isinstance(raw, Decimal):
        val = raw.quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)
        return val if val >= ZERO_MONEY else ZERO_MONEY
    if isinstance(raw, int) and not isinstance(raw, bool):
        val = Decimal(raw).quantize(MONEY_QUANT)
        return val if val >= ZERO_MONEY else ZERO_MONEY

    s = str(raw).strip()
    if not s:
        return ZERO_MONEY
    # Jika string adalah notasi ilmiah Excel (mis. 1.5E+5) atau angka desimal polos titik tanpa koma/Rp
    if ("e" in s.lower() or "+" in s) and "rp" not in s.lower():
        try:
            dec = Decimal(s).quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)
            return dec if dec >= ZERO_MONEY else ZERO_MONEY
        except (InvalidOperation, ValueError):
            pass
    return parse_money_decimal(s)


def _clean_text(raw: Any, max_len: int = 150) -> str:
    if raw is None:
        return ""
    text = html.unescape(str(raw)).replace("\xa0", " ")
    collapsed = " ".join(text.strip().split())
    return collapsed[:max_len]


def _parse_qty_decimal(raw: Any) -> Decimal:
    if raw is None or str(raw).strip() == "":
        return Decimal("1.00")
    if isinstance(raw, (bool, float)):
        return Decimal("1.00")
    s = str(raw).strip().replace(",", ".")
    try:
        dec = Decimal(s).quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)
        return dec if dec > ZERO_MONEY else Decimal("1.00")
    except (InvalidOperation, ValueError):
        return Decimal("1.00")


def _parse_date_flexible(raw: Any, default_val: date) -> date:
    if raw is None:
        return default_val
    if isinstance(raw, date) and not isinstance(raw, datetime):
        return raw
    if isinstance(raw, datetime):
        return raw.date()

    s = _clean_text(raw, 40)
    if not s:
        return default_val

    # Excel serial date integer (misal 46362 -> YYYY-MM-DD)
    if s.isdigit():
        try:
            serial = int(s)
            if 20000 <= serial <= 80000:
                return date(1899, 12, 30) + timedelta(days=serial)
        except ValueError:
            pass

    for fmt in ("%Y-%m-%d", "%d/%m/%Y", "%d-%m-%Y", "%Y/%m/%d", "%d/%m/%y", "%d-%m-%y"):
        try:
            return datetime.strptime(s, fmt).date()
        except ValueError:
            continue
    return default_val


def _parse_billing_mode(
    raw_mode: str,
    default_mode: BillingMode,
) -> BillingMode:
    s = raw_mode.strip().lower()
    if not s:
        return default_mode
    if any(tok in s for tok in ("one_time", "sekali", "tunai", "satuan")):
        return "one_time"
    if any(tok in s for tok in ("recurring", "bulanan", "rutin", "monthly", "mingguan", "tahunan", "ya", "true")):
        return "recurring"
    return default_mode


def _parse_frequency(
    raw_freq: str,
    raw_mode: str,
    default_freq: RecurringFrequency,
) -> RecurringFrequency:
    combined = f"{raw_freq} {raw_mode}".strip().lower()
    if not combined:
        return default_freq
    if "minggu" in combined or "weekly" in combined:
        return "weekly"
    if "3 bulan" in combined or "triwulan" in combined or "quarter" in combined:
        return "quarterly"
    if "6 bulan" in combined or "semester" in combined or "semi_annual" in combined:
        return "semi_annual"
    if "tahun" in combined or "annual" in combined:
        return "annual"
    if "bulan" in combined or "month" in combined:
        return "monthly"
    return default_freq


def _parse_item_type(raw_type: str) -> str:
    s = raw_type.strip().lower()
    if s in ("goods", "barang", "produk", "stok"):
        return "goods"
    if s in ("other", "lainnya"):
        return "other"
    return "service"


def _detect_header_cols(row_cells: List[str]) -> Optional[Dict[str, int]]:
    mapping: Dict[str, int] = {}
    hits = 0
    for idx, val in enumerate(row_cells):
        norm = _norm_header_token(val)
        if not norm:
            continue
        for field_name, aliases in INVOICE_HEADER_ALIASES.items():
            if norm in aliases:
                if field_name not in mapping:
                    mapping[field_name] = idx
                    hits += 1
                elif field_name == "unit_price" and norm in _UNIT_PRICE_PRIORITY_TOKENS:
                    mapping[field_name] = idx
                break
    if "customer_name" in mapping and ("unit_price" in mapping or hits >= 2):
        return mapping
    return None


def _row_to_normalized_dict(
    row_cells: List[str],
    header_map: Optional[Dict[str, int]],
) -> Dict[str, Any]:
    if header_map is not None:
        out: Dict[str, Any] = {}
        for field_name, idx in header_map.items():
            out[field_name] = row_cells[idx] if idx < len(row_cells) else ""
        return out

    # Tanpa header terstruktur: dukung format sederhana 2 kolom (Nama, Nominal) atau 3 kolom (Nama, Paket, Nominal)
    non_empty = [c for c in row_cells]
    if len(non_empty) == 2:
        return {
            "customer_name": non_empty[0],
            "unit_price": non_empty[1],
        }
    if len(non_empty) >= 3:
        return {
            "customer_name": non_empty[0],
            "item_name": non_empty[1],
            "unit_price": non_empty[2],
            "notes": non_empty[3] if len(non_empty) >= 4 else "",
        }
    return {"customer_name": non_empty[0] if non_empty else ""}


def _parse_csv_records(raw_bytes: bytes) -> List[Tuple[int, Dict[str, Any]]]:
    text: Optional[str] = None
    for encoding in ("utf-8-sig", "utf-8", "cp1252", "latin-1"):
        try:
            text = raw_bytes.decode(encoding)
            break
        except UnicodeDecodeError:
            continue
    if text is None:
        raise ValueError("File CSV tidak dapat dibaca. Gunakan encoding UTF-8.")

    sample = "\n".join(text.splitlines()[:10])
    delimiter = ","
    if ";" in sample and sample.count(";") >= sample.count(","):
        delimiter = ";"
    elif "\t" in sample and sample.count("\t") > sample.count(","):
        delimiter = "\t"

    reader = csv.reader(io.StringIO(text), delimiter=delimiter)
    raw_rows: List[Tuple[int, List[str]]] = []
    for line_no, cols in enumerate(reader, start=1):
        if not any(str(c or "").strip() for c in cols):
            continue
        raw_rows.append((line_no, [str(c or "") for c in cols]))

    if not raw_rows:
        return []

    first_row_num, first_cols = raw_rows[0]
    header_map = _detect_header_cols(first_cols)
    start_idx = 1 if header_map is not None else 0

    records: List[Tuple[int, Dict[str, Any]]] = []
    for r_num, cols in raw_rows[start_idx:]:
        if _detect_header_cols(cols) is not None:
            continue
        records.append((r_num, _row_to_normalized_dict(cols, header_map)))
    return records


def _parse_xlsx_records(raw_bytes: bytes) -> List[Tuple[int, Dict[str, Any]]]:
    if not raw_bytes[:2] == b"PK":
        raise ValueError("Isi file bukan arsip Excel (.xlsx) yang valid.")
    try:
        rows_iter = iter_xlsx_rows(io.BytesIO(raw_bytes))
        raw_rows: List[Tuple[int, List[str]]] = []
        for idx, row_dict in enumerate(rows_iter, start=1):
            if not row_dict:
                continue
            max_col = max(row_dict.keys())
            cols = [str(row_dict.get(i, "") or "") for i in range(max_col + 1)]
            if not any(c.strip() for c in cols):
                continue
            raw_rows.append((idx, cols))
    except zipfile.BadZipFile as exc:
        raise ValueError("File Excel (.xlsx) rusak atau tidak valid.") from exc

    if not raw_rows:
        return []

    _first_num, first_cols = raw_rows[0]
    header_map = _detect_header_cols(first_cols)
    start_idx = 1 if header_map is not None else 0

    records: List[Tuple[int, Dict[str, Any]]] = []
    for r_num, cols in raw_rows[start_idx:]:
        if _detect_header_cols(cols) is not None:
            continue
        records.append((r_num, _row_to_normalized_dict(cols, header_map)))
    return records


def _parse_json_records(raw_bytes: bytes) -> List[Tuple[int, Dict[str, Any]]]:
    try:
        parsed = json.loads(raw_bytes.decode("utf-8-sig"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise ValueError("Format JSON tidak valid. Pastikan file UTF-8 berstruktur array objek.") from exc

    if isinstance(parsed, dict):
        if isinstance(parsed.get("items"), list):
            parsed = parsed["items"]
        elif isinstance(parsed.get("rows"), list):
            parsed = parsed["rows"]
        else:
            raise ValueError("JSON objek wajib memiliki field list 'items' atau 'rows'.")
    if not isinstance(parsed, list):
        raise ValueError("Isi JSON wajib berupa daftar array objek tagihan.")

    records: List[Tuple[int, Dict[str, Any]]] = []
    for idx, entry in enumerate(parsed, start=1):
        if isinstance(entry, dict):
            normalized: Dict[str, Any] = {}
            for k, v in entry.items():
                spaced_norm = _norm_header_token(k)
                mapped_key = spaced_norm
                for std_field, aliases in INVOICE_HEADER_ALIASES.items():
                    if spaced_norm == std_field.replace("_", " ") or spaced_norm in aliases:
                        mapped_key = std_field
                        break
                normalized[mapped_key] = v
            records.append((idx, normalized))
        else:
            records.append((idx, {"customer_name": ""}))
    return records


def _deterministic_import_req_id(
    tenant_id: str,
    invoice_date: date,
    norm_cust: str,
    norm_item: str,
    total_amount: Decimal,
) -> str:
    raw = f"t35a|{tenant_id}|{invoice_date.isoformat()}|{norm_cust}|{norm_item}|{total_amount:.2f}"
    digest = hashlib.sha256(raw.encode("utf-8")).hexdigest()
    return f"t35a-{digest[:36]}"


def _is_duplicate_invoice(
    db: Session,
    *,
    tenant_id: str,
    norm_cust: str,
    invoice_date: date,
    total_amount: Decimal,
    client_req_id: str,
) -> bool:
    by_req = db.execute(
        select(CustomerInvoice.id).where(
            CustomerInvoice.tenant_id == tenant_id,
            CustomerInvoice.client_request_id == client_req_id,
        )
    ).scalar_one_or_none()
    if by_req is not None:
        return True

    by_natural = db.execute(
        select(CustomerInvoice.id)
        .join(Customer, Customer.id == CustomerInvoice.customer_id)
        .where(
            CustomerInvoice.tenant_id == tenant_id,
            Customer.tenant_id == tenant_id,
            Customer.normalized_name == norm_cust,
            CustomerInvoice.invoice_date == invoice_date,
            CustomerInvoice.total_amount == total_amount,
        )
        .limit(1)
    ).scalar_one_or_none()
    return by_natural is not None


def import_customer_invoices_from_bytes(
    db: Session,
    *,
    raw_bytes: bytes,
    filename: str,
    tenant_id: str,
    current_user: User,
    dry_run: bool = False,
    default_billing_mode: BillingMode = "recurring",
    default_recurring_frequency: RecurringFrequency = "monthly",
    default_invoice_date: Optional[date] = None,
    ip_address: Optional[str] = None,
) -> CustomerInvoiceImportResponse:
    """Parse dan impor tagihan CSV/XLSX/JSON ke tenant_id aktif secara idempoten dengan Jurnal SAK."""
    lower_name = (filename or "").strip().lower()
    if lower_name.endswith(".xlsx"):
        file_format = "xlsx"
        records = _parse_xlsx_records(raw_bytes)
    elif lower_name.endswith(".csv"):
        file_format = "csv"
        records = _parse_csv_records(raw_bytes)
    elif lower_name.endswith(".json"):
        file_format = "json"
        records = _parse_json_records(raw_bytes)
    else:
        raise ValueError("Format file wajib .csv, .xlsx (Excel), atau .json.")

    if len(records) > MAX_INVOICE_IMPORT_ROWS:
        raise ValueError(
            f"Maksimal {MAX_INVOICE_IMPORT_ROWS} baris per file impor agar tetap cepat dan aman."
        )

    fallback_date = default_invoice_date or datetime.now(WIB_TZ).date()
    imported_count = 0
    skipped_duplicate_count = 0
    errors: List[CustomerInvoiceImportRowError] = []
    imported_total = ZERO_MONEY
    sample_invoices: List[str] = []
    seen_in_file: Set[Tuple[str, date, Decimal]] = set()

    for row_number, raw_row in records:
        cust_name = clean_customer_display_name(_clean_text(raw_row.get("customer_name"), 120))
        if len(cust_name) < 2:
            errors.append(
                CustomerInvoiceImportRowError(
                    row_number=row_number,
                    customer_name=cust_name or None,
                    message="Nama anggota/pelanggan minimal 2 huruf.",
                )
            )
            continue

        unit_price = _parse_invoice_money_decimal(raw_row.get("unit_price"))
        qty = _parse_qty_decimal(raw_row.get("qty"))
        row_total = (unit_price * qty).quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)
        if row_total <= ZERO_MONEY:
            errors.append(
                CustomerInvoiceImportRowError(
                    row_number=row_number,
                    customer_name=cust_name,
                    message="Nominal tagihan harus lebih besar dari Rp 0.",
                )
            )
            continue

        raw_status = _clean_text(raw_row.get("status"), 30).lower()
        init_paid = (
            row_total
            if raw_status in ("paid", "lunas", "selesai")
            else ZERO_MONEY
        )

        item_name = _clean_text(raw_row.get("item_name"), 150) or "Tagihan Bulanan"
        item_notes = _clean_text(raw_row.get("item_notes"), 450) or None
        raw_mode = _clean_text(raw_row.get("billing_mode"), 40)
        raw_freq = _clean_text(raw_row.get("recurring_frequency"), 40)
        billing_mode = _parse_billing_mode(raw_mode, default_billing_mode)
        recurring_freq: Optional[RecurringFrequency] = (
            _parse_frequency(raw_freq, raw_mode, default_recurring_frequency)
            if billing_mode == "recurring"
            else None
        )
        inv_date = _parse_date_flexible(raw_row.get("invoice_date"), fallback_date)
        raw_due = raw_row.get("due_date")
        due_dt = (
            _parse_date_flexible(raw_due, inv_date + timedelta(days=10))
            if raw_due is not None and _clean_text(raw_due, 30) != ""
            else inv_date + timedelta(days=10)
        )
        if due_dt < inv_date:
            due_dt = inv_date + timedelta(days=10)

        unit_label = _clean_text(raw_row.get("unit"), 30) or (
            "bulan" if billing_mode == "recurring" else "unit"
        )
        item_type = _parse_item_type(_clean_text(raw_row.get("item_type"), 30))
        whatsapp = _clean_text(raw_row.get("customer_whatsapp"), 30) or None
        address = _clean_text(raw_row.get("customer_address"), 450) or None
        inv_notes = _clean_text(raw_row.get("notes"), 500) or f"Impor {file_format.upper()} ({filename[:40]})"

        norm_cust = normalize_customer_name(cust_name)
        norm_item = item_name.strip().lower()
        file_key = (norm_cust, inv_date, row_total)
        det_req_id = _deterministic_import_req_id(
            tenant_id, inv_date, norm_cust, norm_item, row_total
        )

        if file_key in seen_in_file or _is_duplicate_invoice(
            db,
            tenant_id=tenant_id,
            norm_cust=norm_cust,
            invoice_date=inv_date,
            total_amount=row_total,
            client_req_id=det_req_id,
        ):
            skipped_duplicate_count += 1
            seen_in_file.add(file_key)
            continue

        seen_in_file.add(file_key)
        if dry_run:
            imported_count += 1
            imported_total = (imported_total + row_total).quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)
            if len(sample_invoices) < 6:
                sample_invoices.append(f"{cust_name} — {item_name} (Rp {row_total:,.0f})".replace(",", "."))
            continue

        payload = CustomerInvoiceCreate(
            customer_name=cust_name,
            customer_whatsapp=whatsapp,
            customer_address=address,
            invoice_date=inv_date,
            due_date=due_dt,
            billing_mode=billing_mode,
            recurring_frequency=recurring_freq,
            is_recurring_active=(billing_mode == "recurring"),
            initial_paid_amount=init_paid,
            payment_method="transfer",
            notes=inv_notes,
            client_request_id=det_req_id,
            items=[
                CustomerInvoiceItemInput(
                    item_name=item_name,
                    item_notes=item_notes,
                    item_type=item_type,  # type: ignore[arg-type]
                    qty=qty,
                    unit=unit_label,
                    unit_price=unit_price,
                    unit_cost=ZERO_MONEY,
                )
            ],
        )
        created = create_customer_invoice(
            db,
            tenant_id=tenant_id,
            current_user=current_user,
            payload=payload,
            ip_address=ip_address,
        )
        imported_count += 1
        imported_total = (imported_total + created.total_amount).quantize(
            MONEY_QUANT, rounding=ROUND_HALF_UP
        )
        if len(sample_invoices) < 6:
            sample_invoices.append(
                f"{created.invoice_no} · {created.customer_name} ({item_name})"
            )

    if not dry_run and imported_count > 0:
        log_audit(
            db,
            user_id=current_user.id,
            tenant_id=tenant_id,
            action="customer_invoices_bulk_imported",
            entity_type="customer_invoice",
            entity_public_id=f"batch-{datetime.now(WIB_TZ).strftime('%Y%m%d%H%M%S')}",
            after_data={
                "filename": _clean_text(filename, 120),
                "file_format": file_format,
                "imported_count": imported_count,
                "skipped_duplicate_count": skipped_duplicate_count,
                "error_count": len(errors),
                "total_amount": str(imported_total),
            },
            ip_address=ip_address,
        )
        db.commit()

    mode_prefix = "Simulasi selesai: " if dry_run else ""
    msg = (
        f"{mode_prefix}{imported_count} tagihan masuk, "
        f"{skipped_duplicate_count} dilewati karena sudah ada"
        + (f", {len(errors)} baris perlu diperiksa." if errors else ".")
    )

    return CustomerInvoiceImportResponse(
        filename=_clean_text(filename, 120) or f"import.{file_format}",
        file_format=file_format,
        dry_run=dry_run,
        total_rows_read=len(records),
        imported_count=imported_count,
        skipped_duplicate_count=skipped_duplicate_count,
        error_count=len(errors),
        total_amount=imported_total,
        errors=errors[:30],
        sample_invoices=sample_invoices,
        message=msg,
    )
