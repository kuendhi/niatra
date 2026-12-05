import { useCallback, useEffect, useState } from 'react'
import {
  getAndroidPrinterInfo,
  isAndroidHybridApp,
  runAndroidThermalTest,
  type AndroidPrinterInfo,
  type PrinterTestResult,
} from '../../utils/androidBridge'

interface ThermalPrinterTesterCardProps {
  paperSize: '58mm' | '80mm'
}

export function ThermalPrinterTesterCard({ paperSize }: ThermalPrinterTesterCardProps) {
  const [hybridDetected, setHybridDetected] = useState<boolean>(() => isAndroidHybridApp())
  const [printerInfo, setPrinterInfo] = useState<AndroidPrinterInfo | null>(() =>
    getAndroidPrinterInfo(),
  )
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<PrinterTestResult | null>(null)

  const syncBridgeStatus = useCallback(() => {
    const hybrid = isAndroidHybridApp()
    setHybridDetected(hybrid)
    setPrinterInfo(hybrid ? getAndroidPrinterInfo() : null)
  }, [])

  useEffect(() => {
    syncBridgeStatus()
    window.addEventListener('focus', syncBridgeStatus)
    const timer = window.setInterval(syncBridgeStatus, 1000)
    return () => {
      window.removeEventListener('focus', syncBridgeStatus)
      window.clearInterval(timer)
    }
  }, [syncBridgeStatus])

  async function handleRunAndroidTest() {
    if (testing) return
    setTesting(true)
    setTestResult(null)
    try {
      const result = await runAndroidThermalTest(paperSize)
      setTestResult(result)
      syncBridgeStatus()
    } finally {
      setTesting(false)
    }
  }

  function handleBrowserPrint() {
    window.print()
  }

  const detectedStatusText = printerInfo?.printerName
    ? `Mode Otomatis (Tanpa Setting) — Printer terdeteksi: ${printerInfo.printerName}`
    : printerInfo && !printerInfo.bluetoothEnabled
      ? 'Bluetooth HP belum menyala — nyalakan Bluetooth sebelum tes cetak.'
      : 'Belum ada printer paired di Bluetooth HP'

  return (
    <section className="pond-card p-3 lg:p-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="pond-h2 text-[var(--blue-navy-text)]">Tester Koneksi Printer Thermal</h3>
        <span
          className={`pond-chip pond-meta px-2 py-0.5 font-bold ${
            hybridDetected
              ? 'bg-[var(--blue-pond)] text-white'
              : 'bg-[var(--aqua-soft)] text-[var(--blue-deep)]'
          }`}
        >
          {hybridDetected ? 'Android Hybrid' : 'Browser Web'}
        </span>
      </div>

      {hybridDetected ? (
        <div className="mt-2.5 space-y-2.5">
          <div className="rounded-[12px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] p-2.5">
            <p className="text-[12px] font-bold text-[var(--blue-deep)]">{detectedStatusText}</p>
            <p className="pond-meta mt-0.5 text-[var(--text-muted)]">
              Sistem otomatis mengirim ping bangun ke printer sebelum mencetak.
            </p>
          </div>

          <button
            type="button"
            disabled={testing}
            onClick={() => void handleRunAndroidTest()}
            className="pond-btn-primary flex min-h-[42px] w-full items-center justify-center gap-2 px-3 text-[13px] disabled:opacity-65"
          >
            {testing ? (
              <>
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
                <span>Mengirim ping bangun ke printer...</span>
              </>
            ) : (
              `Tes Ping & Cetak Struk Uji (${paperSize})`
            )}
          </button>

          {testResult && (
            <div
              role="status"
              aria-live="polite"
              className={`rounded-[12px] border p-2.5 ${
                testResult.success
                  ? 'border-[var(--blue-pond)]/35 bg-[var(--aqua-soft)] text-[var(--blue-deep)]'
                  : 'border-[var(--danger)]/35 bg-[var(--danger-bg)] text-[var(--danger)]'
              }`}
            >
              {testResult.success ? (
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="pond-chip pond-meta bg-[var(--blue-pond)] px-2 py-0.5 font-bold text-white">
                      Berhasil
                    </span>
                    <span className="pond-meta font-extrabold text-[var(--blue-pond)] tabular-nums">
                      Ping: {testResult.pingMs > 0 ? `${testResult.pingMs} ms` : 'OK'}
                    </span>
                  </div>
                  <p className="text-[12px] font-bold text-[var(--blue-deep)]">
                    Printer bangun &amp; struk uji berhasil dicetak.
                  </p>
                  <p className="pond-meta text-[var(--blue-deep)]/90">
                    Printer: <strong>{testResult.printerName || 'Printer Thermal'}</strong>
                    {testResult.message ? ` — ${testResult.message}` : ''}
                  </p>
                </div>
              ) : (
                <div className="space-y-1">
                  <p className="text-[12px] font-bold">{testResult.message}</p>
                  <p className="pond-meta font-semibold">
                    Pastikan Bluetooth HP &amp; printer thermal menyala lalu coba lagi.
                  </p>
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="mt-2.5 space-y-2.5">
          <div className="rounded-[12px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] p-2.5">
            <p className="text-[12px] font-semibold text-[var(--blue-navy-text)]">
              Cetak langsung Bluetooth otomatis aktif saat menggunakan{' '}
              <strong className="text-[var(--blue-deep)]">Aplikasi Android Niatra</strong> (tanpa
              perlu instal driver tambahan).
            </p>
            <p className="pond-meta mt-1 text-[var(--text-muted)]">
              Di browser PC/HP biasa, Anda dapat menguji pratinjau cetak kertas {paperSize} melalui
              dialog cetak browser.
            </p>
          </div>

          <button
            type="button"
            onClick={handleBrowserPrint}
            className="pond-btn-secondary flex min-h-[42px] w-full items-center justify-center px-3 text-[13px]"
          >
            Tes Cetak via Browser ({paperSize})
          </button>
        </div>
      )}
    </section>
  )
}
