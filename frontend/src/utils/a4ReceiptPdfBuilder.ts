import type { CustomerDto, CustomerPosSaleHistoryDto } from '../services/customerService'
import type {
  CustomerInvoiceDto,
  InvoicePaymentShareInfo,
  PriceEstimateDto,
} from '../services/invoiceService'
import {
  RECURRING_FREQUENCY_LABELS,
  buildInvoicePaymentInfoLines,
  formatInvoicePaymentMethodLabel,
} from '../services/invoiceService'
import type { PosBootstrapReceiptSettings, PosSaleDto } from '../services/posService'
import type { RecurringInvoiceDocumentDto } from '../services/recurringService'
import { formatTanggalId } from './dateId'
import { formatRupiah } from './formatters'
import { formatPaymentMethodLabel } from './paymentMethods'
import { terbilangRupiah } from './terbilang'

const A4_WIDTH_PT = 595.28
const A4_HEIGHT_PT = 841.89
const A5_LANDSCAPE_WIDTH_PT = 595.28
const A5_LANDSCAPE_HEIGHT_PT = 419.53

type RgbTuple = [number, number, number]

const DEEP_BLUE: RgbTuple = [0.024, 0.227, 0.369] // #063A5E
const POND_BLUE: RgbTuple = [0.039, 0.431, 0.741] // #0A6EBD
const AQUA_ACCENT: RgbTuple = [0.18, 0.773, 0.902] // #2EC5E6
const SOFT_BG: RgbTuple = [0.902, 0.957, 0.984] // #E6F4FB
const ROW_ALT: RgbTuple = [0.96, 0.984, 0.996]
const BORDER_COLOR: RgbTuple = [0.76, 0.87, 0.94]
const TEXT_DARK: RgbTuple = [0.043, 0.165, 0.247] // #0B2A3F
const TEXT_MUTED: RgbTuple = [0.357, 0.478, 0.549]
const RED_ALERT: RgbTuple = [0.863, 0.149, 0.149]
const WHITE: RgbTuple = [1.0, 1.0, 1.0]

function sanitizePdfText(raw: string | null | undefined): string {
  const s = String(raw ?? '')
    .replace(/\u2014|\u2013/g, '-')
    .replace(/\u2022/g, '*')
    .replace(/\u00d7/g, 'x')
    .replace(/\u2264/g, '<=')
    .replace(/\u2265/g, '>=')
  let out = ''
  for (let i = 0; i < s.length; i += 1) {
    const code = s.charCodeAt(i)
    if (code >= 32 && code <= 126) {
      out += s[i]
    } else if (code >= 160 && code <= 255) {
      out += s[i]
    } else if (code === 10 || code === 13 || code === 9) {
      out += ' '
    }
  }
  return out.replace(/\s+/g, ' ').trim()
}

function escapePdfLiteral(raw: string): string {
  return sanitizePdfText(raw)
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)')
}

function estimateTextWidthPt(text: string, fontSize: number, bold = false): number {
  const factor = bold ? 0.54 : 0.49
  return sanitizePdfText(text).length * fontSize * factor
}

function wrapPdfText(text: string, maxWidthPt: number, fontSize: number, bold = false): string[] {
  const clean = sanitizePdfText(text)
  if (!clean) return ['-']
  const approxChars = Math.max(8, Math.floor(maxWidthPt / (fontSize * (bold ? 0.56 : 0.51))))
  const words = clean.split(' ')
  const lines: string[] = []
  let current = ''

  for (const word of words) {
    if (!word) continue
    if (word.length > approxChars) {
      if (current) {
        lines.push(current)
        current = ''
      }
      for (let i = 0; i < word.length; i += approxChars) {
        lines.push(word.slice(i, i + approxChars))
      }
      continue
    }
    const candidate = current ? `${current} ${word}` : word
    if (candidate.length <= approxChars) {
      current = candidate
    } else {
      if (current) lines.push(current)
      current = word
    }
  }
  if (current) lines.push(current)
  return lines.length > 0 ? lines : ['-']
}

class MinimalVectorPdfBuilder {
  readonly pageW: number
  readonly pageH: number
  readonly marginX = 28
  readonly contentW: number
  readonly pages: string[][] = [[]]

  constructor(pageW = A4_WIDTH_PT, pageH = A4_HEIGHT_PT) {
    this.pageW = pageW
    this.pageH = pageH
    this.contentW = pageW - this.marginX * 2
  }

  private get cmds(): string[] {
    return this.pages[this.pages.length - 1]
  }

  newPage(): void {
    this.pages.push([])
  }

  private toPdfY(topY: number): number {
    return this.pageH - topY
  }

  drawRect(
    x: number,
    topY: number,
    w: number,
    h: number,
    fillRgb?: RgbTuple,
    strokeRgb?: RgbTuple,
    lineWidth = 0.7,
  ): void {
    const yBottom = this.pageH - (topY + h)
    const parts: string[] = ['q']
    if (fillRgb) {
      parts.push(`${fillRgb[0].toFixed(3)} ${fillRgb[1].toFixed(3)} ${fillRgb[2].toFixed(3)} rg`)
    }
    if (strokeRgb) {
      parts.push(`${strokeRgb[0].toFixed(3)} ${strokeRgb[1].toFixed(3)} ${strokeRgb[2].toFixed(3)} RG`)
      parts.push(`${lineWidth.toFixed(2)} w`)
    }
    parts.push(`${x.toFixed(2)} ${yBottom.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re`)
    if (fillRgb && strokeRgb) parts.push('B')
    else if (fillRgb) parts.push('f')
    else if (strokeRgb) parts.push('S')
    parts.push('Q')
    this.cmds.push(parts.join(' '))
  }

  drawLine(
    x1: number,
    topY1: number,
    x2: number,
    topY2: number,
    rgb: RgbTuple = BORDER_COLOR,
    lineWidth = 0.7,
  ): void {
    const y1 = this.toPdfY(topY1)
    const y2 = this.toPdfY(topY2)
    this.cmds.push(
      `q ${rgb[0].toFixed(3)} ${rgb[1].toFixed(3)} ${rgb[2].toFixed(3)} RG ${lineWidth.toFixed(2)} w ` +
        `${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S Q`,
    )
  }

  drawText(
    x: number,
    topY: number,
    text: string,
    options?: {
      size?: number
      bold?: boolean
      rgb?: RgbTuple
      align?: 'left' | 'right'
    },
  ): void {
    const size = options?.size ?? 9.5
    const bold = options?.bold ?? false
    const rgb = options?.rgb ?? TEXT_DARK
    const align = options?.align ?? 'left'
    const clean = sanitizePdfText(text)
    if (!clean) return

    let drawX = x
    if (align === 'right') {
      drawX = Math.max(this.marginX, x - estimateTextWidthPt(clean, size, bold))
    }
    const fontAlias = bold ? 'F2' : 'F1'
    const pdfY = this.toPdfY(topY)
    this.cmds.push(
      `q BT /${fontAlias} ${size.toFixed(2)} Tf ` +
        `${rgb[0].toFixed(3)} ${rgb[1].toFixed(3)} ${rgb[2].toFixed(3)} rg ` +
        `${drawX.toFixed(2)} ${pdfY.toFixed(2)} Td (${escapePdfLiteral(clean)}) Tj ET Q`,
    )
  }

  toPdfBlob(): Blob {
    const totalPages = this.pages.length
    const objects: string[] = []
    const addObj = (body: string): number => {
      objects.push(body)
      return objects.length
    }

    const catalogId = addObj('')
    const pagesId = addObj('')
    const fontRegularId = addObj(
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    )
    const fontBoldId = addObj(
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
    )

    const pageIds: number[] = []
    this.pages.forEach((cmds, idx) => {
      const footerLine = `Halaman ${idx + 1} dari ${totalPages}  |  Dokumen Resmi Niatra`
      const footerCmd =
        `q BT /F1 8.00 Tf ${TEXT_MUTED[0].toFixed(3)} ${TEXT_MUTED[1].toFixed(3)} ${TEXT_MUTED[2].toFixed(3)} rg ` +
        `${this.marginX.toFixed(2)} 16.00 Td (${escapePdfLiteral(footerLine)}) Tj ET Q`
      const streamText = [...cmds, footerCmd].join('\n')
      const streamByteLen = new TextEncoder().encode(streamText).length
      const contentId = addObj(
        `<< /Length ${streamByteLen} >>\nstream\n${streamText}\nendstream`,
      )
      const pageId = addObj(
        `<< /Type /Page /Parent ${pagesId} 0 R ` +
          `/MediaBox [0 0 ${this.pageW.toFixed(2)} ${this.pageH.toFixed(2)}] ` +
          `/Resources << /Font << /F1 ${fontRegularId} 0 R /F2 ${fontBoldId} 0 R >> >> ` +
          `/Contents ${contentId} 0 R >>`,
      )
      pageIds.push(pageId)
    })

    objects[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`
    objects[pagesId - 1] = `<< /Type /Pages /Count ${pageIds.length} /Kids [${pageIds
      .map((id) => `${id} 0 R`)
      .join(' ')}] >>`

    const encoder = new TextEncoder()
    const chunks: Uint8Array[] = []
    let offset = 0
    const pushStr = (s: string) => {
      const bytes = encoder.encode(s)
      chunks.push(bytes)
      offset += bytes.length
    }

    pushStr('%PDF-1.4\n%NiatraPDF\n')
    const xrefOffsets: number[] = [0]
    objects.forEach((body, idx) => {
      xrefOffsets.push(offset)
      pushStr(`${idx + 1} 0 obj\n${body}\nendobj\n`)
    })

    const xrefStart = offset
    pushStr(`xref\n0 ${objects.length + 1}\n`)
    pushStr('0000000000 65535 f \n')
    for (let i = 1; i < xrefOffsets.length; i += 1) {
      pushStr(`${String(xrefOffsets[i]).padStart(10, '0')} 00000 n \n`)
    }
    pushStr(
      `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\n` +
        `startxref\n${xrefStart}\n%%EOF\n`,
    )

    const merged = new Uint8Array(offset)
    let pos = 0
    for (const c of chunks) {
      merged.set(c, pos)
      pos += c.length
    }
    return new Blob([merged], { type: 'application/pdf' })
  }
}

function drawKopHeader(
  pdf: MinimalVectorPdfBuilder,
  opts: {
    badge: string
    vendorName: string
    vendorAddress: string
    vendorPhone: string
    docNumber: string
    dateLabel: string
    statusLabel: string
    statusAlert?: boolean
  },
): number {
  const x = pdf.marginX
  const y = 24
  const h = 68
  pdf.drawRect(x, y, pdf.contentW, h, DEEP_BLUE)
  pdf.drawRect(x, y + h, pdf.contentW, 3, AQUA_ACCENT)

  pdf.drawText(x + 12, y + 18, opts.badge, { size: 9, bold: true, rgb: AQUA_ACCENT })
  pdf.drawText(x + 12, y + 35, opts.vendorName, { size: 15, bold: true, rgb: WHITE })
  const addrLines = wrapPdfText(opts.vendorAddress, pdf.contentW * 0.56, 8.5)
  pdf.drawText(x + 12, y + 48, addrLines[0] || '-', { size: 8.5, rgb: WHITE })
  pdf.drawText(x + 12, y + 60, `Telp / WA: ${opts.vendorPhone || '-'}`, {
    size: 8.5,
    bold: true,
    rgb: AQUA_ACCENT,
  })

  const rightX = x + pdf.contentW - 12
  pdf.drawText(rightX, y + 18, 'NO. DOKUMEN', {
    size: 8,
    bold: true,
    rgb: AQUA_ACCENT,
    align: 'right',
  })
  pdf.drawText(rightX, y + 32, opts.docNumber, {
    size: 11.5,
    bold: true,
    rgb: WHITE,
    align: 'right',
  })
  pdf.drawText(rightX, y + 46, opts.dateLabel, {
    size: 8.5,
    rgb: WHITE,
    align: 'right',
  })
  pdf.drawText(rightX, y + 60, `Status: ${opts.statusLabel}`, {
    size: 8.5,
    bold: true,
    rgb: opts.statusAlert ? [1, 0.78, 0.78] : AQUA_ACCENT,
    align: 'right',
  })

  return y + h + 14
}

interface GenericPdfLineItem {
  name: string
  notes?: string | null
  qtyText: string
  unitPriceText: string
  subtotalText: string
}

function drawItemsTable(
  pdf: MinimalVectorPdfBuilder,
  startY: number,
  items: GenericPdfLineItem[],
  pageBottomLimit: number,
): number {
  const x = pdf.marginX
  const w = pdf.contentW
  const colNoW = 24
  const colQtyW = 72
  const colPriceW = 92
  const colSubW = 96
  const colNameW = w - colNoW - colQtyW - colPriceW - colSubW - 12

  const drawTableHeader = (yPos: number): number => {
    pdf.drawRect(x, yPos, w, 20, DEEP_BLUE)
    pdf.drawText(x + 6, yPos + 13, 'No', { size: 8.5, bold: true, rgb: WHITE })
    pdf.drawText(x + colNoW + 4, yPos + 13, 'Rincian Barang / Jasa', {
      size: 8.5,
      bold: true,
      rgb: WHITE,
    })
    pdf.drawText(x + colNoW + colNameW + colQtyW, yPos + 13, 'Jumlah', {
      size: 8.5,
      bold: true,
      rgb: WHITE,
      align: 'right',
    })
    pdf.drawText(x + colNoW + colNameW + colQtyW + colPriceW, yPos + 13, 'Harga', {
      size: 8.5,
      bold: true,
      rgb: WHITE,
      align: 'right',
    })
    pdf.drawText(x + w - 6, yPos + 13, 'Subtotal', {
      size: 8.5,
      bold: true,
      rgb: WHITE,
      align: 'right',
    })
    return yPos + 20
  }

  let y = drawTableHeader(startY)
  items.forEach((it, idx) => {
    const nameLines = wrapPdfText(it.name, colNameW - 6, 8.8, true).slice(0, 2)
    const noteLines = it.notes
      ? wrapPdfText(`Ket: ${it.notes}`, colNameW - 6, 7.8).slice(0, 2)
      : []
    const rowH = Math.max(20, 8 + (nameLines.length + noteLines.length) * 11)

    if (y + rowH > pageBottomLimit) {
      pdf.newPage()
      y = drawTableHeader(28)
    }

    pdf.drawRect(x, y, w, rowH, idx % 2 === 1 ? ROW_ALT : WHITE, BORDER_COLOR, 0.5)
    pdf.drawText(x + 8, y + 13, String(idx + 1), { size: 8.5, rgb: TEXT_MUTED })

    let lineY = y + 12.5
    for (const nl of nameLines) {
      pdf.drawText(x + colNoW + 4, lineY, nl, { size: 8.8, bold: true, rgb: TEXT_DARK })
      lineY += 10.5
    }
    for (const nt of noteLines) {
      pdf.drawText(x + colNoW + 4, lineY, nt, { size: 7.8, rgb: TEXT_MUTED })
      lineY += 10
    }

    pdf.drawText(x + colNoW + colNameW + colQtyW, y + 13, it.qtyText, {
      size: 8.5,
      rgb: TEXT_DARK,
      align: 'right',
    })
    pdf.drawText(x + colNoW + colNameW + colQtyW + colPriceW, y + 13, it.unitPriceText, {
      size: 8.5,
      rgb: TEXT_DARK,
      align: 'right',
    })
    pdf.drawText(x + w - 6, y + 13, it.subtotalText, {
      size: 8.8,
      bold: true,
      rgb: POND_BLUE,
      align: 'right',
    })

    y += rowH
  })

  return y + 10
}

function drawSummaryAndNotes(
  pdf: MinimalVectorPdfBuilder,
  startY: number,
  rows: Array<{ label: string; value: string; bold?: boolean; highlight?: boolean; alert?: boolean }>,
  leftInfoLines: string[],
  footerNote: string,
  pageBottomLimit: number,
): void {
  const neededH = Math.max(96, Math.max(rows.length * 16 + 24, leftInfoLines.length * 12 + 30)) + 28
  let y = startY
  if (y + neededH > pageBottomLimit) {
    pdf.newPage()
    y = 28
  }

  const x = pdf.marginX
  const leftW = pdf.contentW * 0.54
  const rightX = x + leftW + 12
  const rightW = pdf.contentW - leftW - 12

  const infoBoxH = Math.max(66, leftInfoLines.length * 12.5 + 18)
  pdf.drawRect(x, y, leftW, infoBoxH, SOFT_BG, BORDER_COLOR, 0.7)
  let iy = y + 14
  for (const line of leftInfoLines) {
    for (const wrapped of wrapPdfText(line, leftW - 16, 8.2)) {
      if (iy > y + infoBoxH - 6) break
      pdf.drawText(x + 8, iy, wrapped, { size: 8.2, rgb: TEXT_DARK })
      iy += 11.5
    }
  }

  const sumBoxH = Math.max(66, rows.length * 16 + 16)
  pdf.drawRect(rightX, y, rightW, sumBoxH, WHITE, POND_BLUE, 0.8)
  let sy = y + 16
  for (const r of rows) {
    const color = r.alert ? RED_ALERT : r.highlight ? POND_BLUE : TEXT_DARK
    pdf.drawText(rightX + 8, sy, r.label, {
      size: r.bold ? 9.5 : 8.5,
      bold: Boolean(r.bold),
      rgb: color,
    })
    pdf.drawText(rightX + rightW - 8, sy, r.value, {
      size: r.bold ? 9.8 : 8.8,
      bold: Boolean(r.bold),
      rgb: color,
      align: 'right',
    })
    sy += 16
  }

  const afterBoxesY = Math.max(y + infoBoxH, y + sumBoxH) + 14
  pdf.drawLine(x, afterBoxesY, x + pdf.contentW, afterBoxesY, BORDER_COLOR, 0.6)
  const footWrapped = wrapPdfText(footerNote, pdf.contentW, 8.3)
  let fy = afterBoxesY + 13
  for (const fl of footWrapped.slice(0, 2)) {
    pdf.drawText(x, fy, fl, { size: 8.3, rgb: TEXT_MUTED })
    fy += 11
  }
}

export function buildCustomerInvoiceA4PdfBlob(
  invoice: CustomerInvoiceDto,
  options: {
    settings: PosBootstrapReceiptSettings | null
    fallbackFarmName: string
    paymentShareInfo: InvoicePaymentShareInfo
  },
): Blob {
  const pdf = new MinimalVectorPdfBuilder(A4_WIDTH_PT, A4_HEIGHT_PT)
  const pageLimit = A4_HEIGHT_PT - 38
  const vendorName = options.settings?.farm_name || options.fallbackFarmName || 'Niatra Farm'
  const vendorAddress =
    options.settings?.farm_address || 'Alamat usaha belum dilengkapi di Pengaturan Profil'
  const vendorPhone = options.settings?.store_whatsapp || '-'

  const isPaid = invoice.status === 'paid' || Number(invoice.remaining_amount) <= 0
  const isPartial = !isPaid && Number(invoice.paid_amount) > 0
  const statusLabel = isPaid ? 'LUNAS' : isPartial ? 'CICILAN / DP' : 'BELUM LUNAS'

  let y = drawKopHeader(pdf, {
    badge: 'KUITANSI / TAGIHAN RESMI',
    vendorName,
    vendorAddress,
    vendorPhone,
    docNumber: invoice.invoice_no,
    dateLabel: `Tanggal: ${formatTanggalId(invoice.invoice_date)}`,
    statusLabel,
    statusAlert: !isPaid,
  })

  // Kotak Pelanggan
  const custBoxH = 44
  pdf.drawRect(pdf.marginX, y, pdf.contentW, custBoxH, SOFT_BG, BORDER_COLOR, 0.7)
  pdf.drawText(pdf.marginX + 10, y + 15, `Kepada: ${invoice.customer_name}`, {
    size: 10,
    bold: true,
    rgb: DEEP_BLUE,
  })
  pdf.drawText(
    pdf.marginX + 10,
    y + 31,
    `No. WA: ${invoice.customer_whatsapp || '-'}${
      invoice.due_date ? `  |  Jatuh Tempo: ${formatTanggalId(invoice.due_date)}` : ''
    }${
      invoice.billing_mode === 'recurring' && invoice.recurring_frequency
        ? `  |  Rutin: ${RECURRING_FREQUENCY_LABELS[invoice.recurring_frequency] || invoice.recurring_frequency}`
        : ''
    }`,
    { size: 8.5, rgb: TEXT_DARK },
  )
  y += custBoxH + 10

  y = drawItemsTable(
    pdf,
    y,
    invoice.items.map((it) => ({
      name: it.item_name,
      notes: it.item_notes,
      qtyText: `${Number(it.qty)} ${it.unit}`,
      unitPriceText: formatRupiah(it.unit_price),
      subtotalText: formatRupiah(it.subtotal),
    })),
    pageLimit,
  )

  const summaryRows: Array<{
    label: string
    value: string
    bold?: boolean
    highlight?: boolean
    alert?: boolean
  }> = [
    { label: 'TOTAL TAGIHAN', value: formatRupiah(invoice.total_amount), bold: true, highlight: true },
    { label: 'Sudah Dibayar', value: formatRupiah(invoice.paid_amount) },
    {
      label: 'Sisa Tagihan',
      value: formatRupiah(invoice.remaining_amount),
      bold: true,
      alert: Number(invoice.remaining_amount) > 0,
    },
  ]
  if (Number(invoice.overpaid_amount || 0) > 0) {
    summaryRows.push({
      label: 'Titipan / Lebih Bayar',
      value: formatRupiah(invoice.overpaid_amount || '0'),
      highlight: true,
    })
  }
  if (invoice.last_payment_method) {
    summaryRows.push({
      label: 'Cara Bayar',
      value: formatInvoicePaymentMethodLabel(
        invoice.last_payment_method,
        invoice.last_payment_method_label,
      ),
    })
  }

  const infoLines = [
    `Terbilang: ${terbilangRupiah(invoice.total_amount)}`,
    ...(invoice.notes ? [`Catatan: ${invoice.notes}`] : []),
    ...buildInvoicePaymentInfoLines(options.paymentShareInfo),
  ]

  drawSummaryAndNotes(
    pdf,
    y,
    summaryRows,
    infoLines,
    options.settings?.receipt_footer_note || 'Terima kasih atas kepercayaan Anda.',
    pageLimit,
  )

  return pdf.toPdfBlob()
}

export function buildPriceEstimateA4PdfBlob(
  estimate: PriceEstimateDto,
  options: {
    settings: PosBootstrapReceiptSettings | null
    fallbackFarmName: string
  },
): Blob {
  const pdf = new MinimalVectorPdfBuilder(A4_WIDTH_PT, A4_HEIGHT_PT)
  const pageLimit = A4_HEIGHT_PT - 38
  const vendorName = options.settings?.farm_name || options.fallbackFarmName || 'Niatra Farm'
  const vendorAddress =
    options.settings?.farm_address || 'Alamat usaha belum dilengkapi di Pengaturan Profil'
  const vendorPhone = options.settings?.store_whatsapp || '-'

  let y = drawKopHeader(pdf, {
    badge: 'PERKIRAAN HARGA (BUKAN BUKTI BAYAR)',
    vendorName,
    vendorAddress,
    vendorPhone,
    docNumber: estimate.estimate_no,
    dateLabel: `Tanggal: ${formatTanggalId(estimate.estimate_date)}`,
    statusLabel: estimate.status === 'converted' ? 'Sudah Jadi Kuitansi' : 'Penawaran',
  })

  const custBoxH = 40
  pdf.drawRect(pdf.marginX, y, pdf.contentW, custBoxH, SOFT_BG, BORDER_COLOR, 0.7)
  pdf.drawText(
    pdf.marginX + 10,
    y + 15,
    `Ditujukan ke: ${estimate.recipient_name || 'Calon Pembeli / Umum'}`,
    { size: 10, bold: true, rgb: DEEP_BLUE },
  )
  pdf.drawText(
    pdf.marginX + 10,
    y + 30,
    `No. WA: ${estimate.recipient_whatsapp || '-'}${
      estimate.valid_until ? `  |  Berlaku s/d: ${formatTanggalId(estimate.valid_until)}` : ''
    }`,
    { size: 8.5, rgb: TEXT_DARK },
  )
  y += custBoxH + 10

  y = drawItemsTable(
    pdf,
    y,
    estimate.items.map((it) => ({
      name: it.item_name,
      notes: it.item_notes,
      qtyText: `${Number(it.qty)} ${it.unit}`,
      unitPriceText: formatRupiah(it.unit_price),
      subtotalText: formatRupiah(it.subtotal),
    })),
    pageLimit,
  )

  drawSummaryAndNotes(
    pdf,
    y,
    [
      {
        label: 'TOTAL PERKIRAAN',
        value: formatRupiah(estimate.total_amount),
        bold: true,
        highlight: true,
      },
    ],
    [
      'DOKUMEN PERKIRAAN HARGA (BUKAN BUKTI PEMBAYARAN RESMI)',
      `Terbilang: ${terbilangRupiah(estimate.total_amount)}`,
      ...(estimate.notes ? [`Catatan: ${estimate.notes}`] : []),
    ],
    options.settings?.receipt_footer_note || 'Harga perkiraan dapat menyesuaikan kesepakatan akhir.',
    pageLimit,
  )

  return pdf.toPdfBlob()
}

export function buildPosReceiptA4PdfBlob(
  sale: CustomerPosSaleHistoryDto,
  customer: CustomerDto | null,
): Blob {
  const pdf = new MinimalVectorPdfBuilder(A4_WIDTH_PT, A4_HEIGHT_PT)
  const pageLimit = A4_HEIGHT_PT - 38
  const invoiceNo = sale.invoice_no || sale.invoice_number
  const vendorName = sale.vendor_info?.name || 'Niatra Farm'
  const vendorAddress = sale.vendor_info?.address || 'Alamat usaha belum dilengkapi'
  const vendorPhone = sale.vendor_info?.whatsapp || sale.vendor_info?.phone || '-'
  const isPaid = sale.payment_status === 'paid' || Number(sale.remaining_debt || 0) <= 0

  let y = drawKopHeader(pdf, {
    badge: 'KUITANSI / NOTA PENJUALAN RESMI',
    vendorName,
    vendorAddress,
    vendorPhone,
    docNumber: invoiceNo,
    dateLabel: `Tanggal: ${formatTanggalId(sale.sale_date || sale.transaction_date)}`,
    statusLabel: isPaid ? 'LUNAS' : 'BELUM LUNAS',
    statusAlert: !isPaid,
  })

  const custBoxH = 42
  pdf.drawRect(pdf.marginX, y, pdf.contentW, custBoxH, SOFT_BG, BORDER_COLOR, 0.7)
  pdf.drawText(pdf.marginX + 10, y + 15, `Pembeli: ${customer?.name || 'Pelanggan Umum'}`, {
    size: 10,
    bold: true,
    rgb: DEEP_BLUE,
  })
  pdf.drawText(
    pdf.marginX + 10,
    y + 30,
    `No. WA: ${customer?.whatsapp || customer?.phone || '-'}  |  Metode: ${formatPaymentMethodLabel(
      sale.payment_method,
    )}`,
    { size: 8.5, rgb: TEXT_DARK },
  )
  y += custBoxH + 10

  y = drawItemsTable(
    pdf,
    y,
    (sale.items || []).map((it) => ({
      name: it.item_name,
      qtyText: `${Number(it.qty)} ${it.unit}`,
      unitPriceText: formatRupiah(it.unit_price),
      subtotalText: formatRupiah(it.subtotal_price || it.subtotal),
    })),
    pageLimit,
  )

  const summaryRows: Array<{
    label: string
    value: string
    bold?: boolean
    highlight?: boolean
    alert?: boolean
  }> = [
    { label: 'TOTAL NOTA', value: formatRupiah(sale.grand_total), bold: true, highlight: true },
    { label: 'Sudah Dibayar', value: formatRupiah(sale.paid_amount) },
    {
      label: 'Sisa Piutang',
      value: formatRupiah(sale.remaining_debt),
      bold: true,
      alert: Number(sale.remaining_debt) > 0,
    },
  ]

  drawSummaryAndNotes(
    pdf,
    y,
    summaryRows,
    [
      `Terbilang: ${terbilangRupiah(sale.grand_total)}`,
      ...(sale.notes ? [`Catatan: ${sale.notes}`] : []),
    ],
    'Terima kasih telah bertransaksi dengan kami.',
    pageLimit,
  )

  return pdf.toPdfBlob()
}

export function buildRecurringInvoiceA4PdfBlob(doc: RecurringInvoiceDocumentDto): Blob {
  const pdf = new MinimalVectorPdfBuilder(A4_WIDTH_PT, A4_HEIGHT_PT)
  const pageLimit = A4_HEIGHT_PT - 38
  const inv = doc.invoice
  const company = doc.company
  const isPaid = inv.status === 'paid'

  let y = drawKopHeader(pdf, {
    badge: inv.invoice_type === 'income' ? 'TAGIHAN / INVOICE RESMI' : 'BUKTI PENGELUARAN',
    vendorName: company.farm_name || 'Niatra Farm',
    vendorAddress: [company.address, company.city].filter(Boolean).join(', ') || '-',
    vendorPhone: company.whatsapp || '-',
    docNumber: inv.invoice_number,
    dateLabel: `Periode: ${inv.period_label}`,
    statusLabel: isPaid ? 'LUNAS' : 'BELUM LUNAS',
    statusAlert: !isPaid,
  })

  const custBoxH = 42
  pdf.drawRect(pdf.marginX, y, pdf.contentW, custBoxH, SOFT_BG, BORDER_COLOR, 0.7)
  pdf.drawText(pdf.marginX + 10, y + 15, `Pihak Terkait: ${inv.counterparty_name}`, {
    size: 10,
    bold: true,
    rgb: DEEP_BLUE,
  })
  pdf.drawText(
    pdf.marginX + 10,
    y + 30,
    `Terbit: ${formatTanggalId(inv.issue_date)}  |  Jatuh Tempo: ${formatTanggalId(inv.due_date)}`,
    { size: 8.5, rgb: TEXT_DARK },
  )
  y += custBoxH + 10

  y = drawItemsTable(
    pdf,
    y,
    [
      {
        name: inv.title,
        notes: inv.description,
        qtyText: '1 periode',
        unitPriceText: formatRupiah(inv.subtotal_amount),
        subtotalText: formatRupiah(inv.subtotal_amount),
      },
    ],
    pageLimit,
  )

  const summaryRows: Array<{
    label: string
    value: string
    bold?: boolean
    highlight?: boolean
    alert?: boolean
  }> = [
    { label: 'Subtotal', value: formatRupiah(inv.subtotal_amount) },
    ...(inv.is_pkp_applied && Number(inv.tax_amount) > 0
      ? [{ label: `PPN (${inv.tax_percent}%)`, value: formatRupiah(inv.tax_amount) }]
      : []),
    { label: 'TOTAL TAGIHAN', value: formatRupiah(inv.grand_total), bold: true, highlight: true },
  ]

  const payInfoLines = doc.payment_accounts.map(
    (acc) => `Transfer: ${acc.bank_name} ${acc.account_number} (a.n. ${acc.account_holder})`,
  )

  drawSummaryAndNotes(
    pdf,
    y,
    summaryRows,
    [`Terbilang: ${terbilangRupiah(inv.grand_total)}`, ...payInfoLines],
    company.receipt_footer_note || 'Dokumen diterbitkan secara elektronik oleh Niatra.',
    pageLimit,
  )

  return pdf.toPdfBlob()
}

export function buildShippingLabelA5PdfBlob(
  sale: PosSaleDto,
  settings?: PosBootstrapReceiptSettings | null,
): Blob {
  const pdf = new MinimalVectorPdfBuilder(A5_LANDSCAPE_WIDTH_PT, A5_LANDSCAPE_HEIGHT_PT)
  const txCode = sale.transaction_code || sale.invoice_no || sale.invoice_number
  const vendorName = sale.vendor_info?.name || settings?.farm_name || 'Niatra Farm'
  const vendorAddress = sale.vendor_info?.address || settings?.farm_address || '-'
  const vendorPhone =
    sale.vendor_info?.whatsapp || sale.vendor_info?.phone || settings?.store_whatsapp || '-'

  let y = drawKopHeader(pdf, {
    badge: 'RESI PENGIRIMAN PAKET / KOI (A5)',
    vendorName,
    vendorAddress,
    vendorPhone,
    docNumber: txCode,
    dateLabel: `Tgl Kirim: ${formatTanggalId(sale.shipping_date || sale.sale_date)}`,
    statusLabel: sale.shipping_provider || 'Ekspedisi',
  })

  const x = pdf.marginX
  const halfW = (pdf.contentW - 10) / 2
  const boxH = 110

  pdf.drawRect(x, y, halfW, boxH, SOFT_BG, BORDER_COLOR, 0.8)
  pdf.drawText(x + 10, y + 16, 'PENERIMA / TUJUAN:', { size: 8.5, bold: true, rgb: POND_BLUE })
  pdf.drawText(x + 10, y + 32, sale.shipping_recipient_name || sale.customer_name, {
    size: 11,
    bold: true,
    rgb: DEEP_BLUE,
  })
  pdf.drawText(
    x + 10,
    y + 46,
    `Telp/WA: ${sale.shipping_recipient_phone || sale.customer_whatsapp || '-'}`,
    { size: 8.5, bold: true, rgb: TEXT_DARK },
  )
  let ay = y + 60
  for (const line of wrapPdfText(
    sale.shipping_address || 'Alamat tujuan pengiriman belum diisi',
    halfW - 20,
    8.5,
  ).slice(0, 4)) {
    pdf.drawText(x + 10, ay, line, { size: 8.5, rgb: TEXT_DARK })
    ay += 11
  }

  const rx = x + halfW + 10
  pdf.drawRect(rx, y, halfW, boxH, WHITE, BORDER_COLOR, 0.8)
  pdf.drawText(rx + 10, y + 16, 'RINCIAN ISI PAKET:', { size: 8.5, bold: true, rgb: POND_BLUE })
  let iy = y + 32
  for (const it of (sale.items || []).slice(0, 5)) {
    const label = `* ${it.item_name} (${Number(it.qty)}x)`
    for (const line of wrapPdfText(label, halfW - 20, 8.3).slice(0, 1)) {
      pdf.drawText(rx + 10, iy, line, { size: 8.3, rgb: TEXT_DARK })
      iy += 12
    }
  }
  if ((sale.items || []).length > 5) {
    pdf.drawText(rx + 10, iy, `... dan ${(sale.items || []).length - 5} item lainnya`, {
      size: 8,
      rgb: TEXT_MUTED,
    })
  }
  pdf.drawText(
    rx + 10,
    y + boxH - 12,
    `Estimasi Sampai: ${formatTanggalId(sale.estimated_arrival_date)}`,
    { size: 8.2, bold: true, rgb: DEEP_BLUE },
  )

  return pdf.toPdfBlob()
}
