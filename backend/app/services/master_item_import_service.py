import html
import re
import time
import uuid
import zipfile
import xml.etree.ElementTree as ET
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from pathlib import Path
from typing import Any, BinaryIO, Dict, Iterator, List, Optional, Set, Tuple, Union

from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.models.master_item import MasterItem
from app.services.security_utils import utcnow

MONEY_ZERO = Decimal("0.00")
MONEY_QUANT = Decimal("0.01")
MAX_ITEM_NAME_LEN = 140
DEFAULT_BATCH_SIZE = 1000

HEADER_ALIASES: Dict[str, Set[str]] = {
    "name": {
        "nama",
        "nama barang",
        "nama produk",
        "nama item",
        "barang",
        "produk",
        "item",
        "item name",
        "product",
        "product name",
        "name",
        "deskripsi",
        "uraian",
    },
    "item_code": {
        "kode",
        "kode barang",
        "sku",
        "barcode",
        "code",
        "part number",
        "plu",
    },
    "category": {
        "kategori",
        "category",
        "jenis",
        "kelompok",
        "grup",
        "group",
    },
    "unit_label": {
        "satuan",
        "unit",
        "uom",
        "kemasan",
    },
    "cost_price": {
        "hpp",
        "harga modal",
        "harga beli",
        "modal",
        "beli",
        "cost",
        "cost price",
    },
    "sell_price": {
        "harga jual",
        "harga",
        "het",
        "jual",
        "price",
        "sell price",
        "selling price",
    },
    "stock_qty": {
        "stok",
        "stok awal",
        "stock",
        "qty",
        "jumlah",
        "saldo",
    },
}

_NON_DIGIT_MONEY_RE = re.compile(r"[^\d.,-]")

_INSERT_IGNORE_MYSQL_SQL = text(
    """
    INSERT IGNORE INTO master_items (
        public_id,
        tenant_id,
        branch_id,
        item_code,
        name,
        normalized_name,
        category,
        unit_label,
        default_cost_price,
        default_sell_price,
        default_stock_qty,
        source_tag,
        is_active,
        created_at,
        updated_at
    ) VALUES (
        :public_id,
        :tenant_id,
        :branch_id,
        :item_code,
        :name,
        :normalized_name,
        :category,
        :unit_label,
        :default_cost_price,
        :default_sell_price,
        :default_stock_qty,
        :source_tag,
        :is_active,
        :created_at,
        :updated_at
    )
    """
)

_UPDATE_EXISTING_MYSQL_SQL = text(
    """
    UPDATE master_items
    SET
        name = :name,
        item_code = COALESCE(:item_code, item_code),
        category = :category,
        unit_label = :unit_label,
        default_cost_price = CASE
            WHEN :default_cost_price > 0 THEN :default_cost_price
            ELSE default_cost_price
        END,
        default_sell_price = CASE
            WHEN :default_sell_price > 0 THEN :default_sell_price
            ELSE default_sell_price
        END,
        default_stock_qty = CASE
            WHEN :default_stock_qty > 0 THEN :default_stock_qty
            ELSE default_stock_qty
        END,
        source_tag = :source_tag,
        is_active = 1,
        updated_at = :updated_at
    WHERE tenant_id = :tenant_id AND normalized_name = :normalized_name
    """
)


def normalize_item_name(raw: Any) -> Tuple[str, str]:
    """Rapikan spasi dan entitas HTML pada nama barang serta hasilkan kunci lowercase."""
    if raw is None:
        return "", ""
    unescaped = html.unescape(str(raw))
    collapsed = " ".join(unescaped.replace("\xa0", " ").strip().split())
    if not collapsed:
        return "", ""
    display = collapsed[:MAX_ITEM_NAME_LEN]
    return display, display.lower()


def parse_money_decimal(raw: Any) -> Decimal:
    """Konversi nilai nominal menjadi Decimal(18,2) secara aman tanpa float."""
    if raw is None:
        return MONEY_ZERO
    if isinstance(raw, Decimal):
        val = raw.quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)
        return val if val >= MONEY_ZERO else MONEY_ZERO
    if isinstance(raw, int):
        val = Decimal(raw).quantize(MONEY_QUANT)
        return val if val >= MONEY_ZERO else MONEY_ZERO

    cleaned = _NON_DIGIT_MONEY_RE.sub("", str(raw).strip())
    if not cleaned or cleaned in {"-", ".", ","}:
        return MONEY_ZERO

    if "," in cleaned and "." in cleaned:
        if cleaned.rfind(",") > cleaned.rfind("."):
            cleaned = cleaned.replace(".", "").replace(",", ".")
        else:
            cleaned = cleaned.replace(",", "")
    elif "," in cleaned:
        parts = cleaned.split(",")
        if len(parts[-1]) <= 2:
            cleaned = cleaned.replace(",", ".")
        else:
            cleaned = cleaned.replace(",", "")
    elif "." in cleaned:
        parts = cleaned.split(".")
        if len(parts) > 2 or (len(parts[-1]) == 3 and len(parts[0]) >= 1):
            cleaned = cleaned.replace(".", "")

    try:
        dec = Decimal(cleaned).quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)
        return dec if dec >= MONEY_ZERO else MONEY_ZERO
    except (InvalidOperation, ValueError):
        return MONEY_ZERO


def parse_stock_int(raw: Any) -> int:
    """Konversi stok angka Excel menjadi bilangan bulat non-negatif."""
    if raw is None:
        return 0
    if isinstance(raw, int):
        return max(0, raw)
    dec = parse_money_decimal(raw)
    try:
        return max(0, int(dec))
    except (ValueError, InvalidOperation):
        return 0


def _col_letters_to_idx(col_ref: str) -> int:
    idx = 0
    for ch in col_ref:
        if "A" <= ch <= "Z":
            idx = idx * 26 + (ord(ch) - ord("A") + 1)
    return max(0, idx - 1)


def _extract_first_sheet_path(zf: zipfile.ZipFile) -> str:
    names = set(zf.namelist())
    if "xl/worksheets/sheet1.xml" in names:
        return "xl/worksheets/sheet1.xml"
    candidates = sorted(
        n for n in names if re.match(r"^xl/worksheets/sheet\d+\.xml$", n)
    )
    if not candidates:
        raise ValueError("Worksheet XML tidak ditemukan di dalam file Excel (.xlsx).")
    return candidates[0]


def _load_shared_strings_streaming(zf: zipfile.ZipFile) -> List[str]:
    shared: List[str] = []
    if "xl/sharedStrings.xml" not in zf.namelist():
        return shared
    with zf.open("xl/sharedStrings.xml") as handle:
        for _event, elem in ET.iterparse(handle, events=("end",)):
            if elem.tag.endswith("si"):
                text_parts = [node.text or "" for node in elem.iter() if node.tag.endswith("t")]
                shared.append("".join(text_parts))
                elem.clear()
    return shared


def iter_xlsx_rows(source: Union[Path, str, BinaryIO]) -> Iterator[Dict[int, str]]:
    """
    Baca baris Excel (.xlsx) secara streaming memakai stdlib zipfile + iterparse
    agar penggunaan RAM tetap sangat rendah meski file berisi puluhan ribu baris.
    """
    with zipfile.ZipFile(source, "r") as zf:
        sheet_path = _extract_first_sheet_path(zf)
        shared_strings = _load_shared_strings_streaming(zf)

        with zf.open(sheet_path) as sheet_stream:
            for _event, elem in ET.iterparse(sheet_stream, events=("end",)):
                if not elem.tag.endswith("row"):
                    continue
                row_values: Dict[int, str] = {}
                next_col_idx = 0
                for cell in elem:
                    if not cell.tag.endswith("c"):
                        continue
                    ref = cell.attrib.get("r", "")
                    col_letters = "".join(ch for ch in ref if ch.isalpha()).upper()
                    col_idx = _col_letters_to_idx(col_letters) if col_letters else next_col_idx
                    next_col_idx = col_idx + 1

                    cell_type = cell.attrib.get("t", "")
                    v_node = None
                    is_node = None
                    for child in cell:
                        if child.tag.endswith("v"):
                            v_node = child
                        elif child.tag.endswith("is"):
                            is_node = child

                    cell_text = ""
                    if cell_type == "s" and v_node is not None and v_node.text is not None:
                        try:
                            ss_idx = int(v_node.text)
                            if 0 <= ss_idx < len(shared_strings):
                                cell_text = shared_strings[ss_idx]
                        except ValueError:
                            cell_text = ""
                    elif cell_type == "inlineStr" and is_node is not None:
                        cell_text = "".join(
                            node.text or "" for node in is_node.iter() if node.tag.endswith("t")
                        )
                    elif v_node is not None and v_node.text is not None:
                        cell_text = v_node.text

                    if cell_text != "":
                        row_values[col_idx] = cell_text
                elem.clear()
                yield row_values


def _detect_header_mapping(first_row: Dict[int, str]) -> Optional[Dict[str, int]]:
    """
    Deteksi apakah baris pertama merupakan header kolom terstruktur.
    Mengembalikan None jika baris pertama adalah data polos (seperti `data barang.xlsx`).
    """
    if not first_row:
        return None
    mapping: Dict[str, int] = {}
    matched_fields = 0
    for col_idx, raw_val in first_row.items():
        cleaned = " ".join(html.unescape(str(raw_val)).strip().lower().split())
        if not cleaned:
            continue
        for field_name, aliases in HEADER_ALIASES.items():
            if cleaned in aliases and field_name not in mapping:
                mapping[field_name] = col_idx
                matched_fields += 1
                break

    if "name" in mapping and matched_fields >= 1:
        return mapping
    if matched_fields >= 2:
        return mapping
    return None


def _row_to_master_payload(
    row_dict: Dict[int, str],
    *,
    col_map: Optional[Dict[str, int]],
    tenant_id: str,
    branch_id: Optional[str],
    default_category: str,
    default_unit: str,
    source_tag: str,
    now_ts: Any,
) -> Optional[Dict[str, Any]]:
    if col_map is not None:
        name_idx = col_map.get("name")
        raw_name = row_dict.get(name_idx, "") if name_idx is not None else ""
        if not raw_name:
            for k in sorted(row_dict.keys()):
                if k not in {
                    col_map.get("item_code"),
                    col_map.get("cost_price"),
                    col_map.get("sell_price"),
                    col_map.get("stock_qty"),
                }:
                    raw_name = row_dict[k]
                    break
    else:
        raw_name = row_dict.get(0, "")
        if not raw_name and row_dict:
            first_key = sorted(row_dict.keys())[0]
            raw_name = row_dict[first_key]

    display_name, norm_name = normalize_item_name(raw_name)
    if not display_name or len(display_name) < 1:
        return None

    raw_code = row_dict.get(col_map["item_code"], "") if col_map and "item_code" in col_map else ""
    item_code = " ".join(html.unescape(str(raw_code)).strip().split())[:60] or None

    raw_cat = row_dict.get(col_map["category"], "") if col_map and "category" in col_map else ""
    category = (" ".join(html.unescape(str(raw_cat)).strip().split())[:60]) or default_category

    raw_unit = row_dict.get(col_map["unit_label"], "") if col_map and "unit_label" in col_map else ""
    unit_label = (" ".join(html.unescape(str(raw_unit)).strip().split())[:30]) or default_unit

    cost_price = (
        parse_money_decimal(row_dict.get(col_map["cost_price"]))
        if col_map and "cost_price" in col_map
        else MONEY_ZERO
    )
    sell_price = (
        parse_money_decimal(row_dict.get(col_map["sell_price"]))
        if col_map and "sell_price" in col_map
        else MONEY_ZERO
    )
    stock_qty = (
        parse_stock_int(row_dict.get(col_map["stock_qty"]))
        if col_map and "stock_qty" in col_map
        else 0
    )

    return {
        "public_id": str(uuid.uuid4()),
        "tenant_id": tenant_id,
        "branch_id": branch_id,
        "item_code": item_code,
        "name": display_name,
        "normalized_name": norm_name,
        "category": category,
        "unit_label": unit_label,
        "default_cost_price": cost_price,
        "default_sell_price": sell_price,
        "default_stock_qty": stock_qty,
        "source_tag": source_tag[:40],
        "is_active": True,
        "created_at": now_ts,
        "updated_at": now_ts,
    }


def _needs_update(
    existing_row: Tuple[Any, ...],
    payload: Dict[str, Any],
) -> bool:
    (
        old_name,
        old_code,
        old_cat,
        old_unit,
        old_cost,
        old_sell,
        old_stock,
        old_active,
    ) = existing_row

    if not bool(old_active):
        return True
    if old_name != payload["name"]:
        return True
    if payload["item_code"] and payload["item_code"] != old_code:
        return True
    if payload["category"] != (old_cat or "Umum") and payload["category"] != "Umum":
        return True
    if payload["unit_label"] != (old_unit or "pcs") and payload["unit_label"] != "pcs":
        return True
    if payload["default_cost_price"] > MONEY_ZERO and payload["default_cost_price"] != Decimal(str(old_cost)):
        return True
    if payload["default_sell_price"] > MONEY_ZERO and payload["default_sell_price"] != Decimal(str(old_sell)):
        return True
    if payload["default_stock_qty"] > 0 and payload["default_stock_qty"] != int(old_stock):
        return True
    return False


def _flush_master_batch(
    db: Session,
    *,
    existing_map: Dict[str, Tuple[Any, ...]],
    batch_rows: List[Dict[str, Any]],
    dry_run: bool,
) -> Tuple[int, int, int]:
    if not batch_rows:
        return 0, 0, 0

    to_insert: List[Dict[str, Any]] = []
    to_update: List[Dict[str, Any]] = []
    unchanged = 0

    for row in batch_rows:
        norm = row["normalized_name"]
        existing = existing_map.get(norm)
        if existing is None:
            to_insert.append(row)
        elif _needs_update(existing, row):
            to_update.append(row)
        else:
            unchanged += 1

    if dry_run:
        return len(to_insert), len(to_update), unchanged

    dialect_name = db.bind.dialect.name if db.bind is not None else ""
    if dialect_name == "mysql":
        if to_insert:
            db.execute(_INSERT_IGNORE_MYSQL_SQL, to_insert)
        if to_update:
            db.execute(_UPDATE_EXISTING_MYSQL_SQL, to_update)
        db.commit()
    else:
        if to_insert:
            db.add_all([MasterItem(**r) for r in to_insert])
        if to_update:
            db.execute(_UPDATE_EXISTING_MYSQL_SQL, to_update)
        db.commit()

    for r in to_insert:
        existing_map[r["normalized_name"]] = (
            r["name"],
            r["item_code"],
            r["category"],
            r["unit_label"],
            r["default_cost_price"],
            r["default_sell_price"],
            r["default_stock_qty"],
            True,
        )

    return len(to_insert), len(to_update), unchanged


def import_master_items_from_xlsx(
    db: Session,
    *,
    source: Union[Path, str, BinaryIO],
    tenant_id: str,
    branch_id: Optional[str] = None,
    batch_size: int = DEFAULT_BATCH_SIZE,
    dry_run: bool = False,
    default_category: str = "Umum",
    default_unit: str = "pcs",
    source_tag: str = "excel_import",
) -> Dict[str, Any]:
    """
    Impor file `.xlsx` ke `master_items` secara streaming & bertahap (chunked batch),
    idempoten tanpa duplikasi, melewati baris identik tanpa beban tulis ulang,
    dan TIDAK membuat jurnal kas/akuntansi palsu.
    """
    started = time.perf_counter()
    safe_batch_size = max(100, min(int(batch_size or DEFAULT_BATCH_SIZE), 2000))
    clean_category = (default_category or "Umum").strip()[:60] or "Umum"
    clean_unit = (default_unit or "pcs").strip()[:30] or "pcs"

    existing_rows = db.execute(
        select(
            MasterItem.normalized_name,
            MasterItem.name,
            MasterItem.item_code,
            MasterItem.category,
            MasterItem.unit_label,
            MasterItem.default_cost_price,
            MasterItem.default_sell_price,
            MasterItem.default_stock_qty,
            MasterItem.is_active,
        ).where(MasterItem.tenant_id == tenant_id)
    ).all()
    existing_map: Dict[str, Tuple[Any, ...]] = {
        row[0]: tuple(row[1:]) for row in existing_rows
    }

    total_rows_read = 0
    unique_items_processed = 0
    inserted_count = 0
    updated_count = 0
    unchanged_count = 0
    skipped_duplicate_in_file = 0
    skipped_empty_or_invalid = 0
    sample_items: List[str] = []

    seen_norms: Set[str] = set()
    chunk_rows: List[Dict[str, Any]] = []
    col_map: Optional[Dict[str, int]] = None
    header_checked = False
    now_ts = utcnow()

    for row_dict in iter_xlsx_rows(source):
        if not header_checked:
            header_checked = True
            if not row_dict:
                continue
            detected = _detect_header_mapping(row_dict)
            if detected is not None:
                col_map = detected
                continue

        total_rows_read += 1
        payload = _row_to_master_payload(
            row_dict,
            col_map=col_map,
            tenant_id=tenant_id,
            branch_id=branch_id,
            default_category=clean_category,
            default_unit=clean_unit,
            source_tag=source_tag,
            now_ts=now_ts,
        )
        if payload is None:
            skipped_empty_or_invalid += 1
            continue

        norm = payload["normalized_name"]
        if norm in seen_norms:
            skipped_duplicate_in_file += 1
            continue
        seen_norms.add(norm)
        unique_items_processed += 1
        if len(sample_items) < 10:
            sample_items.append(payload["name"])
        chunk_rows.append(payload)

        if len(chunk_rows) >= safe_batch_size:
            ins, upd, unc = _flush_master_batch(
                db,
                existing_map=existing_map,
                batch_rows=chunk_rows,
                dry_run=dry_run,
            )
            inserted_count += ins
            updated_count += upd
            unchanged_count += unc
            chunk_rows = []
            now_ts = utcnow()

    if chunk_rows:
        ins, upd, unc = _flush_master_batch(
            db,
            existing_map=existing_map,
            batch_rows=chunk_rows,
            dry_run=dry_run,
        )
        inserted_count += ins
        updated_count += upd
        unchanged_count += unc

    elapsed = f"{max(0.01, time.perf_counter() - started):.2f}"
    mode_label = "Simulasi (Dry-Run)" if dry_run else "Impor Selesai"
    message = (
        f"{mode_label}: {total_rows_read:,} baris dibaca -> "
        f"{inserted_count:,} barang baru masuk, {updated_count:,} diperbarui, "
        f"{unchanged_count:,} sudah sama, {skipped_duplicate_in_file:,} duplikat di file dilewati (0 jurnal kas)."
    ).replace(",", ".")

    return {
        "total_rows_read": total_rows_read,
        "unique_items_processed": unique_items_processed,
        "inserted_count": inserted_count,
        "updated_count": updated_count,
        "unchanged_count": unchanged_count,
        "skipped_duplicate_in_file": skipped_duplicate_in_file,
        "skipped_empty_or_invalid": skipped_empty_or_invalid,
        "sample_items": sample_items,
        "elapsed_seconds": elapsed,
        "journal_entries_created": 0,
        "dry_run": dry_run,
        "message": message,
    }
