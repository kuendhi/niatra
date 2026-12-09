import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { AccessGuardNotice } from '../../components/AccessGuardNotice'
import { AppShell } from '../../components/AppShell'
import { CardLoadingSkeleton } from '../../components/CardLoadingSkeleton'
import { RupiahInput } from '../../components/RupiahInput'
import { SmartItemNameInput, type StockChoiceResult } from '../../components/SmartItemNameInput'
import { VoiceMicButton } from '../../components/VoiceMicButton'
import { FinancePageHeader } from '../../components/finance/FinancePageHeader'
import type { MasterItemLookupDto } from '../../services/masterItemService'
import { getPosBootstrap } from '../../services/posService'
import { ApiError } from '../../services/api'
import { listProposals, updateProposal, createProposal, deleteProposal, generateProposalAiNarrative, getProposalDetail, PROPOSAL_PDF_TEMPLATE_META, PROPOSAL_STATUS_LABELS, type ProposalItemInputPayload, type ProposalItemType, type ProposalPdfTemplate, type ProposalResponseDto, type ProposalSavePayload, type ProposalStatus, type ProposalSyncSummaryDto } from '../../services/proposalService'
import { useAuth } from '../../stores/authStore'
import { useAccess } from '../../utils/access'
import { buildProposalA4PdfBlob } from '../../utils/a4ReceiptPdfBuilder'
import { savePdfDocumentWithFeedback } from '../../utils/androidBridge'
import { formatTanggalId } from '../../utils/dateId'
import { formatRupiah } from '../../utils/formatters'

interface ProposalDraftRow {
  rowKey: string
  itemType: ProposalItemType
  itemName: string
  description: string
  qtyInput: string
  unit: string
  unitPriceInput: string
  syncBadge: string | null
}

interface ProposalDraftForm {
  branchId: string
  title: string
  recipientName: string
  recipientCompany: string
  recipientWhatsapp: string
  proposalDate: string
  validUntil: string
  status: ProposalStatus
  pdfTemplate: ProposalPdfTemplate
  whyText: string
  howText: string
  whatText: string
  illustrationSummary: string
  acceptanceReasons: string[]
  closingNotes: string
  contextNotes: string
}

type AutoSaveState = 'idle' | 'dirty' | 'saving' | 'saved' | 'error'

function formatProposalFriendlyError(err: unknown, fallback: string): string {
  if (err instanceof ApiError) {
    const raw = (err.message || '').trim()
    if (err.status === 404 || /^not found$/i.test(raw) || raw === '') {
      return fallback
    }
    return raw
  }
  if (err instanceof Error) {
    const raw = (err.message || '').trim()
    if (/^not found$/i.test(raw) || raw === '') {
      return fallback
    }
    return raw
  }
  return fallback
}

function getTodayIso(): string {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function createDraftRow(itemType: ProposalItemType = 'goods'): ProposalDraftRow {
  return {
    rowKey: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    itemType,
    itemName: '',
    description: '',
    qtyInput: '1',
    unit: itemType === 'service' ? 'paket' : 'unit',
    unitPriceInput: '0',
    syncBadge: null,
  }
}

function createInitialForm(defaultBranchId = ''): ProposalDraftForm {
  return {
    branchId: defaultBranchId,
    title: '',
    recipientName: '',
    recipientCompany: '',
    recipientWhatsapp: '',
    proposalDate: getTodayIso(),
    validUntil: '',
    status: 'draft',
    pdfTemplate: 'brosur_ilustrasi',
    whyText: '',
    howText: '',
    whatText: '',
    illustrationSummary: '',
    acceptanceReasons: [],
    closingNotes: 'Terima kasih atas perhatian dan kepercayaan Bapak/Ibu.',
    contextNotes: '',
  }
}

function toSafeDecimalString(raw: string, fallback = '0.00'): string {
  const cleaned = (raw || '').replace(',', '.').replace(/[^0-9.]/g, '')
  const num = Number(cleaned)
  if (!Number.isFinite(num) || num < 0) return fallback
  return num.toFixed(2)
}

function buildApiItems(rows: ProposalDraftRow[]): ProposalItemInputPayload[] {
  return rows
    .filter((r) => r.itemName.trim().length > 0)
    .map((r) => {
      const qNum = Number((r.qtyInput || '1').replace(',', '.'))
      const safeQty = Number.isFinite(qNum) && qNum > 0 ? qNum.toFixed(2) : '1.00'
      const safePrice = toSafeDecimalString(r.unitPriceInput, '0.00')
      return {
        item_type: r.itemType,
        item_name: r.itemName.trim(),
        description: r.description.trim() || null,
        qty: safeQty,
        unit: r.unit.trim() || (r.itemType === 'service' ? 'paket' : 'unit'),
        unit_price: safePrice,
      }
    })
}

function proposalStatusBadge(st: ProposalStatus): string {
  if (st === 'accepted') return 'border border-[#0A6EBD]/30 bg-[#D9F0FB] text-[#063A5E]'
  if (st === 'sent') return 'border border-[#2EC5E6]/50 bg-[#E6F4FB] text-[#0A6EBD]'
  if (st === 'archived') return 'border border-[#CBD5E1] bg-[#F1F5F9] text-[#475569]'
  return 'border border-[#F59E0B]/40 bg-[#FEF3C7] text-[#92400E]'
}

export function ProposalsPage() {
  const { user } = useAuth()
  const { canAccess, hasAddon } = useAccess()
  const hasProposalAddon = hasAddon('proposal')
  const canView =
    hasProposalAddon &&
    (canAccess('pos', 'view') || canAccess('finance_sak', 'view') || canAccess('proposal', 'view'))
  const canCreateEdit =
    hasProposalAddon &&
    (canAccess('pos', 'create_edit') ||
      canAccess('finance_sak', 'create_edit') ||
      canAccess('proposal', 'create_edit'))
  const canDelete =
    hasProposalAddon &&
    (canAccess('pos', 'delete') ||
      canAccess('finance_sak', 'delete') ||
      canAccess('proposal', 'delete'))

  const [branches, setBranches] = useState<
    Array<{ public_id: string; name: string; logo_url?: string | null }>
  >([])
  const [vendorMeta, setVendorMeta] = useState<{
    name: string
    address: string | null
    phone: string | null
    logoUrl: string | null
  } | null>(null)
  const [form, setForm] = useState<ProposalDraftForm>(() =>
    createInitialForm(user?.branch_id || ''),
  )
  const [rows, setRows] = useState<ProposalDraftRow[]>(() => [createDraftRow('goods')])

  const [activePublicId, setActivePublicId] = useState<string | null>(null)
  const [activeProposalNo, setActiveProposalNo] = useState<string | null>(null)
  const [autoSaveState, setAutoSaveState] = useState<AutoSaveState>('idle')
  const [lastSavedTimeLabel, setLastSavedTimeLabel] = useState<string | null>(null)
  const [syncSummary, setSyncSummary] = useState<ProposalSyncSummaryDto | null>(null)

  const [aiGenerating, setAiGenerating] = useState(false)
  const [aiNotice, setAiNotice] = useState<string | null>(null)
  const [markAiOnNextSave, setMarkAiOnNextSave] = useState(false)
  const [pdfExportingId, setPdfExportingId] = useState<string | null>(null)
  const [pdfNotice, setPdfNotice] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState('')

  // Riwayat daftar proposal berpaginasi 10/halaman
  const [listItems, setListItems] = useState<ProposalResponseDto[]>([])
  const [listLoading, setListLoading] = useState(true)
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)
  const [totalCount, setTotalCount] = useState(0)
  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<ProposalStatus | ''>('')
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)

  const dirtyCounterRef = useRef(0)
  const isHydratingRef = useRef(false)
  const activePublicIdRef = useRef<string | null>(activePublicId)
  activePublicIdRef.current = activePublicId
  const autoSaveTimerRef = useRef<number | null>(null)
  const saveInFlightRef = useRef(false)

  const fetchList = useCallback(
    async (targetPage = page) => {
      if (!canView) return
      setListLoading(true)
      try {
        const res = await listProposals({
          q: searchQuery,
          status: statusFilter,
          page: targetPage,
          per_page: 10,
        })
        if (res.total_count > 0 && res.items.length === 0 && targetPage > res.total_pages) {
          setPage(res.total_pages)
          return
        }
        setListItems(res.items)
        setTotalPages(res.total_pages)
        setTotalCount(res.total_count)
      } catch (err) {
        setErrorMsg(
          formatProposalFriendlyError(err, 'Daftar Proposal belum tersedia atau masih kosong.'),
        )
      } finally {
        setListLoading(false)
      }
    },
    [canView, page, searchQuery, statusFilter],
  )

  useEffect(() => {
    if (!canView) return
    void getPosBootstrap()
      .then((boot) => {
        setBranches(boot.branches || [])
        if (boot.settings) {
          setVendorMeta({
            name: boot.settings.farm_name || 'Usaha Niatra',
            address: boot.settings.farm_address || null,
            phone: boot.settings.store_whatsapp || null,
            logoUrl: boot.settings.logo_url || null,
          })
        }
        if (!form.branchId && boot.branches?.[0]?.public_id) {
          setForm((prev) =>
            prev.branchId ? prev : { ...prev, branchId: boot.branches[0].public_id },
          )
        }
      })
      .catch(() => {
        // Fallback ke branch user aktif
      })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canView])

  useEffect(() => {
    void fetchList(page)
  }, [fetchList, page])

  const liveTotalAmount = useMemo(() => {
    let total = 0
    for (const r of rows) {
      if (!r.itemName.trim()) continue
      const q = Number((r.qtyInput || '0').replace(',', '.'))
      const p = Number(r.unitPriceInput || '0')
      if (Number.isFinite(q) && Number.isFinite(p) && q > 0 && p >= 0) {
        total += q * p
      }
    }
    return total
  }, [rows])

  const buildSavePayload = useCallback((): ProposalSavePayload => {
    return {
      branch_id: form.branchId || user?.branch_id || null,
      title: form.title.trim() || 'Draf Proposal Penawaran',
      recipient_name: form.recipientName.trim() || null,
      recipient_company: form.recipientCompany.trim() || null,
      recipient_whatsapp: form.recipientWhatsapp.trim() || null,
      proposal_date: form.proposalDate || getTodayIso(),
      valid_until: form.validUntil || null,
      status: form.status,
      pdf_template: form.pdfTemplate,
      why_text: form.whyText.trim() || null,
      how_text: form.howText.trim() || null,
      what_text: form.whatText.trim() || null,
      illustration_summary: form.illustrationSummary.trim() || null,
      acceptance_reasons: form.acceptanceReasons.map((r) => r.trim()).filter(Boolean),
      closing_notes: form.closingNotes.trim() || null,
      mark_ai_generated: markAiOnNextSave,
      items: buildApiItems(rows),
    }
  }, [form, markAiOnNextSave, rows, user?.branch_id])

  const hasMeaningfulDraftContent = useMemo(() => {
    if (activePublicId) return true
    if (form.title.trim() || form.recipientName.trim() || form.recipientCompany.trim()) return true
    if (
      form.whyText.trim() ||
      form.howText.trim() ||
      form.whatText.trim() ||
      form.illustrationSummary.trim()
    ) {
      return true
    }
    if (form.acceptanceReasons.some((r) => r.trim().length > 0)) return true
    return rows.some((r) => r.itemName.trim().length > 0)
  }, [activePublicId, form, rows])

  const executePersistProposal = useCallback(
    async (triggeredToken: number): Promise<ProposalResponseDto | null> => {
      if (!canCreateEdit || saveInFlightRef.current) return null
      saveInFlightRef.current = true
      setAutoSaveState('saving')
      setErrorMsg('')
      try {
        const payload = buildSavePayload()
        const existingId = activePublicIdRef.current
        const saved = existingId
          ? await updateProposal(existingId, payload)
          : await createProposal(payload)

        setActivePublicId(saved.public_id)
        activePublicIdRef.current = saved.public_id
        setActiveProposalNo(saved.proposal_no)
        setSyncSummary(saved.sync_summary || null)
        setMarkAiOnNextSave(false)

        if (dirtyCounterRef.current === triggeredToken) {
          setAutoSaveState('saved')
          const now = new Date()
          const hh = String(now.getHours()).padStart(2, '0')
          const mm = String(now.getMinutes()).padStart(2, '0')
          setLastSavedTimeLabel(`${hh}:${mm}`)
        } else {
          setAutoSaveState('dirty')
        }
        void fetchList(1)
        return saved
      } catch (err) {
        setAutoSaveState('error')
        setErrorMsg(
          formatProposalFriendlyError(
            err,
            'Gagal auto-save proposal. Silakan tekan Simpan Sekarang.',
          ),
        )
        return null
      } finally {
        saveInFlightRef.current = false
      }
    },
    [buildSavePayload, canCreateEdit, fetchList],
  )

  const markFormDirty = useCallback(() => {
    if (isHydratingRef.current) return
    dirtyCounterRef.current += 1
    setAutoSaveState('dirty')
  }, [])

  // Debounced auto-save saat form/item/narasi berubah
  useEffect(() => {
    if (isHydratingRef.current || !canCreateEdit || !hasMeaningfulDraftContent) return
    if (autoSaveState !== 'dirty') return

    const snapToken = dirtyCounterRef.current
    if (autoSaveTimerRef.current !== null) {
      window.clearTimeout(autoSaveTimerRef.current)
    }
    autoSaveTimerRef.current = window.setTimeout(() => {
      autoSaveTimerRef.current = null
      void executePersistProposal(snapToken)
    }, 1100)

    return () => {
      if (autoSaveTimerRef.current !== null) {
        window.clearTimeout(autoSaveTimerRef.current)
        autoSaveTimerRef.current = null
      }
    }
  }, [autoSaveState, canCreateEdit, executePersistProposal, hasMeaningfulDraftContent])

  function updateFormField<K extends keyof ProposalDraftForm>(
    key: K,
    value: ProposalDraftForm[K],
  ) {
    setForm((prev) => ({ ...prev, [key]: value }))
    markFormDirty()
  }

  function updateDraftRow(rowKey: string, patch: Partial<ProposalDraftRow>) {
    setRows((prev) => prev.map((r) => (r.rowKey === rowKey ? { ...r, ...patch } : r)))
    markFormDirty()
  }

  function addDraftRow(itemType: ProposalItemType) {
    setRows((prev) => [...prev, createDraftRow(itemType)])
    markFormDirty()
  }

  function removeDraftRow(rowKey: string) {
    setRows((prev) => {
      const next = prev.filter((r) => r.rowKey !== rowKey)
      return next.length > 0 ? next : [createDraftRow('goods')]
    })
    markFormDirty()
  }

  function handleMasterItemSelect(rowKey: string, item: MasterItemLookupDto) {
    const roundedSell = Math.round(Number(item.default_sell_price || 0))
    updateDraftRow(rowKey, {
      itemType: 'goods',
      itemName: item.name,
      unit: item.unit_label || 'unit',
      unitPriceInput: roundedSell > 0 ? String(roundedSell) : '0',
      syncBadge: 'Terhubung Master Barang',
    })
  }

  function handleStockActionSelect(rowKey: string, choice: StockChoiceResult) {
    if (choice.action === 'use_stock' && choice.stockItem) {
      const st = choice.stockItem
      const roundedSell = Math.round(Number(st.sell_price || 0))
      updateDraftRow(rowKey, {
        itemType: 'goods',
        itemName: choice.itemName,
        unit: st.unit_label || 'unit',
        unitPriceInput: roundedSell > 0 ? String(roundedSell) : '0',
        syncBadge: `Stok ${st.source_badge} (sisa ${st.available_qty})`,
      })
    } else {
      updateDraftRow(rowKey, {
        itemName: choice.itemName,
        syncBadge: 'Barang baru — otomatis masuk Master & Gudang outlet saat tersimpan',
      })
    }
  }

  function handleStartNewProposal() {
    if (autoSaveTimerRef.current !== null) {
      window.clearTimeout(autoSaveTimerRef.current)
      autoSaveTimerRef.current = null
    }
    isHydratingRef.current = true
    setActivePublicId(null)
    activePublicIdRef.current = null
    setActiveProposalNo(null)
    setForm(createInitialForm(branches[0]?.public_id || user?.branch_id || ''))
    setRows([createDraftRow('goods')])
    setAutoSaveState('idle')
    setLastSavedTimeLabel(null)
    setSyncSummary(null)
    setAiNotice(null)
    setPdfNotice(null)
    setErrorMsg('')
    window.setTimeout(() => {
      isHydratingRef.current = false
    }, 40)
  }

  async function handleLoadProposalForEdit(publicId: string) {
    setErrorMsg('')
    setAiNotice(null)
    setPdfNotice(null)
    try {
      const detail = await getProposalDetail(publicId)
      isHydratingRef.current = true
      setActivePublicId(detail.public_id)
      activePublicIdRef.current = detail.public_id
      setActiveProposalNo(detail.proposal_no)
      setForm({
        branchId: detail.branch_id || user?.branch_id || '',
        title: detail.title,
        recipientName: detail.recipient_name || '',
        recipientCompany: detail.recipient_company || '',
        recipientWhatsapp: detail.recipient_whatsapp || '',
        proposalDate: detail.proposal_date || getTodayIso(),
        validUntil: detail.valid_until || '',
        status: detail.status,
        pdfTemplate: detail.pdf_template || 'brosur_ilustrasi',
        whyText: detail.why_text || '',
        howText: detail.how_text || '',
        whatText: detail.what_text || '',
        illustrationSummary: detail.illustration_summary || '',
        acceptanceReasons: detail.acceptance_reasons || [],
        closingNotes: detail.closing_notes || '',
        contextNotes: '',
      })
      setRows(
        (detail.items || []).length > 0
          ? (detail.items || []).map((it) => ({
              rowKey: `${it.id}-${Math.random().toString(36).slice(2, 6)}`,
              itemType: it.item_type,
              itemName: it.item_name,
              description: it.description || '',
              qtyInput: String(Number(it.qty || 1)),
              unit: it.unit || 'unit',
              unitPriceInput: String(Math.round(Number(it.unit_price || 0))),
              syncBadge:
                it.item_type === 'service'
                  ? 'Jasa Penawaran'
                  : it.master_item_public_id
                    ? 'Tersinkron Master & Gudang'
                    : null,
            }))
          : [createDraftRow('goods')],
      )
      setAutoSaveState('saved')
      setSyncSummary(detail.sync_summary || null)
      window.scrollTo({ top: 0, behavior: 'smooth' })
      window.setTimeout(() => {
        isHydratingRef.current = false
      }, 60)
    } catch (err) {
      isHydratingRef.current = false
      setErrorMsg(
        formatProposalFriendlyError(
          err,
          'Dokumen proposal tidak ditemukan atau sudah dihapus. Daftar akan diperbarui.',
        ),
      )
      void fetchList(page)
    }
  }

  async function handleGenerateAiNarrative() {
    if (!canCreateEdit || aiGenerating) return
    setAiGenerating(true)
    setAiNotice(null)
    setErrorMsg('')
    try {
      const apiItems = buildApiItems(rows)
      const res = await generateProposalAiNarrative({
        branch_id: form.branchId || user?.branch_id || null,
        title: form.title.trim() || 'Proposal Penawaran Kerja Sama',
        recipient_name: form.recipientName.trim() || null,
        recipient_company: form.recipientCompany.trim() || null,
        context_notes: form.contextNotes.trim() || null,
        items: apiItems,
      })
      setForm((prev) => ({
        ...prev,
        whyText: res.why_text,
        howText: res.how_text,
        whatText: res.what_text,
        illustrationSummary: res.illustration_summary,
        acceptanceReasons: res.acceptance_reasons,
      }))
      setMarkAiOnNextSave(res.used_ai_setting)
      setAiNotice(res.notice_message)
      markFormDirty()
    } catch (err) {
      setErrorMsg(
        formatProposalFriendlyError(err, 'Gagal menyusun narasi proposal AI.'),
      )
    } finally {
      setAiGenerating(false)
    }
  }

  async function handleDeleteProposal(publicId: string) {
    if (!canDelete || deletingId) return
    setDeletingId(publicId)
    setErrorMsg('')
    try {
      await deleteProposal(publicId)
      setConfirmDeleteId(null)
      if (activePublicId === publicId) {
        handleStartNewProposal()
      }
      setPdfNotice('Proposal berhasil dihapus dari daftar.')
      if (listItems.length <= 1 && page > 1) {
        setPage(page - 1)
      } else {
        await fetchList(page)
      }
    } catch (err) {
      setErrorMsg(formatProposalFriendlyError(err, 'Gagal menghapus proposal.'))
    } finally {
      setDeletingId(null)
    }
  }

  function buildCurrentProposalSnapshotDto(): ProposalResponseDto {
    const apiItems = buildApiItems(rows)
    const nowIso = new Date().toISOString()
    const mappedItems = apiItems.map((it, idx) => {
      const q = Number(it.qty || '1')
      const p = Number(it.unit_price || '0')
      const sub = (Number.isFinite(q) ? q : 1) * (Number.isFinite(p) ? p : 0)
      return {
        id: idx + 1,
        item_type: it.item_type,
        master_item_public_id: null,
        item_name: it.item_name,
        description: it.description || null,
        qty: it.qty,
        unit: it.unit || 'unit',
        unit_price: it.unit_price,
        subtotal: sub.toFixed(2),
        sync_status: null,
      }
    })
    return {
      public_id: activePublicId || 'draft-local',
      branch_id: form.branchId || user?.branch_id || null,
      proposal_no: activeProposalNo || 'PRP-DRAF',
      title: form.title.trim() || 'Proposal Penawaran Kerja Sama',
      recipient_name: form.recipientName.trim() || null,
      recipient_company: form.recipientCompany.trim() || null,
      recipient_whatsapp: form.recipientWhatsapp.trim() || null,
      proposal_date: form.proposalDate || getTodayIso(),
      valid_until: form.validUntil || null,
      status: form.status,
      pdf_template: form.pdfTemplate,
      why_text: form.whyText.trim() || null,
      how_text: form.howText.trim() || null,
      what_text: form.whatText.trim() || null,
      illustration_summary: form.illustrationSummary.trim() || null,
      acceptance_reasons: form.acceptanceReasons.map((r) => r.trim()).filter(Boolean),
      closing_notes: form.closingNotes.trim() || null,
      total_amount: liveTotalAmount.toFixed(2),
      ai_generated_at: markAiOnNextSave ? nowIso : null,
      last_autosaved_at: nowIso,
      created_at: nowIso,
      items: mappedItems,
      sync_summary: syncSummary || {
        master_created_count: 0,
        warehouse_registered_count: 0,
        synced_item_names: [],
      },
    }
  }

  async function exportProposalToPdf(targetProposal: ProposalResponseDto, exportKey: string) {
    setPdfExportingId(exportKey)
    setPdfNotice(null)
    setErrorMsg('')
    try {
      const branch = branches.find((b) => b.public_id === targetProposal.branch_id) || branches[0]
      const blob = await buildProposalA4PdfBlob(targetProposal, {
        vendorName: vendorMeta?.name || 'Usaha Niatra',
        vendorAddress: vendorMeta?.address || 'Alamat usaha',
        vendorPhone: vendorMeta?.phone || '-',
        logoUrl: branch?.logo_url || vendorMeta?.logoUrl || null,
        branchName: branch?.name || null,
        pdfTemplate:
          (targetProposal.pdf_template &&
            PROPOSAL_PDF_TEMPLATE_META[targetProposal.pdf_template] &&
            targetProposal.pdf_template) ||
          form.pdfTemplate ||
          'brosur_ilustrasi',
      })
      const rawSlug = (targetProposal.proposal_no || targetProposal.title || 'proposal')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 48)
      const safeFileName = `proposal-${rawSlug || 'niatra'}.pdf`
      const feedback = await savePdfDocumentWithFeedback(blob, safeFileName, '', {
        preferDirectDownload: true,
      })
      setPdfNotice(feedback.message)
    } catch (err) {
      setErrorMsg(
        formatProposalFriendlyError(err, 'Gagal membuat file PDF proposal.'),
      )
    } finally {
      setPdfExportingId(null)
    }
  }

  async function handleExportActiveProposalPdf() {
    if (pdfExportingId || !hasMeaningfulDraftContent) return
    if (autoSaveTimerRef.current !== null) {
      window.clearTimeout(autoSaveTimerRef.current)
      autoSaveTimerRef.current = null
    }

    let docToExport: ProposalResponseDto | null = null
    if (canCreateEdit && (autoSaveState === 'dirty' || !activePublicId)) {
      docToExport = await executePersistProposal(dirtyCounterRef.current)
    } else if (activePublicId) {
      try {
        docToExport = await getProposalDetail(activePublicId)
      } catch {
        docToExport = buildCurrentProposalSnapshotDto()
      }
    }

    if (!docToExport) {
      docToExport = buildCurrentProposalSnapshotDto()
    }
    await exportProposalToPdf(docToExport, 'active')
  }

  function updateReasonAt(index: number, nextValue: string) {
    setForm((prev) => {
      const nextReasons = [...prev.acceptanceReasons]
      nextReasons[index] = nextValue
      return { ...prev, acceptanceReasons: nextReasons }
    })
    markFormDirty()
  }

  function addReasonRow() {
    setForm((prev) => ({
      ...prev,
      acceptanceReasons: [...prev.acceptanceReasons, ''],
    }))
    markFormDirty()
  }

  function removeReasonAt(index: number) {
    setForm((prev) => ({
      ...prev,
      acceptanceReasons: prev.acceptanceReasons.filter((_, i) => i !== index),
    }))
    markFormDirty()
  }

  const autoSaveChip = (() => {
    if (autoSaveState === 'saving') {
      return {
        text: 'Menyimpan otomatis...',
        cls: 'border-[#0A6EBD]/30 bg-[#E6F4FB] text-[#0A6EBD]',
      }
    }
    if (autoSaveState === 'saved') {
      return {
        text: lastSavedTimeLabel
          ? `Tersimpan otomatis (${lastSavedTimeLabel})`
          : 'Tersimpan otomatis',
        cls: 'border-[#0A6EBD]/30 bg-[#D9F0FB] text-[#063A5E]',
      }
    }
    if (autoSaveState === 'dirty') {
      return {
        text: 'Perubahan belum tersimpan (auto-save aktif)...',
        cls: 'border-[#F59E0B]/40 bg-[#FEF3C7] text-[#92400E]',
      }
    }
    if (autoSaveState === 'error') {
      return {
        text: 'Gagal auto-save — klik Simpan Sekarang',
        cls: 'border-[#EF4444]/40 bg-[#FEE2E2] text-[#B91C1C]',
      }
    }
    return {
      text: 'Auto-Save Siap (otomatis menyimpan saat diketik)',
      cls: 'border-[#D6EBF7] bg-[#EFF8FD] text-[#063A5E]',
    }
  })()

  const pageNumbers = useMemo(() => {
    if (totalPages <= 1) return [1]
    const maxButtons = 5
    let start = Math.max(1, page - 2)
    const end = Math.min(totalPages, start + maxButtons - 1)
    start = Math.max(1, end - maxButtons + 1)
    const result: number[] = []
    for (let i = start; i <= end; i += 1) {
      result.push(i)
    }
    return result
  }, [page, totalPages])

  const startItemNumber = totalCount === 0 ? 0 : (page - 1) * 10 + 1
  const endItemNumber = Math.min(totalCount, (page - 1) * 10 + listItems.length)

  return (
    <AppShell
      title="Proposal & Penawaran AI"
      subtitle="Buat proposal barang & jasa dengan narasi Kenapa/Bagaimana/Apa siap edit"
    >
      {!hasProposalAddon ? (
        <AccessGuardNotice
          badgeText="Add-On Belum Aktif"
          title="Add-On Proposal / Penawaran Belum Aktif"
          message="Paket usaha Anda saat ini belum menyertakan Add-On Proposal / Penawaran. Aktifkan lewat menu Pengaturan → Add-On & Paket atau hubungi admin."
        />
      ) : !canView ? (
        <AccessGuardNotice message="Akun Anda belum memiliki izin melihat halaman Proposal / Penawaran." />
      ) : (
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-[8px] pb-[calc(28px+env(safe-area-inset-bottom,0px))] lg:gap-4 lg:pb-6">
          <FinancePageHeader
            title="Proposal & Penawaran (Add-On)"
            subtitle="Susun penawaran barang & jasa lengkap dengan narasi Kenapa/Bagaimana/Apa, alasan penerimaan AI yang bisa diedit bebas, auto-save, dan sinkron otomatis ke Master & Gudang outlet."
            primaryAction={
              <div className="flex flex-wrap items-center gap-2">
                {canCreateEdit && (
                  <>
                    <button
                      type="button"
                      onClick={handleStartNewProposal}
                      data-testid="proposal-new-btn"
                      className="pond-btn-secondary anim-bounce-btn inline-flex min-h-[44px] items-center justify-center px-3.5 text-[12.5px] font-extrabold"
                    >
                      + Proposal Baru
                    </button>
                    <button
                      type="button"
                      onClick={() => void executePersistProposal(dirtyCounterRef.current)}
                      disabled={autoSaveState === 'saving' || !hasMeaningfulDraftContent}
                      data-testid="proposal-save-now-btn"
                      className="pond-btn-primary anim-bounce-btn inline-flex min-h-[44px] items-center justify-center px-4 text-[12.5px] font-extrabold disabled:opacity-55"
                    >
                      {autoSaveState === 'saving' ? 'Menyimpan...' : 'Simpan Sekarang'}
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => void handleExportActiveProposalPdf()}
                  disabled={pdfExportingId !== null || !hasMeaningfulDraftContent}
                  data-testid="proposal-export-pdf-btn"
                  className="pond-btn-secondary anim-bounce-btn inline-flex min-h-[44px] items-center justify-center border-[#0A6EBD]/40 bg-[#E6F4FB] px-3.5 text-[12.5px] font-extrabold text-[#063A5E] disabled:opacity-55"
                >
                  {pdfExportingId === 'active' ? 'Membuat PDF...' : 'Ekspor / Simpan PDF'}
                </button>
                <Link
                  to="/app/invoices"
                  className="pond-btn-secondary anim-bounce-btn inline-flex min-h-[44px] items-center justify-center px-3.5 text-[12.5px] font-bold"
                >
                  Ke Buat Kuitansi &rarr;
                </Link>
              </div>
            }
          />

          {/* Status Auto-Save & Auto-Sync Barang */}
          <div className="pond-card flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
            <div className="flex flex-wrap items-center gap-2">
              {activeProposalNo && (
                <span className="rounded-full bg-[#063A5E] px-2.5 py-0.5 font-mono text-[11px] font-extrabold text-white">
                  {activeProposalNo}
                </span>
              )}
              <span
                data-testid="proposal-autosave-badge"
                className={`rounded-full border px-3 py-0.5 text-[11.5px] font-extrabold ${autoSaveChip.cls}`}
              >
                {autoSaveChip.text}
              </span>
            </div>
            <span className="text-[12.5px] font-extrabold text-[#063A5E]">
              Total Penawaran:{' '}
              <span className="font-mono text-[#0A6EBD]">{formatRupiah(liveTotalAmount)}</span>
            </span>
          </div>

          {syncSummary &&
            (syncSummary.master_created_count > 0 ||
              syncSummary.warehouse_registered_count > 0) && (
              <div
                data-testid="proposal-sync-banner"
                className="rounded-[12px] border border-[#2EC5E6] bg-[#EFF8FD] px-3 py-2 text-[12px] font-semibold text-[#063A5E]"
              >
                Item barang baru otomatis terdaftar ke Master &amp; Gudang outlet:{' '}
                <strong>{syncSummary.synced_item_names.join(', ')}</strong> (tanpa mempengaruhi jurnal keuangan/SAK).
              </div>
            )}

          {pdfNotice && (
            <div
              data-testid="proposal-pdf-notice"
              className="rounded-[12px] border border-[#0A6EBD]/35 bg-[#D9F0FB] px-3 py-2 text-[12px] font-bold text-[#063A5E]"
            >
              {pdfNotice}
            </div>
          )}

          {errorMsg && (
            <div className="rounded-[12px] border border-[#EF4444]/40 bg-[#FEE2E2] px-3 py-2 text-[12.5px] font-bold text-[#B91C1C]">
              {errorMsg}
            </div>
          )}

          {/* Bagian 1: Identitas Proposal & Penerima */}
          <section className="pond-card p-3 lg:p-4">
            <h2 className="pond-h2 text-[#063A5E]">1. Info Proposal &amp; Penerima Tawaran</h2>
            <div className="mt-2.5 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-[11.5px] font-bold text-[#063A5E]">
                  Judul Proposal / Penawaran
                </label>
                <div className="flex items-start gap-2">
                  <input
                    type="text"
                    value={form.title}
                    onChange={(e) => updateFormField('title', e.target.value)}
                    disabled={!canCreateEdit}
                    data-testid="proposal-title-input"
                    placeholder="Contoh: Penawaran Pengadaan Pakan & Perawatan Kolam"
                    className="pond-input min-h-[44px] flex-1 bg-white px-3 text-[13px]"
                  />
                  <VoiceMicButton
                    compact
                    value={form.title}
                    onChange={(next) => updateFormField('title', next)}
                    disabled={!canCreateEdit}
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-[11.5px] font-bold text-[#063A5E]">
                  Nama Penerima / PIC
                </label>
                <input
                  type="text"
                  value={form.recipientName}
                  onChange={(e) => updateFormField('recipientName', e.target.value)}
                  disabled={!canCreateEdit}
                  data-testid="proposal-recipient-name-input"
                  placeholder="Nama penerima atau pimpinan"
                  className="pond-input min-h-[44px] w-full bg-white px-3 text-[13px]"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11.5px] font-bold text-[#063A5E]">
                  Perusahaan / Instansi Penerima
                </label>
                <input
                  type="text"
                  value={form.recipientCompany}
                  onChange={(e) => updateFormField('recipientCompany', e.target.value)}
                  disabled={!canCreateEdit}
                  data-testid="proposal-recipient-company-input"
                  placeholder="Contoh: CV Kolam Makmur / Dinas / Komunitas"
                  className="pond-input min-h-[44px] w-full bg-white px-3 text-[13px]"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11.5px] font-bold text-[#063A5E]">
                  No. WhatsApp Penerima
                </label>
                <input
                  type="tel"
                  value={form.recipientWhatsapp}
                  onChange={(e) => updateFormField('recipientWhatsapp', e.target.value)}
                  disabled={!canCreateEdit}
                  placeholder="0812..."
                  className="pond-input min-h-[44px] w-full bg-white px-3 text-[13px]"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11.5px] font-bold text-[#063A5E]">
                  Status Penawaran
                </label>
                <select
                  value={form.status}
                  onChange={(e) => updateFormField('status', e.target.value as ProposalStatus)}
                  disabled={!canCreateEdit}
                  className="pond-input min-h-[44px] w-full bg-white px-3 text-[13px] font-semibold"
                >
                  {(Object.keys(PROPOSAL_STATUS_LABELS) as ProposalStatus[]).map((st) => (
                    <option key={st} value={st}>
                      {PROPOSAL_STATUS_LABELS[st]}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-[11.5px] font-bold text-[#063A5E]">
                  Tanggal Proposal
                </label>
                <input
                  type="date"
                  value={form.proposalDate}
                  onChange={(e) => updateFormField('proposalDate', e.target.value)}
                  disabled={!canCreateEdit}
                  className="pond-input min-h-[44px] w-full bg-white px-3 text-[13px]"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11.5px] font-bold text-[#063A5E]">
                  Berlaku Sampai (Opsional)
                </label>
                <input
                  type="date"
                  value={form.validUntil}
                  onChange={(e) => updateFormField('validUntil', e.target.value)}
                  disabled={!canCreateEdit}
                  className="pond-input min-h-[44px] w-full bg-white px-3 text-[13px]"
                />
              </div>

              {branches.length > 0 && (
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-[11.5px] font-bold text-[#063A5E]">
                    Outlet / Cabang Penginput (Auto-Sync Gudang)
                  </label>
                  <select
                    value={form.branchId}
                    onChange={(e) => updateFormField('branchId', e.target.value)}
                    disabled={!canCreateEdit}
                    className="pond-input min-h-[44px] w-full bg-white px-3 text-[13px]"
                  >
                    {branches.map((b) => (
                      <option key={b.public_id} value={b.public_id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="sm:col-span-2">
                <label className="mb-1.5 block text-[11.5px] font-bold text-[#063A5E]">
                  Template Tampilan PDF Proposal (Auto-Save)
                </label>
                <div
                  data-testid="proposal-template-picker"
                  className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4"
                >
                  {(
                    Object.keys(PROPOSAL_PDF_TEMPLATE_META) as ProposalPdfTemplate[]
                  ).map((tplKey) => {
                    const tplMeta = PROPOSAL_PDF_TEMPLATE_META[tplKey]
                    const isSelected = form.pdfTemplate === tplKey
                    return (
                      <button
                        key={tplKey}
                        type="button"
                        disabled={!canCreateEdit}
                        onClick={() => updateFormField('pdfTemplate', tplKey)}
                        data-testid={`proposal-template-${tplKey}`}
                        aria-pressed={isSelected}
                        className={`flex min-h-[64px] flex-col items-start justify-between rounded-[12px] border p-2.5 text-left transition ${
                          isSelected
                            ? 'border-[#0A6EBD] bg-[#E6F4FB] shadow-sm ring-1 ring-[#0A6EBD]/40'
                            : 'border-[#D6EBF7] bg-white hover:bg-[#F5FBFE]'
                        } disabled:opacity-60`}
                      >
                        <div className="flex w-full items-center justify-between gap-1.5">
                          <span className="text-[12.5px] font-extrabold text-[#063A5E]">
                            {tplMeta.label}
                          </span>
                          {isSelected && (
                            <span className="rounded-full bg-[#0A6EBD] px-2 py-0.5 text-[10px] font-extrabold text-white">
                              Aktif
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-[11px] leading-snug text-[#5B7A8C]">
                          {tplMeta.desc}
                        </p>
                      </button>
                    )
                  })}
                </div>
              </div>
            </div>
          </section>

          {/* Bagian 2: Daftar Item Barang & Jasa */}
          <section className="pond-card p-3 lg:p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="pond-h2 text-[#063A5E]">2. Daftar Item Barang &amp; Jasa</h2>
                <p className="text-[11.5px] text-[#5B7A8C]">
                  Item <strong>Barang</strong> baru otomatis masuk Master Barang &amp; Gudang outlet ini saat auto-save (tanpa memotong stok/jurnal SAK).
                </p>
              </div>
              {canCreateEdit && (
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => addDraftRow('goods')}
                    data-testid="proposal-add-goods-btn"
                    className="pond-btn-secondary min-h-[44px] px-3 text-[12px] font-extrabold"
                  >
                    + Item Barang
                  </button>
                  <button
                    type="button"
                    onClick={() => addDraftRow('service')}
                    data-testid="proposal-add-service-btn"
                    className="pond-btn-secondary min-h-[44px] px-3 text-[12px] font-extrabold"
                  >
                    + Item Jasa
                  </button>
                </div>
              )}
            </div>

            <div className="mt-2.5 flex flex-col gap-2.5">
              {rows.map((row, idx) => {
                const qVal = Number((row.qtyInput || '0').replace(',', '.'))
                const pVal = Number(row.unitPriceInput || '0')
                const subTotal =
                  Number.isFinite(qVal) && Number.isFinite(pVal) && qVal > 0 && pVal >= 0
                    ? qVal * pVal
                    : 0
                return (
                  <div
                    key={row.rowKey}
                    data-testid={`proposal-item-row-${idx}`}
                    className="rounded-[14px] border border-[#D6EBF7] bg-[#FAFDFE] p-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <span className="rounded-full bg-[#063A5E] px-2 py-0.5 text-[10.5px] font-extrabold text-white">
                          #{idx + 1}
                        </span>
                        <div className="inline-flex rounded-[10px] border border-[#D6EBF7] bg-white p-0.5">
                          <button
                            type="button"
                            disabled={!canCreateEdit}
                            onClick={() =>
                              updateDraftRow(row.rowKey, {
                                itemType: 'goods',
                                unit: row.unit === 'paket' ? 'unit' : row.unit,
                              })
                            }
                            className={`min-h-[36px] rounded-[8px] px-3 text-[11.5px] font-extrabold ${
                              row.itemType === 'goods'
                                ? 'bg-[#0A6EBD] text-white'
                                : 'text-[#5B7A8C]'
                            }`}
                          >
                            Barang
                          </button>
                          <button
                            type="button"
                            disabled={!canCreateEdit}
                            onClick={() =>
                              updateDraftRow(row.rowKey, {
                                itemType: 'service',
                                unit: row.unit === 'unit' ? 'paket' : row.unit,
                                syncBadge: 'Jasa Penawaran (non-stok gudang)',
                              })
                            }
                            className={`min-h-[36px] rounded-[8px] px-3 text-[11.5px] font-extrabold ${
                              row.itemType === 'service'
                                ? 'bg-[#063A5E] text-white'
                                : 'text-[#5B7A8C]'
                            }`}
                          >
                            Jasa
                          </button>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[12.5px] font-extrabold text-[#0A6EBD]">
                          {formatRupiah(subTotal)}
                        </span>
                        {canCreateEdit && (
                          <button
                            type="button"
                            onClick={() => removeDraftRow(row.rowKey)}
                            className="min-h-[36px] rounded-[8px] border border-[#FECACA] bg-[#FEF2F2] px-2.5 text-[11px] font-bold text-[#B91C1C]"
                          >
                            Hapus
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <div className="sm:col-span-2">
                        <label className="mb-1 block text-[11px] font-bold text-[#476B84]">
                          {row.itemType === 'goods' ? 'Nama Barang' : 'Nama Jasa / Layanan'}
                        </label>
                        <div className="flex items-start gap-2">
                          <div className="min-w-0 flex-1">
                            {row.itemType === 'goods' ? (
                              <SmartItemNameInput
                                testId={`proposal-item-name-${idx}`}
                                value={row.itemName}
                                onChange={(val) => updateDraftRow(row.rowKey, { itemName: val })}
                                onSelectMasterItem={(item) =>
                                  handleMasterItemSelect(row.rowKey, item)
                                }
                                onSelectStockAction={(choice) =>
                                  handleStockActionSelect(row.rowKey, choice)
                                }
                                enableMasterLookup
                                enableStockDetection
                                showAutoSaveNewHint
                                autoSaveHintText="Barang baru otomatis masuk Master & Gudang outlet"
                                activeStockBadge={row.syncBadge}
                                onClearStockLink={() =>
                                  updateDraftRow(row.rowKey, { syncBadge: null })
                                }
                                disabled={!canCreateEdit}
                                placeholder="Ketik nama barang / pilih dari Master & Gudang..."
                                className="pond-input min-h-[44px] w-full bg-white px-3 text-[13px]"
                              />
                            ) : (
                              <input
                                type="text"
                                data-testid={`proposal-item-name-${idx}`}
                                value={row.itemName}
                                onChange={(e) =>
                                  updateDraftRow(row.rowKey, { itemName: e.target.value })
                                }
                                disabled={!canCreateEdit}
                                placeholder="Contoh: Jasa Instalasi Pipa & Perawatan Kolam"
                                className="pond-input min-h-[44px] w-full bg-white px-3 text-[13px]"
                              />
                            )}
                          </div>
                          <VoiceMicButton
                            compact
                            value={row.itemName}
                            onChange={(next) => updateDraftRow(row.rowKey, { itemName: next })}
                            disabled={!canCreateEdit}
                          />
                        </div>
                      </div>

                      <div className="sm:col-span-2">
                        <input
                          type="text"
                          value={row.description}
                          onChange={(e) =>
                            updateDraftRow(row.rowKey, { description: e.target.value })
                          }
                          disabled={!canCreateEdit}
                          placeholder="Spesifikasi / keterangan singkat item (opsional)..."
                          className="pond-input min-h-[40px] w-full bg-white px-3 text-[12px]"
                        />
                      </div>

                      <div className="grid grid-cols-3 gap-2 sm:col-span-2">
                        <div>
                          <label className="mb-1 block text-[11px] font-bold text-[#476B84]">
                            Jumlah
                          </label>
                          <input
                            type="text"
                            inputMode="decimal"
                            value={row.qtyInput}
                            onChange={(e) =>
                              updateDraftRow(row.rowKey, { qtyInput: e.target.value })
                            }
                            disabled={!canCreateEdit}
                            className="pond-input min-h-[44px] w-full bg-white px-2.5 text-[13px] font-bold"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] font-bold text-[#476B84]">
                            Satuan
                          </label>
                          <input
                            type="text"
                            value={row.unit}
                            onChange={(e) => updateDraftRow(row.rowKey, { unit: e.target.value })}
                            disabled={!canCreateEdit}
                            placeholder="unit / paket"
                            className="pond-input min-h-[44px] w-full bg-white px-2.5 text-[13px]"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] font-bold text-[#476B84]">
                            Harga Satuan
                          </label>
                          <RupiahInput
                            value={row.unitPriceInput}
                            onChange={(val) =>
                              updateDraftRow(row.rowKey, { unitPriceInput: val })
                            }
                            disabled={!canCreateEdit}
                            className="pond-input min-h-[44px] w-full bg-white px-2.5 text-[13px] font-bold"
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          </section>

          {/* Bagian 3: Generator AI Narasi (Kenapa / Bagaimana / Apa / Ilustrasi / Alasan) — Bisa Diedit Bebas */}
          <section className="pond-card p-3 lg:p-4">
            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="pond-h2 text-[#063A5E]">
                  3. Penjabaran Proposal AI &amp; Alasan Menerima Tawaran
                </h2>
                <p className="text-[11.5px] text-[#5B7A8C]">
                  Tekan tombol di samping untuk menyusun naskah otomatis dari item &amp; jasa di atas, lalu edit bebas sesuka Anda (tersimpan otomatis).
                </p>
              </div>
              {canCreateEdit && (
                <button
                  type="button"
                  onClick={() => void handleGenerateAiNarrative()}
                  disabled={aiGenerating}
                  data-testid="proposal-generate-ai-btn"
                  className="anim-bounce-btn inline-flex min-h-[48px] shrink-0 items-center justify-center gap-2 rounded-[14px] bg-gradient-to-r from-[#063A5E] to-[#0A6EBD] px-4 text-[13px] font-extrabold text-white shadow-sm hover:opacity-95 disabled:opacity-60"
                >
                  <span>
                    {aiGenerating ? 'Menyusun Narasi AI...' : 'Susun / Perbarui Narasi AI'}
                  </span>
                </button>
              )}
            </div>

            {canCreateEdit && (
              <div className="mt-2.5">
                <label className="mb-1 block text-[11px] font-bold text-[#476B84]">
                  Konteks / Kebutuhan Khusus Klien untuk AI (Opsional)
                </label>
                <input
                  type="text"
                  value={form.contextNotes}
                  onChange={(e) => updateFormField('contextNotes', e.target.value)}
                  placeholder="Contoh: Kolam butuh instalasi sebelum akhir bulan dan garansi pendampingan 2 minggu..."
                  className="pond-input min-h-[42px] w-full bg-[#FAFDFE] px-3 text-[12.5px]"
                />
              </div>
            )}

            {aiNotice && (
              <div
                data-testid="proposal-ai-notice"
                className="mt-2.5 rounded-[12px] border border-[#2EC5E6]/60 bg-[#E6F4FB] px-3 py-2 text-[12px] font-semibold text-[#063A5E]"
              >
                {aiNotice}
              </div>
            )}

            <div className="mt-3 flex flex-col gap-3">
              <div>
                <div className="mb-1 flex items-center justify-between gap-2">
                  <label className="text-[12px] font-extrabold text-[#063A5E]">
                    Kenapa (Latar Belakang &amp; Tujuan Proposal)
                  </label>
                  <VoiceMicButton
                    compact
                    value={form.whyText}
                    onChange={(next) => updateFormField('whyText', next)}
                    disabled={!canCreateEdit}
                  />
                </div>
                <textarea
                  rows={3}
                  value={form.whyText}
                  onChange={(e) => updateFormField('whyText', e.target.value)}
                  disabled={!canCreateEdit}
                  data-testid="proposal-why-input"
                  placeholder="Jelaskan kenapa klien membutuhkan penawaran ini..."
                  className="pond-input w-full bg-white p-3 text-[13px] leading-relaxed"
                />
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between gap-2">
                  <label className="text-[12px] font-extrabold text-[#063A5E]">
                    Bagaimana (Cara Pengerjaan / Pengadaan &amp; Jadwal)
                  </label>
                  <VoiceMicButton
                    compact
                    value={form.howText}
                    onChange={(next) => updateFormField('howText', next)}
                    disabled={!canCreateEdit}
                  />
                </div>
                <textarea
                  rows={3}
                  value={form.howText}
                  onChange={(e) => updateFormField('howText', e.target.value)}
                  disabled={!canCreateEdit}
                  data-testid="proposal-how-input"
                  placeholder="Jelaskan langkah pengadaan barang atau pengerjaan jasa..."
                  className="pond-input w-full bg-white p-3 text-[13px] leading-relaxed"
                />
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between gap-2">
                  <label className="text-[12px] font-extrabold text-[#063A5E]">
                    Apa (Paket Barang / Jasa &amp; Manfaat yang Diterima)
                  </label>
                  <VoiceMicButton
                    compact
                    value={form.whatText}
                    onChange={(next) => updateFormField('whatText', next)}
                    disabled={!canCreateEdit}
                  />
                </div>
                <textarea
                  rows={3}
                  value={form.whatText}
                  onChange={(e) => updateFormField('whatText', e.target.value)}
                  disabled={!canCreateEdit}
                  data-testid="proposal-what-input"
                  placeholder="Uraikan item, jumlah, dan hasil yang diterima..."
                  className="pond-input w-full bg-white p-3 text-[13px] leading-relaxed"
                />
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between gap-2">
                  <label className="text-[12px] font-extrabold text-[#063A5E]">
                    Ilustrasi Singkat Item &amp; Jasa
                  </label>
                  <VoiceMicButton
                    compact
                    value={form.illustrationSummary}
                    onChange={(next) => updateFormField('illustrationSummary', next)}
                    disabled={!canCreateEdit}
                  />
                </div>
                <textarea
                  rows={2}
                  value={form.illustrationSummary}
                  onChange={(e) => updateFormField('illustrationSummary', e.target.value)}
                  disabled={!canCreateEdit}
                  data-testid="proposal-illustration-input"
                  placeholder="Gambaran ringkas penerapan item dan jasa yang ditawarkan..."
                  className="pond-input w-full bg-white p-3 text-[13px] leading-relaxed"
                />
              </div>

              <div className="rounded-[14px] border border-[#D6EBF7] bg-[#EFF8FD] p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-[12.5px] font-extrabold text-[#063A5E]">
                    Alasan Masuk Akal Menerima Tawaran Ini (Bisa Diedit)
                  </label>
                  {canCreateEdit && (
                    <button
                      type="button"
                      onClick={addReasonRow}
                      data-testid="proposal-add-reason-btn"
                      className="pond-btn-secondary min-h-[40px] px-3 text-[11.5px] font-extrabold"
                    >
                      + Tambah Alasan
                    </button>
                  )}
                </div>

                {form.acceptanceReasons.length === 0 ? (
                  <p className="mt-2 text-[12px] text-[#5B7A8C]">
                    Belum ada poin alasan. Klik <strong>Susun / Perbarui Narasi AI</strong> di atas atau <strong>+ Tambah Alasan</strong>.
                  </p>
                ) : (
                  <div className="mt-2 flex flex-col gap-2">
                    {form.acceptanceReasons.map((reason, rIdx) => (
                      <div key={rIdx} className="flex items-start gap-2">
                        <span className="mt-2.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#0A6EBD] text-[11px] font-extrabold text-white">
                          {rIdx + 1}
                        </span>
                        <input
                          type="text"
                          value={reason}
                          onChange={(e) => updateReasonAt(rIdx, e.target.value)}
                          disabled={!canCreateEdit}
                          data-testid={`proposal-reason-input-${rIdx}`}
                          placeholder="Tulis alasan kuat kenapa tawaran ini layak diterima..."
                          className="pond-input min-h-[44px] flex-1 bg-white px-3 text-[12.5px]"
                        />
                        {canCreateEdit && (
                          <button
                            type="button"
                            onClick={() => removeReasonAt(rIdx)}
                            className="min-h-[44px] shrink-0 rounded-[10px] border border-[#FECACA] bg-white px-2.5 text-[11px] font-bold text-[#B91C1C]"
                          >
                            Hapus
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <label className="mb-1 block text-[12px] font-extrabold text-[#063A5E]">
                  Catatan Penutup (Universal)
                </label>
                <input
                  type="text"
                  value={form.closingNotes}
                  onChange={(e) => updateFormField('closingNotes', e.target.value)}
                  disabled={!canCreateEdit}
                  className="pond-input min-h-[44px] w-full bg-white px-3 text-[13px]"
                />
              </div>
            </div>
          </section>

          {/* Bagian 4: Log / Daftar Proposal Tersimpan (Paginasi 10 item per halaman) */}
          <section data-testid="proposal-log-section" className="pond-card p-3 lg:p-4">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="pond-h2 text-[#063A5E]">
                  Log &amp; Daftar Proposal ({totalCount})
                </h2>
                <p className="text-[11.5px] text-[#5B7A8C]">
                  {totalCount > 0
                    ? `Menampilkan ${startItemNumber}–${endItemNumber} dari ${totalCount} proposal (10 item/halaman).`
                    : 'Menampilkan tepat 10 proposal per halaman. Edit, Ekspor PDF, atau Hapus langsung per item.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value)
                    setPage(1)
                  }}
                  placeholder="Cari nomor, judul, penerima..."
                  className="pond-input min-h-[44px] bg-white px-3 text-[12.5px] sm:w-56"
                />
                <select
                  value={statusFilter}
                  onChange={(e) => {
                    setStatusFilter(e.target.value as ProposalStatus | '')
                    setPage(1)
                  }}
                  className="pond-input min-h-[44px] bg-white px-3 text-[12.5px] font-semibold"
                >
                  <option value="">Semua Status</option>
                  {(Object.keys(PROPOSAL_STATUS_LABELS) as ProposalStatus[]).map((st) => (
                    <option key={st} value={st}>
                      {PROPOSAL_STATUS_LABELS[st]}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {listLoading ? (
              <div className="mt-3">
                <CardLoadingSkeleton rows={3} label="Memuat daftar proposal..." />
              </div>
            ) : listItems.length === 0 ? (
              <div className="mt-3 rounded-[12px] border border-dashed border-[#94B4C7] bg-[#FAFDFE] p-4 text-center text-[12.5px] text-[#5B7A8C]">
                Belum ada dokumen proposal yang cocok. Mulai ketik di form atas untuk membuat otomatis.
              </div>
            ) : (
              <div className="mt-3 flex flex-col gap-2.5">
                {listItems.map((prop) => {
                  const isEditingThis = activePublicId === prop.public_id
                  const isConfirmDelete = confirmDeleteId === prop.public_id
                  const hasNarrative = Boolean(
                    prop.why_text || prop.how_text || prop.what_text || prop.acceptance_reasons?.length,
                  )
                  return (
                    <div
                      key={prop.public_id}
                      data-testid={`proposal-list-card-${prop.proposal_no}`}
                      className={`flex flex-col justify-between gap-2.5 rounded-[14px] border p-3 sm:flex-row sm:items-center ${
                        isEditingThis
                          ? 'border-[#0A6EBD] bg-[#E6F4FB]/70'
                          : 'border-[#D6EBF7] bg-white'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-[11.5px] font-extrabold text-[#063A5E]">
                            {prop.proposal_no}
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10.5px] font-extrabold ${proposalStatusBadge(
                              prop.status,
                            )}`}
                          >
                            {PROPOSAL_STATUS_LABELS[prop.status] || 'Draf'}
                          </span>
                          {hasNarrative && (
                            <span className="rounded-full bg-[#EFF8FD] px-2 py-0.5 text-[10.5px] font-bold text-[#0A6EBD]">
                              Narasi Siap
                            </span>
                          )}
                          <span className="rounded-full border border-[#D6EBF7] bg-[#FAFDFE] px-2 py-0.5 text-[10.5px] font-bold text-[#063A5E]">
                            {(prop.pdf_template &&
                              PROPOSAL_PDF_TEMPLATE_META[prop.pdf_template]?.label) ||
                              PROPOSAL_PDF_TEMPLATE_META.brosur_ilustrasi.label}
                          </span>
                          <span className="text-[11px] text-[#5B7A8C]">
                            {formatTanggalId(prop.proposal_date)}
                          </span>
                        </div>
                        <p className="mt-0.5 truncate text-[14px] font-extrabold text-[#0B2A3F]">
                          {prop.title || 'Proposal Penawaran'}
                        </p>
                        <p className="truncate text-[12px] text-[#5B7A8C]">
                          {prop.recipient_company || prop.recipient_name || 'Penerima belum diisi'} ·{' '}
                          {(prop.items || []).length} item ·{' '}
                          <strong className="font-mono text-[#0A6EBD]">
                            {formatRupiah(prop.total_amount)}
                          </strong>
                        </p>
                      </div>

                      {isConfirmDelete ? (
                        <div className="grid grid-cols-2 gap-1.5 sm:flex sm:shrink-0 sm:items-center">
                          <button
                            type="button"
                            disabled={deletingId === prop.public_id}
                            onClick={() => void handleDeleteProposal(prop.public_id)}
                            data-testid={`proposal-list-confirm-delete-${prop.proposal_no}`}
                            className="min-h-[44px] rounded-[10px] bg-[#DC2626] px-3 text-[12px] font-extrabold text-white disabled:opacity-55"
                          >
                            {deletingId === prop.public_id ? 'Menghapus...' : 'Ya, Hapus'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="min-h-[44px] rounded-[10px] border border-[#D6EBF7] bg-white px-3 text-[12px] font-bold text-[#063A5E]"
                          >
                            Batal
                          </button>
                        </div>
                      ) : (
                        <div className="grid grid-cols-3 gap-1.5 sm:flex sm:shrink-0 sm:items-center">
                          {canCreateEdit && (
                            <button
                              type="button"
                              onClick={() => void handleLoadProposalForEdit(prop.public_id)}
                              data-testid={`proposal-list-edit-${prop.proposal_no}`}
                              className="pond-btn-primary min-h-[44px] px-3 text-[12px] font-extrabold"
                            >
                              {isEditingThis ? 'Sedang Edit' : 'Edit'}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void exportProposalToPdf(prop, prop.public_id)}
                            disabled={pdfExportingId !== null}
                            data-testid={`proposal-list-pdf-${prop.proposal_no}`}
                            className="pond-btn-secondary min-h-[44px] border-[#0A6EBD]/35 bg-[#EFF8FD] px-3 text-[12px] font-extrabold text-[#063A5E] disabled:opacity-55"
                          >
                            {pdfExportingId === prop.public_id ? 'PDF...' : 'Ekspor PDF'}
                          </button>
                          {canDelete && (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(prop.public_id)}
                              data-testid={`proposal-list-delete-${prop.proposal_no}`}
                              className="min-h-[44px] rounded-[10px] border border-[#FECACA] bg-[#FEF2F2] px-3 text-[12px] font-bold text-[#B91C1C]"
                            >
                              Hapus
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}

            {totalCount > 0 && (
              <div
                data-testid="proposal-pagination"
                className="mt-3 flex flex-col gap-2 border-t border-[#EAF4FA] pt-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <span className="text-center text-[12px] font-bold text-[#063A5E] sm:text-left">
                  Halaman {page} dari {totalPages} · Maks. 10 item/halaman
                </span>
                {totalPages > 1 && (
                  <div className="flex flex-wrap items-center justify-center gap-1.5">
                    <button
                      type="button"
                      disabled={page <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      data-testid="proposal-page-prev"
                      className="pond-btn-secondary min-h-[44px] px-3 text-[12px] font-bold disabled:opacity-45"
                    >
                      &larr; Sebelumnya
                    </button>
                    {pageNumbers.map((num) => (
                      <button
                        key={num}
                        type="button"
                        onClick={() => setPage(num)}
                        data-testid={`proposal-page-${num}`}
                        aria-current={num === page ? 'page' : undefined}
                        className={`min-h-[44px] min-w-[44px] rounded-[10px] px-2.5 text-[12.5px] font-extrabold transition ${
                          num === page
                            ? 'bg-[#0A6EBD] text-white shadow-sm'
                            : 'border border-[#D6EBF7] bg-white text-[#063A5E]'
                        }`}
                      >
                        {num}
                      </button>
                    ))}
                    <button
                      type="button"
                      disabled={page >= totalPages}
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                      data-testid="proposal-page-next"
                      className="pond-btn-secondary min-h-[44px] px-3 text-[12px] font-bold disabled:opacity-45"
                    >
                      Berikutnya &rarr;
                    </button>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      )}
    </AppShell>
  )
}
