import QRCode from 'qrcode'
import type { AiRecapItemDto } from '../services/aiRecapService'
import type { SignerInfoDto } from '../types/niatra'
import type {
  CustomerDto,
  CustomerPosSaleHistoryDto,
  CustomerPosVendorInfoDto,
  CustomerReceivableDetailRowDto,
} from '../services/customerService'
import type {
  CustomerInvoiceDto,
  InvoicePaymentShareInfo,
  PriceEstimateDto,
} from '../services/invoiceService'
import {
  PROPOSAL_STATUS_LABELS,
  type ProposalPdfTemplate,
  type ProposalResponseDto,
  type ProposalStatus,
} from '../services/proposalService'
import {
  RECURRING_FREQUENCY_LABELS,
  buildInvoicePaymentInfoLines,
  formatInvoicePaymentMethodLabel,
} from '../services/invoiceService'
import type { PosBootstrapReceiptSettings, PosSaleDto } from '../services/posService'
import type { RecurringInvoiceDocumentDto } from '../services/recurringService'
import { formatTanggalId, formatTanggalJamId } from './dateId'
import { formatRupiah } from './formatters'
import {
  NIATRA_FALLBACK_LOGO_SRC,
  getBrandInitials,
  preloadImageAsDataUrl,
  resolveMediaUrl,
  resolveOutletOrVendorLogoUrl,
  sanitizeUniversalFooterNote,
} from './media'
import { formatPaymentMethodLabel } from './paymentMethods'
import {
  ensureSignedQrSigner,
  resolveSignatureQrUrl,
  type DocumentQrMetadata,
} from '../services/signatureService'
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

interface PdfRasterImage {
  width: number
  height: number
  rgbBytes: Uint8Array
}

function isSameOriginOrLocalSrc(src: string): boolean {
  if (src.startsWith('data:') || src.startsWith('blob:') || src.startsWith('/')) {
    return true
  }
  if (typeof window === 'undefined' || !window.location?.origin) return false
  try {
    return new URL(src).origin === window.location.origin
  } catch {
    return false
  }
}

async function loadPdfRasterImage(
  imageUrl?: string | null,
  widthPx = 72,
  heightPx = 72,
  pad = 4,
): Promise<PdfRasterImage | null> {
  const cleanUrl = resolveMediaUrl(imageUrl)
  if (!cleanUrl || typeof window === 'undefined' || typeof document === 'undefined') {
    return null
  }
  try {
    const preloadedDataUrl = await preloadImageAsDataUrl(cleanUrl)
    const srcToLoad = preloadedDataUrl || cleanUrl
    const loadImgEl = (src: string, useAnonymousCors: boolean) =>
      new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image()
        if (useAnonymousCors && !src.startsWith('data:') && !src.startsWith('blob:')) {
          el.crossOrigin = 'anonymous'
        }
        const timer = window.setTimeout(() => reject(new Error('timeout')), 8000)
        el.onload = () => {
          window.clearTimeout(timer)
          resolve(el)
        }
        el.onerror = () => {
          window.clearTimeout(timer)
          reject(new Error('load error'))
        }
        el.src = src
      })

    let img: HTMLImageElement
    try {
      img = await loadImgEl(srcToLoad, !preloadedDataUrl && !isSameOriginOrLocalSrc(srcToLoad))
    } catch {
      if (!isSameOriginOrLocalSrc(cleanUrl)) {
        return null
      }
      img = await loadImgEl(cleanUrl, false)
    }

    if (typeof img.decode === 'function') {
      await img.decode().catch(() => undefined)
    }

    const canvas = document.createElement('canvas')
    canvas.width = widthPx
    canvas.height = heightPx
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    ctx.fillStyle = '#FFFFFF'
    ctx.fillRect(0, 0, widthPx, heightPx)
    const iw = img.naturalWidth || img.width || widthPx
    const ih = img.naturalHeight || img.height || heightPx
    const innerW = Math.max(16, widthPx - pad * 2)
    const innerH = Math.max(16, heightPx - pad * 2)
    const scale = Math.min(innerW / iw, innerH / ih)
    const dw = Math.max(1, iw * scale)
    const dh = Math.max(1, ih * scale)
    ctx.drawImage(img, (widthPx - dw) / 2, (heightPx - dh) / 2, dw, dh)
    const imgData = ctx.getImageData(0, 0, widthPx, heightPx).data
    const rgbBytes = new Uint8Array(widthPx * heightPx * 3)
    for (let i = 0, p = 0; i < imgData.length; i += 4, p += 3) {
      rgbBytes[p] = imgData[i]
      rgbBytes[p + 1] = imgData[i + 1]
      rgbBytes[p + 2] = imgData[i + 2]
    }
    return { width: widthPx, height: heightPx, rgbBytes }
  } catch {
    return null
  }
}

async function loadPdfLogoRaster(
  logoUrl?: string | null,
  ...extraCandidates: Array<string | null | undefined>
): Promise<PdfRasterImage | null> {
  const candidates = [logoUrl, ...extraCandidates, NIATRA_FALLBACK_LOGO_SRC]
  const seen = new Set<string>()
  for (const raw of candidates) {
    const clean = (raw || '').trim()
    if (!clean || seen.has(clean)) continue
    seen.add(clean)
    const raster = await loadPdfRasterImage(clean, 128, 128, 6)
    if (raster) return raster
  }
  return null
}

class MinimalVectorPdfBuilder {
  readonly pageW: number
  readonly pageH: number
  readonly marginX = 28
  readonly contentW: number
  readonly pages: string[][] = [[]]
  readonly pageImages: string[][] = [[]]
  readonly images: Array<{ ref: string; raster: PdfRasterImage }> = []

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
    this.pageImages.push([])
  }

  registerImage(raster: PdfRasterImage): string {
    const ref = `/Im${this.images.length + 1}`
    this.images.push({ ref, raster })
    return ref
  }

  drawImage(imgRef: string, x: number, topY: number, w: number, h: number): void {
    const pIdx = this.pages.length - 1
    if (!this.pageImages[pIdx].includes(imgRef)) {
      this.pageImages[pIdx].push(imgRef)
    }
    const yBottom = this.pageH - (topY + h)
    this.cmds.push(`q ${w.toFixed(2)} 0 0 ${h.toFixed(2)} ${x.toFixed(2)} ${yBottom.toFixed(2)} cm ${imgRef} Do Q`)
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

  drawCircle(
    cx: number,
    topCy: number,
    r: number,
    fillRgb?: RgbTuple,
    strokeRgb?: RgbTuple,
    lineWidth = 0.8,
  ): void {
    const cy = this.toPdfY(topCy)
    const k = 0.5522847498 * r
    const parts: string[] = ['q']
    if (fillRgb) {
      parts.push(`${fillRgb[0].toFixed(3)} ${fillRgb[1].toFixed(3)} ${fillRgb[2].toFixed(3)} rg`)
    }
    if (strokeRgb) {
      parts.push(`${strokeRgb[0].toFixed(3)} ${strokeRgb[1].toFixed(3)} ${strokeRgb[2].toFixed(3)} RG`)
      parts.push(`${lineWidth.toFixed(2)} w`)
    }
    parts.push(`${(cx + r).toFixed(2)} ${cy.toFixed(2)} m`)
    parts.push(
      `${(cx + r).toFixed(2)} ${(cy + k).toFixed(2)} ${(cx + k).toFixed(2)} ${(cy + r).toFixed(2)} ${cx.toFixed(2)} ${(cy + r).toFixed(2)} c`,
    )
    parts.push(
      `${(cx - k).toFixed(2)} ${(cy + r).toFixed(2)} ${(cx - r).toFixed(2)} ${(cy + k).toFixed(2)} ${(cx - r).toFixed(2)} ${cy.toFixed(2)} c`,
    )
    parts.push(
      `${(cx - r).toFixed(2)} ${(cy - k).toFixed(2)} ${(cx - k).toFixed(2)} ${(cy - r).toFixed(2)} ${cx.toFixed(2)} ${(cy - r).toFixed(2)} c`,
    )
    parts.push(
      `${(cx + k).toFixed(2)} ${(cy - r).toFixed(2)} ${(cx + r).toFixed(2)} ${(cy - k).toFixed(2)} ${(cx + r).toFixed(2)} ${cy.toFixed(2)} c`,
    )
    if (fillRgb && strokeRgb) parts.push('B')
    else if (fillRgb) parts.push('f')
    else if (strokeRgb) parts.push('S')
    parts.push('Q')
    this.cmds.push(parts.join(' '))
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
    const encoder = new TextEncoder()
    const objects: Uint8Array[] = []
    const addObjBytes = (body: Uint8Array): number => {
      objects.push(body)
      return objects.length
    }
    const addObjStr = (body: string): number => addObjBytes(encoder.encode(body))

    const catalogId = addObjStr('')
    const pagesId = addObjStr('')
    const fontRegularId = addObjStr(
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    )
    const fontBoldId = addObjStr(
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
    )

    const imageObjMap = new Map<string, number>()
    for (const item of this.images) {
      const header = encoder.encode(
        `<< /Type /XObject /Subtype /Image /Width ${item.raster.width} /Height ${item.raster.height} ` +
          `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Length ${item.raster.rgbBytes.length} >>\nstream\n`,
      )
      const tail = encoder.encode('\nendstream')
      const body = new Uint8Array(header.length + item.raster.rgbBytes.length + tail.length)
      body.set(header, 0)
      body.set(item.raster.rgbBytes, header.length)
      body.set(tail, header.length + item.raster.rgbBytes.length)
      imageObjMap.set(item.ref, addObjBytes(body))
    }

    const pageIds: number[] = []
    this.pages.forEach((cmds, idx) => {
      const footerLine = `Halaman ${idx + 1} dari ${totalPages}  |  Dokumen Resmi Niatra`
      const footerCmd =
        `q BT /F1 8.00 Tf ${TEXT_MUTED[0].toFixed(3)} ${TEXT_MUTED[1].toFixed(3)} ${TEXT_MUTED[2].toFixed(3)} rg ` +
        `${this.marginX.toFixed(2)} 16.00 Td (${escapePdfLiteral(footerLine)}) Tj ET Q`
      const streamText = [...cmds, footerCmd].join('\n')
      const streamByteLen = encoder.encode(streamText).length
      const contentId = addObjStr(
        `<< /Length ${streamByteLen} >>\nstream\n${streamText}\nendstream`,
      )
      const xobjRefs = (this.pageImages[idx] || [])
        .map((ref) => {
          const id = imageObjMap.get(ref)
          return id ? `${ref} ${id} 0 R` : ''
        })
        .filter(Boolean)
        .join(' ')
      const xobjClause = xobjRefs ? ` /XObject << ${xobjRefs} >>` : ''
      const pageId = addObjStr(
        `<< /Type /Page /Parent ${pagesId} 0 R ` +
          `/MediaBox [0 0 ${this.pageW.toFixed(2)} ${this.pageH.toFixed(2)}] ` +
          `/Resources << /Font << /F1 ${fontRegularId} 0 R /F2 ${fontBoldId} 0 R >>${xobjClause} >> ` +
          `/Contents ${contentId} 0 R >>`,
      )
      pageIds.push(pageId)
    })

    objects[catalogId - 1] = encoder.encode(`<< /Type /Catalog /Pages ${pagesId} 0 R >>`)
    objects[pagesId - 1] = encoder.encode(
      `<< /Type /Pages /Count ${pageIds.length} /Kids [${pageIds
        .map((id) => `${id} 0 R`)
        .join(' ')}] >>`,
    )

    const chunks: Uint8Array[] = []
    let offset = 0
    const pushBytes = (bytes: Uint8Array) => {
      chunks.push(bytes)
      offset += bytes.length
    }
    const pushStr = (s: string) => pushBytes(encoder.encode(s))

    pushStr('%PDF-1.4\n%NiatraPDF\n')
    const xrefOffsets: number[] = [0]
    objects.forEach((body, idx) => {
      xrefOffsets.push(offset)
      pushStr(`${idx + 1} 0 obj\n`)
      pushBytes(body)
      pushStr('\nendobj\n')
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

function drawVectorQrCode(
  pdf: MinimalVectorPdfBuilder,
  qrValue: string,
  boxX: number,
  boxY: number,
  boxSize = 48,
): void {
  const clean = (qrValue || '').trim()
  if (!clean) return
  try {
    const qr = QRCode.create(clean, { errorCorrectionLevel: 'M' })
    const count = qr.modules.size
    if (!count || count <= 0) return

    pdf.drawRect(boxX, boxY, boxSize, boxSize, WHITE, AQUA_ACCENT, 0.9)
    const pad = 3.5
    const cell = (boxSize - pad * 2) / count
    for (let r = 0; r < count; r += 1) {
      let c = 0
      while (c < count) {
        if (!qr.modules.get(r, c)) {
          c += 1
          continue
        }
        const startC = c
        while (c < count && qr.modules.get(r, c)) {
          c += 1
        }
        const runLen = c - startC
        pdf.drawRect(
          boxX + pad + startC * cell,
          boxY + pad + r * cell,
          runLen * cell + 0.04,
          cell + 0.04,
          TEXT_DARK,
        )
      }
    }
  } catch {
    // Abaikan jika nilai QR tidak dapat dikodekan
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
    logoRaster?: PdfRasterImage | null
    qrValue?: string | null
  },
): number {
  const x = pdf.marginX
  const y = 24
  const h = 70
  pdf.drawRect(x, y, pdf.contentW, h, DEEP_BLUE)
  pdf.drawRect(x, y + h, pdf.contentW, 3, AQUA_ACCENT)

  const boxSize = 46
  const logoX = x + 10
  const logoY = y + 12
  if (opts.logoRaster) {
    const ref = pdf.registerImage(opts.logoRaster)
    pdf.drawRect(logoX, logoY, boxSize, boxSize, WHITE, AQUA_ACCENT, 0.9)
    pdf.drawImage(ref, logoX + 2.5, logoY + 2.5, boxSize - 5, boxSize - 5)
  } else {
    pdf.drawRect(logoX, logoY, boxSize, boxSize, POND_BLUE, AQUA_ACCENT, 0.9)
    const initials = getBrandInitials(opts.vendorName)
    pdf.drawText(logoX + 12, logoY + 27, initials, { size: 15, bold: true, rgb: WHITE })
  }

  const hasQr = Boolean((opts.qrValue || '').trim())
  const qrBoxSize = 48
  const qrX = x + pdf.contentW - 10 - qrBoxSize
  const qrY = y + 11
  if (hasQr && opts.qrValue) {
    drawVectorQrCode(pdf, opts.qrValue, qrX, qrY, qrBoxSize)
  }

  const textX = x + 64
  pdf.drawText(textX, y + 17, opts.badge, { size: 8.5, bold: true, rgb: AQUA_ACCENT })
  pdf.drawText(textX, y + 34, opts.vendorName.slice(0, hasQr ? 27 : 32), {
    size: 14,
    bold: true,
    rgb: WHITE,
  })
  const addrLines = wrapPdfText(opts.vendorAddress, pdf.contentW * (hasQr ? 0.37 : 0.44), 8.2)
  pdf.drawText(textX, y + 48, addrLines[0] || '-', { size: 8.2, rgb: WHITE })
  pdf.drawText(textX, y + 61, `Telp / WA: ${opts.vendorPhone || '-'}`, {
    size: 8.2,
    bold: true,
    rgb: AQUA_ACCENT,
  })

  const rightX = hasQr ? qrX - 9 : x + pdf.contentW - 12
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
): number {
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
  const cleanFooter = sanitizeUniversalFooterNote(
    footerNote,
    'Terima kasih atas kepercayaan Anda.',
  )
  const footWrapped = wrapPdfText(cleanFooter, pdf.contentW, 8.3)
  let fy = afterBoxesY + 13
  for (const fl of footWrapped.slice(0, 2)) {
    pdf.drawText(x, fy, fl, { size: 8.3, rgb: TEXT_MUTED })
    fy += 11
  }
  return fy + 4
}

async function drawFormalSignatureSection(
  pdf: MinimalVectorPdfBuilder,
  startY: number,
  pageBottomLimit: number,
  signer?: SignerInfoDto | null,
  city?: string | null,
  fallbackVendorName?: string | null,
  leftVerificationQr?: { value: string; label?: string; qrisRaster?: PdfRasterImage | null } | null,
  docMeta?: DocumentQrMetadata | null,
): Promise<number> {
  const blockH = 118
  let y = startY + 8
  if (y + blockH > pageBottomLimit) {
    pdf.newPage()
    y = 28
  }

  if (leftVerificationQr && (leftVerificationQr.qrisRaster || leftVerificationQr.value)) {
    const qBoxW = leftVerificationQr.qrisRaster ? 200 : 170
    const qBoxX = pdf.marginX
    pdf.drawRect(qBoxX, y, qBoxW, blockH, SOFT_BG, BORDER_COLOR, 0.7)
    if (leftVerificationQr.qrisRaster) {
      const qImgRef = pdf.registerImage(leftVerificationQr.qrisRaster)
      pdf.drawRect(qBoxX + 10, y + 21, 76, 76, WHITE, AQUA_ACCENT, 0.8)
      pdf.drawImage(qImgRef, qBoxX + 13, y + 24, 70, 70)
      pdf.drawText(qBoxX + 94, y + 38, 'QRIS PEMBAYARAN', {
        size: 8.2,
        bold: true,
        rgb: DEEP_BLUE,
      })
      pdf.drawText(qBoxX + 94, y + 52, 'Scan untuk bayar', { size: 7.8, rgb: TEXT_DARK })
      pdf.drawText(qBoxX + 94, y + 64, leftVerificationQr.value.slice(0, 20), {
        size: 7.5,
        bold: true,
        rgb: POND_BLUE,
      })
    } else {
      drawVectorQrCode(pdf, leftVerificationQr.value, qBoxX + 10, y + 25, 68)
      pdf.drawText(qBoxX + 86, y + 40, 'ID DOKUMEN', {
        size: 8.0,
        bold: true,
        rgb: DEEP_BLUE,
      })
      pdf.drawText(qBoxX + 86, y + 53, leftVerificationQr.value.slice(0, 18), {
        size: 7.8,
        bold: true,
        rgb: POND_BLUE,
      })
      pdf.drawText(qBoxX + 86, y + 66, leftVerificationQr.label || 'Dokumen Resmi', {
        size: 7.2,
        rgb: TEXT_MUTED,
      })
    }
  }

  const effectiveSigner = await ensureSignedQrSigner(signer, docMeta)
  const qrVerifyUrl = resolveSignatureQrUrl(effectiveSigner)
  const isMissingSignature =
    Boolean(effectiveSigner?.missing_signature) ||
    effectiveSigner?.signature_status === 'missing_signature' ||
    (!qrVerifyUrl && !effectiveSigner?.signature_url)

  const boxW = 212
  const boxX = pdf.marginX + pdf.contentW - boxW
  const place = (city || '').trim() || 'Indonesia'
  const dateText = formatTanggalId(new Date().toISOString())
  const signerName = (effectiveSigner?.signer_name || fallbackVendorName || 'Pemilik / Owner').trim()
  const baseRole = (effectiveSigner?.signer_role_label || 'Pemilik / Owner').trim()
  const isFallbackOwner =
    Boolean(effectiveSigner?.is_fallback_owner) ||
    effectiveSigner?.signature_status === 'fallback_owner'
  const roleLabel =
    isFallbackOwner && !baseRole.toLowerCase().includes('owner')
      ? `${baseRole} (Owner)`
      : baseRole

  pdf.drawRect(boxX, y, boxW, blockH, SOFT_BG, BORDER_COLOR, 0.7)
  const dateHeader = `${place.slice(0, 22)}, ${dateText}`
  const dhWidth = estimateTextWidthPt(dateHeader, 7.5, false)
  pdf.drawText(boxX + Math.max(8, (boxW - dhWidth) / 2), y + 11, dateHeader, {
    size: 7.5,
    rgb: TEXT_MUTED,
  })
  const disahkan = 'Mengetahui / Disahkan oleh,'
  const disW = estimateTextWidthPt(disahkan, 7.8, true)
  pdf.drawText(boxX + Math.max(8, (boxW - disW) / 2), y + 21, disahkan, {
    size: 7.8,
    bold: true,
    rgb: DEEP_BLUE,
  })

  if (qrVerifyUrl && !isMissingSignature) {
    const qrSize = 52
    const qrX = boxX + (boxW - qrSize) / 2
    drawVectorQrCode(pdf, qrVerifyUrl, qrX, y + 25, qrSize)
    const caption = 'Tanda Tangan Digital Terenkripsi · Scan QR'
    const capW = estimateTextWidthPt(caption, 6.4, true)
    pdf.drawText(boxX + Math.max(6, (boxW - capW) / 2), y + 84, caption, {
      size: 6.4,
      bold: true,
      rgb: POND_BLUE,
    })
  } else {
    pdf.drawRect(boxX + 16, y + 30, boxW - 32, 46, WHITE, RED_ALERT, 0.6)
    const missingTitle = 'Tanda Tangan Belum Diatur'
    const mtW = estimateTextWidthPt(missingTitle, 7.4, true)
    pdf.drawText(boxX + Math.max(18, (boxW - mtW) / 2), y + 48, missingTitle, {
      size: 7.4,
      bold: true,
      rgb: RED_ALERT,
    })
    const missingHint = 'Atur di Setting Pengaturan Usaha'
    const mhW = estimateTextWidthPt(missingHint, 6.6, false)
    pdf.drawText(boxX + Math.max(18, (boxW - mhW) / 2), y + 61, missingHint, {
      size: 6.6,
      rgb: TEXT_MUTED,
    })
  }

  pdf.drawLine(boxX + 20, y + 90, boxX + boxW - 20, y + 90, POND_BLUE, 0.8)
  const nameTxt = signerName.slice(0, 32)
  const nameW = estimateTextWidthPt(nameTxt, 8.3, true)
  pdf.drawText(boxX + Math.max(8, (boxW - nameW) / 2), y + 101, nameTxt, {
    size: 8.3,
    bold: true,
    rgb: DEEP_BLUE,
  })
  const roleTxt = roleLabel.slice(0, 34)
  const roleW = estimateTextWidthPt(roleTxt, 7.1, true)
  pdf.drawText(boxX + Math.max(8, (boxW - roleW) / 2), y + 111, roleTxt, {
    size: 7.1,
    bold: true,
    rgb: POND_BLUE,
  })
  return y + blockH + 4
}

export async function buildCustomerInvoiceA4PdfBlob(
  invoice: CustomerInvoiceDto,
  options: {
    settings: PosBootstrapReceiptSettings | null
    fallbackFarmName: string
    paymentShareInfo: InvoicePaymentShareInfo
    logoUrl?: string | null
    signer?: SignerInfoDto | null
  },
): Promise<Blob> {
  const pdf = new MinimalVectorPdfBuilder(A4_WIDTH_PT, A4_HEIGHT_PT)
  const pageLimit = A4_HEIGHT_PT - 38
  const vendorName = options.settings?.farm_name || options.fallbackFarmName || 'Usaha Niatra'
  const vendorAddress =
    options.settings?.farm_address || 'Alamat usaha belum dilengkapi di Pengaturan Profil'
  const vendorPhone = options.settings?.store_whatsapp || '-'

  const isPaid = invoice.status === 'paid' || Number(invoice.remaining_amount) <= 0
  const isPartial = !isPaid && Number(invoice.paid_amount) > 0
  const statusLabel = isPaid ? 'LUNAS' : isPartial ? 'CICILAN / DP' : 'BELUM LUNAS'
  const resolvedLogoUrl = resolveOutletOrVendorLogoUrl({
    branchLogoUrl: options.logoUrl,
    tenantLogoUrl: options.settings?.logo_url,
  })
  const [logoRaster, qrisRaster] = await Promise.all([
    loadPdfLogoRaster(resolvedLogoUrl, options.logoUrl, options.settings?.logo_url),
    !isPaid && options.paymentShareInfo?.qrisImageUrl
      ? loadPdfRasterImage(resolveMediaUrl(options.paymentShareInfo.qrisImageUrl), 128, 128, 4)
      : Promise.resolve(null),
  ])

  let y = drawKopHeader(pdf, {
    badge: 'KUITANSI / TAGIHAN RESMI',
    vendorName,
    vendorAddress,
    vendorPhone,
    docNumber: invoice.invoice_no,
    dateLabel: `Tanggal: ${formatTanggalId(invoice.invoice_date)}`,
    statusLabel,
    statusAlert: !isPaid,
    logoRaster,
    qrValue: invoice.invoice_no,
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

  const summaryBottomY = drawSummaryAndNotes(
    pdf,
    y,
    summaryRows,
    infoLines,
    sanitizeUniversalFooterNote(
      options.settings?.receipt_footer_note,
      'Terima kasih atas kepercayaan Anda.',
    ),
    pageLimit,
  )

  await drawFormalSignatureSection(
    pdf,
    summaryBottomY,
    pageLimit,
    invoice.signer_info ?? options.signer,
    null,
    vendorName,
    {
      value: invoice.invoice_no,
      label: 'Scan ID Kuitansi',
      qrisRaster,
    },
    {
      docType: 'customer_invoice',
      docNumber: invoice.invoice_no,
      docPublicId: invoice.public_id,
      docDate: invoice.invoice_date,
    },
  )

  return pdf.toPdfBlob()
}

export async function buildPriceEstimateA4PdfBlob(
  estimate: PriceEstimateDto,
  options: {
    settings: PosBootstrapReceiptSettings | null
    fallbackFarmName: string
    logoUrl?: string | null
    signer?: SignerInfoDto | null
  },
): Promise<Blob> {
  const pdf = new MinimalVectorPdfBuilder(A4_WIDTH_PT, A4_HEIGHT_PT)
  const pageLimit = A4_HEIGHT_PT - 38
  const vendorName = options.settings?.farm_name || options.fallbackFarmName || 'Usaha Niatra'
  const vendorAddress =
    options.settings?.farm_address || 'Alamat usaha belum dilengkapi di Pengaturan Profil'
  const vendorPhone = options.settings?.store_whatsapp || '-'
  const resolvedLogoUrl = resolveOutletOrVendorLogoUrl({
    branchLogoUrl: options.logoUrl,
    tenantLogoUrl: options.settings?.logo_url,
  })
  const logoRaster = await loadPdfLogoRaster(resolvedLogoUrl)

  let y = drawKopHeader(pdf, {
    badge: 'PERKIRAAN HARGA (BUKAN BUKTI BAYAR)',
    vendorName,
    vendorAddress,
    vendorPhone,
    docNumber: estimate.estimate_no,
    dateLabel: `Tanggal: ${formatTanggalId(estimate.estimate_date)}`,
    statusLabel: estimate.status === 'converted' ? 'Sudah Jadi Kuitansi' : 'Penawaran',
    logoRaster,
    qrValue: estimate.estimate_no,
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

  const summaryBottomY = drawSummaryAndNotes(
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
    sanitizeUniversalFooterNote(
      options.settings?.receipt_footer_note,
      'Harga perkiraan dapat menyesuaikan kesepakatan akhir.',
    ),
    pageLimit,
  )

  await drawFormalSignatureSection(
    pdf,
    summaryBottomY,
    pageLimit,
    estimate.signer_info ?? options.signer,
    null,
    vendorName,
    null,
    {
      docType: 'price_estimate',
      docNumber: estimate.estimate_no,
      docPublicId: estimate.public_id,
      docDate: estimate.estimate_date,
    },
  )

  return pdf.toPdfBlob()
}

export async function buildPosReceiptA4PdfBlob(
  sale: CustomerPosSaleHistoryDto,
  customer: CustomerDto | null,
  fallbackLogoUrl?: string | null,
  signer?: SignerInfoDto | null,
): Promise<Blob> {
  const pdf = new MinimalVectorPdfBuilder(A4_WIDTH_PT, A4_HEIGHT_PT)
  const pageLimit = A4_HEIGHT_PT - 38
  const invoiceNo = sale.invoice_no || sale.invoice_number
  const vendorName = sale.vendor_info?.name || 'Usaha Niatra'
  const vendorAddress = sale.vendor_info?.address || 'Alamat usaha belum dilengkapi'
  const vendorPhone = sale.vendor_info?.whatsapp || sale.vendor_info?.phone || '-'
  const isPaid = sale.payment_status === 'paid' || Number(sale.remaining_debt || 0) <= 0
  const resolvedLogoUrl = resolveOutletOrVendorLogoUrl({
    branchLogoUrl: sale.vendor_info?.logo_url,
    fallbackLogoUrl,
  })
  const logoRaster = await loadPdfLogoRaster(resolvedLogoUrl)

  let y = drawKopHeader(pdf, {
    badge: 'KUITANSI / NOTA PENJUALAN RESMI',
    vendorName,
    vendorAddress,
    vendorPhone,
    docNumber: invoiceNo,
    dateLabel: `Tanggal: ${formatTanggalId(sale.sale_date || sale.transaction_date)}`,
    statusLabel: isPaid ? 'LUNAS' : 'BELUM LUNAS',
    statusAlert: !isPaid,
    logoRaster,
    qrValue: invoiceNo,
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

  const summaryBottomY = drawSummaryAndNotes(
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

  await drawFormalSignatureSection(
    pdf,
    summaryBottomY,
    pageLimit,
    sale.signer_info ?? signer,
    null,
    vendorName,
    null,
    {
      docType: 'pos_sale',
      docNumber: invoiceNo,
      docPublicId: sale.public_id,
      docDate: sale.transaction_date || sale.sale_date,
    },
  )

  return pdf.toPdfBlob()
}

export async function buildRecurringInvoiceA4PdfBlob(
  doc: RecurringInvoiceDocumentDto,
  fallbackLogoUrl?: string | null,
  signer?: SignerInfoDto | null,
): Promise<Blob> {
  const pdf = new MinimalVectorPdfBuilder(A4_WIDTH_PT, A4_HEIGHT_PT)
  const pageLimit = A4_HEIGHT_PT - 38
  const inv = doc.invoice
  const company = doc.company
  const isPaid = inv.status === 'paid'
  const resolvedLogoUrl = resolveOutletOrVendorLogoUrl({
    branchLogoUrl: company.logo_url,
    fallbackLogoUrl,
  })
  const logoRaster = await loadPdfLogoRaster(resolvedLogoUrl)

  let y = drawKopHeader(pdf, {
    badge: inv.invoice_type === 'income' ? 'TAGIHAN / INVOICE RESMI' : 'BUKTI PENGELUARAN',
    vendorName: company.farm_name || 'Usaha Niatra',
    vendorAddress: [company.address, company.city].filter(Boolean).join(', ') || '-',
    vendorPhone: company.whatsapp || '-',
    docNumber: inv.invoice_number,
    dateLabel: `Periode: ${inv.period_label}`,
    statusLabel: isPaid ? 'LUNAS' : 'BELUM LUNAS',
    statusAlert: !isPaid,
    logoRaster,
    qrValue: inv.invoice_number,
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

  const summaryBottomY = drawSummaryAndNotes(
    pdf,
    y,
    summaryRows,
    [`Terbilang: ${terbilangRupiah(inv.grand_total)}`, ...payInfoLines],
    sanitizeUniversalFooterNote(
      company.receipt_footer_note,
      'Dokumen diterbitkan secara elektronik oleh Niatra.',
    ),
    pageLimit,
  )

  await drawFormalSignatureSection(
    pdf,
    summaryBottomY,
    pageLimit,
    doc.signer_info ?? signer,
    company.city,
    company.farm_name,
    null,
    {
      docType: 'recurring_invoice',
      docNumber: inv.invoice_number,
      docPublicId: inv.public_id,
      docDate: inv.issue_date,
    },
  )

  return pdf.toPdfBlob()
}

export async function buildShippingLabelA5PdfBlob(
  sale: PosSaleDto,
  settings?: PosBootstrapReceiptSettings | null,
  fallbackLogoUrl?: string | null,
): Promise<Blob> {
  const pdf = new MinimalVectorPdfBuilder(A5_LANDSCAPE_WIDTH_PT, A5_LANDSCAPE_HEIGHT_PT)
  const txCode = sale.transaction_code || sale.invoice_no || sale.invoice_number
  const vendorName = sale.vendor_info?.name || settings?.farm_name || 'Usaha Niatra'
  const vendorAddress = sale.vendor_info?.address || settings?.farm_address || '-'
  const vendorPhone =
    sale.vendor_info?.whatsapp || sale.vendor_info?.phone || settings?.store_whatsapp || '-'
  const resolvedLogoUrl = resolveOutletOrVendorLogoUrl({
    branchLogoUrl: sale.vendor_info?.logo_url,
    tenantLogoUrl: settings?.logo_url,
    fallbackLogoUrl,
  })
  const logoRaster = await loadPdfLogoRaster(resolvedLogoUrl)

  let y = drawKopHeader(pdf, {
    badge: 'RESI PENGIRIMAN PAKET (A5)',
    vendorName,
    vendorAddress,
    vendorPhone,
    docNumber: txCode,
    dateLabel: `Tgl Kirim: ${formatTanggalId(sale.shipping_date || sale.sale_date)}`,
    statusLabel: sale.shipping_provider || 'Ekspedisi',
    logoRaster,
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

export async function buildCustomerReceivableA4PdfBlob(
  row: CustomerReceivableDetailRowDto,
  vendorInfo?: CustomerPosVendorInfoDto | null,
  fallbackLogoUrl?: string | null,
  signer?: SignerInfoDto | null,
): Promise<Blob> {
  const pdf = new MinimalVectorPdfBuilder(A4_WIDTH_PT, A4_HEIGHT_PT)
  const pageLimit = A4_HEIGHT_PT - 38
  const vendorName = vendorInfo?.name || 'Usaha Niatra'
  const vendorAddress = vendorInfo?.address || 'Alamat usaha belum diisi'
  const vendorPhone = vendorInfo?.whatsapp || vendorInfo?.phone || '-'
  const resolvedLogoUrl = resolveOutletOrVendorLogoUrl({
    branchLogoUrl: vendorInfo?.logo_url,
    fallbackLogoUrl,
  })
  const logoRaster = await loadPdfLogoRaster(resolvedLogoUrl)
  const refNo = row.unpaid_invoices[0]?.invoice_no || row.customer_public_id.slice(0, 8)

  let y = drawKopHeader(pdf, {
    badge: 'REKAP TAGIHAN PIUTANG PELANGGAN',
    vendorName,
    vendorAddress,
    vendorPhone,
    docNumber: refNo,
    dateLabel: `Status: ${row.collectibility_badge}`,
    statusLabel: row.collectibility_label,
    statusAlert: Number(row.total_debt || 0) > 0,
    logoRaster,
  })

  const custBoxH = 44
  pdf.drawRect(pdf.marginX, y, pdf.contentW, custBoxH, SOFT_BG, BORDER_COLOR, 0.7)
  pdf.drawText(
    pdf.marginX + 10,
    y + 15,
    `Pelanggan: ${row.name}${row.company_name ? ` (${row.company_name})` : ''}`,
    { size: 10, bold: true, rgb: DEEP_BLUE },
  )
  pdf.drawText(
    pdf.marginX + 10,
    y + 31,
    `WA/HP: ${row.phone || '-'}  |  Jatuh Tempo Terdekat: ${formatTanggalId(row.nearest_due_date)}`,
    { size: 8.5, rgb: TEXT_DARK },
  )
  y += custBoxH + 10

  y = drawItemsTable(
    pdf,
    y,
    row.unpaid_invoices.map((inv) => ({
      name: `${inv.invoice_no} (${formatTanggalId(inv.due_date)})`,
      notes: inv.items_summary.map((it) => `${it.item_name} (${it.qty} ${it.unit})`).join(', '),
      qtyText: `${inv.items_summary.length} item`,
      unitPriceText: formatRupiah(inv.paid_amount),
      subtotalText: formatRupiah(inv.remaining_debt),
    })),
    pageLimit,
  )

  const summaryBottomY = drawSummaryAndNotes(
    pdf,
    y,
    [
      { label: 'Total Belanja', value: formatRupiah(row.total_spent) },
      { label: 'Sudah Dibayar', value: formatRupiah(row.total_paid) },
      {
        label: 'TOTAL SISA HUTANG',
        value: formatRupiah(row.total_debt),
        bold: true,
        alert: Number(row.total_debt || 0) > 0,
      },
    ],
    [
      `Terbilang: ${terbilangRupiah(row.total_debt)}`,
      ...(row.address ? [`Alamat Pelanggan: ${row.address}`] : []),
    ],
    'Mohon konfirmasi pembayaran melalui rekening atau WhatsApp resmi kami.',
    pageLimit,
  )

  await drawFormalSignatureSection(
    pdf,
    summaryBottomY,
    pageLimit,
    signer,
    null,
    vendorName,
    null,
    {
      docType: 'receivable',
      docNumber: refNo,
      docPublicId: row.customer_public_id,
    },
  )

  return pdf.toPdfBlob()
}

export async function buildAiRecapA4PdfBlob(
  recap: AiRecapItemDto,
  fallbackVendorName = 'Usaha Niatra',
  fallbackLogoUrl?: string | null,
  signer?: SignerInfoDto | null,
): Promise<Blob> {
  const pdf = new MinimalVectorPdfBuilder(A4_WIDTH_PT, A4_HEIGHT_PT)
  const pageLimit = A4_HEIGHT_PT - 38
  const vendorName = recap.vendor_info?.name || fallbackVendorName || 'Usaha Niatra'
  const vendorAddress =
    [recap.vendor_info?.address, recap.vendor_info?.city].filter(Boolean).join(', ') ||
    'Alamat usaha belum dilengkapi'
  const vendorPhone = recap.vendor_info?.phone_wa || '-'
  const resolvedLogoUrl = resolveOutletOrVendorLogoUrl({
    branchLogoUrl: recap.vendor_info?.logo_url,
    fallbackLogoUrl,
  })
  const logoRaster = await loadPdfLogoRaster(resolvedLogoUrl)

  const isSpending = recap.recap_type === 'spending_expansion'
  let y = drawKopHeader(pdf, {
    badge: isSpending ? 'ANALISA BELANJA & EKSPANSI (AI)' : 'REKAPITULASI HARIAN (AI)',
    vendorName,
    vendorAddress,
    vendorPhone,
    docNumber: `AI-${recap.public_id.slice(0, 8).toUpperCase()}`,
    dateLabel: `Periode: ${formatTanggalId(recap.recap_date)}`,
    statusLabel: `Generate ke-${recap.run_sequence}`,
    logoRaster,
  })

  if (recap.summary_text) {
    const lines = wrapPdfText(recap.summary_text, pdf.contentW - 20, 8.8)
    const boxH = 22 + lines.length * 11
    pdf.drawRect(pdf.marginX, y, pdf.contentW, boxH, SOFT_BG, BORDER_COLOR, 0.7)
    pdf.drawText(pdf.marginX + 10, y + 14, 'RINGKASAN EKSEKUTIF:', {
      size: 8.5,
      bold: true,
      rgb: POND_BLUE,
    })
    let ly = y + 27
    for (const line of lines) {
      pdf.drawText(pdf.marginX + 10, ly, line, { size: 8.8, rgb: TEXT_DARK })
      ly += 11
    }
    y += boxH + 10
  }

  const insights = recap.insights_json
  const sections: Array<{ title: string; body: string }> = [
    { title: 'Analisa Penjualan', body: insights?.sales_insight || '' },
    { title: 'Analisa Arus Kas', body: insights?.cashflow_insight || '' },
    { title: 'Analisa Piutang Pelanggan', body: insights?.receivables_insight || '' },
    { title: 'Saran Praktis Petani / Owner', body: insights?.farmer_advice || '' },
  ].filter((sec) => Boolean(sec.body && sec.body.trim()))

  for (const sec of sections) {
    if (y > pageLimit - 55) {
      pdf.newPage()
      y = 28
    }
    pdf.drawRect(pdf.marginX, y, pdf.contentW, 18, DEEP_BLUE)
    pdf.drawText(pdf.marginX + 8, y + 12, sec.title.toUpperCase(), {
      size: 8.5,
      bold: true,
      rgb: WHITE,
    })
    y += 24
    for (const line of wrapPdfText(sec.body, pdf.contentW - 14, 8.8)) {
      if (y > pageLimit) {
        pdf.newPage()
        y = 28
      }
      pdf.drawText(pdf.marginX + 6, y + 8, line, { size: 8.8, rgb: TEXT_DARK })
      y += 11.5
    }
    y += 6
  }

  const printedNoteY = Math.min(y + 10, pageLimit)
  pdf.drawText(
    pdf.marginX,
    printedNoteY,
    `Dicetak pada: ${formatTanggalJamId(recap.created_at)} | Provider: ${(recap.provider_used || 'AI').toUpperCase()}`,
    { size: 8, rgb: TEXT_MUTED },
  )

  await drawFormalSignatureSection(
    pdf,
    printedNoteY + 8,
    pageLimit,
    recap.signer_info ?? signer,
    recap.vendor_info?.city,
    vendorName,
    null,
    {
      docType: 'ai_recap',
      docNumber: `AI-${recap.public_id.slice(0, 8).toUpperCase()}`,
      docPublicId: recap.public_id,
      docDate: recap.recap_date,
    },
  )

  return pdf.toPdfBlob()
}

export interface ProposalPdfVendorMeta {
  vendorName?: string
  vendorAddress?: string | null
  vendorPhone?: string | null
  logoUrl?: string | null
  branchName?: string | null
  pdfTemplate?: ProposalPdfTemplate | null
}

function resolveProposalPdfTemplate(raw?: string | null): ProposalPdfTemplate {
  if (
    raw === 'brosur_ilustrasi' ||
    raw === 'kedinasan' ||
    raw === 'masyarakat_umum' ||
    raw === 'informal'
  ) {
    return raw
  }
  return 'brosur_ilustrasi'
}

interface ProposalTemplateConfig {
  kopBadge: string
  heroEyebrow: string
  heroLeadText: string
  kpiLabel: string
  illustrationHeader: string
  whyTitle: string
  howTitle: string
  whatTitle: string
  reasonsTitle: string
  itemsSectionTitle: string
  totalLabel: string
  defaultClosingNote: string
  showMultiGraphicShowcase: boolean
  formalStyle: boolean
}

function getProposalTemplateConfig(
  tpl: ProposalPdfTemplate,
  recipientShort: string,
  proposalTitle: string,
): ProposalTemplateConfig {
  if (tpl === 'kedinasan') {
    return {
      kopBadge: 'SURAT PENAWARAN RESMI',
      heroEyebrow: 'PERIHAL & KEPADA YTH.',
      heroLeadText:
        'Dengan hormat, bersama surat ini kami sampaikan penawaran resmi pengadaan barang dan/atau jasa sesuai rincian terlampir.',
      kpiLabel: 'NILAI PENAWARAN RESMI',
      illustrationHeader: 'SKEMA PELAKSANAAN & PROPORSI ANGGARAN',
      whyTitle: 'I. LATAR BELAKANG & URGENSI (KENAPA)',
      howTitle: 'II. METODOLOGI & PELAKSANAAN (BAGAIMANA)',
      whatTitle: 'III. RUANG LINGKUP PAKET BARANG & JASA (APA)',
      reasonsTitle: 'IV. PERTIMBANGAN KELAYAKAN & MANFAAT KERJA SAMA',
      itemsSectionTitle: 'LAMPIRAN RINCIAN ANGGARAN BARANG & JASA',
      totalLabel: 'TOTAL NILAI ANGGARAN PENAWARAN',
      defaultClosingNote:
        'Demikian penawaran resmi ini kami sampaikan. Atas perhatian dan kerja sama Bapak/Ibu, kami ucapkan terima kasih.',
      showMultiGraphicShowcase: false,
      formalStyle: true,
    }
  }
  if (tpl === 'masyarakat_umum') {
    return {
      kopBadge: 'PENAWARAN UNTUK ANDA',
      heroEyebrow: 'PENAWARAN KHUSUS UNTUK:',
      heroLeadText: `Halo ${recipientShort}, berikut ringkasan penawaran "${proposalTitle}" yang jelas, praktis, dan transparan.`,
      kpiLabel: 'PERKIRAAN TOTAL BIAYA',
      illustrationHeader: 'GAMBARAN SINGKAT & ILUSTRASI PAKET',
      whyTitle: 'KENAPA PAKET INI PENTING UNTUK ANDA',
      howTitle: 'CARA PENGERJAAN & LAYANANNYA (BAGAIMANA)',
      whatTitle: 'APA SAJA YANG ANDA DAPATKAN',
      reasonsTitle: 'KENAPA PENAWARAN INI LAYAK DITERIMA',
      itemsSectionTitle: 'DAFTAR BARANG & JASA YANG DIDAPAT',
      totalLabel: 'TOTAL YANG PERLU DIBAYAR',
      defaultClosingNote:
        'Terima kasih atas kepercayaannya. Silakan hubungi kami lewat WhatsApp jika ingin bertanya atau menyesuaikan paket.',
      showMultiGraphicShowcase: true,
      formalStyle: false,
    }
  }
  if (tpl === 'informal') {
    return {
      kopBadge: 'PENAWARAN PRAKTIS & SANTAI',
      heroEyebrow: 'BUAT REKAN / MITRA:',
      heroLeadText: `Hai ${recipientShort}, ini rangkuman cepat paket "${proposalTitle}" — simpel, transparan, dan langsung siap jalan.`,
      kpiLabel: 'TOTAL PAKET HEMAT',
      illustrationHeader: 'ILUSTRASI SINGKAT PAKET & KEUNTUNGAN',
      whyTitle: 'KENAPA PAS BANGET BUAT KAMU',
      howTitle: 'CARA KERJANYA SIMPEL (BAGAIMANA)',
      whatTitle: 'ISI PAKETNYA APA SAJA',
      reasonsTitle: 'ALASAN UTAMA KENAPA LAYAK DIAMBIL',
      itemsSectionTitle: 'RINCIAN ITEM & JASA',
      totalLabel: 'TOTAL HARGA PAKET',
      defaultClosingNote:
        'Makasih banyak ya sudah meluangkan waktu! Kabari saja lewat WhatsApp kalau sudah cocok dan siap jalan.',
      showMultiGraphicShowcase: false,
      formalStyle: false,
    }
  }
  return {
    kopBadge: 'BROSUR PENAWARAN MODERN',
    heroEyebrow: 'PENAWARAN UNGGULAN KEPADA:',
    heroLeadText:
      'Solusi paket barang dan layanan terpadu dengan visualisasi manfaat, langkah kerja, dan rincian investasi transparan.',
    kpiLabel: 'TOTAL NILAI PENAWARAN',
    illustrationHeader: 'ILUSTRASI VISUAL PAKET, MANFAAT & ALUR SOLUSI',
    whyTitle: 'KENAPA (Latar Belakang & Urgensi Penawaran)',
    howTitle: 'BAGAIMANA (Langkah Kerja & Pelaksanaan)',
    whatTitle: 'APA (Ruang Lingkup Paket Barang & Jasa)',
    reasonsTitle: 'ALASAN RASIONAL & KEUNTUNGAN MENERIMA TAWARAN INI',
    itemsSectionTitle: 'RINCIAN ANGGARAN & PAKET ITEM',
    totalLabel: 'TOTAL INVESTASI / PENAWARAN',
    defaultClosingNote: 'Terima kasih atas perhatian dan kepercayaan Bapak/Ibu.',
    showMultiGraphicShowcase: true,
    formalStyle: false,
  }
}

function drawProposalShowcaseIllustrations(
  pdf: MinimalVectorPdfBuilder,
  x: number,
  y: number,
  w: number,
  goodsCount: number,
  serviceCount: number,
  goodsPct: number,
  servicePct: number,
): number {
  const cardGap = 10
  const cardW = (w - cardGap * 2) / 3
  const cardH = 66

  // Kartu Ilustrasi 1: Paket Barang (Ikon Kotak Produk Vektor)
  pdf.drawRect(x, y, cardW, cardH, [0.96, 0.99, 1], BORDER_COLOR, 0.7)
  pdf.drawCircle(x + 22, y + 24, 13, SOFT_BG, POND_BLUE, 0.9)
  pdf.drawRect(x + 15.5, y + 18.5, 13, 11, POND_BLUE)
  pdf.drawLine(x + 15.5, y + 22.5, x + 28.5, y + 22.5, WHITE, 0.9)
  pdf.drawText(x + 41, y + 19, 'PAKET BARANG', { size: 7.8, bold: true, rgb: DEEP_BLUE })
  pdf.drawText(x + 41, y + 31, `${goodsCount} Item (${goodsPct}%)`, {
    size: 8.6,
    bold: true,
    rgb: POND_BLUE,
  })
  pdf.drawText(x + 10, y + 48, 'Stok & spesifikasi terjamin', { size: 7.2, rgb: TEXT_MUTED })
  pdf.drawText(x + 10, y + 58, 'siap kirim ke lokasi Anda.', { size: 7.2, rgb: TEXT_MUTED })

  // Kartu Ilustrasi 2: Layanan / Jasa (Ikon Checklist Vektor)
  const c2x = x + cardW + cardGap
  pdf.drawRect(c2x, y, cardW, cardH, [0.96, 0.99, 1], BORDER_COLOR, 0.7)
  pdf.drawCircle(c2x + 22, y + 24, 13, SOFT_BG, AQUA_ACCENT, 1)
  pdf.drawRect(c2x + 16, y + 16.5, 12, 15, WHITE, DEEP_BLUE, 0.8)
  pdf.drawLine(c2x + 18.5, y + 21, c2x + 25.5, y + 21, POND_BLUE, 1)
  pdf.drawLine(c2x + 18.5, y + 24.5, c2x + 25.5, y + 24.5, AQUA_ACCENT, 1)
  pdf.drawLine(c2x + 18.5, y + 28, c2x + 24, y + 28, DEEP_BLUE, 1)
  pdf.drawText(c2x + 41, y + 19, 'LAYANAN / JASA', { size: 7.8, bold: true, rgb: DEEP_BLUE })
  pdf.drawText(c2x + 41, y + 31, `${serviceCount} Jasa (${servicePct}%)`, {
    size: 8.6,
    bold: true,
    rgb: POND_BLUE,
  })
  pdf.drawText(c2x + 10, y + 48, 'Pengerjaan rapi & pendampingan', { size: 7.2, rgb: TEXT_MUTED })
  pdf.drawText(c2x + 10, y + 58, 'oleh tenaga berpengalaman.', { size: 7.2, rgb: TEXT_MUTED })

  // Kartu Ilustrasi 3: Grafik Nilai & Manfaat (Bar Chart + Panah Naik Vektor)
  const c3x = c2x + cardW + cardGap
  pdf.drawRect(c3x, y, cardW, cardH, [0.96, 0.99, 1], BORDER_COLOR, 0.7)
  pdf.drawCircle(c3x + 22, y + 24, 13, SOFT_BG, DEEP_BLUE, 0.9)
  pdf.drawRect(c3x + 14.5, y + 26, 3.5, 5, AQUA_ACCENT)
  pdf.drawRect(c3x + 20, y + 22.5, 3.5, 8.5, POND_BLUE)
  pdf.drawRect(c3x + 25.5, y + 18, 3.5, 13, DEEP_BLUE)
  pdf.drawLine(c3x + 14.5, y + 22, c3x + 27, y + 15.5, POND_BLUE, 0.9)
  pdf.drawText(c3x + 41, y + 19, 'NILAI TAMBAH', { size: 7.8, bold: true, rgb: DEEP_BLUE })
  pdf.drawText(c3x + 41, y + 31, 'Efisien & Siap Jalan', {
    size: 8.2,
    bold: true,
    rgb: POND_BLUE,
  })
  pdf.drawText(c3x + 10, y + 48, 'Hemat biaya koordinasi &', { size: 7.2, rgb: TEXT_MUTED })
  pdf.drawText(c3x + 10, y + 58, 'hasil mudah dipantau.', { size: 7.2, rgb: TEXT_MUTED })

  return cardH + 8
}

function drawProposalNarrativeCard(
  pdf: MinimalVectorPdfBuilder,
  yStart: number,
  pageLimit: number,
  title: string,
  body: string,
  accentRgb: RgbTuple,
): number {
  const cleanBody = (body || '').trim()
  if (!cleanBody) return yStart

  const x = pdf.marginX
  const w = pdf.contentW
  const textMaxW = w - 26
  const paragraphs = cleanBody
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
  const wrappedLines: string[] = []
  for (const para of paragraphs) {
    wrappedLines.push(...wrapPdfText(para, textMaxW, 8.7))
  }
  const bodyLines = wrappedLines.slice(0, 14)
  const cardH = 30 + bodyLines.length * 12 + 8

  let y = yStart
  if (y + cardH > pageLimit) {
    pdf.newPage()
    y = 28
  }

  pdf.drawRect(x, y, w, cardH, WHITE, BORDER_COLOR, 0.7)
  pdf.drawRect(x, y, 4, cardH, accentRgb)
  pdf.drawRect(x + 4, y, w - 4, 20, SOFT_BG)
  pdf.drawText(x + 12, y + 13.5, title, {
    size: 9.2,
    bold: true,
    rgb: DEEP_BLUE,
  })

  let lineY = y + 32
  for (const line of bodyLines) {
    pdf.drawText(x + 12, lineY, line, {
      size: 8.7,
      rgb: TEXT_DARK,
    })
    lineY += 12
  }

  return y + cardH + 10
}

export async function buildProposalA4PdfBlob(
  proposal: ProposalResponseDto,
  meta?: ProposalPdfVendorMeta,
): Promise<Blob> {
  const pdf = new MinimalVectorPdfBuilder(A4_WIDTH_PT, A4_HEIGHT_PT)
  const pageLimit = A4_HEIGHT_PT - 38
  const vendorName = (meta?.vendorName || '').trim() || 'Usaha Niatra'
  const vendorAddress = (meta?.vendorAddress || '').trim() || 'Alamat usaha'
  const vendorPhone = (meta?.vendorPhone || '').trim() || '-'
  const resolvedLogoUrl = resolveOutletOrVendorLogoUrl({
    branchLogoUrl: meta?.logoUrl,
    fallbackLogoUrl: meta?.logoUrl,
  })
  const logoRaster = await loadPdfLogoRaster(resolvedLogoUrl)

  const pdfTemplate = resolveProposalPdfTemplate(
    meta?.pdfTemplate ?? proposal.pdf_template,
  )
  const recipientShort =
    (proposal.recipient_name || proposal.recipient_company || '').trim() ||
    'Mitra Usaha'
  const tplCfg = getProposalTemplateConfig(
    pdfTemplate,
    recipientShort,
    proposal.title || 'Penawaran Usaha',
  )

  const statusText =
    PROPOSAL_STATUS_LABELS[proposal.status as ProposalStatus] ||
    String(proposal.status || 'Draf').toUpperCase()
  const dateInfo = proposal.valid_until
    ? `Tanggal: ${formatTanggalId(proposal.proposal_date)} · Berlaku s/d ${formatTanggalId(proposal.valid_until)}`
    : `Tanggal: ${formatTanggalId(proposal.proposal_date)}`

  let y = drawKopHeader(pdf, {
    badge: tplCfg.kopBadge,
    vendorName,
    vendorAddress,
    vendorPhone,
    docNumber: proposal.proposal_no || 'PRP-DRAF',
    dateLabel: dateInfo,
    statusLabel: statusText,
    statusAlert: false,
    logoRaster,
  })

  // 1. Hero Box: Judul Proposal, Penerima & Ringkasan Nilai (menyesuaikan template terpilih)
  const heroX = pdf.marginX
  const heroW = pdf.contentW
  const titleLines = wrapPdfText(
    proposal.title || 'Proposal Penawaran Kerja Sama',
    heroW * 0.58,
    12,
    true,
  ).slice(0, 2)
  const recipientDisplay =
    [
      proposal.recipient_company || null,
      proposal.recipient_name ? `u.p. ${proposal.recipient_name}` : null,
    ]
      .filter(Boolean)
      .join(' — ') || 'Calon Mitra / Pelanggan'
  const recipientLines = wrapPdfText(recipientDisplay, heroW * 0.58, 8.7).slice(0, 2)
  const leadLines = wrapPdfText(tplCfg.heroLeadText, heroW * 0.58, 8.1).slice(0, 2)
  const heroH = Math.max(
    88,
    30 + titleLines.length * 14 + recipientLines.length * 11 + leadLines.length * 10.5 + 18,
  )

  pdf.drawRect(heroX, y, heroW, heroH, tplCfg.formalStyle ? WHITE : SOFT_BG, BORDER_COLOR, 0.85)
  pdf.drawRect(heroX, y, 4.5, heroH, tplCfg.formalStyle ? DEEP_BLUE : POND_BLUE)
  pdf.drawText(heroX + 12, y + 14, tplCfg.heroEyebrow, {
    size: 7.8,
    bold: true,
    rgb: tplCfg.formalStyle ? DEEP_BLUE : POND_BLUE,
  })

  let heroTextY = y + 28
  for (const tl of titleLines) {
    pdf.drawText(heroX + 12, heroTextY, tl, {
      size: 12,
      bold: true,
      rgb: DEEP_BLUE,
    })
    heroTextY += 14
  }
  for (const rl of recipientLines) {
    pdf.drawText(heroX + 12, heroTextY, rl, {
      size: 8.7,
      bold: true,
      rgb: TEXT_DARK,
    })
    heroTextY += 11
  }
  for (const ll of leadLines) {
    pdf.drawText(heroX + 12, heroTextY, ll, {
      size: 8.1,
      rgb: TEXT_MUTED,
    })
    heroTextY += 10.5
  }
  const extraMeta = [
    tplCfg.formalStyle ? 'Lampiran: 1 Berkas Penawaran' : null,
    proposal.recipient_whatsapp ? `WA: ${proposal.recipient_whatsapp}` : null,
    meta?.branchName ? `Outlet: ${meta.branchName}` : null,
  ]
    .filter(Boolean)
    .join('  |  ')
  if (extraMeta) {
    pdf.drawText(heroX + 12, y + heroH - 8, extraMeta, {
      size: 7.8,
      rgb: TEXT_MUTED,
    })
  }

  // Right KPI Summary box inside Hero
  const valueBoxW = 165
  const valueBoxX = heroX + heroW - valueBoxW - 10
  const valueBoxY = y + 10
  const valueBoxH = heroH - 20
  pdf.drawRect(
    valueBoxX,
    valueBoxY,
    valueBoxW,
    valueBoxH,
    tplCfg.formalStyle ? SOFT_BG : WHITE,
    tplCfg.formalStyle ? DEEP_BLUE : AQUA_ACCENT,
    0.9,
  )
  pdf.drawText(valueBoxX + valueBoxW - 10, valueBoxY + 15, tplCfg.kpiLabel, {
    size: 7.4,
    bold: true,
    rgb: TEXT_MUTED,
    align: 'right',
  })
  pdf.drawText(valueBoxX + valueBoxW - 10, valueBoxY + 34, formatRupiah(proposal.total_amount), {
    size: 12.5,
    bold: true,
    rgb: POND_BLUE,
    align: 'right',
  })
  const goodsItems = (proposal.items || []).filter((it) => it.item_type === 'goods')
  const serviceItems = (proposal.items || []).filter((it) => it.item_type === 'service')
  pdf.drawText(
    valueBoxX + valueBoxW - 10,
    valueBoxY + valueBoxH - 9,
    `${goodsItems.length} Barang  ·  ${serviceItems.length} Jasa`,
    {
      size: 8,
      bold: true,
      rgb: DEEP_BLUE,
      align: 'right',
    },
  )

  y += heroH + 12

  // 2. Ilustrasi Visual Paket & Konsep Penawaran (banyak gambar ilustrasi untuk Brosur & Masyarakat Umum)
  const illusClean = (proposal.illustration_summary || '').trim()
  const illusLines = illusClean
    ? wrapPdfText(illusClean, heroW - 24, 8.6).slice(0, 8)
    : ['Paket penawaran memadukan pengadaan barang dan layanan terintegrasi siap pakai.']
  const goodsTotal = goodsItems.reduce((acc, it) => acc + Number(it.subtotal || 0), 0)
  const serviceTotal = serviceItems.reduce((acc, it) => acc + Number(it.subtotal || 0), 0)
  const itemSum = goodsTotal + serviceTotal
  const goodsPct = itemSum > 0 ? Math.round((goodsTotal / itemSum) * 100) : 0
  const servicePct = itemSum > 0 ? Math.max(0, 100 - goodsPct) : 0

  const showcaseH = tplCfg.showMultiGraphicShowcase ? 74 : 0
  const diagramH = 92
  const illusCardH = 26 + showcaseH + diagramH + 10 + illusLines.length * 12 + 12
  if (y + illusCardH > pageLimit) {
    pdf.newPage()
    y = 28
  }

  pdf.drawRect(heroX, y, heroW, illusCardH, WHITE, BORDER_COLOR, 0.8)
  pdf.drawRect(heroX, y, heroW, 22, DEEP_BLUE)
  pdf.drawText(heroX + 10, y + 14.5, tplCfg.illustrationHeader, {
    size: 9,
    bold: true,
    rgb: WHITE,
  })

  let contentYInsideCard = y + 28
  if (tplCfg.showMultiGraphicShowcase) {
    const usedH = drawProposalShowcaseIllustrations(
      pdf,
      heroX + 10,
      contentYInsideCard,
      heroW - 20,
      goodsItems.length,
      serviceItems.length,
      goodsPct,
      servicePct,
    )
    contentYInsideCard += usedH
  }

  // Graphic Diagram Canvas inside card
  const diagX = heroX + 10
  const diagY = contentYInsideCard
  const diagW = heroW - 20
  pdf.drawRect(diagX, diagY, diagW, diagramH, [0.975, 0.992, 1], BORDER_COLOR, 0.6)

  const stepW = (diagW - 44) / 3
  const stepSpecs: Array<{
    num: string
    title: string
    sub: string
    rgb: RgbTuple
  }> = [
    {
      num: '1',
      title: tplCfg.formalStyle ? 'IDENTIFIKASI' : 'KEBUTUHAN JELAS',
      sub: tplCfg.formalStyle
        ? 'Pemetaan kebutuhan resmi'
        : 'Analisis target & kesiapan kerja',
      rgb: POND_BLUE,
    },
    {
      num: '2',
      title: tplCfg.formalStyle ? 'IMPLEMENTASI' : 'PAKET TERPADU',
      sub: `${goodsItems.length} Barang & ${serviceItems.length} Layanan`,
      rgb: AQUA_ACCENT,
    },
    {
      num: '3',
      title: tplCfg.formalStyle ? 'PENYERAHAN HASIL' : 'HASIL TERUKUR',
      sub: tplCfg.formalStyle
        ? 'Serah terima tertib & terukur'
        : 'Implementasi rapi & hemat waktu',
      rgb: DEEP_BLUE,
    },
  ]

  stepSpecs.forEach((step, idx) => {
    const sx = diagX + 8 + idx * (stepW + 14)
    const sy = diagY + 8
    pdf.drawRect(sx, sy, stepW, 48, WHITE, step.rgb, 0.9)
    pdf.drawCircle(sx + 16, sy + 24, 9.5, step.rgb)
    pdf.drawText(sx + 13.5, sy + 27.5, step.num, {
      size: 9.5,
      bold: true,
      rgb: idx === 1 ? DEEP_BLUE : WHITE,
    })
    pdf.drawText(sx + 30, sy + 18, step.title, {
      size: 8.1,
      bold: true,
      rgb: DEEP_BLUE,
    })
    const subLines = wrapPdfText(step.sub, stepW - 36, 7.3).slice(0, 2)
    let subY = sy + 29
    for (const sl of subLines) {
      pdf.drawText(sx + 30, subY, sl, { size: 7.3, rgb: TEXT_MUTED })
      subY += 9.5
    }
    if (idx < 2) {
      const ax1 = sx + stepW + 2
      const ax2 = sx + stepW + 12
      const ay = sy + 24
      pdf.drawLine(ax1, ay, ax2, ay, POND_BLUE, 1.3)
      pdf.drawLine(ax2 - 3.5, ay - 3, ax2, ay, POND_BLUE, 1.3)
      pdf.drawLine(ax2 - 3.5, ay + 3, ax2, ay, POND_BLUE, 1.3)
    }
  })

  // Visual stacked composition bar (Barang vs Jasa)
  const barX = diagX + 10
  const barY = diagY + 67
  const barW = diagW - 20
  const barH = 10
  pdf.drawText(
    barX,
    barY - 3,
    `Komposisi Nilai:  Barang ${goodsPct}% (${formatRupiah(goodsTotal)})   |   Jasa ${servicePct}% (${formatRupiah(serviceTotal)})`,
    { size: 7.6, bold: true, rgb: DEEP_BLUE },
  )
  pdf.drawRect(barX, barY, barW, barH, SOFT_BG, BORDER_COLOR, 0.5)
  if (goodsTotal > 0) {
    const gw = Math.max(4, (barW * goodsPct) / 100)
    pdf.drawRect(barX, barY, gw, barH, POND_BLUE)
  }
  if (serviceTotal > 0) {
    const gw = goodsTotal > 0 ? Math.max(0, (barW * goodsPct) / 100) : 0
    const sw = Math.max(4, barW - gw)
    pdf.drawRect(barX + gw, barY, sw, barH, AQUA_ACCENT)
  }

  let illusTextY = diagY + diagramH + 14
  for (const il of illusLines) {
    pdf.drawText(heroX + 12, illusTextY, il, { size: 8.6, rgb: TEXT_DARK })
    illusTextY += 12
  }

  y += illusCardH + 10

  // 3. Narasi Kenapa / Bagaimana / Apa (Diedit bebas oleh user)
  y = drawProposalNarrativeCard(
    pdf,
    y,
    pageLimit,
    tplCfg.whyTitle,
    proposal.why_text || '',
    POND_BLUE,
  )
  y = drawProposalNarrativeCard(
    pdf,
    y,
    pageLimit,
    tplCfg.howTitle,
    proposal.how_text || '',
    AQUA_ACCENT,
  )
  y = drawProposalNarrativeCard(
    pdf,
    y,
    pageLimit,
    tplCfg.whatTitle,
    proposal.what_text || '',
    DEEP_BLUE,
  )

  // 4. Alasan Masuk Akal Menerima Tawaran
  const cleanReasons = (proposal.acceptance_reasons || []).map((r) => r.trim()).filter(Boolean)
  if (cleanReasons.length > 0) {
    const wrappedReasons: string[] = []
    cleanReasons.forEach((reason, idx) => {
      const lines = wrapPdfText(`${idx + 1}. ${reason}`, heroW - 26, 8.6)
      wrappedReasons.push(...lines.slice(0, 3))
    })
    const reasonCardH = 30 + wrappedReasons.length * 12 + 8
    if (y + reasonCardH > pageLimit) {
      pdf.newPage()
      y = 28
    }
    pdf.drawRect(heroX, y, heroW, reasonCardH, SOFT_BG, AQUA_ACCENT, 0.9)
    pdf.drawRect(heroX, y, 4, reasonCardH, AQUA_ACCENT)
    pdf.drawText(heroX + 12, y + 14, tplCfg.reasonsTitle, {
      size: 9.2,
      bold: true,
      rgb: DEEP_BLUE,
    })
    let ry = y + 29
    for (const rl of wrappedReasons) {
      pdf.drawText(heroX + 12, ry, rl, { size: 8.6, rgb: TEXT_DARK })
      ry += 12
    }
    y += reasonCardH + 10
  }

  // 5. Tabel Rincian Barang & Jasa
  const tableItems: GenericPdfLineItem[] = (proposal.items || []).map((it) => ({
    name: `[${it.item_type === 'service' ? 'Jasa' : 'Barang'}] ${it.item_name}`,
    notes: it.description,
    qtyText: `${Number(it.qty).toLocaleString('id-ID')} ${it.unit}`,
    unitPriceText: formatRupiah(it.unit_price),
    subtotalText: formatRupiah(it.subtotal),
  }))

  if (tableItems.length > 0) {
    if (y + 62 > pageLimit) {
      pdf.newPage()
      y = 28
    }
    pdf.drawText(heroX, y + 8, tplCfg.itemsSectionTitle, {
      size: 9.5,
      bold: true,
      rgb: DEEP_BLUE,
    })
    y = drawItemsTable(pdf, y + 14, tableItems, pageLimit)
  }

  // 6. Total Penawaran & Catatan Penutup Universal (Tanpa TTD / Tanpa catatan ikan)
  const cleanClosingNote = sanitizeUniversalFooterNote(
    proposal.closing_notes,
    tplCfg.defaultClosingNote,
  )
  const closingLines = wrapPdfText(cleanClosingNote, heroW - 24, 8.5).slice(0, 3)
  const footerBoxH = 56 + closingLines.length * 11
  if (y + footerBoxH > pageLimit) {
    pdf.newPage()
    y = 28
  }

  pdf.drawRect(heroX, y, heroW, 38, SOFT_BG, POND_BLUE, 0.9)
  pdf.drawText(heroX + 12, y + 15, tplCfg.totalLabel, {
    size: 8.5,
    bold: true,
    rgb: DEEP_BLUE,
  })
  pdf.drawText(heroX + 12, y + 29, `Terbilang: ${terbilangRupiah(proposal.total_amount)}`, {
    size: 8,
    rgb: TEXT_MUTED,
  })
  pdf.drawText(heroX + heroW - 12, y + 24, formatRupiah(proposal.total_amount), {
    size: 13.5,
    bold: true,
    rgb: POND_BLUE,
    align: 'right',
  })

  let noteY = y + 52
  for (const cl of closingLines) {
    pdf.drawText(heroX, noteY, cl, { size: 8.5, rgb: TEXT_DARK })
    noteY += 11
  }

  return pdf.toPdfBlob()
}
