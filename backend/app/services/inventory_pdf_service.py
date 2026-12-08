from decimal import Decimal, ROUND_HALF_UP
from typing import Any, Dict, List, Optional, Tuple

from app.models.branch import Branch
from app.models.tenant import Tenant
from app.services.accounting_service import ZERO_MONEY, to_decimal
from app.services.cashflow_pdf_service import (
    A4_HEIGHT_PT,
    CONTENT_W,
    MARGIN_X,
    _MinimalA4PdfBuilder,
    _format_rupiah_id,
    _q2,
    _wrap_text,
    draw_formal_signature_footer,
)
from app.services.financial_report_pdf_service import (
    AQUA,
    BORDER,
    DEEP_BLUE,
    POND_BLUE,
    RED_ALERT,
    AMBER_WARN,
    ROW_ALT,
    SOFT_BG,
    TEXT_DARK,
    TEXT_MUTED,
    WHITE,
    _draw_footer_pages,
    _draw_kop_a4,
    _draw_kpi_row,
    _ensure_space,
)

GREEN_SAFE = (0.047, 0.502, 0.255)


def _draw_stock_table_header(pdf: _MinimalA4PdfBuilder, y: float) -> float:
    """Gambar header kolom tabel Kartu Stok A4 Tema Biru Kolam."""
    hdr_h = 20.0
    pdf.draw_rect(MARGIN_X, y, CONTENT_W, hdr_h, fill_rgb=POND_BLUE)
    x_no = MARGIN_X + 6.0
    x_name = MARGIN_X + 26.0
    x_code = MARGIN_X + 190.0
    x_qty = MARGIN_X + 276.0
    x_hpp = MARGIN_X + 340.0
    x_sell = MARGIN_X + 412.0
    x_stat = MARGIN_X + 474.0

    pdf.draw_text(x_no, y + 6.5, "No", size=7.2, bold=True, rgb=WHITE)
    pdf.draw_text(x_name, y + 6.5, "Nama Item", size=7.2, bold=True, rgb=WHITE)
    pdf.draw_text(x_code, y + 6.5, "Kode / Barcode", size=7.2, bold=True, rgb=WHITE)
    pdf.draw_text(x_qty, y + 6.5, "Sisa Stok", size=7.2, bold=True, rgb=WHITE, align="right", max_width=58.0)
    pdf.draw_text(x_hpp, y + 6.5, "HPP", size=7.2, bold=True, rgb=WHITE, align="right", max_width=66.0)
    pdf.draw_text(x_sell, y + 6.5, "Harga Jual", size=7.2, bold=True, rgb=WHITE, align="right", max_width=58.0)
    pdf.draw_text(x_stat, y + 6.5, "Status", size=7.2, bold=True, rgb=WHITE, align="right", max_width=CONTENT_W - 480.0)
    return y + hdr_h


def generate_grouped_stock_cards_a4_pdf(
    stock_payload: Dict[str, Any],
    *,
    tenant: Tenant,
    branch: Optional[Branch] = None,
    category_filter: Optional[str] = None,
    search_query: Optional[str] = None,
    critical_only: bool = False,
    signer_info: Optional[Dict[str, Any]] = None,
) -> bytes:
    """
    Generate PDF ukuran A4 Laporan Kartu Stok & Gudang terkelompok berdasarkan kategori item
    (Query penuh seluruh item aktif tenant/outlet, Tema Biru Kolam, Decimal 18,2, RBAC HPP).
    """
    pdf = _MinimalA4PdfBuilder()
    can_view_cost = bool(stock_payload.get("can_view_cost", False))
    items: List[Dict[str, Any]] = list(stock_payload.get("items") or [])
    total_types = int(stock_payload.get("total", len(items)) or 0)
    total_units = int(stock_payload.get("total_stock_units", 0) or 0)
    critical_count = sum(1 for row in items if bool(row.get("is_critical", False)))
    raw_total_val = stock_payload.get("total_inventory_value")
    total_val_dec = _q2(to_decimal(raw_total_val)) if (can_view_cost and raw_total_val is not None) else ZERO_MONEY

    active_branch = (
        branch if (branch is not None and branch.tenant_id == tenant.public_id) else None
    )
    branch_label = active_branch.name if active_branch is not None else "Semua Outlet / Cabang"
    cat_label = category_filter.strip() if category_filter and category_filter.strip() else "Semua Kelompok"
    q_label = search_query.strip() if search_query and search_query.strip() else "-"
    crit_label = "Hanya Stok Kritis (<10)" if critical_only else "Semua Status Stok"

    y = _draw_kop_a4(
        pdf,
        tenant,
        title="LAPORAN KARTU STOK & GUDANG TERKELOMPOK",
        subtitle="Daftar Lengkap Persediaan Aktif per Kelompok Item & Status Stok Kritis (<10)",
        period_text=f"Cakupan: {branch_label}",
        filter_text=f"Kelompok: {cat_label} | Filter: {crit_label} | Cari: {q_label}",
        branch=active_branch,
    )

    val_card_txt = _format_rupiah_id(total_val_dec) if can_view_cost else "Terproteksi"
    y = _draw_kpi_row(
        pdf,
        y,
        [
            ("Total Jenis Item", f"{total_types} item", DEEP_BLUE),
            ("Total Unit Tersedia", f"{total_units:,}".replace(",", ".") + " unit", POND_BLUE),
            (
                "Stok Kritis (< 10)",
                f"{critical_count} item",
                RED_ALERT if critical_count > 0 else GREEN_SAFE,
            ),
            ("Nilai Persediaan (HPP)", val_card_txt, DEEP_BLUE if can_view_cost else TEXT_MUTED),
        ],
    )

    # Kelompokkan item berdasarkan kategori / kelompok item secara deterministik
    grouped: Dict[str, List[Dict[str, Any]]] = {}
    for row in items:
        grp = str(row.get("category") or "Umum").strip() or "Umum"
        grouped.setdefault(grp, []).append(row)

    sorted_groups = sorted(grouped.keys(), key=lambda g: g.lower())

    if not sorted_groups:
        y = _ensure_space(pdf, y, 42.0)
        pdf.draw_rect(MARGIN_X, y, CONTENT_W, 34.0, fill_rgb=SOFT_BG, stroke_rgb=BORDER)
        pdf.draw_text(
            MARGIN_X + 10.0,
            y + 12.0,
            "Belum ada item persediaan aktif yang sesuai dengan filter laporan.",
            size=8.5,
            bold=True,
            rgb=TEXT_MUTED,
        )
        y += 42.0
    else:
        x_no = MARGIN_X + 6.0
        x_name = MARGIN_X + 26.0
        x_code = MARGIN_X + 190.0
        x_qty = MARGIN_X + 276.0
        x_hpp = MARGIN_X + 340.0
        x_sell = MARGIN_X + 412.0
        x_stat = MARGIN_X + 474.0

        for grp_idx, grp_name in enumerate(sorted_groups, start=1):
            grp_rows = grouped[grp_name]
            grp_units = sum(max(0, int(r.get("stock_qty", 0) or 0)) for r in grp_rows)
            grp_crit = sum(1 for r in grp_rows if bool(r.get("is_critical", False)))
            grp_val = ZERO_MONEY
            if can_view_cost:
                grp_val = sum(
                    (_q2(to_decimal(r.get("inventory_value"))) for r in grp_rows if r.get("inventory_value") is not None),
                    ZERO_MONEY,
                ).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

            def _reprint_group_header(new_y: float) -> float:
                pdf.draw_rect(MARGIN_X, new_y, CONTENT_W, 18.0, fill_rgb=SOFT_BG, stroke_rgb=BORDER)
                pdf.draw_text(
                    MARGIN_X + 8.0,
                    new_y + 5.5,
                    f"Kelompok: {grp_name} (Lanjutan)",
                    size=8.0,
                    bold=True,
                    rgb=DEEP_BLUE,
                )
                return _draw_stock_table_header(pdf, new_y + 20.0)

            y = _ensure_space(pdf, y, 66.0)
            pdf.draw_rect(MARGIN_X, y, CONTENT_W, 20.0, fill_rgb=SOFT_BG, stroke_rgb=BORDER)
            pdf.draw_rect(MARGIN_X, y, 3.0, 20.0, fill_rgb=AQUA)
            right_summary = f"{len(grp_rows)} item | {grp_units} unit"
            if grp_crit > 0:
                right_summary += f" | {grp_crit} kritis"
            if can_view_cost:
                right_summary += f" | Nilai: {_format_rupiah_id(grp_val)}"
            pdf.draw_text(
                MARGIN_X + 8.0,
                y + 6.0,
                f"{grp_idx}. Kelompok: {grp_name[:42]}",
                size=8.4,
                bold=True,
                rgb=DEEP_BLUE,
            )
            pdf.draw_text(
                MARGIN_X + 230.0,
                y + 6.2,
                right_summary[:64],
                size=7.4,
                bold=True,
                rgb=TEXT_DARK,
                align="right",
                max_width=CONTENT_W - 238.0,
            )
            y += 22.0
            y = _draw_stock_table_header(pdf, y)

            for item_idx, row in enumerate(grp_rows, start=1):
                name_lines = _wrap_text(str(row.get("item_name") or "-"), 158.0, 7.6, bold=True)[:2]
                wh_hint = str(row.get("warehouse_name") or "").strip()
                line_count = len(name_lines) + (1 if wh_hint else 0)
                row_h = max(20.0, 8.0 + line_count * 9.5)

                y = _ensure_space(pdf, y, row_h + 2.0, on_new_page=_reprint_group_header)
                fill_c = WHITE if item_idx % 2 == 1 else ROW_ALT
                pdf.draw_rect(MARGIN_X, y, CONTENT_W, row_h, fill_rgb=fill_c, stroke_rgb=BORDER, line_width=0.35)

                pdf.draw_text(x_no, y + 6.5, str(item_idx), size=7.4, rgb=TEXT_MUTED)
                txt_y = y + 6.0
                for n_line in name_lines:
                    pdf.draw_text(x_name, txt_y, n_line, size=7.6, bold=True, rgb=TEXT_DARK)
                    txt_y += 9.5
                if wh_hint:
                    pdf.draw_text(x_name, txt_y, f"Lokasi: {wh_hint[:30]}", size=6.6, rgb=TEXT_MUTED)

                code_val = str(row.get("barcode") or row.get("item_code") or "-")[:18]
                pdf.draw_text(x_code, y + 6.5, code_val, size=7.2, rgb=TEXT_DARK)

                qty_num = max(0, int(row.get("stock_qty", 0) or 0))
                unit_lbl = str(row.get("unit_label") or "pcs")[:10]
                qty_rgb = RED_ALERT if qty_num == 0 else (AMBER_WARN if qty_num < 10 else TEXT_DARK)
                pdf.draw_text(
                    x_qty,
                    y + 6.5,
                    f"{qty_num} {unit_lbl}",
                    size=7.4,
                    bold=True,
                    rgb=qty_rgb,
                    align="right",
                    max_width=58.0,
                )

                if can_view_cost and row.get("unit_hpp") is not None:
                    hpp_txt = _format_rupiah_id(_q2(to_decimal(row.get("unit_hpp"))))
                    hpp_rgb = TEXT_DARK
                else:
                    hpp_txt = "-"
                    hpp_rgb = TEXT_MUTED
                pdf.draw_text(
                    x_hpp,
                    y + 6.5,
                    hpp_txt,
                    size=7.2,
                    rgb=hpp_rgb,
                    align="right",
                    max_width=66.0,
                )

                sell_dec = _q2(to_decimal(row.get("sell_price")))
                sell_txt = _format_rupiah_id(sell_dec) if sell_dec > ZERO_MONEY else "-"
                pdf.draw_text(
                    x_sell,
                    y + 6.5,
                    sell_txt,
                    size=7.2,
                    rgb=TEXT_DARK,
                    align="right",
                    max_width=58.0,
                )

                status_raw = str(row.get("stock_status") or "aman")
                if status_raw == "habis":
                    st_lbl = "Habis (0)"
                    st_rgb = RED_ALERT
                elif status_raw == "kritis":
                    st_lbl = "Kritis (<10)"
                    st_rgb = AMBER_WARN
                else:
                    st_lbl = "Aman"
                    st_rgb = GREEN_SAFE
                pdf.draw_text(
                    x_stat,
                    y + 6.5,
                    st_lbl,
                    size=7.2,
                    bold=True,
                    rgb=st_rgb,
                    align="right",
                    max_width=CONTENT_W - 480.0,
                )

                y += row_h
            y += 10.0

    y = draw_formal_signature_footer(
        pdf,
        y + 4.0,
        tenant=tenant,
        branch=active_branch,
        signer_info=signer_info,
    )
    _draw_footer_pages(pdf, tenant.name or "Vendor Niatra", "Laporan Kartu Stok & Gudang")
    return pdf.build_bytes()
