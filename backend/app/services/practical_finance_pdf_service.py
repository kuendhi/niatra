from decimal import Decimal
from typing import Any, Dict, List, Optional, Tuple

from app.models.branch import Branch
from app.models.tenant import Tenant
from app.schemas.practical_finance_schema import PracticalFinanceReportResponse
from app.services.accounting_service import ZERO_MONEY
from app.services.cashflow_pdf_service import (
    CONTENT_W,
    MARGIN_X,
    _MinimalA4PdfBuilder,
    _format_rupiah_id,
    _wrap_text,
    draw_formal_signature_footer,
)
from app.services.financial_report_pdf_service import (
    AMBER_WARN,
    AQUA,
    BORDER,
    DEEP_BLUE,
    POND_BLUE,
    RED_ALERT,
    ROW_ALT,
    SOFT_BG,
    TEXT_DARK,
    TEXT_MUTED,
    WHITE,
    _draw_footer_pages,
    _draw_kop_a4,
    _draw_kpi_row,
    _draw_vector_bar_chart,
    _ensure_space,
)

GREEN_SAFE = (0.047, 0.502, 0.255)


def generate_practical_finance_a4_pdf(
    report: PracticalFinanceReportResponse,
    *,
    tenant: Tenant,
    branch: Optional[Branch] = None,
    signer_info: Optional[Dict[str, Any]] = None,
) -> bytes:
    """
    Generate PDF ukuran A4 Laporan Keuangan Praktis Petani/Bos dari query penuh database
    (ringkasan, keterangan penyebab untung/rugi, grafik tren periode, & rincian pos).
    """
    pdf = _MinimalA4PdfBuilder()
    can_view_cost = bool(report.can_view_cost)
    active_branch = (
        branch if (branch is not None and branch.tenant_id == tenant.public_id) else None
    )

    y = _draw_kop_a4(
        pdf,
        tenant,
        title="LAPORAN KEUANGAN PRAKTIS BOS & PETANI",
        subtitle="Ringkasan Usaha Mudah Dipahami: Untung/Rugi, Arus Kas, Hutang, & Nilai Gudang",
        period_text=f"Periode: {report.period_label}",
        filter_text=f"Cabang: {report.branch_name}",
        branch=active_branch,
    )

    profit_txt = (
        _format_rupiah_id(report.profit_amount)
        if (can_view_cost and report.profit_amount is not None)
        else "Terproteksi"
    )
    loss_txt = (
        _format_rupiah_id(report.loss_amount)
        if (can_view_cost and report.loss_amount is not None)
        else "Terproteksi"
    )
    stock_txt = (
        _format_rupiah_id(report.inventory_value_total)
        if (can_view_cost and report.inventory_value_total is not None)
        else "Terproteksi"
    )

    # Baris KPI 1: Untung, Rugi, Total Pendapatan, Total Pengeluaran
    y = _draw_kpi_row(
        pdf,
        y,
        [
            ("Untung Bersih", profit_txt, POND_BLUE if can_view_cost else TEXT_MUTED),
            (
                "Rugi / Kerugian",
                loss_txt,
                RED_ALERT if (can_view_cost and (report.loss_amount or ZERO_MONEY) > ZERO_MONEY) else TEXT_DARK,
            ),
            ("Total Pendapatan", _format_rupiah_id(report.revenue_total), DEEP_BLUE),
            ("Total Pengeluaran", _format_rupiah_id(report.expense_total), AMBER_WARN),
        ],
    )

    # Baris KPI 2: Hutang Baru, Bayar Hutang, Sisa Hutang, Uang Siap Pakai
    y = _draw_kpi_row(
        pdf,
        y,
        [
            ("Hutang Baru", _format_rupiah_id(report.new_debt_total), AMBER_WARN),
            ("Bayar Hutang", _format_rupiah_id(report.debt_paid_total), POND_BLUE),
            ("Total Sisa Hutang", _format_rupiah_id(report.total_remaining_debt), RED_ALERT if report.total_remaining_debt > ZERO_MONEY else TEXT_DARK),
            ("Uang Siap Pakai", _format_rupiah_id(report.cash_ready_balance), DEEP_BLUE),
        ],
    )

    # Ringkasan Nilai Gudang & Arus Kas Periode
    y = _ensure_space(pdf, y, 28.0)
    pdf.draw_rect(MARGIN_X, y, CONTENT_W, 22.0, fill_rgb=SOFT_BG, stroke_rgb=BORDER)
    pdf.draw_rect(MARGIN_X, y, 3.0, 22.0, fill_rgb=AQUA)
    pdf.draw_text(
        MARGIN_X + 8.0,
        y + 7.0,
        f"Nilai Barang Gudang/Stok: {stock_txt}",
        size=8.0,
        bold=True,
        rgb=DEEP_BLUE,
    )
    pdf.draw_text(
        MARGIN_X + 230.0,
        y + 7.0,
        f"Kas Periode: Masuk {_format_rupiah_id(report.cash_in_period)} | Keluar {_format_rupiah_id(report.cash_out_period)}",
        size=7.6,
        bold=True,
        rgb=TEXT_DARK,
        align="right",
        max_width=CONTENT_W - 238.0,
    )
    y += 28.0

    # Grafik Vektor Tren Periode (sesuai persis data query chart_series)
    chart_bars: List[Tuple[str, Decimal, str, Tuple[float, float, float]]] = []
    if len(report.chart_series) <= 1:
        # Mode Hari Ini: bandingkan ringkasan pos utama secara visual jelas
        chart_bars = [
            ("Pendapatan", report.revenue_total, _format_rupiah_id(report.revenue_total), POND_BLUE),
            ("Pengeluaran", report.expense_total, _format_rupiah_id(report.expense_total), AMBER_WARN),
            ("Uang Masuk Kas", report.cash_in_period, _format_rupiah_id(report.cash_in_period), DEEP_BLUE),
            ("Hutang Baru", report.new_debt_total, _format_rupiah_id(report.new_debt_total), RED_ALERT),
            ("Bayar Hutang", report.debt_paid_total, _format_rupiah_id(report.debt_paid_total), GREEN_SAFE),
        ]
        if can_view_cost and report.profit_amount is not None and report.profit_amount > ZERO_MONEY:
            chart_bars.insert(0, ("Untung Bersih", report.profit_amount, _format_rupiah_id(report.profit_amount), POND_BLUE))
        elif can_view_cost and report.loss_amount is not None and report.loss_amount > ZERO_MONEY:
            chart_bars.insert(0, ("Rugi / Kerugian", report.loss_amount, _format_rupiah_id(report.loss_amount), RED_ALERT))
    else:
        # Mode Bulan Ini: tampilkan titik tanggal aktif (atau 10 titik teratas) + ringkasan bulan
        active_pts = [pt for pt in report.chart_series if pt.income > ZERO_MONEY or pt.expense > ZERO_MONEY]
        if not active_pts:
            active_pts = report.chart_series[-7:]
        for pt in active_pts[-10:]:
            chart_bars.append(
                (f"{pt.label} Masuk", pt.income, _format_rupiah_id(pt.income), POND_BLUE)
            )
            if pt.expense > ZERO_MONEY:
                chart_bars.append(
                    (f"{pt.label} Keluar", pt.expense, _format_rupiah_id(pt.expense), AMBER_WARN)
                )

    if any(b[1] != ZERO_MONEY for b in chart_bars):
        y = _draw_vector_bar_chart(
            pdf,
            y,
            f"Grafik Perbandingan & Tren ({report.period_label})",
            chart_bars[:14],
        )

    # Bagian Detail & Alasan Setiap Kartu
    for card in report.cards:
        reason_lines = _wrap_text(card.reason_summary, CONTENT_W - 18.0, 7.8)
        highlight_lines = [
            f"- {hl}" for hl in (card.highlights or [])[:3]
        ]
        hdr_need = 34.0 + (len(reason_lines) * 9.5) + (len(highlight_lines) * 9.0)
        y = _ensure_space(pdf, y, hdr_need + 10.0)

        amt_str = (
            _format_rupiah_id(card.amount)
            if card.amount is not None
            else "Terproteksi (RBAC)"
        )
        bar_fill = SOFT_BG
        val_rgb = DEEP_BLUE
        if card.tone == "danger" and (card.amount or ZERO_MONEY) > ZERO_MONEY:
            val_rgb = RED_ALERT
        elif card.tone == "warning" and (card.amount or ZERO_MONEY) > ZERO_MONEY:
            val_rgb = AMBER_WARN

        pdf.draw_rect(MARGIN_X, y, CONTENT_W, 20.0, fill_rgb=bar_fill, stroke_rgb=BORDER)
        pdf.draw_rect(MARGIN_X, y, 3.0, 20.0, fill_rgb=AQUA)
        pdf.draw_text(MARGIN_X + 8.0, y + 6.0, card.title, size=8.6, bold=True, rgb=DEEP_BLUE)
        pdf.draw_text(
            MARGIN_X + 220.0,
            y + 6.0,
            amt_str,
            size=8.6,
            bold=True,
            rgb=val_rgb,
            align="right",
            max_width=CONTENT_W - 228.0,
        )
        y += 22.0

        box_h = 8.0 + len(reason_lines) * 9.5 + len(highlight_lines) * 9.0
        pdf.draw_rect(MARGIN_X, y, CONTENT_W, box_h, fill_rgb=WHITE, stroke_rgb=BORDER, line_width=0.4)
        ty = y + 6.0
        for rline in reason_lines:
            pdf.draw_text(MARGIN_X + 8.0, ty, rline, size=7.6, rgb=TEXT_DARK)
            ty += 9.5
        for hline in highlight_lines:
            for hw in _wrap_text(hline, CONTENT_W - 20.0, 7.2)[:1]:
                pdf.draw_text(MARGIN_X + 10.0, ty, hw, size=7.1, bold=True, rgb=TEXT_MUTED)
                ty += 9.0
        y += box_h + 2.0

        if card.details:
            for idx, det in enumerate(card.details[:10], start=1):
                row_h = 18.0 if not det.sublabel else 23.0
                y = _ensure_space(pdf, y, row_h + 2.0)
                fill_r = WHITE if idx % 2 == 1 else ROW_ALT
                pdf.draw_rect(MARGIN_X + 8.0, y, CONTENT_W - 8.0, row_h, fill_rgb=fill_r, stroke_rgb=BORDER, line_width=0.3)
                pdf.draw_text(
                    MARGIN_X + 14.0,
                    y + 5.0,
                    f"{idx}. {det.label[:56]}",
                    size=7.3,
                    bold=True,
                    rgb=TEXT_DARK,
                )
                if det.sublabel:
                    pdf.draw_text(
                        MARGIN_X + 24.0,
                        y + 13.5,
                        det.sublabel[:68],
                        size=6.6,
                        rgb=TEXT_MUTED,
                    )
                det_amt = (
                    _format_rupiah_id(det.amount)
                    if det.amount is not None
                    else (det.note or "-")
                )
                pdf.draw_text(
                    MARGIN_X + CONTENT_W - 110.0,
                    y + 5.5,
                    det_amt[:24],
                    size=7.4,
                    bold=True,
                    rgb=DEEP_BLUE,
                    align="right",
                    max_width=102.0,
                )
                y += row_h
        y += 8.0

    y = draw_formal_signature_footer(
        pdf,
        y + 4.0,
        tenant=tenant,
        branch=active_branch,
        signer_info=signer_info,
    )
    _draw_footer_pages(pdf, tenant.name or "Vendor Niatra", "Laporan Keuangan Praktis")
    return pdf.build_bytes()
