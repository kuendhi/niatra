import { isAndroidHybridApp, sendReceiptToAndroidPrinter } from './androidBridge'
import { detectBarcodeFormatClient, formatBarcodeLabel } from './barcodeFormat'
import { buildCode128SvgModel, buildQrSvgModel } from './barcodeQrSvg'
import { formatRupiah } from './formatters'

export type BarcodeLabelSize = '50x30' | '40x20' | '58mm'

export interface BarcodeLabelPrintItem {
  itemName: string
  codeValue: string
  barcodeFormat?: string | null
  category?: string
  sellPrice?: string | number | null
  unitLabel?: string
  copies?: number
  labelSize?: BarcodeLabelSize
}

export interface BarcodeLabelPrintResult {
  success: boolean
  mode: 'web_bluetooth' | 'android_bluetooth' | 'system_dialog'
  usedFallback: boolean
  deviceName?: string
  message: string
}

interface BleGattCharacteristic {
  properties?: { write?: boolean; writeWithoutResponse?: boolean }
  writeValueWithResponse?: (data: BufferSource) => Promise<void>
  writeValueWithoutResponse?: (data: BufferSource) => Promise<void>
  writeValue?: (data: BufferSource) => Promise<void>
}

interface BleGattService {
  getCharacteristics?: () => Promise<BleGattCharacteristic[]>
}

interface BleGattServer {
  connected?: boolean
  connect: () => Promise<BleGattServer>
  disconnect?: () => void
  getPrimaryServices?: () => Promise<BleGattService[]>
}

interface BleDevice {
  name?: string
  gatt?: BleGattServer
}

interface NavigatorWithBluetooth {
  bluetooth?: {
    requestDevice: (options: {
      acceptAllDevices?: boolean
      filters?: Array<{ services?: Array<string | number>; namePrefix?: string }>
      optionalServices?: Array<string | number>
    }) => Promise<BleDevice>
  }
}

const COMMON_THERMAL_BLE_SERVICES: Array<string | number> = [
  '000018f0-0000-1000-8000-00805f9b34fb',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455',
  '0000ff00-0000-1000-8000-00805f9b34fb',
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
  0x18f0,
  0xff00,
]

function escapeHtml(raw: string): string {
  return (raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function getLabelCssDimensions(size: BarcodeLabelSize): {
  pageRule: string
  widthMm: string
  heightMm: string
  paddingMm: string
  svgMaxH: string
  titleSize: string
} {
  if (size === '40x20') {
    return {
      pageRule: '40mm 20mm',
      widthMm: '38mm',
      heightMm: '18.5mm',
      paddingMm: '1mm',
      svgMaxH: '8.5mm',
      titleSize: '7.5pt',
    }
  }
  if (size === '58mm') {
    return {
      pageRule: '58mm auto',
      widthMm: '48mm',
      heightMm: 'auto',
      paddingMm: '2mm',
      svgMaxH: '13mm',
      titleSize: '9pt',
    }
  }
  return {
    pageRule: '50mm 30mm',
    widthMm: '48mm',
    heightMm: '28mm',
    paddingMm: '1.5mm',
    svgMaxH: '11.5mm',
    titleSize: '8.5pt',
  }
}

export function detectBarcodePrintCapabilities(): {
  hasWebBluetooth: boolean
  isAndroidHybrid: boolean
} {
  const nav = (typeof navigator !== 'undefined' ? navigator : {}) as NavigatorWithBluetooth
  return {
    hasWebBluetooth: Boolean(nav.bluetooth && typeof nav.bluetooth.requestDevice === 'function'),
    isAndroidHybrid: isAndroidHybridApp(),
  }
}

export function buildBarcodeLabelPrintHtml(payload: BarcodeLabelPrintItem): string {
  const cleanCode = (payload.codeValue || '').trim() || 'NIATRA'
  const resolvedFmt = detectBarcodeFormatClient(cleanCode, payload.barcodeFormat || undefined)
  const isQr = resolvedFmt === 'QR'
  const copies = Math.max(1, Math.min(50, Math.round(Number(payload.copies || 1))))
  const size = payload.labelSize || '50x30'
  const dims = getLabelCssDimensions(size)
  const sellNum = Number(payload.sellPrice || 0)
  const sellText = Number.isFinite(sellNum) && sellNum > 0 ? formatRupiah(sellNum) : ''
  const unitText = (payload.unitLabel || '').trim()

  let svgMarkup = ''
  if (isQr) {
    const qr = buildQrSvgModel(cleanCode)
    svgMarkup = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${qr.size} ${qr.size}" class="barcode-svg qr-svg" shape-rendering="crispEdges"><rect width="${qr.size}" height="${qr.size}" fill="#FFFFFF"/><path d="${qr.pathData}" fill="#000000"/></svg>`
  } else {
    const bar = buildCode128SvgModel(cleanCode)
    svgMarkup = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${bar.totalWidth} 40" preserveAspectRatio="none" class="barcode-svg" shape-rendering="crispEdges"><rect width="${bar.totalWidth}" height="40" fill="#FFFFFF"/><path d="${bar.pathData}" fill="#000000"/></svg>`
  }

  const labelBlocks: string[] = []
  for (let i = 0; i < copies; i += 1) {
    labelBlocks.push(`
      <section class="label-card">
        <div class="label-title">${escapeHtml(payload.itemName)}</div>
        <div class="label-code-wrap">${svgMarkup}</div>
        <div class="label-code-text">${escapeHtml(cleanCode)} · ${escapeHtml(formatBarcodeLabel(resolvedFmt))}</div>
        ${
          sellText || payload.category
            ? `<div class="label-foot"><span>${escapeHtml(sellText || payload.category || '')}</span><span>${escapeHtml(unitText)}</span></div>`
            : ''
        }
      </section>
    `)
  }

  return `<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <title>Label Barcode — ${escapeHtml(payload.itemName)}</title>
  <style>
    @page { size: ${dims.pageRule}; margin: 0; }
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; background: #fff; color: #0B2A3F; font-family: Arial, Helvetica, sans-serif; }
    .sheet { display: flex; flex-direction: column; align-items: center; }
    .label-card {
      width: ${dims.widthMm};
      min-height: ${dims.heightMm};
      padding: ${dims.paddingMm};
      border: 0.2mm dashed #CBD5E1;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      align-items: center;
      text-align: center;
      page-break-after: always;
      break-after: page;
    }
    .label-card:last-child { page-break-after: auto; break-after: auto; }
    .label-title {
      width: 100%;
      font-size: ${dims.titleSize};
      font-weight: 800;
      line-height: 1.15;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      color: #000000;
    }
    .label-code-wrap { width: 100%; display: flex; justify-content: center; align-items: center; margin: 0.8mm 0; }
    .barcode-svg { width: 92%; height: ${dims.svgMaxH}; display: block; }
    .qr-svg { width: ${dims.svgMaxH}; height: ${dims.svgMaxH}; }
    .label-code-text { font-size: 6.5pt; font-weight: 700; letter-spacing: 0.3px; color: #000000; line-height: 1.1; }
    .label-foot { width: 100%; display: flex; justify-content: space-between; font-size: 7pt; font-weight: 700; color: #000000; margin-top: 0.5mm; }
    @media print {
      .label-card { border: none; }
    }
  </style>
</head>
<body>
  <main class="sheet">${labelBlocks.join('')}</main>
</body>
</html>`
}

export async function printBarcodeLabelsSystemDialog(
  payload: BarcodeLabelPrintItem,
): Promise<BarcodeLabelPrintResult> {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return {
      success: false,
      mode: 'system_dialog',
      usedFallback: false,
      message: 'Lingkungan browser tidak mendukung dialog cetak.',
    }
  }

  const html = buildBarcodeLabelPrintHtml(payload)
  const iframe = document.createElement('iframe')
  iframe.setAttribute('aria-hidden', 'true')
  iframe.style.position = 'fixed'
  iframe.style.right = '0'
  iframe.style.bottom = '0'
  iframe.style.width = '1px'
  iframe.style.height = '1px'
  iframe.style.border = '0'
  iframe.style.opacity = '0'
  document.body.appendChild(iframe)

  const cleanup = () => {
    window.setTimeout(() => {
      if (iframe.parentNode) {
        iframe.parentNode.removeChild(iframe)
      }
    }, 1500)
  }

  try {
    const win = iframe.contentWindow
    const doc = iframe.contentDocument || win?.document
    if (!win || !doc) {
      cleanup()
      const popup = window.open('', '_blank', 'width=420,height=420')
      if (!popup) {
        return {
          success: false,
          mode: 'system_dialog',
          usedFallback: false,
          message: 'Pop-up cetak diblokir browser. Izinkan pop-up lalu coba lagi.',
        }
      }
      popup.document.open()
      popup.document.write(html)
      popup.document.close()
      popup.focus()
      popup.print()
      return {
        success: true,
        mode: 'system_dialog',
        usedFallback: false,
        message: `Dialog cetak label (${payload.copies ?? 1}x) dibuka. Pilih printer Thermal / USB Anda.`,
      }
    }

    doc.open()
    doc.write(html)
    doc.close()
    await new Promise<void>((resolve) => window.setTimeout(resolve, 120))
    win.focus()
    win.print()
    cleanup()
    return {
      success: true,
      mode: 'system_dialog',
      usedFallback: false,
      message: `Dialog cetak label (${payload.copies ?? 1}x) siap. Pilih printer Thermal / USB Anda.`,
    }
  } catch {
    cleanup()
    return {
      success: false,
      mode: 'system_dialog',
      usedFallback: false,
      message: 'Gagal membuka dialog cetak sistem. Pastikan printer USB/Thermal aktif.',
    }
  }
}

function encodeAsciiBytes(text: string): number[] {
  const bytes: number[] = []
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i)
    bytes.push(code >= 32 && code <= 126 ? code : 45)
  }
  return bytes
}

function buildEscPosBarcodeBuffer(payload: BarcodeLabelPrintItem): Uint8Array {
  const cleanCode = ((payload.codeValue || '').trim() || 'NIATRA').slice(0, 32)
  const resolvedFmt = detectBarcodeFormatClient(cleanCode, payload.barcodeFormat || undefined)
  const copies = Math.max(1, Math.min(50, Math.round(Number(payload.copies || 1))))
  const sellNum = Number(payload.sellPrice || 0)
  const sellText = Number.isFinite(sellNum) && sellNum > 0 ? formatRupiah(sellNum) : ''

  const out: number[] = []
  for (let copyIdx = 0; copyIdx < copies; copyIdx += 1) {
    // ESC @ Init + ESC a 1 Center
    out.push(0x1b, 0x40, 0x1b, 0x61, 0x01)
    // Nama item tebal
    out.push(0x1b, 0x45, 0x01)
    out.push(...encodeAsciiBytes(payload.itemName.slice(0, 30)), 0x0a)
    out.push(0x1b, 0x45, 0x00)

    if (resolvedFmt === 'QR') {
      // ESC/POS QR Code: GS ( k model + size + store + print
      const qrData = encodeAsciiBytes(cleanCode)
      const storeLen = qrData.length + 3
      const pL = storeLen & 0xff
      const pH = (storeLen >> 8) & 0xff
      out.push(0x1d, 0x28, 0x6b, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00)
      out.push(0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x43, 0x05)
      out.push(0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x45, 0x30)
      out.push(0x1d, 0x28, 0x6b, pL, pH, 0x31, 0x50, 0x30, ...qrData)
      out.push(0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x51, 0x30, 0x0a)
    } else {
      // ESC/POS Code 128B: GS h 56, GS w 2, GS H 2 (HRI below), GS k 73 len {B + data
      const codeBytes = [0x7b, 0x42, ...encodeAsciiBytes(cleanCode)]
      out.push(0x1d, 0x68, 56, 0x1d, 0x77, 2, 0x1d, 0x48, 2)
      out.push(0x1d, 0x6b, 73, codeBytes.length, ...codeBytes, 0x0a)
    }

    if (sellText) {
      out.push(...encodeAsciiBytes(sellText), 0x0a)
    }
    out.push(...encodeAsciiBytes('--------------------------------'), 0x0a, 0x0a)
  }
  return new Uint8Array(out)
}

export async function printBarcodeLabelsBluetooth(
  payload: BarcodeLabelPrintItem,
): Promise<BarcodeLabelPrintResult> {
  const cleanCode = (payload.codeValue || '').trim() || 'NIATRA'
  const copies = Math.max(1, Math.min(50, Math.round(Number(payload.copies || 1))))

  // 1. Jika di Aplikasi Android Hybrid Niatra -> cetak langsung via bridge Bluetooth native bila siap
  if (isAndroidHybridApp()) {
    const sellNum = Number(payload.sellPrice || 0)
    const sellText = Number.isFinite(sellNum) && sellNum > 0 ? formatRupiah(sellNum) : 'Rp -'
    const res = await sendReceiptToAndroidPrinter({
      paperSize: '58mm',
      farmName: `LABEL BARCODE (${copies}x)`,
      farmAddress: payload.category || 'Stok Gudang',
      storeWhatsapp: null,
      headerNote: `Scan POS: ${cleanCode}`,
      footerNote: `Kode: ${cleanCode}`,
      sale: {
        invoice_number: cleanCode,
        sale_date: new Date().toISOString(),
        customer_name: payload.category || 'Stok Gudang',
        payment_method: 'Barcode Label',
        payment_status: 'paid',
        subtotal_sales: sellText,
        discount_amount: 'Rp 0',
        packing_fee: 'Rp 0',
        tax_amount: 'Rp 0',
        shipping_fee: 'Rp 0',
        grand_total: sellText,
        paid_amount: sellText,
        remaining_debt: 'Rp 0',
        items: [
          {
            item_name: `${payload.itemName} [${cleanCode}]`,
            qty: copies,
            unit_price: sellText,
            subtotal_price: sellText,
          },
        ],
      },
    })
    if (res.success) {
      return {
        success: true,
        mode: 'android_bluetooth',
        usedFallback: false,
        deviceName: res.printerName || 'Printer Bluetooth Android',
        message: `Label barcode (${copies}x) dikirim ke ${res.printerName || 'Printer Bluetooth'}.`,
      }
    }
  }

  // 2. Web Bluetooth ESC/POS langsung ke printer thermal BLE
  const nav = (typeof navigator !== 'undefined' ? navigator : {}) as NavigatorWithBluetooth
  if (nav.bluetooth && typeof nav.bluetooth.requestDevice === 'function') {
    let server: BleGattServer | undefined
    try {
      const device = await nav.bluetooth.requestDevice({
        acceptAllDevices: true,
        optionalServices: COMMON_THERMAL_BLE_SERVICES,
      })
      if (device.gatt) {
        server = await device.gatt.connect()
        const services = (await server.getPrimaryServices?.()) || []
        let writableChar: BleGattCharacteristic | null = null
        for (const svc of services) {
          const chars = (await svc.getCharacteristics?.()) || []
          for (const ch of chars) {
            if (ch.properties?.writeWithoutResponse || ch.properties?.write) {
              writableChar = ch
              break
            }
          }
          if (writableChar) break
        }
        if (writableChar) {
          const buf = buildEscPosBarcodeBuffer(payload)
          const chunkSize = 100
          for (let offset = 0; offset < buf.length; offset += chunkSize) {
            const chunk = buf.slice(offset, offset + chunkSize)
            if (writableChar.writeValueWithoutResponse && writableChar.properties?.writeWithoutResponse) {
              await writableChar.writeValueWithoutResponse(chunk)
            } else if (writableChar.writeValueWithResponse) {
              await writableChar.writeValueWithResponse(chunk)
            } else if (writableChar.writeValue) {
              await writableChar.writeValue(chunk)
            }
          }
          server.disconnect?.()
          return {
            success: true,
            mode: 'web_bluetooth',
            usedFallback: false,
            deviceName: device.name || 'Printer Thermal Bluetooth',
            message: `Label barcode (${copies}x) terkirim ke ${device.name || 'Printer Bluetooth'}.`,
          }
        }
      }
      server?.disconnect?.()
    } catch {
      server?.disconnect?.()
    }
  }

  // 3. Fallback mulus ke dialog cetak label sistem (Thermal/USB)
  const fallbackRes = await printBarcodeLabelsSystemDialog(payload)
  return {
    success: fallbackRes.success,
    mode: 'system_dialog',
    usedFallback: true,
    message: fallbackRes.success
      ? 'Bluetooth belum terhubung — otomatis dialihkan ke Cetak Label Thermal / USB.'
      : fallbackRes.message,
  }
}
