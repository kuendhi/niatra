import { RupiahInput } from '../RupiahInput'
import { SmartItemNameInput, type StockChoiceResult } from '../SmartItemNameInput'
import { VoiceMicButton } from '../VoiceMicButton'
import { type InvoiceItemType } from '../../services/invoiceService'
import { type MasterItemLookupDto } from '../../services/masterItemService'
import { formatRupiah } from '../../utils/formatters'

export interface InvoiceDraftItemRow {
  rowKey: string
  koiItemPublicId: string | null
  itemCode?: string | null
  barcode?: string | null
  itemName: string
  itemNotes: string
  itemType: InvoiceItemType
  qtyInput: string
  unit: string
  unitPriceInput: string
  unitCostInput: string
  stockBadge: string | null
}

export function createEmptyInvoiceDraftRow(): InvoiceDraftItemRow {
  return {
    rowKey: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    koiItemPublicId: null,
    itemCode: null,
    barcode: null,
    itemName: '',
    itemNotes: '',
    itemType: 'goods',
    qtyInput: '1',
    unit: 'unit',
    unitPriceInput: '0',
    unitCostInput: '0',
    stockBadge: null,
  }
}

interface InvoiceItemsEditorProps {
  rows: InvoiceDraftItemRow[]
  itemSuggestions?: string[]
  canViewCost?: boolean
  compact?: boolean
  isEstimateMode?: boolean
  onChangeRows: (updater: (prev: InvoiceDraftItemRow[]) => InvoiceDraftItemRow[]) => void
}

export function InvoiceItemsEditor({
  rows,
  itemSuggestions = [],
  canViewCost = false,
  compact = false,
  isEstimateMode = false,
  onChangeRows,
}: InvoiceItemsEditorProps) {
  function updateRow(rowKey: string, patch: Partial<InvoiceDraftItemRow>) {
    onChangeRows((prev) => prev.map((r) => (r.rowKey === rowKey ? { ...r, ...patch } : r)))
  }

  function handleMasterItemChoice(rowKey: string, item: MasterItemLookupDto) {
    const sellRounded = Math.round(Number(item.default_sell_price || 0))
    const costRounded =
      canViewCost && item.default_cost_price
        ? Math.round(Number(item.default_cost_price || 0))
        : 0
    const stockNote =
      item.default_stock_qty > 0
        ? `Master Barang · Stok ${item.default_stock_qty} ${item.unit_label || 'unit'}`
        : 'Terhubung ke Master Barang (berlaku semua outlet)'
    onChangeRows((prev) =>
      prev.map((r) => {
        if (r.rowKey !== rowKey) return r
        return {
          ...r,
          itemName: item.name,
          itemType: 'goods',
          koiItemPublicId: null,
          itemCode: item.item_code || null,
          barcode: item.barcode || null,
          unit: item.unit_label || r.unit || 'unit',
          unitPriceInput: sellRounded > 0 ? String(sellRounded) : r.unitPriceInput,
          unitCostInput: costRounded > 0 ? String(costRounded) : r.unitCostInput,
          stockBadge: stockNote,
        }
      }),
    )
  }

  function handleStockChoice(rowKey: string, choice: StockChoiceResult) {
    if (choice.action === 'use_stock' && choice.stockItem) {
      const stock = choice.stockItem
      onChangeRows((prev) =>
        prev.map((r) => {
          if (r.rowKey !== rowKey) return r
          return {
            ...r,
            itemName: choice.itemName,
            itemType: 'goods',
            koiItemPublicId: stock.koi_item_public_id,
            itemCode: null,
            barcode: null,
            unit: stock.unit_label || r.unit || 'unit',
            unitPriceInput: stock.sell_price
              ? String(Math.round(Number(stock.sell_price)))
              : r.unitPriceInput,
            unitCostInput: stock.unit_cost
              ? String(Math.round(Number(stock.unit_cost)))
              : '0',
            stockBadge: `Ambil stok ${stock.source_badge} (sisa ${stock.available_qty})`,
          }
        }),
      )
    } else {
      updateRow(rowKey, {
        itemName: choice.itemName,
        koiItemPublicId: null,
        stockBadge: !isEstimateMode
          ? 'Item baru — otomatis tersimpan ke Master Barang & Gudang outlet'
          : null,
      })
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className={compact ? 'text-[13px] font-extrabold text-[#063A5E]' : 'pond-h2 text-[#063A5E]'}>
            Rincian Item (Barang Gudang, Jasa, &amp; Lainnya)
          </p>
          <p className="pond-meta text-[#5B7A8C]">
            Saat ini ada {rows.length} baris item dalam daftar tagihan.
          </p>
        </div>
        <button
          type="button"
          data-testid="invoice-add-item-row-top-btn"
          onClick={() => onChangeRows((prev) => [...prev, createEmptyInvoiceDraftRow()])}
          className="anim-bounce-btn inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-[12px] border-2 border-[#0A6EBD] bg-white px-3.5 text-[12.5px] font-extrabold text-[#0A6EBD] shadow-xs hover:bg-[#D9F0FB]"
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className="h-4 w-4 shrink-0"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M12 5v14M5 12h14" />
          </svg>
          <span>Tambah Item</span>
        </button>
      </div>

      <div className="flex flex-col gap-4 rounded-[16px] border border-[#C6E3F4] bg-[#E6F4FB]/70 p-2.5 sm:p-3.5">
        {rows.map((row, idx) => {
          const rowSubtotal = Math.max(0, (Number(row.qtyInput) || 0) * (Number(row.unitPriceInput) || 0))
          return (
            <div
              key={row.rowKey}
              data-testid={`invoice-draft-row-${idx + 1}`}
              className="rounded-[16px] border-2 border-[#BFE0F5] bg-white shadow-[0_4px_14px_rgba(6,58,94,0.08)]"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-t-[14px] border-b border-[#DCEEF9] bg-[#EFF8FD] px-3 py-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex min-h-[28px] items-center rounded-full bg-[#063A5E] px-3 py-0.5 text-[12px] font-extrabold text-white shadow-xs">
                    Item {idx + 1}
                  </span>
                  <span className="rounded-full border border-[#2EC5E6]/70 bg-white px-2.5 py-0.5 text-[12px] font-extrabold text-[#0A6EBD] tabular-nums">
                    {formatRupiah(rowSubtotal)}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {(['goods', 'service', 'other'] as InvoiceItemType[]).map((kind) => (
                    <button
                      key={kind}
                      type="button"
                      onClick={() =>
                        updateRow(row.rowKey, {
                          itemType: kind,
                          koiItemPublicId: kind === 'goods' ? row.koiItemPublicId : null,
                          stockBadge:
                            kind === 'goods'
                              ? row.koiItemPublicId || row.itemCode || row.barcode
                                ? row.stockBadge
                                : null
                              : 'Tanpa potong stok fisik gudang',
                        })
                      }
                      className={`anim-bounce-btn min-h-[38px] rounded-full border px-3 text-[11px] font-bold ${
                        row.itemType === kind
                          ? 'border-[#0A6EBD] bg-[#0A6EBD] text-white'
                          : 'border-[#D6EBF7] bg-white text-[#063A5E]'
                      }`}
                    >
                      {kind === 'goods' ? 'Barang (Gudang)' : kind === 'service' ? 'Jasa' : 'Lainnya'}
                    </button>
                  ))}
                  {rows.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        onChangeRows((prev) => prev.filter((item) => item.rowKey !== row.rowKey))
                      }
                      className="anim-bounce-btn min-h-[38px] rounded-[10px] border border-[#EF4444]/35 bg-[#FEE2E2] px-3 text-[11px] font-bold text-[#DC2626]"
                    >
                      Hapus Item {idx + 1}
                    </button>
                  )}
                </div>
              </div>

              <div className="space-y-2.5 p-3 sm:p-3.5">
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
                  <div className="min-w-0 sm:col-span-5">
                    <label className="pond-meta mb-0.5 block font-bold text-[#0B2A3F]">
                      Nama Item / Jasa * (ketik min. 2 huruf)
                    </label>
                    <SmartItemNameInput
                      value={row.itemName}
                      suggestions={itemSuggestions}
                      enableStockDetection={row.itemType === 'goods' && !isEstimateMode}
                      showAutoSaveNewHint={row.itemType === 'goods' && !isEstimateMode}
                      autoSaveHintText="Barang baru — otomatis tersimpan ke Master Barang & Gudang outlet saat disimpan."
                      stockContextLabel="kuitansi"
                      activeStockBadge={row.stockBadge}
                      onClearStockLink={() =>
                        updateRow(row.rowKey, {
                          koiItemPublicId: null,
                          itemCode: null,
                          barcode: null,
                          stockBadge: null,
                        })
                      }
                      onSelectMasterItem={(item) => handleMasterItemChoice(row.rowKey, item)}
                      onSelectStockAction={(choice) => handleStockChoice(row.rowKey, choice)}
                      onChange={(val) =>
                        updateRow(row.rowKey, {
                          itemName: val,
                          koiItemPublicId: null,
                          itemCode: null,
                          barcode: null,
                          stockBadge:
                            row.itemType !== 'goods'
                              ? 'Tanpa potong stok fisik gudang'
                              : null,
                        })
                      }
                      placeholder="Ketik barang baru atau pilih dari Master (min. 2 huruf)"
                      className="pond-input min-h-[44px] w-full px-3"
                    />
                  </div>

                  <div className="grid min-w-0 grid-cols-2 gap-2 sm:col-span-3">
                    <div>
                      <label className="pond-meta mb-0.5 block font-bold text-[#0B2A3F]">Jumlah</label>
                      <input
                        type="number"
                        min={1}
                        step="any"
                        value={row.qtyInput}
                        onChange={(e) => updateRow(row.rowKey, { qtyInput: e.target.value })}
                        className="pond-input min-h-[44px] w-full px-2.5 tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="pond-meta mb-0.5 block font-bold text-[#0B2A3F]">Satuan</label>
                      <input
                        type="text"
                        value={row.unit}
                        onChange={(e) => updateRow(row.rowKey, { unit: e.target.value })}
                        placeholder="unit / ekor / bulan"
                        className="pond-input min-h-[44px] w-full px-2.5"
                      />
                    </div>
                  </div>

                  <div className="min-w-0 sm:col-span-4">
                    <label className="pond-meta mb-0.5 block font-bold text-[#0B2A3F]">
                      Harga Satuan (Rp) *
                    </label>
                    <RupiahInput
                      value={row.unitPriceInput}
                      onChange={(val) => updateRow(row.rowKey, { unitPriceInput: val })}
                      className="pond-input min-h-[44px] w-full px-3 font-extrabold text-[#063A5E]"
                    />
                  </div>
                </div>

                <div className="flex flex-col gap-1.5 sm:flex-row sm:items-end sm:gap-2">
                  <div className="min-w-0 flex-1">
                    <label className="pond-meta mb-0.5 block font-bold text-[#5B7A8C]">
                      Keterangan Item (Opsional)
                    </label>
                    <input
                      type="text"
                      maxLength={500}
                      value={row.itemNotes}
                      onChange={(e) => updateRow(row.rowKey, { itemNotes: e.target.value })}
                      placeholder="Contoh: ukuran, warna, garansi, atau rincian pekerjaan"
                      className="pond-input min-h-[44px] w-full px-3"
                    />
                  </div>
                  <VoiceMicButton
                    value={row.itemNotes}
                    onChange={(nextVal) => updateRow(row.rowKey, { itemNotes: nextVal.slice(0, 500) })}
                    label="Dikte Ket."
                  />
                </div>

                {canViewCost && row.itemType === 'goods' && !row.koiItemPublicId && (
                  <div className="max-w-[260px]">
                    <label className="pond-meta mb-0.5 block font-bold text-[#5B7A8C]">
                      Harga Modal / Nilai Aset Satuan (Opsional, Rp)
                    </label>
                    <RupiahInput
                      value={row.unitCostInput}
                      onChange={(val) => updateRow(row.rowKey, { unitCostInput: val })}
                      className="pond-input min-h-[44px] w-full px-2.5"
                    />
                  </div>
                )}
              </div>
            </div>
          )
        })}

        <button
          type="button"
          data-testid="invoice-add-item-row-btn"
          onClick={() => onChangeRows((prev) => [...prev, createEmptyInvoiceDraftRow()])}
          className="anim-bounce-btn flex min-h-[48px] w-full items-center justify-center gap-2.5 rounded-[14px] border-2 border-[#063A5E]/15 bg-[#0A6EBD] px-4 py-2.5 text-[14px] font-extrabold text-white shadow-[0_4px_14px_rgba(10,110,189,0.28)] hover:bg-[#063A5E]"
        >
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#2EC5E6] text-[#063A5E]">
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              className="h-4 w-4"
              fill="none"
              stroke="currentColor"
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M12 5v14M5 12h14" />
            </svg>
          </span>
          <span>Tambah Baris Item ({rows.length + 1})</span>
        </button>
      </div>
    </div>
  )
}
