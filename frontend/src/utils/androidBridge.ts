export interface ReceiptSaleItemPayload {
  item_name: string
  qty: number
  unit_price: string
  subtotal_price: string
}

export interface ReceiptSalePayload {
  invoice_number: string
  sale_date: string
  customer_name: string
  payment_method: string
  payment_status: string
  subtotal_sales: string
  discount_amount: string
  packing_fee: string
  tax_amount: string
  shipping_fee: string
  grand_total: string
  paid_amount: string
  remaining_debt: string
  items: ReceiptSaleItemPayload[]
}

export interface ReceiptPrintPayload {
  paperSize: '58mm' | '80mm'
  farmName: string
  farmAddress: string | null
  storeWhatsapp: string | null
  show_whatsapp?: boolean
  headerNote: string | null
  footerNote: string | null
  sale: ReceiptSalePayload
}

export interface AndroidPrinterInfo {
  bluetoothEnabled: boolean
  permissionGranted: boolean
  printerName: string
  printerMac: string
  pairedCount: number
}

export interface PrinterTestResult {
  action: string
  success: boolean
  printerName: string
  pingMs: number
  message: string
}

export interface RawAndroidPrinterResult {
  action?: string
  success?: boolean
  printer_name?: string
  printerName?: string
  ping_ms?: number
  pingMs?: number
  message?: string
}

interface RawConnectedPrinterInfo {
  bluetooth_enabled?: boolean
  permission_granted?: boolean
  printer_name?: string
  printer_mac?: string
  paired_thermal_count?: number
}

declare global {
  interface Window {
    NiatraBridge?: {
      isAndroidHybrid?: () => boolean
      getNetworkStatus?: () => string
      getConnectedPrinterInfo?: () => string
      testThermalPrinter?: (paperSize: string) => void
      printReceipt?: (jsonPayload: string) => void
    }
    onNiatraPrinterResult?: (result: RawAndroidPrinterResult) => void
  }
}

const PRINTER_CALLBACK_TIMEOUT_MS = 15000
const TOAST_ELEMENT_ID = 'niatra-android-printer-toast'

export function isAndroidHybridApp(): boolean {
  if (typeof window === 'undefined') return false
  try {
    return Boolean(window.NiatraBridge?.isAndroidHybrid?.())
  } catch {
    return false
  }
}

export function getAndroidPrinterInfo(): AndroidPrinterInfo | null {
  if (!isAndroidHybridApp()) return null
  try {
    const rawJson = window.NiatraBridge?.getConnectedPrinterInfo?.()
    if (!rawJson) return null
    const parsed = JSON.parse(rawJson) as RawConnectedPrinterInfo
    return {
      bluetoothEnabled: Boolean(parsed.bluetooth_enabled),
      permissionGranted: Boolean(parsed.permission_granted ?? true),
      printerName: String(parsed.printer_name || ''),
      printerMac: String(parsed.printer_mac || ''),
      pairedCount: Number(parsed.paired_thermal_count || 0),
    }
  } catch {
    return null
  }
}

function normalizePrinterResult(
  actionFallback: string,
  raw: RawAndroidPrinterResult | null | undefined,
): PrinterTestResult {
  const success = Boolean(raw?.success)
  const printerName = String(raw?.printer_name ?? raw?.printerName ?? '')
  const pingValue = Number(raw?.ping_ms ?? raw?.pingMs ?? 0)
  const pingMs = Number.isFinite(pingValue) && pingValue > 0 ? Math.round(pingValue) : 0
  const message = String(
    raw?.message ||
      (success
        ? 'Printer bangun & struk berhasil dicetak.'
        : 'Printer gagal merespons. Pastikan Bluetooth & printer menyala.'),
  )

  return {
    action: String(raw?.action || actionFallback),
    success,
    printerName,
    pingMs,
    message,
  }
}

function awaitBridgeCallback(
  actionName: string,
  trigger: () => void,
): Promise<PrinterTestResult> {
  return new Promise((resolve) => {
    let settled = false
    const previousCallback = window.onNiatraPrinterResult

    const finish = (res: PrinterTestResult) => {
      if (settled) return
      settled = true
      window.clearTimeout(timeoutId)
      if (window.onNiatraPrinterResult === callbackHandler) {
        window.onNiatraPrinterResult = previousCallback
      }
      resolve(res)
    }

    const timeoutId = window.setTimeout(() => {
      finish({
        action: actionName,
        success: false,
        printerName: '',
        pingMs: 0,
        message: 'Waktu tunggu habis (15 detik). Pastikan printer menyala & ter-pair di Bluetooth HP.',
      })
    }, PRINTER_CALLBACK_TIMEOUT_MS)

    const callbackHandler = (raw: RawAndroidPrinterResult) => {
      if (typeof previousCallback === 'function') {
        try {
          previousCallback(raw)
        } catch {
          // Abaikan error listener sebelumnya
        }
      }
      finish(normalizePrinterResult(actionName, raw))
    }

    window.onNiatraPrinterResult = callbackHandler

    try {
      trigger()
    } catch (err) {
      finish({
        action: actionName,
        success: false,
        printerName: '',
        pingMs: 0,
        message:
          err instanceof Error && err.message
            ? err.message
            : 'Gagal memanggil driver printer Android.',
      })
    }
  })
}

export function runAndroidThermalTest(
  paperSize: '58mm' | '80mm',
): Promise<PrinterTestResult> {
  if (!isAndroidHybridApp() || typeof window.NiatraBridge?.testThermalPrinter !== 'function') {
    return Promise.resolve({
      action: 'test_printer',
      success: false,
      printerName: '',
      pingMs: 0,
      message: 'Aplikasi tidak sedang berjalan di Android Hybrid Niatra.',
    })
  }

  return awaitBridgeCallback('test_printer', () => {
    window.NiatraBridge?.testThermalPrinter?.(paperSize)
  })
}

export function sendReceiptToAndroidPrinter(
  receiptPayload: ReceiptPrintPayload,
): Promise<PrinterTestResult> {
  if (!isAndroidHybridApp() || typeof window.NiatraBridge?.printReceipt !== 'function') {
    return Promise.resolve({
      action: 'print_receipt',
      success: false,
      printerName: '',
      pingMs: 0,
      message: 'Driver cetak Bluetooth hanya tersedia di Aplikasi Android Niatra.',
    })
  }

  return awaitBridgeCallback('print_receipt', () => {
    window.NiatraBridge?.printReceipt?.(JSON.stringify(receiptPayload))
  })
}

export function showAndroidPrinterToast(result: PrinterTestResult): void {
  if (typeof document === 'undefined') return
  const existing = document.getElementById(TOAST_ELEMENT_ID)
  if (existing) {
    existing.remove()
  }

  const toast = document.createElement('div')
  toast.id = TOAST_ELEMENT_ID
  toast.setAttribute('role', 'status')
  toast.style.position = 'fixed'
  toast.style.left = '12px'
  toast.style.right = '12px'
  toast.style.bottom = '68px'
  toast.style.zIndex = '9999'
  toast.style.maxWidth = '420px'
  toast.style.margin = '0 auto'
  toast.style.padding = '10px 14px'
  toast.style.borderRadius = '14px'
  toast.style.fontFamily = '"Barlow", Inter, system-ui, sans-serif'
  toast.style.fontSize = '12.5px'
  toast.style.fontWeight = '700'
  toast.style.boxShadow = '0 8px 24px rgba(6, 58, 94, 0.16)'

  if (result.success) {
    toast.style.backgroundColor = '#D9F0FB'
    toast.style.border = '1.5px solid #0A6EBD'
    toast.style.color = '#063A5E'
    const printerLabel = result.printerName || 'Printer Thermal'
    const pingPart = result.pingMs > 0 ? ` · Ping ${result.pingMs} ms` : ''
    toast.textContent = `Cetak berhasil ke ${printerLabel}${pingPart}`
  } else {
    toast.style.backgroundColor = '#FEE2E2'
    toast.style.border = '1.5px solid #EF4444'
    toast.style.color = '#EF4444'
    toast.textContent = result.message
  }

  document.body.appendChild(toast)
  window.setTimeout(() => {
    if (toast.parentNode) {
      toast.remove()
    }
  }, 4500)
}
