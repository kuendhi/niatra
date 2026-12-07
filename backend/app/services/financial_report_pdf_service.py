from datetime import date, datetime
from decimal import Decimal
from typing import Any, Dict, List, Optional, Tuple

from app.models.branch import Branch
from app.models.core_operations import OperationalExpense, OperationalIncome, SalesTransaction
from app.models.tenant import Tenant
from app.schemas.analytics_schema import AnalyticsChartPoint, FinanceAnalyticsReportResponse
from app.schemas.finance_schema import (
    AccountBalanceLine,
    BalanceSheetResponse,
    GeneralLedgerEntryItem,
    ProfitLossResponse,
    TaxSummaryResponse,
)
from app.services.accounting_service import (
    ZERO_MONEY,
    format_compact_items_summary,
    strip_items_summary_from_description,
    to_decimal,
)
from app.services.payment_method_service import format_payment_method_label
from app.services.cashflow_pdf_service import (
    A4_HEIGHT_PT,
    CONTENT_W,
    MARGIN_X,
    WIB_TZ,
    _MinimalA4PdfBuilder,
    _format_date_id,
    _format_rupiah_id,
    _q2,
    _wrap_text,
    draw_formal_signature_footer,
)
from app.services.date_utils import format_tanggal_jam_wib
from app.services.pos_finance_helpers import resolve_effective_logo_path
from app.services.security_utils import ensure_utc

DEEP_BLUE = (0.024, 0.227, 0.369)   # #063A5E
POND_BLUE = (0.039, 0.431, 0.741)   # #0A6EBD
AQUA = (0.180, 0.773, 0.902)        # #2EC5E6
SOFT_BG = (0.902, 0.957, 0.984)     # #E6F4FB
ROW_ALT = (0.960, 0.984, 0.996)
BORDER = (0.76, 0.87, 0.94)
TEXT_DARK = (0.043, 0.165, 0.247)   # #0B2A3F
TEXT_MUTED = (0.357, 0.478, 0.549)
RED_ALERT = (0.863, 0.149, 0.149)   # #DC2626
AMBER_WARN = (0.851, 0.467, 0.024)
WHITE = (1.0, 1.0, 1.0)

PAGE_BOTTOM_LIMIT = A4_HEIGHT_PT - 42.0


def _ensure_space(
    pdf: _MinimalA4PdfBuilder, y: float, needed_h: float, on_new_page: Optional[Any] = None
) -> float:
    if y + needed_h > PAGE_BOTTOM_LIMIT:
        pdf.new_page()
        if on_new_page is not None:
            return float(on_new_page(28.0))
        return 28.0
    return y


def _draw_kop_a4(
    pdf: _MinimalA4PdfBuilder,
    tenant: Tenant,
    title: str,
    subtitle: str,
    period_text: str,
    filter_text: str,
    branch: Optional[Branch] = None,
) -> float:
    y = 26.0
    kop_h = 68.0
    pdf.draw_rect(MARGIN_X, y, CONTENT_W, kop_h, fill_rgb=DEEP_BLUE)
    pdf.draw_rect(MARGIN_X, y + kop_h, CONTENT_W, 3.0, fill_rgb=AQUA)

    active_branch = (
        branch if (branch is not None and branch.tenant_id == tenant.public_id) else None
    )
    vendor_name = (
        f"{tenant.name} - {active_branch.name}"
        if active_branch is not None and not active_branch.is_main and active_branch.name
        else (tenant.name or "Vendor Niatra")
    )
    raw_addr = (
        (active_branch.address if active_branch and active_branch.address else None)
        or tenant.farm_address
        or tenant.address
        or ""
    )
    city_part = tenant.city or tenant.store_city or ""
    addr_line = ", ".join(p for p in (raw_addr.strip(), city_part.strip()) if p) or "-"
    phone_line = (
        (active_branch.phone if active_branch and active_branch.phone else None)
        or tenant.phone_wa
        or tenant.store_whatsapp
        or "-"
    )
    printed_wib = format_tanggal_jam_wib(datetime.now(WIB_TZ), with_wib=True)

    effective_logo_path = resolve_effective_logo_path(tenant, active_branch)
    pdf.draw_brand_badge(
        MARGIN_X + 10.0,
        y + 11.0,
        46.0,
        logo_path=effective_logo_path,
        brand_name=vendor_name,
    )

    text_x = MARGIN_X + 64.0
    pdf.draw_text(text_x, y + 10.0, vendor_name.upper()[:34], size=11.8, bold=True, rgb=WHITE)
    pdf.draw_text(text_x, y + 26.5, "Acuan: SAK EMKM / Entitas Privat - Niatra ERP", size=7.6, bold=True, rgb=AQUA)
    pdf.draw_text(text_x, y + 38.5, f"Alamat: {addr_line[:46]}", size=7.3, rgb=WHITE)
    pdf.draw_text(text_x, y + 49.5, f"Telp / WA: {phone_line[:30]}", size=7.3, rgb=WHITE)

    pdf.draw_text(
        MARGIN_X + CONTENT_W - 244.0,
        y + 11.0,
        title.upper(),
        size=11.8,
        bold=True,
        rgb=AQUA,
        align="right",
        max_width=232.0,
    )
    pdf.draw_text(
        MARGIN_X + CONTENT_W - 244.0,
        y + 27.0,
        subtitle[:48],
        size=7.8,
        bold=True,
        rgb=WHITE,
        align="right",
        max_width=232.0,
    )
    pdf.draw_text(
        MARGIN_X + CONTENT_W - 244.0,
        y + 42.0,
        f"Dicetak: {printed_wib}",
        size=7.0,
        rgb=(0.88, 0.94, 0.98),
        align="right",
        max_width=232.0,
    )
    y += kop_h + 9.0

    pdf.draw_rect(MARGIN_X, y, CONTENT_W, 22.0, fill_rgb=SOFT_BG, stroke_rgb=BORDER)
    pdf.draw_text(MARGIN_X + 8.0, y + 7.0, period_text[:65], size=8.2, bold=True, rgb=DEEP_BLUE)
    pdf.draw_text(
        MARGIN_X + 240.0,
        y + 7.0,
        filter_text[:72],
        size=7.8,
        rgb=TEXT_DARK,
        align="right",
        max_width=CONTENT_W - 248.0,
    )
    return y + 28.0


def _draw_kpi_row(
    pdf: _MinimalA4PdfBuilder,
    y: float,
    cards: List[Tuple[str, str, Tuple[float, float, float]]],
) -> float:
    if not cards:
        return y
    y = _ensure_space(pdf, y, 42.0)
    n = len(cards)
    gap = 6.0
    box_w = (CONTENT_W - (gap * float(n - 1))) / float(n)
    for idx, (lbl, val_txt, val_rgb) in enumerate(cards):
        bx = MARGIN_X + idx * (box_w + gap)
        pdf.draw_rect(bx, y, box_w, 36.0, fill_rgb=WHITE, stroke_rgb=BORDER)
        pdf.draw_text(bx + 7.0, y + 6.5, lbl[:32], size=7.2, bold=True, rgb=TEXT_MUTED)
        pdf.draw_text(bx + 7.0, y + 18.5, val_txt[:26], size=9.2, bold=True, rgb=val_rgb)
    return y + 42.0


def _draw_vector_bar_chart(
    pdf: _MinimalA4PdfBuilder,
    y: float,
    title: str,
    bars: List[Tuple[str, Decimal, str, Tuple[float, float, float]]],
) -> float:
    """Gambar grafik batang horizontal vektor pada PDF A4."""
    clean_bars = [b for b in bars if b[1] != ZERO_MONEY]
    if not clean_bars:
        return y
    chart_h = 24.0 + len(clean_bars) * 14.0
    y = _ensure_space(pdf, y, chart_h + 6.0)
    pdf.draw_rect(MARGIN_X, y, CONTENT_W, chart_h, fill_rgb=WHITE, stroke_rgb=BORDER, line_width=0.5)
    pdf.draw_text(MARGIN_X + 8.0, y + 5.0, title, size=8.2, bold=True, rgb=DEEP_BLUE)

    max_abs = max(abs(b[1]) for b in clean_bars)
    track_x = MARGIN_X + 158.0
    track_w = CONTENT_W - 270.0
    row_y = y + 20.0
    for lbl, raw_v, disp_txt, rgb in clean_bars:
        pdf.draw_text(MARGIN_X + 8.0, row_y + 1.0, lbl[:32], size=7.2, bold=True, rgb=TEXT_DARK)
        pdf.draw_rect(track_x, row_y + 1.5, track_w, 8.0, fill_rgb=SOFT_BG)
        ratio = float(abs(raw_v) / max_abs) if max_abs > ZERO_MONEY else 0.0
        fill_w = max(2.0, track_w * min(1.0, ratio))
        pdf.draw_rect(track_x, row_y + 1.5, fill_w, 8.0, fill_rgb=rgb)
        pdf.draw_text(
            track_x + track_w + 6.0,
            row_y + 1.0,
            disp_txt,
            size=7.2,
            bold=True,
            rgb=rgb,
            align="right",
            max_width=98.0,
        )
        row_y += 14.0
    return y + chart_h + 14.0


def _draw_footer_pages(pdf: _MinimalA4PdfBuilder, vendor_name: str, report_label: str) -> None:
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
            f"{vendor_name} - {report_label} (Niatra ERP)",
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


def _draw_account_section_table(
    pdf: _MinimalA4PdfBuilder,
    y: float,
    section_title: str,
    lines: List[AccountBalanceLine],
    subtotal_label: str,
    subtotal_amount: Decimal,
    subtotal_rgb: Tuple[float, float, float] = DEEP_BLUE,
) -> float:
    def _hdr(top_y: float) -> float:
        pdf.draw_text(MARGIN_X, top_y, section_title, size=9.0, bold=True, rgb=DEEP_BLUE)
        hy = top_y + 13.0
        pdf.draw_rect(MARGIN_X, hy, CONTENT_W, 17.0, fill_rgb=POND_BLUE)
        pdf.draw_text(MARGIN_X + 6.0, hy + 4.5, "Kode", size=7.6, bold=True, rgb=WHITE)
        pdf.draw_text(MARGIN_X + 64.0, hy + 4.5, "Nama Akun SAK", size=7.6, bold=True, rgb=WHITE)
        pdf.draw_text(MARGIN_X + 380.0, hy + 4.5, "Nominal (Rp)", size=7.6, bold=True, rgb=WHITE, align="right", max_width=140.0)
        return hy + 17.0

    y = _ensure_space(pdf, y, 52.0)
    y = _hdr(y)
    if not lines:
        pdf.draw_rect(MARGIN_X, y, CONTENT_W, 17.0, fill_rgb=WHITE, stroke_rgb=BORDER, line_width=0.4)
        pdf.draw_text(MARGIN_X + 8.0, y + 4.5, "Tidak ada mutasi akun pada bagian ini.", size=7.6, rgb=TEXT_MUTED)
        y += 17.0
    else:
        for idx, line in enumerate(lines):
            item_summary = getattr(line, "items_summary", None)
            row_h = 24.5 if item_summary else 16.0
            y = _ensure_space(pdf, y, row_h + 1.0, on_new_page=lambda ny: _hdr(ny))
            bg = ROW_ALT if idx % 2 == 1 else WHITE
            pdf.draw_rect(MARGIN_X, y, CONTENT_W, row_h, fill_rgb=bg, stroke_rgb=BORDER, line_width=0.35)
            pdf.draw_text(MARGIN_X + 6.0, y + 3.8, line.account_code, size=7.6, bold=True, rgb=TEXT_MUTED)
            pdf.draw_text(MARGIN_X + 64.0, y + 3.8, line.account_name[:52], size=7.8, rgb=TEXT_DARK)
            if item_summary:
                pdf.draw_text(
                    MARGIN_X + 64.0,
                    y + 13.0,
                    f"Item: {item_summary}"[:64],
                    size=6.6,
                    bold=True,
                    rgb=POND_BLUE,
                )
            val_rgb = RED_ALERT if line.amount < ZERO_MONEY else TEXT_DARK
            pdf.draw_text(MARGIN_X + 380.0, y + 3.8, _format_rupiah_id(line.amount), size=7.8, bold=True, rgb=val_rgb, align="right", max_width=140.0)
            y += row_h

    y = _ensure_space(pdf, y, 22.0)
    pdf.draw_rect(MARGIN_X, y, CONTENT_W, 18.0, fill_rgb=SOFT_BG, stroke_rgb=BORDER)
    pdf.draw_text(MARGIN_X + 6.0, y + 5.0, subtotal_label, size=8.0, bold=True, rgb=DEEP_BLUE)
    pdf.draw_text(MARGIN_X + 380.0, y + 5.0, _format_rupiah_id(subtotal_amount), size=8.4, bold=True, rgb=subtotal_rgb, align="right", max_width=140.0)
    return y + 26.0


def _draw_sak_subtotal_bar(
    pdf: _MinimalA4PdfBuilder,
    y: float,
    label: str,
    amount: Decimal,
    *,
    fill_rgb: Tuple[float, float, float] = SOFT_BG,
    val_rgb: Tuple[float, float, float] = DEEP_BLUE,
) -> float:
    y = _ensure_space(pdf, y, 24.0)
    pdf.draw_rect(MARGIN_X, y, CONTENT_W, 19.0, fill_rgb=fill_rgb, stroke_rgb=BORDER)
    pdf.draw_text(MARGIN_X + 8.0, y + 5.5, label, size=8.2, bold=True, rgb=DEEP_BLUE)
    pdf.draw_text(
        MARGIN_X + 360.0,
        y + 5.0,
        _format_rupiah_id(amount),
        size=8.8,
        bold=True,
        rgb=val_rgb,
        align="right",
        max_width=160.0,
    )
    return y + 25.0


def generate_profit_loss_a4_pdf(
    report: ProfitLossResponse,
    *,
    tenant: Tenant,
    branch: Optional[Branch] = None,
    signer_info: Optional[Dict[str, Any]] = None,
) -> bytes:
    """Bangun PDF A4 Laporan Laba Rugi (SAK EMKM / Entitas Privat) dengan pemisahan 4109 & 6109."""
    pdf = _MinimalA4PdfBuilder()
    period_str = f"Periode: {_format_date_id(report.start_date)} s/d {_format_date_id(report.end_date)}"
    sak_std = getattr(report, "sak_standard", None) or "SAK EMKM / SAK Entitas Privat"
    y = _draw_kop_a4(
        pdf,
        tenant,
        "LAPORAN LABA RUGI",
        f"Acuan: {sak_std}",
        period_str,
        "Titipan Ongkir (2103) non-omzet | 4109 & 6109 terpisah",
        branch=branch,
    )

    op_profit = getattr(report, "operating_profit", report.gross_profit - report.total_expenses)
    other_inc_total = getattr(report, "total_other_income", ZERO_MONEY)
    pbt_val = getattr(report, "profit_before_tax", op_profit + other_inc_total)
    tax_exp_total = getattr(report, "total_tax_expense", ZERO_MONEY)
    other_lines = list(getattr(report, "other_incomes", []) or [])
    tax_lines = list(getattr(report, "tax_expenses", []) or [])

    op_rgb = RED_ALERT if op_profit < ZERO_MONEY else POND_BLUE
    net_rgb = RED_ALERT if report.net_profit < ZERO_MONEY else POND_BLUE
    y = _draw_kpi_row(
        pdf,
        y,
        [
            ("Pendapatan Usaha", _format_rupiah_id(report.total_revenue), DEEP_BLUE),
            ("Laba / Rugi Usaha", _format_rupiah_id(op_profit), op_rgb),
            ("Laba Sblm Pajak", _format_rupiah_id(pbt_val), DEEP_BLUE),
            ("Laba / Rugi Bersih", _format_rupiah_id(report.net_profit), net_rgb),
        ],
    )

    y = _draw_vector_bar_chart(
        pdf,
        y,
        "GRAFIK KOMPOSISI LABA RUGI USAHA",
        [
            ("Pendapatan Usaha", report.total_revenue, _format_rupiah_id(report.total_revenue), POND_BLUE),
            ("Harga Pokok (HPP)", report.total_cogs, _format_rupiah_id(report.total_cogs), AMBER_WARN),
            ("Laba Kotor", report.gross_profit, _format_rupiah_id(report.gross_profit), AQUA),
            ("Beban Operasional", report.total_expenses, _format_rupiah_id(report.total_expenses), RED_ALERT),
            ("Lain-Lain (4109)", other_inc_total, _format_rupiah_id(other_inc_total), POND_BLUE),
            ("Pajak UMKM (6109)", tax_exp_total, _format_rupiah_id(tax_exp_total), AMBER_WARN),
            ("Laba / Rugi Bersih", report.net_profit, _format_rupiah_id(report.net_profit), net_rgb),
        ],
    )

    y = _draw_account_section_table(
        pdf,
        y,
        "I. PENDAPATAN USAHA",
        report.revenues,
        "Total Pendapatan Usaha",
        report.total_revenue,
        POND_BLUE,
    )
    y = _ensure_space(pdf, y, 22.0)
    pdf.draw_rect(MARGIN_X, y - 4.0, CONTENT_W, 18.0, fill_rgb=SOFT_BG, stroke_rgb=BORDER, line_width=0.4)
    pdf.draw_text(
        MARGIN_X + 6.0,
        y + 1.0,
        "Pemetaan: 4103 = Jasa, Perawatan & Tagihan/Kuitansi Langsung | 4105 = Penjualan Barang Non-Kasir (di luar POS & 4103).",
        size=6.8,
        rgb=DEEP_BLUE,
    )
    y += 18.0

    y = _draw_account_section_table(
        pdf,
        y,
        "II. HARGA POKOK PENJUALAN (HPP)",
        report.cogs,
        "Total HPP",
        report.total_cogs,
        TEXT_DARK,
    )
    y = _draw_sak_subtotal_bar(
        pdf,
        y - 4.0,
        "LABA KOTOR (GROSS PROFIT)",
        report.gross_profit,
        fill_rgb=(0.86, 0.95, 0.99),
        val_rgb=POND_BLUE if report.gross_profit >= ZERO_MONEY else RED_ALERT,
    )

    y = _draw_account_section_table(
        pdf,
        y,
        "III. BEBAN OPERASIONAL",
        report.expenses,
        "Total Beban Operasional",
        report.total_expenses,
        RED_ALERT,
    )
    y = _draw_sak_subtotal_bar(
        pdf,
        y - 4.0,
        "LABA / RUGI USAHA (OPERASIONAL)",
        op_profit,
        fill_rgb=(0.86, 0.95, 0.99),
        val_rgb=op_rgb,
    )

    y = _draw_account_section_table(
        pdf,
        y,
        "IV. PENDAPATAN / BEBAN LAIN-LAIN (NON-OPERASIONAL)",
        other_lines,
        "Total Pendapatan Lain-Lain (4109)",
        other_inc_total,
        POND_BLUE,
    )
    y = _draw_sak_subtotal_bar(
        pdf,
        y - 4.0,
        "LABA / RUGI SEBELUM PAJAK",
        pbt_val,
        fill_rgb=SOFT_BG,
        val_rgb=POND_BLUE if pbt_val >= ZERO_MONEY else RED_ALERT,
    )

    y = _draw_account_section_table(
        pdf,
        y,
        "V. BEBAN PAJAK PENGHASILAN / PPh FINAL UMKM",
        tax_lines,
        "Total Beban Pajak (6109)",
        tax_exp_total,
        RED_ALERT,
    )

    y = _ensure_space(pdf, y, 36.0)
    hero_bg = RED_ALERT if report.net_profit < ZERO_MONEY else DEEP_BLUE
    pdf.draw_rect(MARGIN_X, y, CONTENT_W, 30.0, fill_rgb=hero_bg)
    pdf.draw_text(
        MARGIN_X + 12.0,
        y + 9.0,
        "LABA / RUGI BERSIH PERIODE BERJALAN",
        size=9.5,
        bold=True,
        rgb=WHITE if report.net_profit < ZERO_MONEY else AQUA,
    )
    pdf.draw_text(
        MARGIN_X + CONTENT_W - 210.0,
        y + 8.0,
        _format_rupiah_id(report.net_profit),
        size=13.0,
        bold=True,
        rgb=WHITE,
        align="right",
        max_width=198.0,
    )
    y += 30.0

    draw_formal_signature_footer(
        pdf, y, tenant=tenant, branch=branch, signer_info=signer_info
    )
    _draw_footer_pages(pdf, tenant.name or "Vendor Niatra", "Laporan Laba Rugi SAK")
    return pdf.build_bytes()


def generate_balance_sheet_a4_pdf(
    report: BalanceSheetResponse,
    *,
    tenant: Tenant,
    branch: Optional[Branch] = None,
    signer_info: Optional[Dict[str, Any]] = None,
) -> bytes:
    """Bangun PDF A4 Neraca Keuangan (Balance Sheet SAK EMKM / Entitas Privat) lengkap."""
    pdf = _MinimalA4PdfBuilder()
    period_str = f"Posisi Per Tanggal: {_format_date_id(report.as_of_date)}"
    sak_std = getattr(report, "sak_standard", None) or "SAK EMKM / SAK Entitas Privat"
    y = _draw_kop_a4(
        pdf,
        tenant,
        "NERACA KEUANGAN",
        f"Acuan: {sak_std}",
        period_str,
        "Posisi Aset, Kewajiban & Ekuitas (Harta = Utang + Modal)",
        branch=branch,
    )

    eq_with_earn = _q2(report.total_equity)
    y = _draw_kpi_row(
        pdf,
        y,
        [
            ("Total Aset", _format_rupiah_id(report.total_assets), POND_BLUE),
            ("Total Kewajiban", _format_rupiah_id(report.total_liabilities), TEXT_DARK),
            ("Total Ekuitas + Laba", _format_rupiah_id(eq_with_earn), DEEP_BLUE),
        ],
    )

    y = _draw_vector_bar_chart(
        pdf,
        y,
        "GRAFIK KOMPOSISI NERACA KEUANGAN",
        [
            ("Total Aset (Harta)", report.total_assets, _format_rupiah_id(report.total_assets), POND_BLUE),
            ("Total Kewajiban", report.total_liabilities, _format_rupiah_id(report.total_liabilities), RED_ALERT),
            ("Ekuitas + Laba Berjalan", eq_with_earn, _format_rupiah_id(eq_with_earn), DEEP_BLUE),
        ],
    )

    y = _draw_account_section_table(
        pdf,
        y,
        "I. ASET (HARTA)",
        report.assets,
        "Total Aset",
        report.total_assets,
        POND_BLUE,
    )
    y = _draw_account_section_table(
        pdf,
        y,
        "II. KEWAJIBAN (UTANG & TITIPAN)",
        report.liabilities,
        "Total Kewajiban",
        report.total_liabilities,
        TEXT_DARK,
    )

    eq_lines = list(report.equities) + [
        AccountBalanceLine(
            account_code="LABA",
            account_name="Laba / Rugi Tahun Berjalan",
            account_type="equity",
            amount=report.current_earnings,
        )
    ]
    y = _draw_account_section_table(
        pdf,
        y,
        "III. EKUITAS / MODAL",
        eq_lines,
        "Total Ekuitas (Modal + Laba)",
        report.total_equity,
        DEEP_BLUE,
    )

    y = _ensure_space(pdf, y, 34.0)
    hero_bg = DEEP_BLUE if report.is_balanced else RED_ALERT
    pdf.draw_rect(MARGIN_X, y, CONTENT_W, 28.0, fill_rgb=hero_bg)
    pdf.draw_text(
        MARGIN_X + 12.0,
        y + 8.5,
        f"NERACA {'SEIMBANG (ASET = KEWAJIBAN + EKUITAS)' if report.is_balanced else 'SELISIH - PERLU REKONSILIASI'}",
        size=9.0,
        bold=True,
        rgb=WHITE,
    )
    pdf.draw_text(
        MARGIN_X + CONTENT_W - 200.0,
        y + 7.5,
        _format_rupiah_id(report.total_liabilities_and_equity),
        size=12.0,
        bold=True,
        rgb=AQUA if report.is_balanced else WHITE,
        align="right",
        max_width=188.0,
    )
    y += 28.0

    draw_formal_signature_footer(
        pdf, y, tenant=tenant, branch=branch, signer_info=signer_info
    )
    _draw_footer_pages(pdf, tenant.name or "Vendor Niatra", "Neraca Keuangan SAK")
    return pdf.build_bytes()


def generate_general_ledger_a4_pdf(
    entries: List[GeneralLedgerEntryItem],
    *,
    start_date: date,
    end_date: date,
    account_code: Optional[str],
    tenant: Tenant,
    branch: Optional[Branch] = None,
    signer_info: Optional[Dict[str, Any]] = None,
) -> bytes:
    """Bangun PDF A4 Buku Besar & Jurnal Umum lengkap tanpa terpotong paginasi."""
    pdf = _MinimalA4PdfBuilder()
    period_str = f"Periode: {_format_date_id(start_date)} s/d {_format_date_id(end_date)}"
    acc_str = f"Akun: {account_code}" if account_code else "Akun: Semua Akun COA SAK"
    y = _draw_kop_a4(
        pdf,
        tenant,
        "BUKU BESAR SAK",
        "Acuan: SAK EMKM / SAK Entitas Privat",
        period_str,
        acc_str,
        branch=branch,
    )

    grand_debit = _q2(sum((to_decimal(e.total_debit) for e in entries), ZERO_MONEY))
    grand_credit = _q2(sum((to_decimal(e.total_credit) for e in entries), ZERO_MONEY))
    total_lines = sum(len(e.lines) for e in entries)

    y = _draw_kpi_row(
        pdf,
        y,
        [
            ("Jumlah Jurnal", f"{len(entries)} transaksi", DEEP_BLUE),
            ("Total Baris", f"{total_lines} baris akun", TEXT_DARK),
            ("Total Debit", _format_rupiah_id(grand_debit), POND_BLUE),
            ("Total Kredit", _format_rupiah_id(grand_credit), DEEP_BLUE),
        ],
    )

    def _draw_hdr(top_y: float) -> float:
        pdf.draw_rect(MARGIN_X, top_y, CONTENT_W, 18.0, fill_rgb=DEEP_BLUE)
        pdf.draw_text(MARGIN_X + 4.0, top_y + 5.0, "Tanggal / No. Jurnal", size=7.2, bold=True, rgb=WHITE)
        pdf.draw_text(MARGIN_X + 106.0, top_y + 5.0, "Akun COA", size=7.2, bold=True, rgb=WHITE)
        pdf.draw_text(MARGIN_X + 218.0, top_y + 5.0, "Keterangan / Memo", size=7.2, bold=True, rgb=WHITE)
        pdf.draw_text(MARGIN_X + 370.0, top_y + 5.0, "Debit (Rp)", size=7.2, bold=True, rgb=WHITE, align="right", max_width=75.0)
        pdf.draw_text(MARGIN_X + 448.0, top_y + 5.0, "Kredit (Rp)", size=7.2, bold=True, rgb=WHITE, align="right", max_width=75.0)
        return top_y + 18.0

    y = _draw_hdr(y)
    if not entries:
        pdf.draw_rect(MARGIN_X, y, CONTENT_W, 22.0, fill_rgb=WHITE, stroke_rgb=BORDER)
        pdf.draw_text(MARGIN_X + 10.0, y + 7.0, "Belum ada mutasi jurnal pada periode & akun yang dipilih.", size=8.0, rgb=TEXT_MUTED)
        y += 22.0
    else:
        row_idx = 0
        for entry in entries:
            date_lbl = _format_date_id(entry.entry_date)
            entry_items = getattr(entry, "items_summary", None)
            clean_desc = strip_items_summary_from_description(entry.description, entry_items)
            for line_i, line in enumerate(entry.lines):
                memo_txt = clean_desc if line_i == 0 else (line.memo or clean_desc)
                if line_i == 0 and line.memo and line.memo != clean_desc:
                    memo_txt = f"{clean_desc} - {line.memo}"
                max_wrap = 2 if (line_i == 0 and entry_items) else 3
                wrapped = _wrap_text(memo_txt, 146.0, 7.0, False)[:max_wrap]
                coa_wrapped = _wrap_text(f"{line.account_code} {line.account_name}", 108.0, 6.9, True)[:2]
                desc_line_total = len(wrapped) + (1 if (line_i == 0 and entry_items) else 0)
                content_lines = max(desc_line_total, len(coa_wrapped))
                min_h = 22.0 if line_i == 0 else 16.0
                row_h = max(min_h, 7.0 + content_lines * 8.6)
                y = _ensure_space(pdf, y, row_h, on_new_page=_draw_hdr)

                bg = ROW_ALT if row_idx % 2 == 1 else WHITE
                pdf.draw_rect(MARGIN_X, y, CONTENT_W, row_h, fill_rgb=bg, stroke_rgb=BORDER, line_width=0.3)
                if line_i == 0:
                    pdf.draw_text(MARGIN_X + 4.0, y + 3.0, date_lbl, size=6.7, bold=True, rgb=TEXT_DARK)
                    pdf.draw_text(MARGIN_X + 4.0, y + 11.8, entry.entry_number, size=6.4, bold=True, rgb=POND_BLUE)
                for ci, ctxt in enumerate(coa_wrapped):
                    pdf.draw_text(MARGIN_X + 106.0, y + 3.5 + ci * 8.4, ctxt, size=6.9, bold=True, rgb=DEEP_BLUE)
                for wi, wtxt in enumerate(wrapped):
                    pdf.draw_text(MARGIN_X + 218.0, y + 3.5 + wi * 8.4, wtxt, size=7.0, rgb=TEXT_DARK)
                if line_i == 0 and entry_items:
                    pdf.draw_text(
                        MARGIN_X + 218.0,
                        y + 3.5 + len(wrapped) * 8.4,
                        f"Item: {entry_items}"[:36],
                        size=6.7,
                        bold=True,
                        rgb=POND_BLUE,
                    )

                deb_val = to_decimal(line.debit)
                cred_val = to_decimal(line.credit)
                pdf.draw_text(MARGIN_X + 370.0, y + 4.0, _format_rupiah_id(deb_val) if deb_val > ZERO_MONEY else "-", size=7.1, bold=(deb_val > ZERO_MONEY), rgb=POND_BLUE if deb_val > ZERO_MONEY else TEXT_MUTED, align="right", max_width=75.0)
                pdf.draw_text(MARGIN_X + 448.0, y + 4.0, _format_rupiah_id(cred_val) if cred_val > ZERO_MONEY else "-", size=7.1, bold=(cred_val > ZERO_MONEY), rgb=DEEP_BLUE if cred_val > ZERO_MONEY else TEXT_MUTED, align="right", max_width=75.0)
                y += row_h
                row_idx += 1

        y = _ensure_space(pdf, y, 22.0)
        pdf.draw_rect(MARGIN_X, y, CONTENT_W, 20.0, fill_rgb=SOFT_BG, stroke_rgb=BORDER)
        pdf.draw_text(MARGIN_X + 6.0, y + 5.5, "TOTAL DEBIT & KREDIT BUKU BESAR", size=8.0, bold=True, rgb=DEEP_BLUE)
        pdf.draw_text(MARGIN_X + 370.0, y + 5.5, _format_rupiah_id(grand_debit), size=8.0, bold=True, rgb=POND_BLUE, align="right", max_width=75.0)
        pdf.draw_text(MARGIN_X + 448.0, y + 5.5, _format_rupiah_id(grand_credit), size=8.0, bold=True, rgb=DEEP_BLUE, align="right", max_width=75.0)
        y += 20.0

    draw_formal_signature_footer(
        pdf, y, tenant=tenant, branch=branch, signer_info=signer_info
    )
    _draw_footer_pages(pdf, tenant.name or "Vendor Niatra", "Buku Besar SAK")
    return pdf.build_bytes()


def generate_tax_summary_a4_pdf(
    report: TaxSummaryResponse,
    *,
    tenant: Tenant,
    branch: Optional[Branch] = None,
    signer_info: Optional[Dict[str, Any]] = None,
) -> bytes:
    """Bangun PDF A4 Laporan Pajak PKP / Non-PKP Final UMKM & Riwayat Pembayaran."""
    pdf = _MinimalA4PdfBuilder()
    period_str = f"Periode: {_format_date_id(report.start_date)} s/d {_format_date_id(report.end_date)}"
    if report.is_pkp:
        mode_lbl = f"Status: PKP (PPN {report.tax_percent}%) | NPWP: {report.npwp_number or '-'}"
    elif report.umkm_final_tax_enabled:
        mode_lbl = f"Status: Non-PKP / UMKM Final ({report.umkm_final_tax_percent}%) | NPWP: {report.npwp_number or '-'}"
    else:
        mode_lbl = f"Status: Non-PKP (UMKM Nonaktif / Batas WP OP 500 Jt) | NPWP: {report.npwp_number or '-'}"
    y = _draw_kop_a4(pdf, tenant, "LAPORAN PAJAK", "Rekap DPP, PPN / PPh Final UMKM", period_str, mode_lbl, branch=branch)

    est_tax = report.total_ppn_keluaran if report.is_pkp else report.estimated_umkm_final_tax
    y = _draw_kpi_row(
        pdf,
        y,
        [
            ("Jumlah Transaksi", f"{report.total_transactions} nota", DEEP_BLUE),
            ("Omzet Kena Pajak", _format_rupiah_id(report.total_taxable_turnover), POND_BLUE),
            ("Estimasi Pajak", _format_rupiah_id(est_tax), RED_ALERT if est_tax > ZERO_MONEY else DEEP_BLUE),
            ("Titipan Ongkir", _format_rupiah_id(report.total_shipping_passthrough), TEXT_MUTED),
        ],
    )

    y = _draw_vector_bar_chart(
        pdf,
        y,
        "GRAFIK KOMPONEN OMZET & PAJAK",
        [
            ("Omzet POS (DPP)", report.pos_taxable_turnover, _format_rupiah_id(report.pos_taxable_turnover), POND_BLUE),
            ("Omzet Jasa / Non-POS", report.other_revenue_amount, _format_rupiah_id(report.other_revenue_amount), AQUA),
            ("Estimasi Pajak", est_tax, _format_rupiah_id(est_tax), RED_ALERT),
            ("Modal 3101 (Non-Pajak)", report.non_taxable_capital_inflow, _format_rupiah_id(report.non_taxable_capital_inflow), TEXT_MUTED),
            ("Titipan Ongkir", report.total_shipping_passthrough, _format_rupiah_id(report.total_shipping_passthrough), TEXT_MUTED),
        ],
    )

    y = _ensure_space(pdf, y, 42.0)
    pdf.draw_text(MARGIN_X, y, "I. RINCIAN PERHITUNGAN DASAR PENGENAAN PAJAK (DPP)", size=9.0, bold=True, rgb=DEEP_BLUE)
    y += 13.0
    pdf.draw_rect(MARGIN_X, y, CONTENT_W, 17.0, fill_rgb=POND_BLUE)
    pdf.draw_text(MARGIN_X + 6.0, y + 4.5, "Komponen Perhitungan Pajak", size=7.6, bold=True, rgb=WHITE)
    pdf.draw_text(MARGIN_X + 380.0, y + 4.5, "Nominal (Rp)", size=7.6, bold=True, rgb=WHITE, align="right", max_width=140.0)
    y += 17.0

    tax_lines = [
        ("Penjualan Kotor (Gross Sales)", report.total_gross_sales),
        ("Diskon Penjualan", report.total_discount),
        ("Biaya Packing Kena Pajak", report.total_packing_fee),
        ("Omzet POS / DPP", report.pos_taxable_turnover),
        ("Pendapatan Non-POS (Akun 4103..4109)", report.other_revenue_amount),
        ("TOTAL OMZET KENA PAJAK (DPP)", report.total_taxable_turnover),
        ("Tambahan Modal Pemilik 3101 (Non-Objek Pajak)", report.non_taxable_capital_inflow),
        ("Titipan Ongkir Pass-Through (Non-Omzet)", report.total_shipping_passthrough),
        ("PPN Keluaran (PKP)", report.total_ppn_keluaran),
        ("Estimasi PPh Final UMKM", report.estimated_umkm_final_tax),
    ]
    for idx, (lbl, val) in enumerate(tax_lines):
        y = _ensure_space(pdf, y, 16.0)
        is_total = idx in (5, 8, 9)
        bg = SOFT_BG if is_total else (ROW_ALT if idx % 2 == 1 else WHITE)
        pdf.draw_rect(MARGIN_X, y, CONTENT_W, 16.0, fill_rgb=bg, stroke_rgb=BORDER, line_width=0.35)
        pdf.draw_text(MARGIN_X + 6.0, y + 4.0, lbl, size=7.7, bold=is_total, rgb=DEEP_BLUE if is_total else TEXT_DARK)
        pdf.draw_text(MARGIN_X + 380.0, y + 4.0, _format_rupiah_id(val), size=7.7, bold=True, rgb=DEEP_BLUE if is_total else TEXT_DARK, align="right", max_width=140.0)
        y += 16.0

    y += 12.0
    rule_base = getattr(report, "tax_rule_note", "") or ""
    ongkir_note = (
        f"Titipan Ongkir Pass-Through ({_format_rupiah_id(report.total_shipping_passthrough)}) "
        f"dipisahkan sepenuhnya dari DPP usaha."
    )
    full_tax_note = f"{rule_base} {ongkir_note}".strip()
    note_wrapped = _wrap_text(full_tax_note, CONTENT_W - 16.0, 7.1, False)[:4]
    note_box_h = 10.0 + len(note_wrapped) * 9.0
    y = _ensure_space(pdf, y, note_box_h + 18.0)
    pdf.draw_rect(MARGIN_X, y, CONTENT_W, note_box_h, fill_rgb=SOFT_BG, stroke_rgb=BORDER, line_width=0.5)
    for ni, ntxt in enumerate(note_wrapped):
        pdf.draw_text(MARGIN_X + 8.0, y + 5.0 + (ni * 9.0), ntxt, size=7.1, rgb=DEEP_BLUE)
    y += note_box_h + 16.0

    def _draw_hist_hdr(top_y: float) -> float:
        pdf.draw_text(MARGIN_X, top_y, f"II. RIWAYAT KEWAJIBAN & PEMBAYARAN PAJAK ({len(report.tax_history)} PERIODE)", size=9.0, bold=True, rgb=DEEP_BLUE)
        hy = top_y + 13.0
        pdf.draw_rect(MARGIN_X, hy, CONTENT_W, 17.0, fill_rgb=DEEP_BLUE)
        pdf.draw_text(MARGIN_X + 5.0, hy + 4.5, "Periode / Jenis", size=7.3, bold=True, rgb=WHITE)
        pdf.draw_text(MARGIN_X + 174.0, hy + 4.5, "Jatuh Tempo", size=7.3, bold=True, rgb=WHITE)
        pdf.draw_text(MARGIN_X + 252.0, hy + 4.5, "Omzet DPP", size=7.3, bold=True, rgb=WHITE, align="right", max_width=86.0)
        pdf.draw_text(MARGIN_X + 342.0, hy + 4.5, "Pajak Terutang", size=7.3, bold=True, rgb=WHITE, align="right", max_width=86.0)
        pdf.draw_text(MARGIN_X + 432.0, hy + 4.5, "Status", size=7.3, bold=True, rgb=WHITE, align="right", max_width=89.0)
        return hy + 17.0

    y = _ensure_space(pdf, y, 52.0)
    y = _draw_hist_hdr(y)
    if not report.tax_history:
        pdf.draw_rect(MARGIN_X, y, CONTENT_W, 20.0, fill_rgb=WHITE, stroke_rgb=BORDER)
        pdf.draw_text(MARGIN_X + 8.0, y + 6.0, "Belum ada catatan riwayat tagihan pajak.", size=7.8, rgb=TEXT_MUTED)
        y += 20.0
    else:
        for idx, rec in enumerate(report.tax_history):
            y = _ensure_space(pdf, y, 18.0, on_new_page=_draw_hist_hdr)
            bg = ROW_ALT if idx % 2 == 1 else WHITE
            pdf.draw_rect(MARGIN_X, y, CONTENT_W, 17.0, fill_rgb=bg, stroke_rgb=BORDER, line_width=0.35)
            pdf.draw_text(MARGIN_X + 5.0, y + 4.5, f"{rec.period_key} ({rec.tax_type})", size=7.1, bold=True, rgb=TEXT_DARK)
            pdf.draw_text(MARGIN_X + 174.0, y + 4.5, _format_date_id(rec.due_date), size=7.1, rgb=TEXT_DARK)
            pdf.draw_text(MARGIN_X + 252.0, y + 4.5, _format_rupiah_id(rec.taxable_turnover), size=7.1, rgb=TEXT_DARK, align="right", max_width=86.0)
            pdf.draw_text(MARGIN_X + 342.0, y + 4.5, _format_rupiah_id(rec.tax_due_amount), size=7.1, bold=True, rgb=DEEP_BLUE, align="right", max_width=86.0)
            status_txt = "LUNAS" if rec.is_paid else ("TELAT" if rec.is_overdue else "BELUM BAYAR")
            status_rgb = POND_BLUE if rec.is_paid else RED_ALERT
            pdf.draw_text(MARGIN_X + 432.0, y + 4.5, status_txt, size=7.1, bold=True, rgb=status_rgb, align="right", max_width=89.0)
            y += 17.0

    draw_formal_signature_footer(
        pdf, y, tenant=tenant, branch=branch, signer_info=signer_info
    )
    _draw_footer_pages(pdf, tenant.name or "Vendor Niatra", "Laporan Pajak SAK")
    return pdf.build_bytes()


def generate_analytics_report_a4_pdf(
    report: FinanceAnalyticsReportResponse,
    *,
    tenant: Tenant,
    branch: Optional[Branch] = None,
    signer_info: Optional[Dict[str, Any]] = None,
) -> bytes:
    """Bangun PDF A4 Analitik Item & Pelanggan beserta grafik batang vektor & daftar item penuh."""
    pdf = _MinimalA4PdfBuilder()
    filter_txt = f"Cari: '{report.search_query}'" if report.search_query else "Semua Item & Pelanggan"
    y = _draw_kop_a4(pdf, tenant, "ANALITIK ITEM & PELANGGAN", "Performa Penjualan, Laba & Risiko Piutang", f"Periode: {report.period_label}", filter_txt, branch=branch)

    summ = report.chart_series.all_items_summary
    y = _draw_kpi_row(
        pdf,
        y,
        [
            ("Total Jenis Item", f"{summ.total_unique_items} item", DEEP_BLUE),
            ("Item Terjual", f"{summ.sold_items_count} item", POND_BLUE),
            ("Total Unit Keluar", f"{summ.total_qty_sold} pcs", TEXT_DARK),
            ("Omzet Semua Item", _format_rupiah_id(summ.total_items_revenue), POND_BLUE),
        ],
    )

    def _chart_points_to_bars(pts: List[AnalyticsChartPoint], unit_suffix: str, rgb: Tuple[float, float, float]) -> List[Tuple[str, Decimal, str, Tuple[float, float, float]]]:
        out: List[Tuple[str, Decimal, str, Tuple[float, float, float]]] = []
        for p in pts[:6]:
            disp = f"{int(p.value)} {unit_suffix}" if unit_suffix else _format_rupiah_id(p.value)
            out.append((p.label, p.value, disp, rgb))
        return out

    y = _draw_vector_bar_chart(pdf, y, "GRAFIK 1: ITEM PALING LARIS (QTY TERJUAL)", _chart_points_to_bars(report.chart_series.top_selling, "terjual", POND_BLUE))
    if report.can_view_cost:
        y = _draw_vector_bar_chart(pdf, y, "GRAFIK 2: ITEM PALING MENGUNTUNGKAN", _chart_points_to_bars(report.chart_series.most_profitable, "", AQUA))
    y = _draw_vector_bar_chart(pdf, y, "GRAFIK 3: PELANGGAN LOYAL & KONTRIBUSI", _chart_points_to_bars(report.chart_series.loyal_customers, "", DEEP_BLUE))
    y = _draw_vector_bar_chart(pdf, y, "GRAFIK 4: PELANGGAN RISIKO PIUTANG", _chart_points_to_bars(report.chart_series.worst_customers, "", RED_ALERT))

    # Tabel Semua Item (Unbounded dari Backend)
    all_items = report.all_items_paginated.items

    def _draw_items_hdr(top_y: float) -> float:
        pdf.draw_text(MARGIN_X, top_y, f"I. DAFTAR LENGKAP PERFORMA ITEM ({len(all_items)} ITEM)", size=9.0, bold=True, rgb=DEEP_BLUE)
        hy = top_y + 13.0
        pdf.draw_rect(MARGIN_X, hy, CONTENT_W, 17.0, fill_rgb=POND_BLUE)
        pdf.draw_text(MARGIN_X + 5.0, hy + 4.5, "Nama Item / Sumber", size=7.3, bold=True, rgb=WHITE)
        pdf.draw_text(MARGIN_X + 205.0, hy + 4.5, "Status", size=7.3, bold=True, rgb=WHITE)
        pdf.draw_text(MARGIN_X + 280.0, hy + 4.5, "Terjual", size=7.3, bold=True, rgb=WHITE, align="right", max_width=52.0)
        pdf.draw_text(MARGIN_X + 340.0, hy + 4.5, "Omzet (Rp)", size=7.3, bold=True, rgb=WHITE, align="right", max_width=88.0)
        right_hdr = "Laba (Rp)" if report.can_view_cost else "Margin"
        pdf.draw_text(MARGIN_X + 434.0, hy + 4.5, right_hdr, size=7.3, bold=True, rgb=WHITE, align="right", max_width=87.0)
        return hy + 17.0

    y = _ensure_space(pdf, y, 42.0)
    y = _draw_items_hdr(y)
    if not all_items:
        pdf.draw_rect(MARGIN_X, y, CONTENT_W, 18.0, fill_rgb=WHITE, stroke_rgb=BORDER)
        pdf.draw_text(MARGIN_X + 8.0, y + 5.0, "Tidak ada item yang cocok dengan filter.", size=7.8, rgb=TEXT_MUTED)
        y += 18.0
    else:
        for idx, it in enumerate(all_items):
            y = _ensure_space(pdf, y, 17.0, on_new_page=_draw_items_hdr)
            bg = ROW_ALT if idx % 2 == 1 else WHITE
            pdf.draw_rect(MARGIN_X, y, CONTENT_W, 16.0, fill_rgb=bg, stroke_rgb=BORDER, line_width=0.35)
            pdf.draw_text(MARGIN_X + 5.0, y + 4.0, f"{it.item_name[:34]} ({it.source_type})", size=7.2, bold=True, rgb=TEXT_DARK)
            pdf.draw_text(MARGIN_X + 205.0, y + 4.0, it.status_label[:16], size=7.0, rgb=TEXT_MUTED)
            pdf.draw_text(MARGIN_X + 280.0, y + 4.0, str(it.total_qty), size=7.2, bold=True, rgb=TEXT_DARK, align="right", max_width=52.0)
            pdf.draw_text(MARGIN_X + 340.0, y + 4.0, _format_rupiah_id(it.total_revenue), size=7.2, rgb=POND_BLUE, align="right", max_width=88.0)
            right_val = (
                _format_rupiah_id(it.total_profit)
                if (report.can_view_cost and it.total_profit is not None)
                else ("Terkunci RBAC" if not report.can_view_cost else "-")
            )
            pdf.draw_text(MARGIN_X + 434.0, y + 4.0, right_val, size=7.2, bold=True, rgb=DEEP_BLUE, align="right", max_width=87.0)
            y += 16.0

    y += 12.0
    if report.top_loyal_profitable_customers:
        def _draw_loyal_hdr(top_y: float) -> float:
            pdf.draw_text(MARGIN_X, top_y, f"II. PELANGGAN PALING LOYAL ({len(report.top_loyal_profitable_customers)})", size=9.0, bold=True, rgb=DEEP_BLUE)
            hy = top_y + 13.0
            pdf.draw_rect(MARGIN_X, hy, CONTENT_W, 17.0, fill_rgb=DEEP_BLUE)
            pdf.draw_text(MARGIN_X + 5.0, hy + 4.5, "Pelanggan", size=7.3, bold=True, rgb=WHITE)
            pdf.draw_text(MARGIN_X + 205.0, hy + 4.5, "Order", size=7.3, bold=True, rgb=WHITE, align="right", max_width=45.0)
            pdf.draw_text(MARGIN_X + 258.0, hy + 4.5, "Total Belanja", size=7.3, bold=True, rgb=WHITE, align="right", max_width=110.0)
            pdf.draw_text(MARGIN_X + 375.0, hy + 4.5, "Status Kredit", size=7.3, bold=True, rgb=WHITE, align="right", max_width=145.0)
            return hy + 17.0

        y = _ensure_space(pdf, y, 42.0)
        y = _draw_loyal_hdr(y)
        for idx, cust in enumerate(report.top_loyal_profitable_customers):
            y = _ensure_space(pdf, y, 16.0, on_new_page=_draw_loyal_hdr)
            bg = ROW_ALT if idx % 2 == 1 else WHITE
            pdf.draw_rect(MARGIN_X, y, CONTENT_W, 16.0, fill_rgb=bg, stroke_rgb=BORDER, line_width=0.35)
            pdf.draw_text(MARGIN_X + 5.0, y + 4.0, cust.customer_name[:34], size=7.3, bold=True, rgb=TEXT_DARK)
            pdf.draw_text(MARGIN_X + 205.0, y + 4.0, f"{cust.orders_count}x", size=7.3, rgb=TEXT_DARK, align="right", max_width=45.0)
            pdf.draw_text(MARGIN_X + 258.0, y + 4.0, _format_rupiah_id(cust.total_spent), size=7.3, bold=True, rgb=POND_BLUE, align="right", max_width=110.0)
            pdf.draw_text(MARGIN_X + 375.0, y + 4.0, cust.credit_badge[:24], size=7.2, bold=True, rgb=DEEP_BLUE, align="right", max_width=145.0)
            y += 16.0
        y += 10.0

    if report.worst_financial_customers:
        def _draw_risk_hdr(top_y: float) -> float:
            pdf.draw_text(MARGIN_X, top_y, f"III. PELANGGAN PERLU PERHATIAN PIUTANG ({len(report.worst_financial_customers)})", size=9.0, bold=True, rgb=RED_ALERT)
            hy = top_y + 13.0
            pdf.draw_rect(MARGIN_X, hy, CONTENT_W, 17.0, fill_rgb=RED_ALERT)
            pdf.draw_text(MARGIN_X + 5.0, hy + 4.5, "Pelanggan", size=7.3, bold=True, rgb=WHITE)
            pdf.draw_text(MARGIN_X + 185.0, hy + 4.5, "Status / KOL", size=7.3, bold=True, rgb=WHITE)
            pdf.draw_text(MARGIN_X + 310.0, hy + 4.5, "Telat", size=7.3, bold=True, rgb=WHITE, align="right", max_width=60.0)
            pdf.draw_text(MARGIN_X + 378.0, hy + 4.5, "Sisa Hutang (Rp)", size=7.3, bold=True, rgb=WHITE, align="right", max_width=143.0)
            return hy + 17.0

        y = _ensure_space(pdf, y, 42.0)
        y = _draw_risk_hdr(y)
        for idx, cust in enumerate(report.worst_financial_customers):
            y = _ensure_space(pdf, y, 16.0, on_new_page=_draw_risk_hdr)
            bg = ROW_ALT if idx % 2 == 1 else WHITE
            pdf.draw_rect(MARGIN_X, y, CONTENT_W, 16.0, fill_rgb=bg, stroke_rgb=BORDER, line_width=0.35)
            pdf.draw_text(MARGIN_X + 5.0, y + 4.0, cust.customer_name[:30], size=7.3, bold=True, rgb=TEXT_DARK)
            pdf.draw_text(MARGIN_X + 185.0, y + 4.0, cust.credit_badge[:22], size=7.2, bold=True, rgb=RED_ALERT)
            pdf.draw_text(MARGIN_X + 310.0, y + 4.0, f"{cust.max_overdue_days} hari", size=7.2, rgb=TEXT_DARK, align="right", max_width=60.0)
            pdf.draw_text(MARGIN_X + 378.0, y + 4.0, _format_rupiah_id(cust.total_debt), size=7.3, bold=True, rgb=RED_ALERT, align="right", max_width=143.0)
            y += 16.0

    draw_formal_signature_footer(
        pdf, y, tenant=tenant, branch=branch, signer_info=signer_info
    )
    _draw_footer_pages(pdf, tenant.name or "Vendor Niatra", "Analitik Item & Pelanggan")
    return pdf.build_bytes()


def generate_expenses_a4_pdf(
    rows: List[Tuple[OperationalExpense, str]],
    *,
    start_date: date,
    end_date: date,
    account_code: Optional[str],
    tenant: Tenant,
    branch: Optional[Branch] = None,
    signer_info: Optional[Dict[str, Any]] = None,
) -> bytes:
    """Bangun PDF A4 Laporan Biaya / Pengeluaran Operasional lengkap."""
    pdf = _MinimalA4PdfBuilder()
    period_str = f"Periode: {_format_date_id(start_date)} s/d {_format_date_id(end_date)}"
    filter_str = f"Kategori Akun: {account_code}" if account_code else "Kategori Akun: Semua Pengeluaran"
    y = _draw_kop_a4(pdf, tenant, "LAPORAN PENGELUARAN", "Biaya Operasional & Setor Titipan", period_str, filter_str, branch=branch)

    total_exp = _q2(sum((to_decimal(exp.amount) for exp, _ in rows), ZERO_MONEY))
    by_cat: Dict[str, Decimal] = {}
    for exp, cat_name in rows:
        lbl = f"{exp.category_account_code} {cat_name[:18]}"
        by_cat[lbl] = _q2(by_cat.get(lbl, ZERO_MONEY) + to_decimal(exp.amount))

    y = _draw_kpi_row(
        pdf,
        y,
        [
            ("Jumlah Transaksi", f"{len(rows)} catatan", DEEP_BLUE),
            ("Total Pengeluaran", _format_rupiah_id(total_exp), RED_ALERT),
            ("Kategori Aktif", f"{len(by_cat)} akun", POND_BLUE),
        ],
    )

    top_cats = sorted(by_cat.items(), key=lambda x: -x[1])[:6]
    y = _draw_vector_bar_chart(
        pdf,
        y,
        "GRAFIK RINGKASAN PENGELUARAN PER KATEGORI",
        [(k, v, _format_rupiah_id(v), RED_ALERT) for k, v in top_cats],
    )

    def _draw_hdr(top_y: float) -> float:
        pdf.draw_text(MARGIN_X, top_y, f"RINCIAN PENGELUARAN ({len(rows)} ITEM)", size=9.0, bold=True, rgb=DEEP_BLUE)
        hy = top_y + 13.0
        pdf.draw_rect(MARGIN_X, hy, CONTENT_W, 17.0, fill_rgb=POND_BLUE)
        pdf.draw_text(MARGIN_X + 5.0, hy + 4.5, "Tanggal", size=7.4, bold=True, rgb=WHITE)
        pdf.draw_text(MARGIN_X + 78.0, hy + 4.5, "Kategori / Akun", size=7.4, bold=True, rgb=WHITE)
        pdf.draw_text(MARGIN_X + 195.0, hy + 4.5, "Keterangan & Metode", size=7.4, bold=True, rgb=WHITE)
        pdf.draw_text(MARGIN_X + 410.0, hy + 4.5, "Nominal (Rp)", size=7.4, bold=True, rgb=WHITE, align="right", max_width=110.0)
        return hy + 17.0

    y = _ensure_space(pdf, y, 40.0)
    y = _draw_hdr(y)
    if not rows:
        pdf.draw_rect(MARGIN_X, y, CONTENT_W, 20.0, fill_rgb=WHITE, stroke_rgb=BORDER)
        pdf.draw_text(MARGIN_X + 8.0, y + 6.0, "Belum ada catatan pengeluaran pada periode ini.", size=8.0, rgb=TEXT_MUTED)
        y += 20.0
    else:
        for idx, (exp, cat_name) in enumerate(rows):
            desc = f"{exp.title} ({format_payment_method_label(exp.payment_method)})"
            if exp.notes:
                desc += f" - {exp.notes}"
            wrapped = _wrap_text(desc, 208.0, 7.2, False)[:2]
            row_h = max(17.0, 7.0 + len(wrapped) * 8.8)
            y = _ensure_space(pdf, y, row_h, on_new_page=_draw_hdr)
            bg = ROW_ALT if idx % 2 == 1 else WHITE
            pdf.draw_rect(MARGIN_X, y, CONTENT_W, row_h, fill_rgb=bg, stroke_rgb=BORDER, line_width=0.35)
            pdf.draw_text(MARGIN_X + 5.0, y + 4.5, _format_date_id(exp.expense_date), size=7.1, rgb=TEXT_DARK)
            pdf.draw_text(MARGIN_X + 78.0, y + 4.5, f"{exp.category_account_code} {cat_name[:18]}", size=7.1, bold=True, rgb=DEEP_BLUE)
            for wi, wtxt in enumerate(wrapped):
                pdf.draw_text(MARGIN_X + 195.0, y + 4.0 + wi * 8.6, wtxt, size=7.2, rgb=TEXT_DARK)
            pdf.draw_text(MARGIN_X + 410.0, y + 4.5, _format_rupiah_id(exp.amount), size=7.4, bold=True, rgb=RED_ALERT, align="right", max_width=110.0)
            y += row_h

        y = _ensure_space(pdf, y, 22.0)
        pdf.draw_rect(MARGIN_X, y, CONTENT_W, 19.0, fill_rgb=SOFT_BG, stroke_rgb=BORDER)
        pdf.draw_text(MARGIN_X + 6.0, y + 5.0, "TOTAL PENGELUARAN PERIODE INI", size=8.0, bold=True, rgb=DEEP_BLUE)
        pdf.draw_text(MARGIN_X + 410.0, y + 5.0, _format_rupiah_id(total_exp), size=8.5, bold=True, rgb=RED_ALERT, align="right", max_width=110.0)
        y += 19.0

    draw_formal_signature_footer(
        pdf, y, tenant=tenant, branch=branch, signer_info=signer_info
    )
    _draw_footer_pages(pdf, tenant.name or "Vendor Niatra", "Laporan Pengeluaran SAK")
    return pdf.build_bytes()


def generate_incomes_a4_pdf(
    rows: List[Tuple[OperationalIncome, str]],
    *,
    start_date: date,
    end_date: date,
    account_code: Optional[str],
    tenant: Tenant,
    branch: Optional[Branch] = None,
    invoice_cash_collections: Decimal = ZERO_MONEY,
    accrual_non_pos_revenue: Decimal = ZERO_MONEY,
    capital_inflow_total: Decimal = ZERO_MONEY,
    signer_info: Optional[Dict[str, Any]] = None,
) -> bytes:
    """Bangun PDF A4 Laporan Pemasukan Non-POS lengkap (memisahkan setoran modal 3101)."""
    pdf = _MinimalA4PdfBuilder()
    period_str = f"Periode: {_format_date_id(start_date)} s/d {_format_date_id(end_date)}"
    filter_str = (
        f"Akun: {account_code}"
        if account_code
        else "Cakupan: Pemasukan Manual Non-POS (4103-4109, Non-Modal)"
    )
    y = _draw_kop_a4(
        pdf,
        tenant,
        "LAPORAN PEMASUKAN",
        "Pemasukan Non-POS (Jasa, Komisi & Lain-Lain)",
        period_str,
        filter_str,
        branch=branch,
    )

    total_inc = _q2(sum((to_decimal(inc.amount) for inc, _ in rows), ZERO_MONEY))
    by_cat: Dict[str, Decimal] = {}
    for inc, cat_name in rows:
        lbl = f"{inc.category_account_code} {cat_name}"
        by_cat[lbl] = _q2(by_cat.get(lbl, ZERO_MONEY) + to_decimal(inc.amount))

    y = _draw_kpi_row(
        pdf,
        y,
        [
            ("Jumlah Transaksi", f"{len(rows)} catatan", DEEP_BLUE),
            ("Total Pemasukan", _format_rupiah_id(total_inc), POND_BLUE),
            ("Kategori Aktif", f"{len(by_cat)} akun", DEEP_BLUE),
        ],
    )

    total_cash_non_pos = _q2(total_inc + to_decimal(invoice_cash_collections))
    scope_parts = [
        f"Cakupan Laporan: Mencatat input pemasukan manual Non-POS (4103-4109) = {_format_rupiah_id(total_inc)}.",
        f"Pelunasan tunai/transfer Tagihan Pelanggan (masuk Arus Kas) = {_format_rupiah_id(invoice_cash_collections)}, sehingga total kas masuk Non-POS = {_format_rupiah_id(total_cash_non_pos)}.",
        f"Total Pendapatan Akrual Non-POS (4103..4109 di Laba Rugi, termasuk piutang tagihan) = {_format_rupiah_id(accrual_non_pos_revenue)}.",
    ]
    if capital_inflow_total > ZERO_MONEY:
        scope_parts.append(
            f"Setoran Modal Pemilik (3101) = {_format_rupiah_id(capital_inflow_total)} dicatat terpisah di Ekuitas (bukan pendapatan)."
        )
    scope_text = " ".join(scope_parts)
    scope_lines = _wrap_text(scope_text, CONTENT_W - 16.0, 7.0, False)[:4]
    scope_h = 10.0 + len(scope_lines) * 8.8
    y = _ensure_space(pdf, y, scope_h + 8.0)
    pdf.draw_rect(MARGIN_X, y, CONTENT_W, scope_h, fill_rgb=SOFT_BG, stroke_rgb=BORDER, line_width=0.5)
    for si, stxt in enumerate(scope_lines):
        pdf.draw_text(MARGIN_X + 8.0, y + 5.0 + si * 8.8, stxt, size=7.0, rgb=DEEP_BLUE)
    y += scope_h + 10.0

    top_cats = sorted(by_cat.items(), key=lambda x: -x[1])[:6]
    y = _draw_vector_bar_chart(
        pdf,
        y,
        "GRAFIK RINGKASAN PEMASUKAN PER KATEGORI",
        [(k, v, _format_rupiah_id(v), POND_BLUE) for k, v in top_cats],
    )

    def _draw_hdr(top_y: float) -> float:
        pdf.draw_text(MARGIN_X, top_y, f"RINCIAN PEMASUKAN NON-POS ({len(rows)} ITEM)", size=9.0, bold=True, rgb=DEEP_BLUE)
        hy = top_y + 13.0
        pdf.draw_rect(MARGIN_X, hy, CONTENT_W, 17.0, fill_rgb=POND_BLUE)
        pdf.draw_text(MARGIN_X + 5.0, hy + 4.5, "Tanggal", size=7.4, bold=True, rgb=WHITE)
        pdf.draw_text(MARGIN_X + 76.0, hy + 4.5, "Kategori / Akun", size=7.4, bold=True, rgb=WHITE)
        pdf.draw_text(MARGIN_X + 220.0, hy + 4.5, "Keterangan & Sumber", size=7.4, bold=True, rgb=WHITE)
        pdf.draw_text(MARGIN_X + 412.0, hy + 4.5, "Nominal (Rp)", size=7.4, bold=True, rgb=WHITE, align="right", max_width=108.0)
        return hy + 17.0

    y = _ensure_space(pdf, y, 40.0)
    y = _draw_hdr(y)
    if not rows:
        pdf.draw_rect(MARGIN_X, y, CONTENT_W, 20.0, fill_rgb=WHITE, stroke_rgb=BORDER)
        pdf.draw_text(MARGIN_X + 8.0, y + 6.0, "Belum ada catatan pemasukan non-POS pada periode ini.", size=8.0, rgb=TEXT_MUTED)
        y += 20.0
    else:
        for idx, (inc, cat_name) in enumerate(rows):
            src = f" - Dari: {inc.payer_name}" if inc.payer_name else ""
            desc = f"{inc.title} ({format_payment_method_label(inc.payment_method)}){src}"
            wrapped = _wrap_text(desc, 186.0, 7.1, False)[:3]
            cat_wrapped = _wrap_text(f"{inc.category_account_code} {cat_name}", 138.0, 7.0, True)[:2]
            line_cnt = max(len(wrapped), len(cat_wrapped))
            row_h = max(18.0, 7.0 + line_cnt * 8.8)
            y = _ensure_space(pdf, y, row_h, on_new_page=_draw_hdr)
            bg = ROW_ALT if idx % 2 == 1 else WHITE
            pdf.draw_rect(MARGIN_X, y, CONTENT_W, row_h, fill_rgb=bg, stroke_rgb=BORDER, line_width=0.35)
            pdf.draw_text(MARGIN_X + 5.0, y + 4.5, _format_date_id(inc.income_date), size=7.1, rgb=TEXT_DARK)
            for ci, ctxt in enumerate(cat_wrapped):
                pdf.draw_text(MARGIN_X + 76.0, y + 4.0 + ci * 8.6, ctxt, size=7.0, bold=True, rgb=DEEP_BLUE)
            for wi, wtxt in enumerate(wrapped):
                pdf.draw_text(MARGIN_X + 220.0, y + 4.0 + wi * 8.6, wtxt, size=7.1, rgb=TEXT_DARK)
            pdf.draw_text(MARGIN_X + 412.0, y + 4.5, _format_rupiah_id(inc.amount), size=7.4, bold=True, rgb=POND_BLUE, align="right", max_width=108.0)
            y += row_h

        if len(rows) > 1:
            y = _ensure_space(pdf, y, 22.0)
            pdf.draw_rect(MARGIN_X, y, CONTENT_W, 19.0, fill_rgb=SOFT_BG, stroke_rgb=BORDER)
            pdf.draw_text(MARGIN_X + 6.0, y + 5.0, "TOTAL PEMASUKAN NON-POS PERIODE INI", size=8.0, bold=True, rgb=DEEP_BLUE)
            pdf.draw_text(MARGIN_X + 412.0, y + 5.0, _format_rupiah_id(total_inc), size=8.5, bold=True, rgb=POND_BLUE, align="right", max_width=108.0)
            y += 19.0

    draw_formal_signature_footer(
        pdf, y, tenant=tenant, branch=branch, signer_info=signer_info
    )
    _draw_footer_pages(pdf, tenant.name or "Vendor Niatra", "Laporan Pemasukan SAK")
    return pdf.build_bytes()


def generate_receivables_a4_pdf(
    sales: List[SalesTransaction],
    *,
    include_paid: bool,
    overdue_only: bool,
    search: Optional[str],
    tenant: Tenant,
    branch: Optional[Branch] = None,
    signer_info: Optional[Dict[str, Any]] = None,
) -> bytes:
    """Bangun PDF A4 Laporan Piutang / Kasbon Pelanggan lengkap."""
    pdf = _MinimalA4PdfBuilder()
    filter_parts = [
        "Lunas & Belum Lunas" if include_paid else "Belum Lunas Saja",
        "Lewat Tempo Saja" if overdue_only else "Semua Jatuh Tempo",
    ]
    if search and search.strip():
        filter_parts.append(f"Cari: '{search.strip()[:22]}'")
    y = _draw_kop_a4(pdf, tenant, "LAPORAN PIUTANG", "Tagihan Tempo & Kasbon Pelanggan", "Posisi Piutang Usaha (1103)", " | ".join(filter_parts), branch=branch)

    total_grand = _q2(sum((to_decimal(s.grand_total) for s in sales), ZERO_MONEY))
    total_paid = _q2(sum((to_decimal(s.paid_amount) for s in sales), ZERO_MONEY))
    total_debt = _q2(sum((to_decimal(s.remaining_debt) for s in sales), ZERO_MONEY))
    today_wib = datetime.now(WIB_TZ).date()
    overdue_cnt = sum(1 for s in sales if to_decimal(s.remaining_debt) > ZERO_MONEY and s.due_date is not None and s.due_date < today_wib)

    y = _draw_kpi_row(
        pdf,
        y,
        [
            ("Jumlah Nota", f"{len(sales)} nota", DEEP_BLUE),
            ("Sudah Terbayar", _format_rupiah_id(total_paid), POND_BLUE),
            ("Sisa Piutang", _format_rupiah_id(total_debt), RED_ALERT if total_debt > ZERO_MONEY else DEEP_BLUE),
            ("Lewat Tempo", f"{overdue_cnt} nota", RED_ALERT if overdue_cnt > 0 else TEXT_MUTED),
        ],
    )

    debtors: Dict[str, Decimal] = {}
    for s in sales:
        rem = to_decimal(s.remaining_debt)
        if rem > ZERO_MONEY:
            cname = (s.customer_name or "Pelanggan Umum").strip()
            debtors[cname] = _q2(debtors.get(cname, ZERO_MONEY) + rem)
    top_debtors = sorted(debtors.items(), key=lambda x: -x[1])[:6]
    y = _draw_vector_bar_chart(
        pdf,
        y,
        "GRAFIK PIUTANG PELANGGAN TERBESAR",
        [(name, val, _format_rupiah_id(val), RED_ALERT) for name, val in top_debtors],
    )

    def _draw_hdr(top_y: float) -> float:
        pdf.draw_text(MARGIN_X, top_y, f"DAFTAR NOTA PIUTANG ({len(sales)} NOTA)", size=9.0, bold=True, rgb=DEEP_BLUE)
        hy = top_y + 13.0
        pdf.draw_rect(MARGIN_X, hy, CONTENT_W, 17.0, fill_rgb=DEEP_BLUE)
        pdf.draw_text(MARGIN_X + 5.0, hy + 4.5, "No. Nota / Tgl", size=7.3, bold=True, rgb=WHITE)
        pdf.draw_text(MARGIN_X + 108.0, hy + 4.5, "Pelanggan", size=7.3, bold=True, rgb=WHITE)
        pdf.draw_text(MARGIN_X + 235.0, hy + 4.5, "Jatuh Tempo", size=7.3, bold=True, rgb=WHITE)
        pdf.draw_text(MARGIN_X + 312.0, hy + 4.5, "Total Nota", size=7.3, bold=True, rgb=WHITE, align="right", max_width=70.0)
        pdf.draw_text(MARGIN_X + 388.0, hy + 4.5, "Terbayar", size=7.3, bold=True, rgb=WHITE, align="right", max_width=64.0)
        pdf.draw_text(MARGIN_X + 458.0, hy + 4.5, "Sisa Hutang", size=7.3, bold=True, rgb=WHITE, align="right", max_width=64.0)
        return hy + 17.0

    y = _ensure_space(pdf, y, 40.0)
    y = _draw_hdr(y)
    if not sales:
        pdf.draw_rect(MARGIN_X, y, CONTENT_W, 20.0, fill_rgb=WHITE, stroke_rgb=BORDER)
        pdf.draw_text(MARGIN_X + 8.0, y + 6.0, "Tidak ada data piutang pada filter yang dipilih.", size=8.0, rgb=TEXT_MUTED)
        y += 20.0
    else:
        for idx, s in enumerate(sales):
            rec_items = format_compact_items_summary(
                [it.item_name for it in (getattr(s, "items", None) or [])], max_len=36
            )
            row_h = 22.5 if rec_items else 17.0
            y = _ensure_space(pdf, y, row_h + 1.0, on_new_page=_draw_hdr)
            bg = ROW_ALT if idx % 2 == 1 else WHITE
            pdf.draw_rect(MARGIN_X, y, CONTENT_W, row_h, fill_rgb=bg, stroke_rgb=BORDER, line_width=0.35)
            sale_dt = ensure_utc(s.sale_date)
            dt_str = _format_date_id(sale_dt.astimezone(WIB_TZ).date()) if sale_dt else "-"
            pdf.draw_text(MARGIN_X + 5.0, y + 2.5, s.invoice_number[:18], size=6.9, bold=True, rgb=DEEP_BLUE)
            pdf.draw_text(MARGIN_X + 5.0, y + 10.5, dt_str, size=6.3, rgb=TEXT_MUTED)
            pdf.draw_text(MARGIN_X + 108.0, y + 3.5, (s.customer_name or "-")[:24], size=7.3, bold=True, rgb=TEXT_DARK)
            if rec_items:
                pdf.draw_text(MARGIN_X + 108.0, y + 12.2, f"Item: {rec_items}"[:32], size=6.4, bold=True, rgb=POND_BLUE)
            due_txt = _format_date_id(s.due_date) if s.due_date else "-"
            is_od = to_decimal(s.remaining_debt) > ZERO_MONEY and s.due_date is not None and s.due_date < today_wib
            pdf.draw_text(MARGIN_X + 235.0, y + 4.5, due_txt, size=7.1, bold=is_od, rgb=RED_ALERT if is_od else TEXT_DARK)
            pdf.draw_text(MARGIN_X + 312.0, y + 4.5, _format_rupiah_id(s.grand_total), size=7.1, rgb=TEXT_DARK, align="right", max_width=70.0)
            pdf.draw_text(MARGIN_X + 388.0, y + 4.5, _format_rupiah_id(s.paid_amount), size=7.1, rgb=POND_BLUE, align="right", max_width=64.0)
            pdf.draw_text(MARGIN_X + 458.0, y + 4.5, _format_rupiah_id(s.remaining_debt), size=7.1, bold=True, rgb=RED_ALERT if to_decimal(s.remaining_debt) > ZERO_MONEY else POND_BLUE, align="right", max_width=64.0)
            y += row_h

        y = _ensure_space(pdf, y, 22.0)
        pdf.draw_rect(MARGIN_X, y, CONTENT_W, 19.0, fill_rgb=SOFT_BG, stroke_rgb=BORDER)
        pdf.draw_text(MARGIN_X + 6.0, y + 5.0, "TOTAL PIUTANG", size=8.0, bold=True, rgb=DEEP_BLUE)
        pdf.draw_text(MARGIN_X + 312.0, y + 5.0, _format_rupiah_id(total_grand), size=7.4, bold=True, rgb=TEXT_DARK, align="right", max_width=70.0)
        pdf.draw_text(MARGIN_X + 388.0, y + 5.0, _format_rupiah_id(total_paid), size=7.4, bold=True, rgb=POND_BLUE, align="right", max_width=64.0)
        pdf.draw_text(MARGIN_X + 458.0, y + 5.0, _format_rupiah_id(total_debt), size=7.8, bold=True, rgb=RED_ALERT, align="right", max_width=64.0)
        y += 19.0

    draw_formal_signature_footer(
        pdf, y, tenant=tenant, branch=branch, signer_info=signer_info
    )
    _draw_footer_pages(pdf, tenant.name or "Vendor Niatra", "Laporan Piutang SAK")
    return pdf.build_bytes()


def generate_recurring_ledger_a4_pdf(
    mode: str,
    schedules: List[Any],
    invoices: List[Any],
    *,
    total_paid: Decimal,
    total_unpaid: Decimal,
    status_filter: Optional[str],
    tenant: Tenant,
    branch: Optional[Branch] = None,
    signer_info: Optional[Dict[str, Any]] = None,
) -> bytes:
    """Bangun PDF A4 Pemasukan / Pengeluaran Tetap Berulang beserta jadwal & daftar tagihan."""
    pdf = _MinimalA4PdfBuilder()
    is_income = mode == "income"
    title = "PEMASUKAN TETAP" if is_income else "PENGELUARAN TETAP"
    sub = "Jadwal & Tagihan Rutin Berulang"
    st_lbl = f"Status Tagihan: {status_filter.upper()}" if status_filter else "Status Tagihan: Semua"
    y = _draw_kop_a4(pdf, tenant, title, sub, f"Total Jadwal: {len(schedules)} | Tagihan: {len(invoices)}", st_lbl, branch=branch)

    y = _draw_kpi_row(
        pdf,
        y,
        [
            ("Jadwal Rutin", f"{len(schedules)} jadwal", DEEP_BLUE),
            ("Jumlah Tagihan", f"{len(invoices)} tagihan", TEXT_DARK),
            ("Sudah Dibayar", _format_rupiah_id(total_paid), POND_BLUE),
            ("Belum Dibayar", _format_rupiah_id(total_unpaid), RED_ALERT if total_unpaid > ZERO_MONEY else POND_BLUE),
        ],
    )

    y = _draw_vector_bar_chart(
        pdf,
        y,
        "GRAFIK REALISASI TAGIHAN RUTIN",
        [
            ("Sudah Dibayar (Lunas)", total_paid, _format_rupiah_id(total_paid), POND_BLUE),
            ("Belum Dibayar (Pending)", total_unpaid, _format_rupiah_id(total_unpaid), RED_ALERT),
        ],
    )

    def _draw_inv_hdr(top_y: float) -> float:
        pdf.draw_text(MARGIN_X, top_y, f"DAFTAR TAGIHAN RUTIN ({len(invoices)} TAGIHAN)", size=9.0, bold=True, rgb=DEEP_BLUE)
        hy = top_y + 13.0
        pdf.draw_rect(MARGIN_X, hy, CONTENT_W, 17.0, fill_rgb=POND_BLUE)
        pdf.draw_text(MARGIN_X + 5.0, hy + 4.5, "No. Dokumen", size=7.3, bold=True, rgb=WHITE)
        pdf.draw_text(MARGIN_X + 102.0, hy + 4.5, "Judul & Pihak", size=7.3, bold=True, rgb=WHITE)
        pdf.draw_text(MARGIN_X + 275.0, hy + 4.5, "Periode / Tempo", size=7.3, bold=True, rgb=WHITE)
        pdf.draw_text(MARGIN_X + 380.0, hy + 4.5, "Nominal (Rp)", size=7.3, bold=True, rgb=WHITE, align="right", max_width=84.0)
        pdf.draw_text(MARGIN_X + 468.0, hy + 4.5, "Status", size=7.3, bold=True, rgb=WHITE, align="right", max_width=54.0)
        return hy + 17.0

    y = _ensure_space(pdf, y, 40.0)
    y = _draw_inv_hdr(y)
    if not invoices:
        pdf.draw_rect(MARGIN_X, y, CONTENT_W, 20.0, fill_rgb=WHITE, stroke_rgb=BORDER)
        pdf.draw_text(MARGIN_X + 8.0, y + 6.0, "Belum ada tagihan rutin untuk filter ini.", size=8.0, rgb=TEXT_MUTED)
        y += 20.0
    else:
        for idx, inv in enumerate(invoices):
            y = _ensure_space(pdf, y, 18.0, on_new_page=_draw_inv_hdr)
            bg = ROW_ALT if idx % 2 == 1 else WHITE
            pdf.draw_rect(MARGIN_X, y, CONTENT_W, 17.0, fill_rgb=bg, stroke_rgb=BORDER, line_width=0.35)
            pdf.draw_text(MARGIN_X + 5.0, y + 4.5, str(inv.invoice_number)[:18], size=7.0, bold=True, rgb=DEEP_BLUE)
            pdf.draw_text(MARGIN_X + 102.0, y + 4.5, f"{str(inv.title)[:22]} ({str(inv.counterparty_name)[:14]})", size=7.1, rgb=TEXT_DARK)
            pdf.draw_text(MARGIN_X + 275.0, y + 4.5, f"{str(inv.period_label)[:14]}", size=7.0, rgb=TEXT_MUTED)
            pdf.draw_text(MARGIN_X + 380.0, y + 4.5, _format_rupiah_id(to_decimal(inv.grand_total)), size=7.2, bold=True, rgb=DEEP_BLUE, align="right", max_width=84.0)
            st_txt = "LUNAS" if inv.status == "paid" else ("BATAL" if inv.status == "cancelled" else "BELUM")
            st_rgb = POND_BLUE if inv.status == "paid" else (RED_ALERT if inv.status == "unpaid" else TEXT_MUTED)
            pdf.draw_text(MARGIN_X + 468.0, y + 4.5, st_txt, size=7.2, bold=True, rgb=st_rgb, align="right", max_width=54.0)
            y += 17.0

    draw_formal_signature_footer(
        pdf, y, tenant=tenant, branch=branch, signer_info=signer_info
    )
    _draw_footer_pages(pdf, tenant.name or "Vendor Niatra", f"Laporan {title.title()}")
    return pdf.build_bytes()
