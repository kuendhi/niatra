import zlib
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP
from typing import Any, Dict, List, Optional, Tuple

from fastapi import HTTPException, status
from PIL import Image, ImageOps
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models.accounting import ChartOfAccount, JournalEntry, JournalLine
from app.models.branch import Branch
from app.models.tenant import Tenant
from app.services.media_service import resolve_upload_file
from app.services.pos_finance_helpers import resolve_effective_logo_path
from app.schemas.finance_schema import (
    CashFlowAccountSummary,
    CashFlowMovementItem,
    CashFlowResponse,
    CashFlowSakActivitySummary,
)
from app.services.accounting_service import (
    ZERO_MONEY,
    ensure_tenant_coa,
    resolve_journal_items_summary_map,
    strip_items_summary_from_description,
    to_decimal,
)
from app.services.date_utils import format_tanggal_id, format_tanggal_jam_wib

WIB_TZ = timezone(timedelta(hours=7))
A4_WIDTH_PT = 595.28
A4_HEIGHT_PT = 841.89
MARGIN_X = 34.0
CONTENT_W = A4_WIDTH_PT - (MARGIN_X * 2.0)


def _q2(val: Decimal) -> Decimal:
    return val.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def _format_rupiah_id(value: Decimal) -> str:
    q = _q2(value)
    sign = "-" if q < ZERO_MONEY else ""
    abs_val = abs(q)
    whole = int(abs_val)
    frac = int((abs_val - Decimal(whole)) * Decimal(100))
    whole_str = f"{whole:,}".replace(",", ".")
    if frac > 0:
        return f"{sign}Rp {whole_str},{frac:02d}"
    return f"{sign}Rp {whole_str}"


def _format_date_id(d: date) -> str:
    return format_tanggal_id(d)


def _pdf_safe_text(raw: str) -> str:
    """Normalisasi teks agar aman dicetak pada PDF WinAnsi standard Type1 font."""
    text = (raw or "").replace("\r", " ").replace("\n", " ").replace("\t", " ")
    replacements = {
        "\u2014": "-",
        "\u2013": "-",
        "\u2022": "*",
        "\u2018": "'",
        "\u2019": "'",
        "\u201c": '"',
        "\u201d": '"',
        "\u2212": "-",
        "\u00a0": " ",
    }
    for src, dst in replacements.items():
        text = text.replace(src, dst)
    latin = text.encode("latin-1", errors="replace").decode("latin-1")
    return latin.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def _estimate_text_width(text: str, font_size: float, bold: bool = False) -> float:
    """Estimasi lebar teks Helvetica/Helvetica-Bold per karakter agar rata kanan presisi."""
    total = 0.0
    for ch in text or "":
        if ch in "iIl1.,:;|!' ":
            w = 0.30 if bold else 0.28
        elif ch in "MW":
            w = 0.90 if bold else 0.86
        elif "A" <= ch <= "Z":
            w = 0.73 if bold else 0.69
        elif "0" <= ch <= "9":
            w = 0.58 if bold else 0.56
        else:
            w = 0.55 if bold else 0.52
        total += w
    return total * font_size


def _wrap_text(text: str, max_width: float, font_size: float, bold: bool = False) -> List[str]:
    cleaned = " ".join((text or "-").split())
    if not cleaned:
        return ["-"]
    words = cleaned.split(" ")
    lines: List[str] = []
    current = ""
    for word in words:
        candidate = word if not current else f"{current} {word}"
        if _estimate_text_width(candidate, font_size, bold) <= max_width:
            current = candidate
        else:
            if current:
                lines.append(current)
            if _estimate_text_width(word, font_size, bold) <= max_width:
                current = word
            else:
                # Potong kata yang terlalu panjang agar tidak keluar kolom
                max_chars = max(4, int(max_width / (font_size * (0.56 if bold else 0.52))))
                chunk_start = 0
                while chunk_start < len(word):
                    part = word[chunk_start : chunk_start + max_chars]
                    chunk_start += max_chars
                    if chunk_start < len(word):
                        lines.append(part)
                    else:
                        current = part
    if current:
        lines.append(current)
    return lines or ["-"]


def _extract_initials(name: str) -> str:
    words = [w.strip() for w in (name or "NF").split() if w.strip()]
    if len(words) >= 2:
        return (words[0][0] + words[1][0]).upper()
    if words and len(words[0]) >= 2:
        return words[0][:2].upper()
    return (words[0][0] if words else "N").upper()


class _MinimalA4PdfBuilder:
    """Pembuat file PDF 1.4 ukuran A4 presisi tanpa ketergantungan library eksternal."""

    def __init__(self) -> None:
        self._pages: List[List[str]] = [[]]
        self._page_images: List[List[str]] = [[]]
        self._images: List[Tuple[int, int, bytes]] = []
        self._logo_cache: Dict[str, Optional[str]] = {}
        self._current_page_idx = 0

    def new_page(self) -> None:
        self._pages.append([])
        self._page_images.append([])
        self._current_page_idx = len(self._pages) - 1

    @property
    def page_count(self) -> int:
        return len(self._pages)

    def _emit(self, cmd: str, page_idx: Optional[int] = None) -> None:
        idx = self._current_page_idx if page_idx is None else page_idx
        self._pages[idx].append(cmd)

    def draw_rect(
        self,
        x: float,
        y_top: float,
        w: float,
        h: float,
        *,
        fill_rgb: Optional[Tuple[float, float, float]] = None,
        stroke_rgb: Optional[Tuple[float, float, float]] = None,
        line_width: float = 0.6,
    ) -> None:
        y_pdf = A4_HEIGHT_PT - y_top - h
        parts: List[str] = ["q"]
        if fill_rgb is not None:
            parts.append(f"{fill_rgb[0]:.3f} {fill_rgb[1]:.3f} {fill_rgb[2]:.3f} rg")
        if stroke_rgb is not None:
            parts.append(f"{stroke_rgb[0]:.3f} {stroke_rgb[1]:.3f} {stroke_rgb[2]:.3f} RG")
            parts.append(f"{line_width:.2f} w")
        op = "B" if (fill_rgb and stroke_rgb) else ("f" if fill_rgb else "S")
        parts.append(f"{x:.2f} {y_pdf:.2f} {w:.2f} {h:.2f} re {op}")
        parts.append("Q")
        self._emit("\n".join(parts))

    def draw_line(
        self,
        x1: float,
        y1_top: float,
        x2: float,
        y2_top: float,
        *,
        stroke_rgb: Tuple[float, float, float] = (0.78, 0.87, 0.94),
        line_width: float = 0.6,
        page_idx: Optional[int] = None,
    ) -> None:
        p1 = A4_HEIGHT_PT - y1_top
        p2 = A4_HEIGHT_PT - y2_top
        self._emit(
            f"q {stroke_rgb[0]:.3f} {stroke_rgb[1]:.3f} {stroke_rgb[2]:.3f} RG "
            f"{line_width:.2f} w {x1:.2f} {p1:.2f} m {x2:.2f} {p2:.2f} l S Q",
            page_idx=page_idx,
        )

    def draw_text(
        self,
        x: float,
        y_top: float,
        text: str,
        *,
        size: float = 9.0,
        bold: bool = False,
        rgb: Tuple[float, float, float] = (0.043, 0.165, 0.247),
        align: str = "left",
        max_width: Optional[float] = None,
        page_idx: Optional[int] = None,
    ) -> None:
        font_ref = "/F2" if bold else "/F1"
        safe_txt = _pdf_safe_text(text)
        draw_x = x
        if align in ("right", "center") and max_width is not None:
            est_w = _estimate_text_width(text, size, bold)
            if align == "right":
                draw_x = max(x, x + max_width - est_w)
            else:
                draw_x = max(x, x + (max_width - est_w) / 2.0)
        y_pdf = A4_HEIGHT_PT - y_top - size
        cmd = (
            f"q {rgb[0]:.3f} {rgb[1]:.3f} {rgb[2]:.3f} rg "
            f"BT {font_ref} {size:.2f} Tf 1 0 0 1 {draw_x:.2f} {y_pdf:.2f} Tm ({safe_txt}) Tj ET Q"
        )
        self._emit(cmd, page_idx=page_idx)

    def embed_image_from_path(
        self,
        rel_path: Optional[str],
        *,
        w_px: int = 96,
        h_px: int = 96,
        pad: int = 6,
    ) -> Optional[str]:
        """Muat gambar logo/tanda tangan dari disk menjadi RGB XObject proporsional tanpa distorsi."""
        clean_rel = (rel_path or "").strip().lstrip("/")
        if not clean_rel:
            return None
        cache_key = f"{clean_rel}|{w_px}x{h_px}|{pad}"
        if cache_key in self._logo_cache:
            return self._logo_cache[cache_key]
        try:
            target = resolve_upload_file(clean_rel)
            with Image.open(target) as raw_img:
                rgba = ImageOps.exif_transpose(raw_img).convert("RGBA")
                inner_w = max(24, w_px - pad * 2)
                inner_h = max(24, h_px - pad * 2)
                contained = ImageOps.contain(rgba, (inner_w, inner_h), Image.Resampling.LANCZOS)
                canvas_img = Image.new("RGBA", (w_px, h_px), (255, 255, 255, 255))
                ox = (w_px - contained.width) // 2
                oy = (h_px - contained.height) // 2
                canvas_img.paste(contained, (ox, oy), contained)
                rgb_img = canvas_img.convert("RGB")
                compressed = zlib.compress(rgb_img.tobytes(), level=6)
                self._images.append((w_px, h_px, compressed))
                ref = f"/Im{len(self._images)}"
                self._logo_cache[cache_key] = ref
                return ref
        except Exception:
            self._logo_cache[cache_key] = None
            return None

    def embed_logo_from_path(
        self, rel_path: Optional[str], size_px: int = 96
    ) -> Optional[str]:
        """Muat gambar logo outlet/vendor dari disk menjadi RGB XObject proporsional tanpa distorsi."""
        return self.embed_image_from_path(rel_path, w_px=size_px, h_px=size_px, pad=6)

    def draw_image(
        self,
        img_ref: str,
        x: float,
        y_top: float,
        w: float,
        h: float,
        *,
        page_idx: Optional[int] = None,
    ) -> None:
        idx = self._current_page_idx if page_idx is None else page_idx
        if img_ref not in self._page_images[idx]:
            self._page_images[idx].append(img_ref)
        y_pdf = A4_HEIGHT_PT - y_top - h
        self._emit(
            f"q {w:.2f} 0 0 {h:.2f} {x:.2f} {y_pdf:.2f} cm {img_ref} Do Q",
            page_idx=idx,
        )

    def draw_brand_badge(
        self,
        x: float,
        y_top: float,
        size: float,
        *,
        logo_path: Optional[str],
        brand_name: str,
    ) -> None:
        """Gambar logo outlet/vendor proporsional berbingkai putih, atau monogram rapi bila kosong."""
        img_ref = self.embed_logo_from_path(logo_path)
        if img_ref is not None:
            self.draw_rect(
                x,
                y_top,
                size,
                size,
                fill_rgb=(1.0, 1.0, 1.0),
                stroke_rgb=(0.180, 0.773, 0.902),
                line_width=0.9,
            )
            self.draw_image(img_ref, x + 2.5, y_top + 2.5, size - 5.0, size - 5.0)
        else:
            self.draw_rect(
                x,
                y_top,
                size,
                size,
                fill_rgb=(0.039, 0.431, 0.741),
                stroke_rgb=(0.180, 0.773, 0.902),
                line_width=0.9,
            )
            initials = _extract_initials(brand_name)
            self.draw_text(
                x,
                y_top + (size * 0.34),
                initials,
                size=14.0,
                bold=True,
                rgb=(1.0, 1.0, 1.0),
                align="center",
                max_width=size,
            )

    def build_bytes(self) -> bytes:
        objects: List[bytes] = []

        def add_obj(body: bytes) -> int:
            objects.append(body)
            return len(objects)

        catalog_id = add_obj(b"")  # placeholder
        pages_id = add_obj(b"")  # placeholder
        font_reg_id = add_obj(
            b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>"
        )
        font_bold_id = add_obj(
            b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>"
        )

        image_obj_ids: Dict[str, int] = {}
        for idx_img, (img_w, img_h, compressed_rgb) in enumerate(self._images, start=1):
            img_id = add_obj(
                (
                    f"<< /Type /XObject /Subtype /Image /Width {img_w} /Height {img_h} "
                    f"/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode "
                    f"/Length {len(compressed_rgb)} >>\nstream\n"
                ).encode("ascii")
                + compressed_rgb
                + b"\nendstream"
            )
            image_obj_ids[f"/Im{idx_img}"] = img_id

        page_ids: List[int] = []
        for p_idx, cmds in enumerate(self._pages):
            stream_raw = "\n".join(cmds).encode("latin-1", errors="replace")
            compressed = zlib.compress(stream_raw, level=6)
            content_id = add_obj(
                b"<< /Length "
                + str(len(compressed)).encode("ascii")
                + b" /Filter /FlateDecode >>\nstream\n"
                + compressed
                + b"\nendstream"
            )
            xobj_refs = " ".join(
                f"{ref} {image_obj_ids[ref]} 0 R"
                for ref in self._page_images[p_idx]
                if ref in image_obj_ids
            )
            xobj_dict = f" /XObject << {xobj_refs} >>" if xobj_refs else ""
            page_id = add_obj(
                f"<< /Type /Page /Parent {pages_id} 0 R "
                f"/MediaBox [0 0 {A4_WIDTH_PT:.2f} {A4_HEIGHT_PT:.2f}] "
                f"/Resources << /Font << /F1 {font_reg_id} 0 R /F2 {font_bold_id} 0 R >>{xobj_dict} >> "
                f"/Contents {content_id} 0 R >>".encode("ascii")
            )
            page_ids.append(page_id)

        kids_str = " ".join(f"{pid} 0 R" for pid in page_ids)
        objects[pages_id - 1] = (
            f"<< /Type /Pages /Kids [{kids_str}] /Count {len(page_ids)} >>".encode("ascii")
        )
        objects[catalog_id - 1] = f"<< /Type /Catalog /Pages {pages_id} 0 R >>".encode("ascii")

        out = bytearray(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
        offsets: List[int] = [0]
        for idx, body in enumerate(objects, start=1):
            offsets.append(len(out))
            out.extend(f"{idx} 0 obj\n".encode("ascii"))
            out.extend(body)
            out.extend(b"\nendobj\n")

        xref_pos = len(out)
        out.extend(f"xref\n0 {len(objects) + 1}\n".encode("ascii"))
        out.extend(b"0000000000 65535 f \n")
        for off in offsets[1:]:
            out.extend(f"{off:010d} 00000 n \n".encode("ascii"))

        out.extend(
            f"trailer\n<< /Size {len(objects) + 1} /Root {catalog_id} 0 R >>\n"
            f"startxref\n{xref_pos}\n%%EOF\n".encode("ascii")
        )
        return bytes(out)


def _classify_sak_activity(
    reference_type: str, counter_codes: List[str]
) -> str:
    """Kelompokkan arus kas sesuai PSAK 2 / SAK (Operasi, Investasi, Pendanaan)."""
    if reference_type in (
        "pos_sale",
        "receivable_payment",
        "operational_expense",
        "recurring_invoice",
        "tax_payment",
        "inventory_stock_in",
    ):
        return "operating"
    for code in counter_codes:
        clean = (code or "").strip()
        if clean == "3101":
            return "financing"
        if clean.startswith("12") or clean.startswith("13"):
            return "investing"
    if reference_type in ("capital_injection", "owner_equity"):
        return "financing"
    return "operating"


def compute_sak_cash_flow(
    db: Session,
    tenant_id: str,
    *,
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
    all_time: bool = False,
    branch_public_id: Optional[str] = None,
    flow_type: Optional[str] = None,
    account_code: Optional[str] = None,
    search_query: Optional[str] = None,
    page: Optional[int] = None,
    page_size: int = 30,
) -> CashFlowResponse:
    """Hitung Laporan Arus Kas berbasis SAK & Decimal(18,2) dengan filter penuh atau sepanjang masa."""
    coa_map = ensure_tenant_coa(db, tenant_id)
    db.flush()

    today_wib = datetime.now(WIB_TZ).date()
    use_all_time = bool(all_time) or (start_date is None and end_date is None and all_time)

    clean_acc = (account_code or "").strip()
    if clean_acc in ("1101", "1102"):
        cash_codes: Tuple[str, ...] = (clean_acc,)
    else:
        cash_codes = ("1101", "1102")
    cash_acc_ids = [coa_map[c].id for c in cash_codes if c in coa_map]

    if use_all_time:
        min_d = None
        max_d = None
        if cash_acc_ids:
            cash_minmax_stmt = (
                select(
                    func.min(JournalEntry.entry_date),
                    func.max(JournalEntry.entry_date),
                )
                .join(JournalLine, JournalLine.journal_entry_id == JournalEntry.id)
                .where(
                    JournalEntry.tenant_id == tenant_id,
                    JournalLine.account_id.in_(cash_acc_ids),
                )
            )
            if branch_public_id:
                cash_minmax_stmt = cash_minmax_stmt.where(JournalEntry.branch_id == branch_public_id)
            min_d, max_d = db.execute(cash_minmax_stmt).one()

        if min_d is None or max_d is None:
            minmax_stmt = select(
                func.min(JournalEntry.entry_date),
                func.max(JournalEntry.entry_date),
            ).where(JournalEntry.tenant_id == tenant_id)
            if branch_public_id:
                minmax_stmt = minmax_stmt.where(JournalEntry.branch_id == branch_public_id)
            min_d, max_d = db.execute(minmax_stmt).one()

        resolved_start = min_d or today_wib
        resolved_end = max_d or today_wib
        if resolved_end < resolved_start:
            resolved_end = resolved_start
        date_range_str = (
            _format_date_id(resolved_start)
            if resolved_start == resolved_end
            else f"{_format_date_id(resolved_start)} s/d {_format_date_id(resolved_end)}"
        )
        period_label = f"Semua Data ({date_range_str})"
    else:
        resolved_start = start_date or today_wib.replace(day=1)
        resolved_end = end_date or today_wib
        if resolved_start > resolved_end:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Tanggal awal tidak boleh melebihi tanggal akhir.",
            )
        period_label = (
            _format_date_id(resolved_start)
            if resolved_start == resolved_end
            else f"{_format_date_id(resolved_start)} s/d {_format_date_id(resolved_end)}"
        )

    opening_by_id: Dict[int, Decimal] = {}
    if not use_all_time and cash_acc_ids:
        open_stmt = (
            select(
                JournalLine.account_id,
                func.coalesce(func.sum(JournalLine.debit), 0),
                func.coalesce(func.sum(JournalLine.credit), 0),
            )
            .join(JournalEntry, JournalEntry.id == JournalLine.journal_entry_id)
            .where(
                JournalEntry.tenant_id == tenant_id,
                JournalEntry.entry_date < resolved_start,
                JournalLine.account_id.in_(cash_acc_ids),
            )
        )
        if branch_public_id:
            open_stmt = open_stmt.where(JournalEntry.branch_id == branch_public_id)
        open_rows = db.execute(open_stmt.group_by(JournalLine.account_id)).all()
        opening_by_id = {
            int(acc_id): _q2(to_decimal(deb) - to_decimal(cred))
            for acc_id, deb, cred in open_rows
        }

    period_stmt = (
        select(JournalLine, JournalEntry, ChartOfAccount)
        .join(JournalEntry, JournalEntry.id == JournalLine.journal_entry_id)
        .join(ChartOfAccount, ChartOfAccount.id == JournalLine.account_id)
        .where(
            JournalEntry.tenant_id == tenant_id,
            ChartOfAccount.code.in_(cash_codes),
        )
    )
    if not use_all_time:
        period_stmt = period_stmt.where(
            JournalEntry.entry_date >= resolved_start,
            JournalEntry.entry_date <= resolved_end,
        )
    if branch_public_id:
        period_stmt = period_stmt.where(JournalEntry.branch_id == branch_public_id)

    period_rows = db.execute(
        period_stmt.order_by(
            JournalEntry.entry_date.asc(),
            JournalEntry.id.asc(),
            JournalLine.id.asc(),
        )
    ).all()

    entry_ids = list({entry.id for _line, entry, _acc in period_rows})
    items_summary_map = resolve_journal_items_summary_map(
        db,
        tenant_id,
        [(entry.reference_type, entry.reference_id) for _line, entry, _acc in period_rows],
        max_len=56,
    )
    counter_codes_by_entry: Dict[int, List[str]] = {}
    if entry_ids:
        counter_rows = db.execute(
            select(JournalLine.journal_entry_id, ChartOfAccount.code)
            .join(ChartOfAccount, ChartOfAccount.id == JournalLine.account_id)
            .where(
                JournalLine.tenant_id == tenant_id,
                JournalLine.journal_entry_id.in_(entry_ids),
                ~ChartOfAccount.code.in_(("1101", "1102")),
            )
        ).all()
        for eid, c_code in counter_rows:
            counter_codes_by_entry.setdefault(int(eid), []).append(str(c_code))

    clean_flow = (flow_type or "all").strip().lower()
    clean_q = (search_query or "").strip().lower()

    in_by_code: Dict[str, Decimal] = {c: ZERO_MONEY for c in cash_codes}
    out_by_code: Dict[str, Decimal] = {c: ZERO_MONEY for c in cash_codes}
    movements: List[CashFlowMovementItem] = []

    sak_sums: Dict[str, Decimal] = {
        "operating_in": ZERO_MONEY,
        "operating_out": ZERO_MONEY,
        "investing_in": ZERO_MONEY,
        "investing_out": ZERO_MONEY,
        "financing_in": ZERO_MONEY,
        "financing_out": ZERO_MONEY,
    }

    for line, entry, acc in period_rows:
        cash_in = to_decimal(line.debit)
        cash_out = to_decimal(line.credit)
        if clean_flow == "in" and cash_in <= ZERO_MONEY:
            continue
        if clean_flow == "out" and cash_out <= ZERO_MONEY:
            continue
        mov_items_summary = (
            items_summary_map.get((entry.reference_type, entry.reference_id))
            if entry.reference_id
            else None
        )
        if clean_q:
            hay = (
                f"{entry.entry_number} {entry.description} {line.memo or ''} "
                f"{acc.name} {mov_items_summary or ''}"
            ).lower()
            if clean_q not in hay:
                continue

        in_by_code[acc.code] += cash_in
        out_by_code[acc.code] += cash_out

        sak_group = _classify_sak_activity(
            entry.reference_type,
            counter_codes_by_entry.get(entry.id, []),
        )
        if cash_in > ZERO_MONEY:
            sak_sums[f"{sak_group}_in"] += cash_in
        if cash_out > ZERO_MONEY:
            sak_sums[f"{sak_group}_out"] += cash_out

        movements.append(
            CashFlowMovementItem(
                entry_date=entry.entry_date,
                entry_number=entry.entry_number,
                account_code=acc.code,
                account_name=acc.name,
                reference_type=entry.reference_type,
                description=entry.description,
                items_summary=mov_items_summary,
                cash_in=cash_in,
                cash_out=cash_out,
                memo=line.memo,
                attachment_url=entry.attachment_url,
            )
        )

    accounts_summary: List[CashFlowAccountSummary] = []
    opening_total = ZERO_MONEY
    total_in = ZERO_MONEY
    total_out = ZERO_MONEY

    for code in cash_codes:
        acc = coa_map[code]
        open_bal = opening_by_id.get(acc.id, ZERO_MONEY)
        c_in = _q2(in_by_code[code])
        c_out = _q2(out_by_code[code])
        close_bal = _q2(open_bal + c_in - c_out)
        accounts_summary.append(
            CashFlowAccountSummary(
                account_code=acc.code,
                account_name=acc.name,
                opening_balance=open_bal,
                cash_in=c_in,
                cash_out=c_out,
                closing_balance=close_bal,
            )
        )
        opening_total += open_bal
        total_in += c_in
        total_out += c_out

    opening_total = _q2(opening_total)
    total_in = _q2(total_in)
    total_out = _q2(total_out)
    net_flow = _q2(total_in - total_out)
    closing_total = _q2(opening_total + net_flow)

    op_in = _q2(sak_sums["operating_in"])
    op_out = _q2(sak_sums["operating_out"])
    inv_in = _q2(sak_sums["investing_in"])
    inv_out = _q2(sak_sums["investing_out"])
    fin_in = _q2(sak_sums["financing_in"])
    fin_out = _q2(sak_sums["financing_out"])

    # Hitung Laba Bersih periode & Piutang Usaha aktif (1103) untuk rekonsiliasi Laba vs Kas
    pl_stmt = (
        select(
            ChartOfAccount.account_type,
            func.coalesce(func.sum(JournalLine.debit), 0),
            func.coalesce(func.sum(JournalLine.credit), 0),
        )
        .join(JournalEntry, JournalEntry.id == JournalLine.journal_entry_id)
        .join(ChartOfAccount, ChartOfAccount.id == JournalLine.account_id)
        .where(
            JournalEntry.tenant_id == tenant_id,
            ChartOfAccount.account_type.in_(("revenue", "cogs", "expense")),
        )
    )
    if not use_all_time:
        pl_stmt = pl_stmt.where(
            JournalEntry.entry_date >= resolved_start,
            JournalEntry.entry_date <= resolved_end,
        )
    if branch_public_id:
        pl_stmt = pl_stmt.where(JournalEntry.branch_id == branch_public_id)
    pl_rows = db.execute(pl_stmt.group_by(ChartOfAccount.account_type)).all()

    period_net_profit = ZERO_MONEY
    for acc_type, deb_raw, cred_raw in pl_rows:
        d_val = to_decimal(deb_raw)
        c_val = to_decimal(cred_raw)
        if acc_type == "revenue":
            period_net_profit += c_val - d_val
        elif acc_type in ("cogs", "expense"):
            period_net_profit -= d_val - c_val
    period_net_profit = _q2(period_net_profit)

    active_receivables_total = ZERO_MONEY
    acc_1103 = coa_map.get("1103")
    if acc_1103 is not None:
        rec_stmt = (
            select(
                func.coalesce(func.sum(JournalLine.debit), 0),
                func.coalesce(func.sum(JournalLine.credit), 0),
            )
            .join(JournalEntry, JournalEntry.id == JournalLine.journal_entry_id)
            .where(
                JournalEntry.tenant_id == tenant_id,
                JournalLine.account_id == acc_1103.id,
                JournalEntry.entry_date <= resolved_end,
            )
        )
        if branch_public_id:
            rec_stmt = rec_stmt.where(JournalEntry.branch_id == branch_public_id)
        rec_deb, rec_cred = db.execute(rec_stmt).one()
        active_receivables_total = _q2(to_decimal(rec_deb) - to_decimal(rec_cred))

    diff_val = _q2(period_net_profit - net_flow)
    reconciliation_note = (
        f"Rekonsiliasi Laba vs Kas: Laba Bersih SAK {_format_rupiah_id(period_net_profit)} vs "
        f"Arus Kas Bersih {_format_rupiah_id(net_flow)} (selisih {_format_rupiah_id(diff_val)}). "
        f"Selisih terutama berasal dari Piutang Usaha aktif (1103) sebesar {_format_rupiah_id(active_receivables_total)} "
        f"(tagihan kuitansi yang belum dilunasi dan sisa tagihan POS) serta pos non-kas/titipan."
    )

    total_movements = len(movements)
    if page is not None:
        resolved_page_size = max(1, min(int(page_size or 30), 200))
        total_pages = max(1, (total_movements + resolved_page_size - 1) // resolved_page_size)
        resolved_page = min(max(1, int(page)), total_pages)
        start_idx = (resolved_page - 1) * resolved_page_size
        returned_movements = movements[start_idx : start_idx + resolved_page_size]
    else:
        resolved_page_size = max(total_movements, 30)
        total_pages = 1
        resolved_page = 1
        returned_movements = movements

    return CashFlowResponse(
        start_date=resolved_start,
        end_date=resolved_end,
        is_all_time=use_all_time,
        period_label=period_label,
        opening_balance=opening_total,
        total_cash_in=total_in,
        total_cash_out=total_out,
        net_cash_flow=net_flow,
        closing_balance=closing_total,
        accounts=accounts_summary,
        movements=returned_movements,
        movements_total=total_movements,
        movements_page=resolved_page,
        movements_page_size=resolved_page_size,
        movements_total_pages=total_pages,
        sak_activities=CashFlowSakActivitySummary(
            operating_in=op_in,
            operating_out=op_out,
            operating_net=_q2(op_in - op_out),
            investing_in=inv_in,
            investing_out=inv_out,
            investing_net=_q2(inv_in - inv_out),
            financing_in=fin_in,
            financing_out=fin_out,
            financing_net=_q2(fin_in - fin_out),
        ),
        period_net_profit=period_net_profit,
        active_receivables_total=active_receivables_total,
        reconciliation_note=reconciliation_note,
    )


def draw_formal_signature_footer(
    pdf: _MinimalA4PdfBuilder,
    y_pos: float,
    *,
    tenant: Tenant,
    branch: Optional[Branch] = None,
    signer_info: Optional[Dict[str, Any]] = None,
    page_bottom_limit: float = A4_HEIGHT_PT - 42.0,
) -> float:
    """Gambar blok pengesahan tanda tangan basah resmi (anti-terpotong halaman) pada kanan bawah A4."""
    block_h = 104.0
    y = y_pos + 12.0
    if y + block_h > page_bottom_limit:
        pdf.new_page()
        y = 32.0

    box_w = 204.0
    box_x = MARGIN_X + CONTENT_W - box_w
    city = (
        (branch.city if branch and getattr(branch, "city", None) else None)
        or getattr(tenant, "city", None)
        or getattr(tenant, "store_city", None)
        or "Indonesia"
    )
    today_id = _format_date_id(datetime.now(WIB_TZ).date())
    info = signer_info or {}
    sig_rel = str(info.get("signature_path") or "").strip().lstrip("/")
    if not sig_rel and info.get("signature_url"):
        sig_rel = str(info.get("signature_url")).strip().lstrip("/")

    signer_name = (str(info.get("signer_name") or "").strip()) or (tenant.name or "Pemilik / Owner")
    role_label = (str(info.get("signer_role_label") or "").strip()) or "Pemilik / Owner"
    if info.get("is_fallback_owner") and "Owner" not in role_label:
        role_label = f"{role_label} (Owner)"

    pdf.draw_rect(
        box_x,
        y,
        box_w,
        block_h,
        fill_rgb=(0.985, 0.994, 0.998),
        stroke_rgb=(0.76, 0.87, 0.94),
        line_width=0.6,
    )
    pdf.draw_text(
        box_x + 8.0,
        y + 6.0,
        f"{city[:22]}, {today_id}",
        size=7.1,
        rgb=(0.357, 0.478, 0.549),
        align="center",
        max_width=box_w - 16.0,
    )
    pdf.draw_text(
        box_x + 8.0,
        y + 16.5,
        "Mengetahui / Disahkan oleh,",
        size=7.4,
        bold=True,
        rgb=(0.024, 0.227, 0.369),
        align="center",
        max_width=box_w - 16.0,
    )

    img_ref = pdf.embed_image_from_path(sig_rel, w_px=180, h_px=72, pad=2) if sig_rel else None
    sig_area_y = y + 27.0
    if img_ref is not None:
        pdf.draw_image(img_ref, box_x + 36.0, sig_area_y, 132.0, 44.0)
    else:
        pdf.draw_text(
            box_x + 8.0,
            sig_area_y + 16.0,
            "(Tanda Tangan Basah Belum Diatur)",
            size=6.5,
            rgb=(0.55, 0.64, 0.70),
            align="center",
            max_width=box_w - 16.0,
        )

    pdf.draw_line(
        box_x + 22.0,
        y + 73.0,
        box_x + box_w - 22.0,
        y + 73.0,
        stroke_rgb=(0.039, 0.431, 0.741),
        line_width=0.8,
    )
    pdf.draw_text(
        box_x + 8.0,
        y + 77.0,
        signer_name[:34],
        size=8.0,
        bold=True,
        rgb=(0.043, 0.165, 0.247),
        align="center",
        max_width=box_w - 16.0,
    )
    pdf.draw_text(
        box_x + 8.0,
        y + 89.0,
        role_label[:36],
        size=6.8,
        bold=True,
        rgb=(0.039, 0.431, 0.741),
        align="center",
        max_width=box_w - 16.0,
    )
    return y + block_h


def generate_cashflow_sak_a4_pdf(
    report: CashFlowResponse,
    *,
    tenant: Tenant,
    branch: Optional[Branch] = None,
    flow_type: Optional[str] = None,
    account_code: Optional[str] = None,
    search_query: Optional[str] = None,
    signer_info: Optional[Dict[str, Any]] = None,
) -> bytes:
    """Bangun file PDF binary asli ukuran A4 (210mm x 297mm) berstandar SAK dengan Kop Vendor."""
    DEEP_BLUE = (0.024, 0.227, 0.369)   # #063A5E
    POND_BLUE = (0.039, 0.431, 0.741)   # #0A6EBD
    AQUA = (0.180, 0.773, 0.902)        # #2EC5E6
    SOFT_BG = (0.902, 0.957, 0.984)     # #E6F4FB
    ROW_ALT = (0.960, 0.984, 0.996)
    BORDER = (0.76, 0.87, 0.94)
    TEXT_DARK = (0.043, 0.165, 0.247)   # #0B2A3F
    TEXT_MUTED = (0.357, 0.478, 0.549)
    RED_ALERT = (0.863, 0.149, 0.149)   # #DC2626
    WHITE = (1.0, 1.0, 1.0)

    pdf = _MinimalA4PdfBuilder()
    printed_wib = format_tanggal_jam_wib(datetime.now(WIB_TZ), with_wib=True)
    y = 26.0

    # --- KOP SURAT VENDOR / OUTLET ---
    kop_h = 68.0
    pdf.draw_rect(MARGIN_X, y, CONTENT_W, kop_h, fill_rgb=DEEP_BLUE)
    pdf.draw_rect(MARGIN_X, y + kop_h, CONTENT_W, 3.0, fill_rgb=AQUA)

    vendor_name = (
        f"{tenant.name} - {branch.name}"
        if branch is not None and not branch.is_main and branch.name
        else (tenant.name or "Vendor Niatra")
    )
    branch_line = f"Outlet / Cabang: {branch.name}" if branch is not None else "Outlet / Cabang: Semua Outlet"
    raw_addr = (branch.address if branch and branch.address else None) or tenant.farm_address or tenant.address or ""
    city_part = tenant.city or tenant.store_city or ""
    addr_line = ", ".join(part for part in (raw_addr.strip(), city_part.strip()) if part) or "-"
    phone_line = (branch.phone if branch and branch.phone else None) or tenant.phone_wa or tenant.store_whatsapp or "-"

    effective_logo_path = resolve_effective_logo_path(tenant, branch)
    pdf.draw_brand_badge(
        MARGIN_X + 10.0,
        y + 11.0,
        46.0,
        logo_path=effective_logo_path,
        brand_name=vendor_name,
    )

    text_x = MARGIN_X + 64.0
    pdf.draw_text(text_x, y + 10.0, vendor_name.upper()[:34], size=12.0, bold=True, rgb=WHITE)
    pdf.draw_text(text_x, y + 26.5, branch_line[:44], size=8.2, bold=True, rgb=AQUA)
    pdf.draw_text(text_x, y + 38.5, f"Alamat: {addr_line[:48]}", size=7.6, rgb=(0.88, 0.94, 0.98))
    pdf.draw_text(text_x, y + 49.5, f"Telp/WA: {phone_line[:32]}", size=7.6, rgb=(0.88, 0.94, 0.98))

    pdf.draw_text(
        MARGIN_X + CONTENT_W - 244.0,
        y + 11.0,
        "LAPORAN ARUS KAS",
        size=12.0,
        bold=True,
        rgb=WHITE,
        align="right",
        max_width=232.0,
    )
    pdf.draw_text(
        MARGIN_X + CONTENT_W - 244.0,
        y + 28.0,
        "Acuan: SAK EMKM / SAK Entitas Privat",
        size=7.6,
        bold=True,
        rgb=AQUA,
        align="right",
        max_width=232.0,
    )
    pdf.draw_text(
        MARGIN_X + CONTENT_W - 244.0,
        y + 43.0,
        f"Dicetak: {printed_wib}",
        size=7.4,
        rgb=(0.88, 0.94, 0.98),
        align="right",
        max_width=232.0,
    )
    y += kop_h + 10.0

    # --- INFO PERIODE & FILTER ---
    flow_label = "Semua Arus"
    if (flow_type or "").lower() == "in":
        flow_label = "Kas Masuk Saja"
    elif (flow_type or "").lower() == "out":
        flow_label = "Kas Keluar Saja"
    acc_label = f"Akun {account_code}" if account_code in ("1101", "1102") else "Semua Akun Kas & Bank (1101 & 1102)"

    pdf.draw_rect(MARGIN_X, y, CONTENT_W, 24.0, fill_rgb=SOFT_BG, stroke_rgb=BORDER)
    pdf.draw_text(MARGIN_X + 8.0, y + 7.5, f"Periode: {report.period_label}"[:52], size=8.0, bold=True, rgb=DEEP_BLUE)
    filter_desc = f"Filter: {flow_label} | {acc_label}"
    if search_query and search_query.strip():
        filter_desc += f" | Cari: '{search_query.strip()[:20]}'"
    pdf.draw_text(
        MARGIN_X + 240.0,
        y + 7.8,
        filter_desc,
        size=7.4,
        rgb=TEXT_DARK,
        align="right",
        max_width=CONTENT_W - 248.0,
    )
    y += 30.0

    # --- KARTU RINGKASAN & KOTAK SALDO AKHIR MENCOLOK ---
    col_gap = 6.0
    box_w = (CONTENT_W - (col_gap * 3.0)) / 4.0
    cards = [
        ("Saldo Awal", _format_rupiah_id(report.opening_balance), TEXT_DARK),
        ("Total Kas Masuk (+)", f"+{_format_rupiah_id(report.total_cash_in)}", POND_BLUE),
        ("Total Kas Keluar (-)", f"-{_format_rupiah_id(report.total_cash_out)}", RED_ALERT),
        ("Arus Kas Bersih", _format_rupiah_id(report.net_cash_flow), DEEP_BLUE),
    ]
    for i, (lbl, val_txt, val_rgb) in enumerate(cards):
        bx = MARGIN_X + i * (box_w + col_gap)
        pdf.draw_rect(bx, y, box_w, 38.0, fill_rgb=WHITE, stroke_rgb=BORDER)
        pdf.draw_text(bx + 7.0, y + 7.0, lbl, size=7.5, bold=True, rgb=TEXT_MUTED)
        pdf.draw_text(bx + 7.0, y + 20.0, val_txt, size=9.8, bold=True, rgb=val_rgb)
    y += 43.0

    is_negative = report.closing_balance < ZERO_MONEY
    hero_bg = RED_ALERT if is_negative else DEEP_BLUE
    hero_h = 34.0
    pdf.draw_rect(MARGIN_X, y, CONTENT_W, hero_h, fill_rgb=hero_bg)
    pdf.draw_text(
        MARGIN_X + 12.0,
        y + 6.0,
        "SALDO AKHIR KAS & SETARA KAS",
        size=9.5,
        bold=True,
        rgb=WHITE if is_negative else AQUA,
    )
    pdf.draw_text(
        MARGIN_X + 12.0,
        y + 19.0,
        f"Posisi akhir sesuai periode & filter ({len(report.movements)} mutasi)",
        size=7.5,
        rgb=WHITE,
    )
    pdf.draw_text(
        MARGIN_X + CONTENT_W - 220.0,
        y + 9.0,
        _format_rupiah_id(report.closing_balance),
        size=15.0,
        bold=True,
        rgb=WHITE,
        align="right",
        max_width=208.0,
    )
    y += hero_h + 12.0

    # --- BAGIAN I: RINGKASAN STANDAR SAK (OPERASI, INVESTASI, PENDANAAN) ---
    sak = report.sak_activities or CashFlowSakActivitySummary()
    pdf.draw_text(MARGIN_X, y, "I. RINGKASAN ARUS KAS MENURUT AKTIVITAS (PSAK 2 / SAK)", size=9.5, bold=True, rgb=DEEP_BLUE)
    y += 14.0
    pdf.draw_rect(MARGIN_X, y, CONTENT_W, 18.0, fill_rgb=POND_BLUE)
    pdf.draw_text(MARGIN_X + 6.0, y + 5.0, "Kelompok Aktivitas SAK", size=7.8, bold=True, rgb=WHITE)
    pdf.draw_text(MARGIN_X + 248.0, y + 5.0, "Kas Masuk", size=7.8, bold=True, rgb=WHITE, align="right", max_width=86.0)
    pdf.draw_text(MARGIN_X + 338.0, y + 5.0, "Kas Keluar", size=7.8, bold=True, rgb=WHITE, align="right", max_width=86.0)
    pdf.draw_text(MARGIN_X + 428.0, y + 5.0, "Arus Bersih", size=7.8, bold=True, rgb=WHITE, align="right", max_width=93.0)
    y += 18.0

    sak_rows = [
        ("A. Aktivitas Operasi (Usaha, Piutang, Pajak)", sak.operating_in, sak.operating_out, sak.operating_net),
        ("B. Aktivitas Investasi (Aset / Peralatan)", sak.investing_in, sak.investing_out, sak.investing_net),
        ("C. Aktivitas Pendanaan (Modal Pemilik 3101)", sak.financing_in, sak.financing_out, sak.financing_net),
    ]
    for idx, (label_txt, s_in, s_out, s_net) in enumerate(sak_rows):
        bg = ROW_ALT if idx % 2 == 1 else WHITE
        pdf.draw_rect(MARGIN_X, y, CONTENT_W, 17.0, fill_rgb=bg, stroke_rgb=BORDER, line_width=0.4)
        pdf.draw_text(MARGIN_X + 6.0, y + 4.5, label_txt, size=7.6, rgb=TEXT_DARK)
        pdf.draw_text(MARGIN_X + 248.0, y + 4.5, _format_rupiah_id(s_in), size=7.7, bold=True, rgb=POND_BLUE, align="right", max_width=86.0)
        pdf.draw_text(MARGIN_X + 338.0, y + 4.5, _format_rupiah_id(s_out), size=7.7, bold=True, rgb=RED_ALERT, align="right", max_width=86.0)
        pdf.draw_text(MARGIN_X + 428.0, y + 4.5, _format_rupiah_id(s_net), size=7.7, bold=True, rgb=TEXT_DARK, align="right", max_width=93.0)
        y += 17.0

    if report.net_cash_flow >= ZERO_MONEY:
        rec_eq_str = f"{_format_rupiah_id(report.opening_balance)} + {_format_rupiah_id(report.net_cash_flow)} = {_format_rupiah_id(report.closing_balance)}"
    else:
        rec_eq_str = f"{_format_rupiah_id(report.opening_balance)} - {_format_rupiah_id(abs(report.net_cash_flow))} = {_format_rupiah_id(report.closing_balance)}"

    pdf.draw_rect(MARGIN_X, y, CONTENT_W, 19.0, fill_rgb=SOFT_BG, stroke_rgb=BORDER)
    pdf.draw_text(MARGIN_X + 6.0, y + 5.0, "Rekonsiliasi Saldo Kas", size=8.0, bold=True, rgb=DEEP_BLUE)
    pdf.draw_text(
        MARGIN_X + 185.0,
        y + 5.0,
        rec_eq_str,
        size=8.2,
        bold=True,
        rgb=DEEP_BLUE,
        align="right",
        max_width=336.0,
    )
    y += 24.0

    if report.reconciliation_note:
        note_lines = _wrap_text(report.reconciliation_note, CONTENT_W - 16.0, 7.2, False)[:4]
        note_h = 10.0 + len(note_lines) * 9.2
        pdf.draw_rect(MARGIN_X, y, CONTENT_W, note_h, fill_rgb=SOFT_BG, stroke_rgb=BORDER, line_width=0.5)
        for ni, ntxt in enumerate(note_lines):
            pdf.draw_text(MARGIN_X + 8.0, y + 5.0 + (ni * 9.2), ntxt, size=7.2, rgb=TEXT_DARK)
        y += note_h + 10.0
    else:
        y += 4.0

    # --- GRAFIK VEKTOR ARUS KAS PER AKTIVITAS SAK ---
    chart_bars = [
        ("Operasi - Masuk", sak.operating_in, POND_BLUE),
        ("Operasi - Keluar", sak.operating_out, RED_ALERT),
        ("Investasi - Masuk", sak.investing_in, POND_BLUE),
        ("Investasi - Keluar", sak.investing_out, RED_ALERT),
        ("Pendanaan - Masuk", sak.financing_in, AQUA),
        ("Pendanaan - Keluar", sak.financing_out, RED_ALERT),
    ]
    non_zero_bars = [b for b in chart_bars if b[1] > ZERO_MONEY]
    if non_zero_bars:
        chart_h = 24.0 + len(non_zero_bars) * 14.0
        if y + chart_h > A4_HEIGHT_PT - 42.0:
            pdf.new_page()
            y = 30.0
        pdf.draw_rect(MARGIN_X, y, CONTENT_W, chart_h, fill_rgb=WHITE, stroke_rgb=BORDER, line_width=0.5)
        pdf.draw_text(MARGIN_X + 8.0, y + 5.0, "GRAFIK PERBANDINGAN ARUS KAS AKTIVITAS SAK", size=8.2, bold=True, rgb=DEEP_BLUE)
        max_bar_val = max(b[1] for b in non_zero_bars)
        bar_track_x = MARGIN_X + 125.0
        bar_track_w = CONTENT_W - 235.0
        row_y = y + 20.0
        for lbl_b, val_b, rgb_b in non_zero_bars:
            pdf.draw_text(MARGIN_X + 8.0, row_y + 1.0, lbl_b, size=7.4, bold=True, rgb=TEXT_DARK)
            pdf.draw_rect(bar_track_x, row_y + 1.5, bar_track_w, 8.0, fill_rgb=SOFT_BG)
            ratio = float(val_b / max_bar_val) if max_bar_val > ZERO_MONEY else 0.0
            fill_w = max(2.0, bar_track_w * min(1.0, ratio))
            pdf.draw_rect(bar_track_x, row_y + 1.5, fill_w, 8.0, fill_rgb=rgb_b)
            pdf.draw_text(
                bar_track_x + bar_track_w + 6.0,
                row_y + 1.0,
                _format_rupiah_id(val_b),
                size=7.3,
                bold=True,
                rgb=rgb_b,
                align="right",
                max_width=96.0,
            )
            row_y += 14.0
        y += chart_h + 12.0

    # --- BAGIAN II: POSISI PER AKUN KAS & BANK ---
    pdf.draw_text(MARGIN_X, y, "II. POSISI KAS & BANK PER AKUN", size=9.5, bold=True, rgb=DEEP_BLUE)
    y += 14.0
    pdf.draw_rect(MARGIN_X, y, CONTENT_W, 17.0, fill_rgb=DEEP_BLUE)
    pdf.draw_text(MARGIN_X + 6.0, y + 4.5, "Akun Kas / Bank", size=7.8, bold=True, rgb=WHITE)
    pdf.draw_text(MARGIN_X + 185.0, y + 4.5, "Saldo Awal", size=7.8, bold=True, rgb=WHITE, align="right", max_width=78.0)
    pdf.draw_text(MARGIN_X + 270.0, y + 4.5, "Kas Masuk", size=7.8, bold=True, rgb=WHITE, align="right", max_width=78.0)
    pdf.draw_text(MARGIN_X + 355.0, y + 4.5, "Kas Keluar", size=7.8, bold=True, rgb=WHITE, align="right", max_width=78.0)
    pdf.draw_text(MARGIN_X + 440.0, y + 4.5, "Saldo Akhir", size=7.8, bold=True, rgb=WHITE, align="right", max_width=81.0)
    y += 17.0

    for idx, acc in enumerate(report.accounts):
        bg = ROW_ALT if idx % 2 == 1 else WHITE
        pdf.draw_rect(MARGIN_X, y, CONTENT_W, 16.0, fill_rgb=bg, stroke_rgb=BORDER, line_width=0.4)
        pdf.draw_text(MARGIN_X + 6.0, y + 4.0, f"{acc.account_code} - {acc.account_name}", size=7.8, bold=True, rgb=TEXT_DARK)
        pdf.draw_text(MARGIN_X + 185.0, y + 4.0, _format_rupiah_id(acc.opening_balance), size=7.8, rgb=TEXT_DARK, align="right", max_width=78.0)
        pdf.draw_text(MARGIN_X + 270.0, y + 4.0, _format_rupiah_id(acc.cash_in), size=7.8, rgb=POND_BLUE, align="right", max_width=78.0)
        pdf.draw_text(MARGIN_X + 355.0, y + 4.0, _format_rupiah_id(acc.cash_out), size=7.8, rgb=RED_ALERT, align="right", max_width=78.0)
        pdf.draw_text(MARGIN_X + 440.0, y + 4.0, _format_rupiah_id(acc.closing_balance), size=7.8, bold=True, rgb=DEEP_BLUE, align="right", max_width=81.0)
        y += 16.0

    y += 12.0

    # --- BAGIAN III: RINCIAN MUTASI KRONOLOGIS LENGKAP ---
    def draw_mutations_header(top_y: float) -> float:
        pdf.draw_text(
            MARGIN_X,
            top_y,
            f"III. RINCIAN MUTASI KRONOLOGIS ({len(report.movements)} TRANSAKSI)",
            size=9.5,
            bold=True,
            rgb=DEEP_BLUE,
        )
        hdr_y = top_y + 13.0
        pdf.draw_rect(MARGIN_X, hdr_y, CONTENT_W, 17.0, fill_rgb=POND_BLUE)
        pdf.draw_text(MARGIN_X + 5.0, hdr_y + 4.5, "Tanggal", size=7.5, bold=True, rgb=WHITE)
        pdf.draw_text(MARGIN_X + 76.0, hdr_y + 4.5, "Akun / No. Jurnal", size=7.5, bold=True, rgb=WHITE)
        pdf.draw_text(MARGIN_X + 176.0, hdr_y + 4.5, "Keterangan Transaksi", size=7.5, bold=True, rgb=WHITE)
        pdf.draw_text(MARGIN_X + 365.0, hdr_y + 4.5, "Masuk (Rp)", size=7.5, bold=True, rgb=WHITE, align="right", max_width=74.0)
        pdf.draw_text(MARGIN_X + 443.0, hdr_y + 4.5, "Keluar (Rp)", size=7.5, bold=True, rgb=WHITE, align="right", max_width=78.0)
        return hdr_y + 17.0

    if y + 45.0 > A4_HEIGHT_PT - 42.0:
        pdf.new_page()
        y = 30.0
    y = draw_mutations_header(y)

    if not report.movements:
        pdf.draw_rect(MARGIN_X, y, CONTENT_W, 24.0, fill_rgb=WHITE, stroke_rgb=BORDER)
        pdf.draw_text(
            MARGIN_X + 10.0,
            y + 7.5,
            "Belum ada mutasi kas/bank pada filter atau periode yang dipilih.",
            size=8.2,
            rgb=TEXT_MUTED,
        )
        y += 24.0
    else:
        for idx, mov in enumerate(report.movements):
            mov_items = getattr(mov, "items_summary", None)
            base_desc = strip_items_summary_from_description(mov.description, mov_items)
            desc_full = base_desc if not mov.memo else f"{base_desc} ({mov.memo})"
            max_desc_lines = 2 if mov_items else 3
            desc_lines = _wrap_text(desc_full, 182.0, 7.4, False)[:max_desc_lines]
            extra_item_h = 9.5 if mov_items else 0.0
            row_h = max(18.0, 8.0 + len(desc_lines) * 9.3 + extra_item_h)
            if y + row_h > A4_HEIGHT_PT - 42.0:
                pdf.new_page()
                y = draw_mutations_header(30.0)

            bg = ROW_ALT if idx % 2 == 1 else WHITE
            pdf.draw_rect(MARGIN_X, y, CONTENT_W, row_h, fill_rgb=bg, stroke_rgb=BORDER, line_width=0.35)
            pdf.draw_text(MARGIN_X + 5.0, y + 4.5, _format_date_id(mov.entry_date), size=7.0, rgb=TEXT_DARK)
            pdf.draw_text(MARGIN_X + 76.0, y + 4.0, f"{mov.account_code} {mov.account_name[:12]}", size=7.1, bold=True, rgb=DEEP_BLUE)
            pdf.draw_text(MARGIN_X + 76.0, y + 12.5, mov.entry_number[:18], size=6.7, rgb=TEXT_MUTED)

            for line_i, line_txt in enumerate(desc_lines):
                pdf.draw_text(MARGIN_X + 176.0, y + 4.2 + (line_i * 9.2), line_txt, size=7.4, rgb=TEXT_DARK)
            if mov_items:
                item_line_y = y + 4.2 + (len(desc_lines) * 9.2)
                pdf.draw_text(
                    MARGIN_X + 176.0,
                    item_line_y,
                    f"Item: {mov_items}"[:44],
                    size=6.9,
                    bold=True,
                    rgb=POND_BLUE,
                )

            in_str = _format_rupiah_id(mov.cash_in) if mov.cash_in > ZERO_MONEY else "-"
            out_str = _format_rupiah_id(mov.cash_out) if mov.cash_out > ZERO_MONEY else "-"
            pdf.draw_text(
                MARGIN_X + 365.0,
                y + 5.0,
                in_str,
                size=7.4,
                bold=(mov.cash_in > ZERO_MONEY),
                rgb=POND_BLUE if mov.cash_in > ZERO_MONEY else TEXT_MUTED,
                align="right",
                max_width=74.0,
            )
            pdf.draw_text(
                MARGIN_X + 443.0,
                y + 5.0,
                out_str,
                size=7.4,
                bold=(mov.cash_out > ZERO_MONEY),
                rgb=RED_ALERT if mov.cash_out > ZERO_MONEY else TEXT_MUTED,
                align="right",
                max_width=78.0,
            )
            y += row_h

    # --- BLOK TANDA TANGAN RESMI ---
    draw_formal_signature_footer(
        pdf,
        y,
        tenant=tenant,
        branch=branch,
        signer_info=signer_info,
    )

    # --- FOOTER SETIAP HALAMAN ---
    total_pages = pdf.page_count
    for p_idx in range(total_pages):
        footer_y = A4_HEIGHT_PT - 28.0
        pdf.draw_line(
            MARGIN_X,
            footer_y - 4.0,
            MARGIN_X + CONTENT_W,
            footer_y - 4.0,
            stroke_rgb=BORDER,
            line_width=0.5,
            page_idx=p_idx,
        )
        pdf.draw_text(
            MARGIN_X,
            footer_y,
            f"{vendor_name} - Laporan Arus Kas Standar SAK (Niatra ERP)",
            size=7.2,
            rgb=TEXT_MUTED,
            page_idx=p_idx,
        )
        pdf.draw_text(
            MARGIN_X + CONTENT_W - 120.0,
            footer_y,
            f"Halaman {p_idx + 1} dari {total_pages}",
            size=7.2,
            bold=True,
            rgb=DEEP_BLUE,
            align="right",
            max_width=120.0,
            page_idx=p_idx,
        )

    return pdf.build_bytes()
