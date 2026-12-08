import { useEffect, useMemo, useState } from 'react'
import { BottomSheetModal } from '../BottomSheetModal'
import { detectBarcodeFormatClient, formatBarcodeLabel } from '../../utils/barcodeFormat'
import { buildCode128SvgModel, buildQrSvgModel } from '../../utils/barcodeQrSvg'
import {
  detectBarcodePrintCapabilities,
  printBarcodeLabelsBluetooth,
  printBarcodeLabelsSystemDialog,
  type BarcodeLabelSize,
} from '../../utils/barcodeLabelPrinter'
import { formatRupiah } from '../../utils/formatters'

export interface BarcodeLabelTargetItem {
  itemName: string
  codeValue: string
  barcodeFormat?: string | null
  category?: string
  sellPrice?: string | number | null
  unitLabel?: string
}

interface BarcodeLabelPrintModalProps {
  item: BarcodeLabelTargetItem | null
  onClose: () => void
  onPrintedNotice: (msg: string) => void
}

export function BarcodeLabelPrintModal({
  item,
  onClose,
  onPrintedNotice,
}: BarcodeLabelPrintModalProps) {
  const [codeVal, setCodeVal] = useState('')
  const [copies, setCopies] = useState<number>(1)
  const [labelSize, setLabelSize] = useState<BarcodeLabelSize>('50x30')
  const [printingMode, setPrintingMode] = useState<'usb' | 'bt' | null>(null)
  const [modalError, setModalError] = useState('')

  const caps = useMemo(() => detectBarcodePrintCapabilities(), [])

  useEffect(() => {
    if (item) {
      setCodeVal(item.codeValue)
      setCopies(1)
      setModalError('')
    }
  }, [item])

  const effectiveCode = (codeVal || '').trim() || 'NIATRA'
  const effectiveFormat = detectBarcodeFormatClient(
    effectiveCode,
    item?.barcodeFormat || undefined,
  )
  const isQr = effectiveFormat === 'QR'

  const svgPreview = useMemo(() => {
    if (isQr) {
      return { kind: 'qr' as const, model: buildQrSvgModel(effectiveCode) }
    }
    return { kind: 'bar' as const, model: buildCode128SvgModel(effectiveCode) }
  }, [effectiveCode, isQr])

  async function handlePrintSystem() {
    if (!item) return
    setPrintingMode('usb')
    setModalError('')
    try {
      const res = await printBarcodeLabelsSystemDialog({
        itemName: item.itemName,
        codeValue: effectiveCode,
        barcodeFormat: effectiveFormat,
        category: item.category,
        sellPrice: item.sellPrice,
        unitLabel: item.unitLabel,
        copies,
        labelSize,
      })
      if (res.success) {
        onPrintedNotice(res.message)
        onClose()
      } else {
        setModalError(res.message)
      }
    } finally {
      setPrintingMode(null)
    }
  }

  async function handlePrintBluetooth() {
    if (!item) return
    setPrintingMode('bt')
    setModalError('')
    try {
      const res = await printBarcodeLabelsBluetooth({
        itemName: item.itemName,
        codeValue: effectiveCode,
        barcodeFormat: effectiveFormat,
        category: item.category,
        sellPrice: item.sellPrice,
        unitLabel: item.unitLabel,
        copies,
        labelSize,
      })
      if (res.success) {
        onPrintedNotice(res.message)
        onClose()
      } else {
        setModalError(res.message)
      }
    } finally {
      setPrintingMode(null)
    }
  }

  const sellNum = Number(item?.sellPrice || 0)

  return (
    <BottomSheetModal
      open={Boolean(item)}
      title={item ? `Cetak Label — ${item.itemName}` : 'Cetak Label Barcode'}
      onClose={onClose}
    >
      {item && (
        <div className="flex flex-col gap-3">
          {/* Preview Label Presisi Tema Biru Kolam */}
          <div className="rounded-[14px] border border-dashed border-[#0A6EBD]/45 bg-[#EFF8FD] p-3">
            <div className="mx-auto max-w-[240px] rounded-[10px] border border-[#D6EBF7] bg-white px-3 py-2 text-center shadow-sm">
              <p className="truncate text-[12px] font-extrabold text-[#0B2A3F]">
                {item.itemName}
              </p>
              <div className="my-1.5 flex items-center justify-center">
                {svgPreview.kind === 'qr' ? (
                  <svg
                    viewBox={`0 0 ${svgPreview.model.size} ${svgPreview.model.size}`}
                    className="h-[58px] w-[58px]"
                    shapeRendering="crispEdges"
                    aria-label="Preview QR Label"
                  >
                    <rect
                      width={svgPreview.model.size}
                      height={svgPreview.model.size}
                      fill="#FFFFFF"
                    />
                    <path d={svgPreview.model.pathData} fill="#000000" />
                  </svg>
                ) : (
                  <svg
                    viewBox={`0 0 ${svgPreview.model.totalWidth} 40`}
                    preserveAspectRatio="none"
                    className="h-[44px] w-full max-w-[205px]"
                    shapeRendering="crispEdges"
                    aria-label="Preview Barcode Label"
                  >
                    <rect width={svgPreview.model.totalWidth} height="40" fill="#FFFFFF" />
                    <path d={svgPreview.model.pathData} fill="#000000" />
                  </svg>
                )}
              </div>
              <p className="truncate text-[10.5px] font-bold text-[#0B2A3F]">
                {effectiveCode} · {formatBarcodeLabel(effectiveFormat)}
              </p>
              <div className="mt-1 flex items-center justify-between text-[10.5px] font-bold text-[#063A5E]">
                <span>{Number.isFinite(sellNum) && sellNum > 0 ? formatRupiah(sellNum) : item.category || 'Stok'}</span>
                <span>{item.unitLabel || 'pcs'}</span>
              </div>
            </div>
          </div>

          {/* Kode Label & Ukuran Kertas */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div>
              <label htmlFor="lbl-code-input" className="pond-meta font-bold">
                Kode Barcode / SKU Label
              </label>
              <input
                id="lbl-code-input"
                type="text"
                value={codeVal}
                onChange={(e) => setCodeVal(e.target.value)}
                placeholder="Isi kode barcode/SKU"
                className="pond-input mt-0.5 min-h-[44px] w-full px-3 text-[13px]"
              />
            </div>
            <div>
              <label htmlFor="lbl-size-select" className="pond-meta font-bold">
                Ukuran Label Printer
              </label>
              <select
                id="lbl-size-select"
                value={labelSize}
                onChange={(e) => setLabelSize(e.target.value as BarcodeLabelSize)}
                className="pond-input mt-0.5 min-h-[44px] w-full px-3 text-[12.5px]"
              >
                <option value="50x30">Stiker Thermal 50 x 30 mm</option>
                <option value="40x20">Stiker Mini 40 x 20 mm</option>
                <option value="58mm">Roll Thermal Kasir 58 mm</option>
              </select>
            </div>
          </div>

          {/* Jumlah Salinan Label */}
          <div>
            <span className="pond-meta font-bold">Jumlah Salinan Label</span>
            <div className="mt-1 flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setCopies((c) => Math.max(1, c - 1))}
                className="min-h-[44px] min-w-[44px] rounded-[12px] border border-[#D6EBF7] bg-white text-[16px] font-extrabold text-[#063A5E] hover:bg-[#EFF8FD]"
                aria-label="Kurangi salinan"
              >
                -
              </button>
              <input
                type="number"
                min={1}
                max={50}
                value={copies}
                onChange={(e) =>
                  setCopies(Math.max(1, Math.min(50, parseInt(e.target.value, 10) || 1)))
                }
                aria-label="Jumlah salinan label"
                className="pond-input min-h-[44px] w-[72px] text-center text-[14px] font-extrabold"
              />
              <button
                type="button"
                onClick={() => setCopies((c) => Math.min(50, c + 1))}
                className="min-h-[44px] min-w-[44px] rounded-[12px] border border-[#D6EBF7] bg-white text-[16px] font-extrabold text-[#063A5E] hover:bg-[#EFF8FD]"
                aria-label="Tambah salinan"
              >
                +
              </button>
              <div className="flex flex-1 flex-wrap gap-1">
                {[1, 2, 5, 10].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setCopies(preset)}
                    className={`min-h-[44px] flex-1 rounded-[10px] border px-2 text-[12px] font-bold transition ${
                      copies === preset
                        ? 'border-[#0A6EBD] bg-[#D9F0FB] text-[#063A5E]'
                        : 'border-[#D6EBF7] bg-white text-[#5B7A8C] hover:bg-[#EFF8FD]'
                    }`}
                  >
                    {preset}x
                  </button>
                ))}
              </div>
            </div>
          </div>

          {modalError && (
            <div className="rounded-[12px] border border-[#EF4444]/40 bg-[#FEE2E2] px-3 py-2 text-[12px] font-semibold text-[#DC2626]">
              {modalError}
            </div>
          )}

          {/* Tombol Cetak Thermal / USB & Bluetooth */}
          <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-2">
            <button
              type="button"
              disabled={printingMode !== null}
              data-testid="label-print-usb-btn"
              onClick={() => void handlePrintSystem()}
              className="pond-btn-primary anim-bounce-btn flex min-h-[46px] items-center justify-center gap-1.5 px-3 text-[13px] font-extrabold disabled:opacity-60"
            >
              <span>
                {printingMode === 'usb' ? 'Menyiapkan...' : `Cetak Thermal / USB (${copies}x)`}
              </span>
            </button>
            <button
              type="button"
              disabled={printingMode !== null}
              data-testid="label-print-bt-btn"
              onClick={() => void handlePrintBluetooth()}
              className="flex min-h-[46px] items-center justify-center gap-1.5 rounded-[14px] border border-[#0A6EBD] bg-[#EFF8FD] px-3 text-[13px] font-extrabold text-[#063A5E] hover:bg-[#D9F0FB] disabled:opacity-60"
            >
              <span>
                {printingMode === 'bt'
                  ? 'Menghubungkan...'
                  : caps.isAndroidHybrid || caps.hasWebBluetooth
                    ? 'Cetak Bluetooth'
                    : 'Cetak Bluetooth (Auto USB)'}
              </span>
            </button>
          </div>
          <p className="pond-meta text-center text-[#5B7A8C]">
            Jika printer Bluetooth tidak tersedia atau dibatalkan, sistem otomatis beralih ke cetak label Thermal / USB.
          </p>
        </div>
      )}
    </BottomSheetModal>
  )
}
