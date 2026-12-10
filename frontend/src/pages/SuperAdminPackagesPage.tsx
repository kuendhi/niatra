import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { AccessGuardNotice } from '../components/AccessGuardNotice'
import { AppShell } from '../components/AppShell'
import { CardLoadingSkeleton } from '../components/CardLoadingSkeleton'
import { RupiahInput } from '../components/RupiahInput'
import { ApiError } from '../services/api'
import {
  createSuperAdminAddonCatalog,
  createSuperAdminPackage,
  fetchSuperAdminPackagesCatalog,
  toggleSuperAdminPackageActive,
  updateSuperAdminAddonCatalog,
  updateSuperAdminPackage,
} from '../services/superadminPackageService'
import { useAuth } from '../stores/authStore'
import type { AddonCatalogItem, SubscriptionPlanItem } from '../types/niatra'
import { formatRupiah } from '../utils/formatters'
import { getStaggerStyle } from '../utils/staggerAnimation'

const CATEGORY_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'core', label: 'Inti Harian (Core)' },
  { value: 'bisnis', label: 'Bisnis & Cabang' },
  { value: 'budidaya', label: 'Kolam, Ikan & Palawija' },
  { value: 'sdm_aset', label: 'Karyawan & Aset Tetap' },
  { value: 'marketplace', label: 'Toko Online' },
  { value: 'ai', label: 'Asisten AI' },
  { value: 'umum', label: 'Umum / Lainnya' },
]

const RUNTIME_GUARD_OPTIONS: Array<{ value: string; label: string }> = [
  { value: '', label: 'Tidak terikat kunci modul khusus' },
  { value: 'core_erp', label: 'Kasir POS, Stok & SAK (core_erp)' },
  { value: 'multi_branch', label: 'Multi-Cabang Usaha (multi_branch)' },
  { value: 'pond_management', label: 'Kolam & Budidaya Ikan (pond_management)' },
  { value: 'public_marketplace', label: 'Toko Online Publik (public_marketplace)' },
  { value: 'ai_assistant', label: 'Asisten AI Petani (ai_assistant)' },
  { value: 'proposal', label: 'Add-On Proposal / Penawaran (proposal)' },
]

function sanitizeNumericPriceString(raw: string | number): string {
  const cleaned = String(raw ?? '0').trim().replace(/[^\d.]/g, '')
  if (!cleaned) return '0.00'
  const num = Number(cleaned)
  if (!Number.isFinite(num) || num < 0) return '0.00'
  return num.toFixed(2)
}

function toWholeInputValue(raw: string | number): string {
  const n = Math.round(Number(raw || 0))
  return Number.isFinite(n) && n > 0 ? String(n) : '0'
}

export function SuperAdminPackagesPage() {
  const { user } = useAuth()
  const editorRef = useRef<HTMLElement | null>(null)
  const addonEditorRef = useRef<HTMLElement | null>(null)

  const [plans, setPlans] = useState<SubscriptionPlanItem[]>([])
  const [catalogAddons, setCatalogAddons] = useState<AddonCatalogItem[]>([])
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  // State Accordion detail fitur per card paket
  const [expandedPlanFeatures, setExpandedPlanFeatures] = useState<Record<string, boolean>>({})

  // Filter daftar katalog fitur/add-on
  const [catalogFilter, setCatalogFilter] = useState<'all' | 'tersedia' | 'rencana_addon'>('all')

  // State Editor Paket (null = tertutup, '__new__' = buat baru, '<PLAN_CODE>' = edit)
  const [editingPlanCode, setEditingPlanCode] = useState<string | null>(null)
  const [formPlanCode, setFormPlanCode] = useState('')
  const [formPlanName, setFormPlanName] = useState('')
  const [formBadgeLabel, setFormBadgeLabel] = useState('')
  const [formDescription, setFormDescription] = useState('')
  const [formMonthlyPrice, setFormMonthlyPrice] = useState('50000')
  const [formYearlyPrice, setFormYearlyPrice] = useState('500000')
  const [formMaxBranches, setFormMaxBranches] = useState('1')
  const [formSortOrder, setFormSortOrder] = useState('40')
  const [formInheritsCore, setFormInheritsCore] = useState(true)
  const [formIsRecommended, setFormIsRecommended] = useState(false)
  const [formIsActive, setFormIsActive] = useState(true)
  const [selectedFeatureNotes, setSelectedFeatureNotes] = useState<Record<string, string>>({})
  const [selectedFeatures, setSelectedFeatures] = useState<Record<string, boolean>>({})

  // State Editor Item Katalog Fitur / Add-On
  const [editingAddonCode, setEditingAddonCode] = useState<string | null>(null)
  const [addonCodeInput, setAddonCodeInput] = useState('')
  const [addonNameInput, setAddonNameInput] = useState('')
  const [addonCategoryInput, setAddonCategoryInput] = useState('umum')
  const [addonStatusInput, setAddonStatusInput] = useState<'tersedia' | 'rencana_addon'>('rencana_addon')
  const [addonRuntimeInput, setAddonRuntimeInput] = useState('')
  const [addonPriceInput, setAddonPriceInput] = useState('25000')
  const [addonSummaryInput, setAddonSummaryInput] = useState('')
  const [addonSortInput, setAddonSortInput] = useState('130')
  const [addonIsActiveInput, setAddonIsActiveInput] = useState(true)

  const isSuperAdmin = user?.role === 'superadmin'

  const loadCatalog = useCallback(async () => {
    if (!isSuperAdmin) {
      setLoading(false)
      return
    }
    setLoading(true)
    try {
      const res = await fetchSuperAdminPackagesCatalog()
      setPlans(res.plans || [])
      setCatalogAddons(res.catalog_addons || [])
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal memuat daftar paket & add-on.',
      })
    } finally {
      setLoading(false)
    }
  }, [isSuperAdmin])

  useEffect(() => {
    void loadCatalog()
  }, [loadCatalog])

  if (!isSuperAdmin) {
    return (
      <AppShell title="Kelola Paket & Add-On" subtitle="Akses Terbatas">
        <AccessGuardNotice
          badgeText="Khusus Super Admin"
          title="Halaman Paket Tidak Tersedia untuk Akun Usaha"
          message="Pengaturan paket & katalog add-on hanya dapat dibuka oleh akun Super Admin Niatra."
        />
      </AppShell>
    )
  }

  const groupedCatalog = useMemo(() => {
    const ready = catalogAddons.filter((item) => item.availability_status === 'tersedia')
    const planned = catalogAddons.filter((item) => item.availability_status === 'rencana_addon')
    return { ready, planned }
  }, [catalogAddons])

  const filteredCatalog = useMemo(() => {
    if (catalogFilter === 'tersedia') return groupedCatalog.ready
    if (catalogFilter === 'rencana_addon') return groupedCatalog.planned
    return catalogAddons
  }, [catalogAddons, catalogFilter, groupedCatalog])

  function openNewPackageEditor() {
    setFeedback(null)
    setEditingAddonCode(null)
    setEditingPlanCode('__new__')
    setFormPlanCode('')
    setFormPlanName('')
    setFormBadgeLabel('')
    setFormDescription('')
    setFormMonthlyPrice('50000')
    setFormYearlyPrice('500000')
    setFormMaxBranches('1')
    setFormSortOrder(String((plans.length + 1) * 10))
    setFormInheritsCore(true)
    setFormIsRecommended(false)
    setFormIsActive(true)

    const initialFlags: Record<string, boolean> = {}
    catalogAddons.forEach((item) => {
      if (item.is_core) {
        initialFlags[item.addon_code] = true
      }
    })
    setSelectedFeatures(initialFlags)
    setSelectedFeatureNotes({})
    window.setTimeout(() => {
      editorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 60)
  }

  function openEditPackageEditor(plan: SubscriptionPlanItem) {
    setFeedback(null)
    setEditingAddonCode(null)
    setEditingPlanCode(plan.plan_code)
    setFormPlanCode(plan.plan_code)
    setFormPlanName(plan.name)
    setFormBadgeLabel(plan.badge_label || '')
    setFormDescription(plan.description || '')
    setFormMonthlyPrice(toWholeInputValue(plan.monthly_price))
    setFormYearlyPrice(toWholeInputValue(plan.yearly_price))
    setFormMaxBranches(String(plan.default_max_branches || 1))
    setFormSortOrder(String(plan.sort_order ?? 10))
    setFormInheritsCore(Boolean(plan.inherits_core))
    setFormIsRecommended(Boolean(plan.is_recommended))
    setFormIsActive(plan.is_active !== false)

    const flags: Record<string, boolean> = {}
    const notes: Record<string, string> = {}
    plan.features.forEach((feat) => {
      flags[feat.addon_code] = true
      if (feat.note) {
        notes[feat.addon_code] = feat.note
      }
    })
    if (plan.inherits_core) {
      catalogAddons.forEach((item) => {
        if (item.is_core) flags[item.addon_code] = true
      })
    }
    setSelectedFeatures(flags)
    setSelectedFeatureNotes(notes)
    window.setTimeout(() => {
      editorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 60)
  }

  function openNewAddonEditor() {
    setFeedback(null)
    setEditingPlanCode(null)
    setEditingAddonCode('__new__')
    setAddonCodeInput('')
    setAddonNameInput('')
    setAddonCategoryInput('budidaya')
    setAddonStatusInput('rencana_addon')
    setAddonRuntimeInput('')
    setAddonPriceInput('25000')
    setAddonSummaryInput('')
    setAddonSortInput(String(100 + (catalogAddons.length + 1) * 10))
    setAddonIsActiveInput(true)
    window.setTimeout(() => {
      addonEditorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 60)
  }

  function openEditAddonEditor(item: AddonCatalogItem) {
    setFeedback(null)
    setEditingPlanCode(null)
    setEditingAddonCode(item.addon_code)
    setAddonCodeInput(item.addon_code)
    setAddonNameInput(item.name)
    setAddonCategoryInput(item.category || 'umum')
    setAddonStatusInput(item.availability_status)
    setAddonRuntimeInput(item.runtime_addon_code || '')
    setAddonPriceInput(toWholeInputValue(item.monthly_price))
    setAddonSummaryInput(item.summary || '')
    setAddonSortInput(String(item.sort_order ?? 100))
    setAddonIsActiveInput(item.is_active !== false)
    window.setTimeout(() => {
      addonEditorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 60)
  }

  async function handleSubmitPackage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!editingPlanCode || submitting) return
    setSubmitting(true)
    setFeedback(null)

    const chosenFeatures = catalogAddons
      .filter((item) => Boolean(selectedFeatures[item.addon_code]) || (formInheritsCore && item.is_core))
      .map((item) => ({
        addon_code: item.addon_code,
        is_inherited_core: Boolean(formInheritsCore && item.is_core && formPlanCode !== 'BASIC'),
        note: (selectedFeatureNotes[item.addon_code] || '').trim() || item.summary || null,
      }))

    try {
      if (editingPlanCode === '__new__') {
        const cleanCode = formPlanCode
          .trim()
          .toUpperCase()
          .replace(/[^A-Z0-9_]+/g, '_')
          .replace(/^_+|_+$/g, '')
        const created = await createSuperAdminPackage({
          plan_code: cleanCode,
          name: formPlanName.trim(),
          badge_label: formBadgeLabel.trim(),
          description: formDescription.trim(),
          monthly_price: sanitizeNumericPriceString(formMonthlyPrice),
          yearly_price: sanitizeNumericPriceString(formYearlyPrice),
          default_max_branches: Math.max(1, Number(formMaxBranches) || 1),
          inherits_core: formInheritsCore,
          is_recommended: formIsRecommended,
          is_active: formIsActive,
          sort_order: Math.max(0, Number(formSortOrder) || 40),
          features: chosenFeatures,
        })
        setFeedback({
          type: 'ok',
          text: `Paket baru "${created.name}" (${created.plan_code}) berhasil dibuat.`,
        })
      } else {
        const updated = await updateSuperAdminPackage(editingPlanCode, {
          name: formPlanName.trim(),
          badge_label: formBadgeLabel.trim(),
          description: formDescription.trim(),
          monthly_price: sanitizeNumericPriceString(formMonthlyPrice),
          yearly_price: sanitizeNumericPriceString(formYearlyPrice),
          default_max_branches: Math.max(1, Number(formMaxBranches) || 1),
          inherits_core: formInheritsCore,
          is_recommended: formIsRecommended,
          is_active: formIsActive,
          sort_order: Math.max(0, Number(formSortOrder) || 10),
          features: chosenFeatures,
        })
        setFeedback({
          type: 'ok',
          text: `Perubahan paket "${updated.name}" dan daftar fitur/add-on berhasil disimpan.`,
        })
      }
      setEditingPlanCode(null)
      await loadCatalog()
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal menyimpan pengaturan paket.',
      })
    } finally {
      setSubmitting(false)
    }
  }

  async function handleTogglePlanActive(plan: SubscriptionPlanItem) {
    if (submitting) return
    const nextActive = plan.is_active === false
    setSubmitting(true)
    setFeedback(null)
    try {
      const updated = await toggleSuperAdminPackageActive(plan.plan_code, nextActive)
      setFeedback({
        type: 'ok',
        text: nextActive
          ? `Paket "${updated.name}" kembali aktif dan siap dipilih vendor.`
          : `Paket "${updated.name}" dinonaktifkan sementara.`,
      })
      await loadCatalog()
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal mengubah status aktif paket.',
      })
    } finally {
      setSubmitting(false)
    }
  }

  async function handleSubmitAddonCatalog(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!editingAddonCode || submitting) return
    setSubmitting(true)
    setFeedback(null)

    try {
      if (editingAddonCode === '__new__') {
        const cleanCode = addonCodeInput
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9_]+/g, '_')
          .replace(/^_+|_+$/g, '')
        const created = await createSuperAdminAddonCatalog({
          addon_code: cleanCode,
          name: addonNameInput.trim(),
          category: addonCategoryInput,
          availability_status: addonStatusInput,
          is_core: false,
          runtime_addon_code: addonRuntimeInput || null,
          monthly_price: sanitizeNumericPriceString(addonPriceInput),
          summary: addonSummaryInput.trim(),
          description: addonSummaryInput.trim(),
          sort_order: Math.max(0, Number(addonSortInput) || 130),
          is_active: addonIsActiveInput,
        })
        setFeedback({
          type: 'ok',
          text: `Fitur/Add-On "${created.name}" berhasil ditambahkan ke katalog.`,
        })
      } else {
        const updated = await updateSuperAdminAddonCatalog(editingAddonCode, {
          name: addonNameInput.trim(),
          category: addonCategoryInput,
          availability_status: addonStatusInput,
          runtime_addon_code: addonRuntimeInput || null,
          clear_runtime_addon_code: !addonRuntimeInput,
          monthly_price: sanitizeNumericPriceString(addonPriceInput),
          summary: addonSummaryInput.trim(),
          description: addonSummaryInput.trim(),
          sort_order: Math.max(0, Number(addonSortInput) || 100),
          is_active: addonIsActiveInput,
        })
        setFeedback({
          type: 'ok',
          text: `Item katalog "${updated.name}" berhasil diperbarui.`,
        })
      }
      setEditingAddonCode(null)
      await loadCatalog()
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal menyimpan item fitur/add-on.',
      })
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <AppShell
      title="Kelola Paket & Add-On"
      subtitle={user?.full_name || 'Pengaturan Paket SaaS Niatra'}
    >
      <div className="flex flex-col gap-[8px] lg:gap-4">
        {/* Hero Navigasi & Aksi Utama */}
        <section className="pond-hero anim-panel-enter rounded-[16px] p-3 shadow-[var(--shadow-card)] lg:flex lg:items-center lg:justify-between lg:rounded-[20px] lg:p-5">
          <div className="min-w-0">
            <Link
              to="/superadmin"
              className="anim-bounce-btn inline-flex min-h-[36px] items-center gap-1 rounded-full bg-white/15 px-3 text-[11.5px] font-bold text-white hover:bg-white/25"
            >
              <span aria-hidden="true">&larr;</span>
              <span>Kembali ke Panel Vendor</span>
            </Link>
            <h1 className="pond-h1 mt-2 text-white">Manajemen Paket &amp; Fitur/Add-On</h1>
            <p className="pond-meta mt-0.5 text-[#D9F0FB]">
              Buat paket baru, atur harga bulanan/tahunan, dan pilih fitur atau add-on tiap paket.
            </p>
          </div>
          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:mt-0 lg:flex lg:shrink-0">
            <button
              type="button"
              data-testid="btn-open-new-package"
              onClick={openNewPackageEditor}
              className="anim-bounce-btn flex min-h-[44px] items-center justify-center rounded-[14px] bg-white px-4 py-2 text-[13px] font-extrabold text-[var(--blue-pond)] shadow-sm hover:bg-[var(--aqua-soft)]"
            >
              + Buat Paket Baru
            </button>
            <button
              type="button"
              data-testid="btn-open-new-addon"
              onClick={openNewAddonEditor}
              className="anim-bounce-btn flex min-h-[44px] items-center justify-center rounded-[14px] border border-white/40 bg-white/15 px-4 py-2 text-[13px] font-bold text-white hover:bg-white/25"
            >
              + Tambah Fitur / Add-On
            </button>
          </div>
        </section>

        {/* Ringkasan Angka */}
        <section className="anim-stagger-group grid grid-cols-3 gap-[6px] lg:gap-4">
          <div className="pond-card anim-stagger-item p-2.5 lg:p-4">
            <p className="pond-meta font-semibold text-[var(--text-muted)]">Total Paket</p>
            <p className="pond-h1 mt-0.5 text-[var(--blue-navy-text)]">{plans.length}</p>
          </div>
          <div className="pond-card anim-stagger-item p-2.5 lg:p-4">
            <p className="pond-meta font-semibold text-[var(--blue-pond)]">Fitur Siap Pakai</p>
            <p className="pond-h1 mt-0.5 text-[var(--blue-pond)]">{groupedCatalog.ready.length}</p>
          </div>
          <div className="pond-card anim-stagger-item p-2.5 lg:p-4">
            <p className="pond-meta font-semibold text-[var(--text-muted)]">Rencana Add-On</p>
            <p className="pond-h1 mt-0.5 text-[var(--blue-deep)]">{groupedCatalog.planned.length}</p>
          </div>
        </section>

        {feedback && (
          <div
            role="status"
            aria-live="polite"
            className={`pond-body anim-panel-enter rounded-[14px] border p-2.5 font-semibold lg:p-3.5 ${
              feedback.type === 'ok'
                ? 'border-[var(--blue-pond)]/30 bg-[var(--aqua-soft)] text-[var(--blue-deep)]'
                : 'border-[var(--danger)]/35 bg-[var(--danger-bg)] text-[var(--danger)]'
            }`}
          >
            {feedback.text}
          </div>
        )}

        {/* Form Halaman Penuh: Buat / Edit Paket & Checklist Fitur */}
        {editingPlanCode && (
          <section
            ref={editorRef}
            data-testid="package-editor-panel"
            className="pond-card-lg anim-panel-enter border-2 border-[var(--blue-pond)]/40 p-3 lg:p-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-2.5">
              <div>
                <h2 className="pond-h2 text-[var(--blue-navy-text)]">
                  {editingPlanCode === '__new__'
                    ? 'Buat Paket Langganan Baru'
                    : `Ubah Paket: ${formPlanName || editingPlanCode}`}
                </h2>
                <p className="pond-meta text-[var(--text-muted)]">
                  Centang fitur atau add-on yang ikut dalam paket ini, lalu simpan perubahan.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingPlanCode(null)}
                className="pond-btn-secondary min-h-[44px] px-3.5 text-[12.5px]"
              >
                Tutup Editor
              </button>
            </div>

            <form onSubmit={(e) => void handleSubmitPackage(e)} className="mt-3 space-y-3">
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                <div className="flex flex-col gap-1">
                  <label htmlFor="pkg-code" className="text-[12px] font-bold text-[var(--blue-navy-text)]">
                    Kode Paket *
                  </label>
                  <input
                    id="pkg-code"
                    type="text"
                    required
                    disabled={editingPlanCode !== '__new__'}
                    value={formPlanCode}
                    onChange={(e) =>
                      setFormPlanCode(
                        e.target.value.toUpperCase().replace(/[^A-Z0-9_ ]+/g, '').replace(/\s+/g, '_'),
                      )
                    }
                    placeholder="Contoh: KOI_PRO"
                    className="pond-input min-h-[44px] px-3 font-bold uppercase disabled:bg-[var(--blue-water-bg-2)]"
                  />
                </div>

                <div className="flex flex-col gap-1 sm:col-span-1 lg:col-span-2">
                  <label htmlFor="pkg-name" className="text-[12px] font-bold text-[var(--blue-navy-text)]">
                    Nama Paket (Bahasa Sederhana) *
                  </label>
                  <input
                    id="pkg-name"
                    type="text"
                    required
                    value={formPlanName}
                    onChange={(e) => setFormPlanName(e.target.value)}
                    placeholder="Contoh: Paket Juragan Koi & Tambak"
                    className="pond-input min-h-[44px] px-3 font-bold"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <label htmlFor="pkg-badge" className="text-[12px] font-bold text-[var(--blue-navy-text)]">
                    Label Lencana Singkat
                  </label>
                  <input
                    id="pkg-badge"
                    type="text"
                    value={formBadgeLabel}
                    onChange={(e) => setFormBadgeLabel(e.target.value)}
                    placeholder="Mis. Paling Populer"
                    className="pond-input min-h-[44px] px-3"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <label htmlFor="pkg-monthly" className="text-[12px] font-bold text-[var(--blue-navy-text)]">
                    Harga per Bulan (Rp) *
                  </label>
                  <RupiahInput
                    id="pkg-monthly"
                    value={formMonthlyPrice}
                    onChange={setFormMonthlyPrice}
                    placeholder="50000"
                    className="min-h-[44px]"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <label htmlFor="pkg-yearly" className="text-[12px] font-bold text-[var(--blue-navy-text)]">
                    Harga per Tahun (Rp) *
                  </label>
                  <RupiahInput
                    id="pkg-yearly"
                    value={formYearlyPrice}
                    onChange={setFormYearlyPrice}
                    placeholder="500000"
                    className="min-h-[44px]"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <label htmlFor="pkg-branches" className="text-[12px] font-bold text-[var(--blue-navy-text)]">
                    Kuota Cabang Bawaan *
                  </label>
                  <input
                    id="pkg-branches"
                    type="number"
                    min={1}
                    max={200}
                    required
                    value={formMaxBranches}
                    onChange={(e) => setFormMaxBranches(e.target.value)}
                    className="pond-input min-h-[44px] px-3 font-bold"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <label htmlFor="pkg-sort" className="text-[12px] font-bold text-[var(--blue-navy-text)]">
                    Urutan Tampil
                  </label>
                  <input
                    id="pkg-sort"
                    type="number"
                    min={0}
                    max={9999}
                    value={formSortOrder}
                    onChange={(e) => setFormSortOrder(e.target.value)}
                    className="pond-input min-h-[44px] px-3"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="pkg-desc" className="text-[12px] font-bold text-[var(--blue-navy-text)]">
                  Keterangan Singkat Paket
                </label>
                <textarea
                  id="pkg-desc"
                  rows={2}
                  value={formDescription}
                  onChange={(e) => setFormDescription(e.target.value)}
                  placeholder="Jelaskan secara singkat usaha apa yang paling cocok memakai paket ini..."
                  className="pond-input min-h-[64px] w-full px-3 py-2"
                />
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <label className="flex min-h-[44px] cursor-pointer items-center justify-between gap-2 rounded-[12px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] px-3 py-2">
                  <span className="text-[12.5px] font-bold text-[var(--blue-navy-text)]">
                    Wajib Sertakan Fitur Inti (Core)
                  </span>
                  <input
                    type="checkbox"
                    checked={formInheritsCore}
                    onChange={(e) => setFormInheritsCore(e.target.checked)}
                    className="h-5 w-5 shrink-0 accent-[var(--blue-pond)]"
                  />
                </label>

                <label className="flex min-h-[44px] cursor-pointer items-center justify-between gap-2 rounded-[12px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] px-3 py-2">
                  <span className="text-[12.5px] font-bold text-[var(--blue-navy-text)]">
                    Tandai Paket Unggulan
                  </span>
                  <input
                    type="checkbox"
                    checked={formIsRecommended}
                    onChange={(e) => setFormIsRecommended(e.target.checked)}
                    className="h-5 w-5 shrink-0 accent-[var(--blue-pond)]"
                  />
                </label>

                <label className="flex min-h-[44px] cursor-pointer items-center justify-between gap-2 rounded-[12px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] px-3 py-2">
                  <span className="text-[12.5px] font-bold text-[var(--blue-navy-text)]">
                    Paket Aktif &amp; Tersedia
                  </span>
                  <input
                    type="checkbox"
                    checked={formIsActive}
                    onChange={(e) => setFormIsActive(e.target.checked)}
                    className="h-5 w-5 shrink-0 accent-[var(--blue-pond)]"
                  />
                </label>
              </div>

              {/* Pilihan Fitur & Add-On: Tersedia */}
              <div className="space-y-2 rounded-[14px] border border-[var(--border)] bg-[#F6FBFE] p-2.5 lg:p-3.5">
                <p className="text-[13px] font-extrabold text-[var(--blue-deep)]">
                  1. Fitur &amp; Add-On Sudah Tersedia ({groupedCatalog.ready.length})
                </p>
                <div className="grid grid-cols-1 gap-2 lg:grid-cols-2">
                  {groupedCatalog.ready.map((item) => {
                    const lockedCore = formInheritsCore && item.is_core
                    const checked = lockedCore || Boolean(selectedFeatures[item.addon_code])
                    return (
                      <div
                        key={item.addon_code}
                        data-testid={`pkg-feature-card-${item.addon_code}`}
                        className={`rounded-[12px] border p-2.5 ${
                          checked
                            ? 'border-[var(--blue-pond)] bg-white'
                            : 'border-[var(--border)] bg-white/75'
                        }`}
                      >
                        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-[13px] font-extrabold text-[var(--blue-navy-text)]">
                                {item.name}
                              </span>
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                  checked
                                    ? 'bg-[var(--aqua-soft)] text-[var(--blue-deep)]'
                                    : 'bg-[var(--blue-water-bg-2)] text-[var(--text-muted)]'
                                }`}
                              >
                                {lockedCore
                                  ? 'Wajib Core'
                                  : checked
                                    ? 'Terpasang di Paket'
                                    : 'Belum di Paket'}
                              </span>
                            </div>
                            <p className="pond-meta mt-0.5 text-[var(--text-muted)]">
                              {item.summary}
                            </p>
                          </div>
                          {lockedCore ? (
                            <span className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-[10px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] px-3 text-[11.5px] font-extrabold text-[var(--blue-deep)]">
                              Termasuk Inti
                            </span>
                          ) : (
                            <button
                              type="button"
                              data-testid={`pkg-toggle-addon-${item.addon_code}`}
                              aria-pressed={checked}
                              onClick={() =>
                                setSelectedFeatures((prev) => ({
                                  ...prev,
                                  [item.addon_code]: !checked,
                                }))
                              }
                              className={`anim-bounce-btn inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-[10px] border px-3 text-[12px] font-extrabold ${
                                checked
                                  ? 'border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C] hover:bg-[#FEE2E2]'
                                  : 'border-[#0A6EBD] bg-[#E6F4FB] text-[#063A5E] hover:bg-[#D9F0FB]'
                              }`}
                            >
                              {checked ? 'Keluarkan dari Paket' : '+ Masukkan ke Paket'}
                            </button>
                          )}
                        </div>
                        {checked && (
                          <input
                            type="text"
                            value={selectedFeatureNotes[item.addon_code] ?? ''}
                            onChange={(e) =>
                              setSelectedFeatureNotes((prev) => ({
                                ...prev,
                                [item.addon_code]: e.target.value,
                              }))
                            }
                            placeholder="Catatan tampil di paket ini (opsional)"
                            className="pond-input mt-2 min-h-[40px] w-full px-2.5 text-[12px]"
                          />
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>

              {/* Pilihan Add-On Rencana / Lanjutan */}
              <div className="space-y-2 rounded-[14px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] p-2.5 lg:p-3.5">
                <p className="text-[13px] font-extrabold text-[var(--blue-navy-text)]">
                  2. Rencana Pengembangan &amp; Add-On Lanjutan ({groupedCatalog.planned.length})
                </p>
                <div className="grid grid-cols-1 gap-2 lg:grid-cols-2">
                  {groupedCatalog.planned.map((item) => {
                    const checked = Boolean(selectedFeatures[item.addon_code])
                    return (
                      <div
                        key={item.addon_code}
                        data-testid={`pkg-feature-card-${item.addon_code}`}
                        className={`rounded-[12px] border p-2.5 ${
                          checked
                            ? 'border-[var(--blue-pond)] bg-white'
                            : 'border-[var(--border)] bg-white/80'
                        }`}
                      >
                        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-[13px] font-extrabold text-[var(--blue-navy-text)]">
                                {item.name}
                              </span>
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                  checked
                                    ? 'bg-[var(--aqua-soft)] text-[var(--blue-deep)]'
                                    : 'bg-[var(--blue-water-bg-2)] text-[var(--text-muted)]'
                                }`}
                              >
                                {checked ? 'Terpasang di Paket' : 'Rencana Add-On'}
                              </span>
                            </div>
                            <p className="pond-meta mt-0.5 text-[var(--text-muted)]">
                              {item.summary}
                            </p>
                          </div>
                          <button
                            type="button"
                            data-testid={`pkg-toggle-addon-${item.addon_code}`}
                            aria-pressed={checked}
                            onClick={() =>
                              setSelectedFeatures((prev) => ({
                                ...prev,
                                [item.addon_code]: !checked,
                              }))
                            }
                            className={`anim-bounce-btn inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-[10px] border px-3 text-[12px] font-extrabold ${
                              checked
                                ? 'border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C] hover:bg-[#FEE2E2]'
                                : 'border-[#0A6EBD] bg-[#E6F4FB] text-[#063A5E] hover:bg-[#D9F0FB]'
                            }`}
                          >
                            {checked ? 'Keluarkan dari Paket' : '+ Masukkan ke Paket'}
                          </button>
                        </div>
                        {checked && (
                          <input
                            type="text"
                            value={selectedFeatureNotes[item.addon_code] ?? ''}
                            onChange={(e) =>
                              setSelectedFeatureNotes((prev) => ({
                                ...prev,
                                [item.addon_code]: e.target.value,
                              }))
                            }
                            placeholder="Catatan tampil di paket ini (opsional)"
                            className="pond-input mt-2 min-h-[40px] w-full px-2.5 text-[12px]"
                          />
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>

              <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={() => setEditingPlanCode(null)}
                  className="pond-btn-secondary min-h-[46px] px-4 text-[13px]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="pond-btn-primary min-h-[46px] px-6 text-[13.5px] disabled:opacity-60"
                >
                  {submitting
                    ? 'Menyimpan...'
                    : editingPlanCode === '__new__'
                      ? 'Simpan Paket Baru'
                      : 'Simpan Perubahan Paket'}
                </button>
              </div>
            </form>
          </section>
        )}

        {/* Form Halaman Penuh: Tambah / Edit Item Katalog Fitur & Add-On */}
        {editingAddonCode && (
          <section
            ref={addonEditorRef}
            data-testid="addon-catalog-editor-panel"
            className="pond-card-lg anim-panel-enter border-2 border-[var(--blue-pond)]/40 p-3 lg:p-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-2.5">
              <div>
                <h2 className="pond-h2 text-[var(--blue-navy-text)]">
                  {editingAddonCode === '__new__'
                    ? 'Tambah Item Fitur / Add-On Baru'
                    : `Ubah Item Katalog: ${addonNameInput}`}
                </h2>
                <p className="pond-meta text-[var(--text-muted)]">
                  Item katalog ini nantinya bisa dicentang ke dalam paket mana pun.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingAddonCode(null)}
                className="pond-btn-secondary min-h-[44px] px-3.5 text-[12.5px]"
              >
                Tutup
              </button>
            </div>

            <form onSubmit={(e) => void handleSubmitAddonCatalog(e)} className="mt-3 space-y-3">
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                <div className="flex flex-col gap-1">
                  <label htmlFor="cat-code" className="text-[12px] font-bold text-[var(--blue-navy-text)]">
                    Kode Fitur / Add-On *
                  </label>
                  <input
                    id="cat-code"
                    type="text"
                    required
                    disabled={editingAddonCode !== '__new__'}
                    value={addonCodeInput}
                    onChange={(e) =>
                      setAddonCodeInput(
                        e.target.value.toLowerCase().replace(/[^a-z0-9_ ]+/g, '').replace(/\s+/g, '_'),
                      )
                    }
                    placeholder="Contoh: lelang_koi"
                    className="pond-input min-h-[44px] px-3 font-bold lowercase disabled:bg-[var(--blue-water-bg-2)]"
                  />
                </div>

                <div className="flex flex-col gap-1 sm:col-span-1 lg:col-span-2">
                  <label htmlFor="cat-name" className="text-[12px] font-bold text-[var(--blue-navy-text)]">
                    Nama Fitur / Add-On *
                  </label>
                  <input
                    id="cat-name"
                    type="text"
                    required
                    value={addonNameInput}
                    onChange={(e) => setAddonNameInput(e.target.value)}
                    placeholder="Contoh: Manajemen Kontes & Lelang Koi"
                    className="pond-input min-h-[44px] px-3 font-bold"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <label htmlFor="cat-category" className="text-[12px] font-bold text-[var(--blue-navy-text)]">
                    Kategori
                  </label>
                  <select
                    id="cat-category"
                    value={addonCategoryInput}
                    onChange={(e) => setAddonCategoryInput(e.target.value)}
                    className="pond-input min-h-[44px] px-3"
                  >
                    {CATEGORY_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-col gap-1">
                  <label htmlFor="cat-status" className="text-[12px] font-bold text-[var(--blue-navy-text)]">
                    Status Ketersediaan
                  </label>
                  <select
                    id="cat-status"
                    value={addonStatusInput}
                    onChange={(e) =>
                      setAddonStatusInput(e.target.value as 'tersedia' | 'rencana_addon')
                    }
                    className="pond-input min-h-[44px] px-3 font-bold"
                  >
                    <option value="tersedia">Sudah Tersedia (Langsung Aktif)</option>
                    <option value="rencana_addon">Rencana Add-On (Segera Hadir)</option>
                  </select>
                </div>

                <div className="flex flex-col gap-1">
                  <label htmlFor="cat-price" className="text-[12px] font-bold text-[var(--blue-navy-text)]">
                    Harga Tambahan Bulanan (Rp)
                  </label>
                  <RupiahInput
                    id="cat-price"
                    value={addonPriceInput}
                    onChange={setAddonPriceInput}
                    placeholder="10000 - 50000"
                    className="min-h-[44px]"
                  />
                  <p className="text-[11px] font-medium text-[var(--text-muted)]">
                    Standar berjenjang: Rp 10.000–Rp 50.000/bln (ringan 10–15rb, menengah 20–30rb, kompleks 35–50rb).
                  </p>
                </div>

                <div className="flex flex-col gap-1 sm:col-span-2">
                  <label htmlFor="cat-runtime" className="text-[12px] font-bold text-[var(--blue-navy-text)]">
                    Kunci Hak Akses Aplikasi (Opsional)
                  </label>
                  <select
                    id="cat-runtime"
                    value={addonRuntimeInput}
                    onChange={(e) => setAddonRuntimeInput(e.target.value)}
                    className="pond-input min-h-[44px] px-3"
                  >
                    {RUNTIME_GUARD_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-col gap-1">
                  <label htmlFor="cat-sort" className="text-[12px] font-bold text-[var(--blue-navy-text)]">
                    Urutan
                  </label>
                  <input
                    id="cat-sort"
                    type="number"
                    min={0}
                    max={9999}
                    value={addonSortInput}
                    onChange={(e) => setAddonSortInput(e.target.value)}
                    className="pond-input min-h-[44px] px-3"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="cat-summary" className="text-[12px] font-bold text-[var(--blue-navy-text)]">
                  Ringkasan Manfaat (Mudah Dipahami Petani)
                </label>
                <input
                  id="cat-summary"
                  type="text"
                  value={addonSummaryInput}
                  onChange={(e) => setAddonSummaryInput(e.target.value)}
                  placeholder="Contoh: Catat data karyawan, jadwal kerja, dan slip gaji bulanan."
                  className="pond-input min-h-[44px] px-3"
                />
              </div>

              <label className="flex min-h-[44px] cursor-pointer items-center justify-between gap-2 rounded-[12px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] px-3 py-2 sm:max-w-xs">
                <span className="text-[12.5px] font-bold text-[var(--blue-navy-text)]">
                  Tampilkan di Katalog
                </span>
                <input
                  type="checkbox"
                  checked={addonIsActiveInput}
                  onChange={(e) => setAddonIsActiveInput(e.target.checked)}
                  className="h-5 w-5 shrink-0 accent-[var(--blue-pond)]"
                />
              </label>

              <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={() => setEditingAddonCode(null)}
                  className="pond-btn-secondary min-h-[46px] px-4 text-[13px]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="pond-btn-primary min-h-[46px] px-6 text-[13.5px] disabled:opacity-60"
                >
                  {submitting ? 'Menyimpan...' : 'Simpan Item Katalog'}
                </button>
              </div>
            </form>
          </section>
        )}

        {/* Daftar Paket Langganan */}
        <section className="flex flex-col gap-[8px] lg:gap-3">
          <h2 className="pond-h2 text-[var(--blue-navy-text)]">
            Daftar Paket Langganan Vendor ({plans.length})
          </h2>

          {loading ? (
            <div className="grid grid-cols-1 gap-2 lg:grid-cols-3 lg:gap-4">
              <CardLoadingSkeleton variant="list" rows={4} label="Menyiapkan daftar paket..." />
              <CardLoadingSkeleton variant="list" rows={4} label="Menyiapkan fitur paket..." />
            </div>
          ) : plans.length === 0 ? (
            <div className="pond-card pond-body p-3 text-[var(--text-muted)]">
              Belum ada paket tersedia. Klik "+ Buat Paket Baru" di atas.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-2 lg:grid-cols-3 lg:gap-4">
              {plans.map((plan, idx) => {
                const isActive = plan.is_active !== false
                const isExpanded = Boolean(expandedPlanFeatures[plan.plan_code])
                const readyFeatures = plan.features.filter(
                  (f) => f.availability_status === 'tersedia',
                )
                const plannedFeatures = plan.features.filter(
                  (f) => f.availability_status === 'rencana_addon',
                )
                return (
                  <article
                    key={plan.plan_code}
                    style={getStaggerStyle(idx)}
                    className={`pond-card anim-bounce-card anim-stagger-card flex flex-col justify-between p-3 lg:p-4 ${
                      !isActive ? 'opacity-75' : ''
                    }`}
                  >
                    <div>
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="rounded-full bg-[var(--blue-water-bg-2)] px-2 py-0.5 text-[10.5px] font-bold text-[var(--blue-pond)]">
                              {plan.plan_code}
                            </span>
                            {plan.is_recommended && (
                              <span className="rounded-full bg-[var(--blue-pond)] px-2 py-0.5 text-[10.5px] font-bold text-white">
                                {plan.badge_label || 'Unggulan'}
                              </span>
                            )}
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10.5px] font-bold ${
                                isActive
                                  ? 'bg-[var(--aqua-soft)] text-[var(--blue-deep)]'
                                  : 'bg-[var(--danger-bg)] text-[var(--danger)]'
                              }`}
                            >
                              {isActive ? 'Aktif' : 'Nonaktif'}
                            </span>
                          </div>
                          <h3 className="pond-h2 mt-1.5 text-[var(--blue-navy-text)]">
                            {plan.name}
                          </h3>
                        </div>
                      </div>

                      <div className="mt-2 rounded-[12px] bg-[var(--blue-water-bg-2)] p-2.5">
                        <p className="text-[16px] font-extrabold text-[var(--blue-pond)]">
                          {formatRupiah(plan.monthly_price)}
                          <span className="text-[11.5px] font-semibold text-[var(--text-muted)]">
                            {' '}
                            / bulan
                          </span>
                        </p>
                        <p className="pond-meta text-[var(--text-muted)]">
                          Tahunan: {formatRupiah(plan.yearly_price)} · Kuota{' '}
                          {plan.default_max_branches} cabang
                        </p>
                      </div>

                      {plan.description && (
                        <p className="pond-meta mt-2 leading-relaxed text-[var(--text-muted)]">
                          {plan.description}
                        </p>
                      )}

                      {/* Ringkasan Fitur & Tombol Accordion Hemat Layar HP */}
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedPlanFeatures((prev) => ({
                            ...prev,
                            [plan.plan_code]: !prev[plan.plan_code],
                          }))
                        }
                        className="anim-bounce-btn mt-2.5 flex min-h-[42px] w-full items-center justify-between gap-2 rounded-[10px] border border-[var(--border)] bg-[#F7FBFE] px-3 py-1.5 text-left text-[12px] font-bold text-[var(--blue-deep)] hover:bg-[var(--aqua-soft)]"
                      >
                        <span>
                          {readyFeatures.length} Fitur Siap · {plannedFeatures.length} Rencana Add-On
                        </span>
                        <span>{isExpanded ? 'Tutup' : 'Lihat Daftar'}</span>
                      </button>

                      {isExpanded && (
                        <ul className="anim-panel-enter mt-2 space-y-1.5 rounded-[10px] border border-[var(--border)] bg-white p-2 text-[11.5px]">
                          {plan.features.length === 0 ? (
                            <li className="text-[var(--text-muted)]">
                              Belum ada fitur dipilih untuk paket ini.
                            </li>
                          ) : (
                            plan.features.map((feat) => (
                              <li
                                key={feat.addon_code}
                                className="flex items-start justify-between gap-2 border-b border-[var(--border-soft)] pb-1 last:border-b-0 last:pb-0"
                              >
                                <div className="min-w-0">
                                  <p className="font-bold text-[var(--blue-navy-text)]">
                                    {feat.feature_name}
                                  </p>
                                  {feat.note && (
                                    <p className="text-[10.5px] text-[var(--text-muted)]">
                                      {feat.note}
                                    </p>
                                  )}
                                </div>
                                <span
                                  className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                                    feat.availability_status === 'tersedia'
                                      ? 'bg-[var(--aqua-soft)] text-[var(--blue-deep)]'
                                      : 'bg-[var(--blue-water-bg-2)] text-[var(--text-muted)]'
                                  }`}
                                >
                                  {feat.availability_status === 'tersedia' ? 'Aktif' : 'Rencana'}
                                </span>
                              </li>
                            ))
                          )}
                        </ul>
                      )}
                    </div>

                    <div className="mt-3 grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => openEditPackageEditor(plan)}
                        className="pond-btn-primary min-h-[44px] px-2.5 text-[12px] disabled:opacity-60"
                      >
                        Edit Paket &amp; Fitur
                      </button>
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => void handleTogglePlanActive(plan)}
                        className={`anim-bounce-btn min-h-[44px] rounded-[12px] border px-2.5 text-[12px] font-bold disabled:opacity-60 ${
                          isActive
                            ? 'border-[var(--danger)]/35 bg-[var(--danger-bg)] text-[var(--danger)]'
                            : 'border-[var(--blue-pond)]/35 bg-[var(--aqua-soft)] text-[var(--blue-deep)]'
                        }`}
                      >
                        {isActive ? 'Nonaktifkan' : 'Aktifkan'}
                      </button>
                    </div>
                  </article>
                )
              })}
            </div>
          )}
        </section>

        {/* Daftar Katalog Fitur & Add-On */}
        <section className="pond-card p-3 lg:p-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="pond-h2 text-[var(--blue-navy-text)]">
                Katalog Fitur &amp; Add-On ({filteredCatalog.length})
              </h2>
              <p className="pond-meta text-[var(--text-muted)]">
                Seluruh modul yang sudah siap maupun rencana pengembangan lanjutan (SDM, Aset Tetap, Keeping, Budidaya, Palawija).
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'all', label: `Semua (${catalogAddons.length})` },
                  { id: 'tersedia', label: `Tersedia (${groupedCatalog.ready.length})` },
                  { id: 'rencana_addon', label: `Rencana (${groupedCatalog.planned.length})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setCatalogFilter(tab.id)}
                  className={`anim-bounce-btn min-h-[38px] rounded-[10px] border px-3 text-[11.5px] font-bold ${
                    catalogFilter === tab.id
                      ? 'border-[var(--blue-pond)] bg-[var(--blue-pond)] text-white'
                      : 'border-[var(--border)] bg-white text-[var(--blue-navy-text)]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {filteredCatalog.map((item, idx) => (
              <div
                key={item.addon_code}
                data-testid={`addon-catalog-card-${item.addon_code}`}
                style={getStaggerStyle(idx)}
                className="anim-stagger-card flex flex-col justify-between gap-2 rounded-[12px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] p-2.5"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-bold text-[var(--text-muted)]">
                      {item.addon_code}
                    </span>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        item.availability_status === 'tersedia'
                          ? 'bg-[var(--aqua-soft)] text-[var(--blue-deep)]'
                          : 'bg-white text-[var(--text-muted)]'
                      }`}
                    >
                      {item.availability_status === 'tersedia' ? 'Sudah Tersedia' : 'Rencana Add-On'}
                    </span>
                  </div>
                  <p className="mt-1.5 text-[13px] font-extrabold text-[var(--blue-navy-text)]">
                    {item.name}
                  </p>
                  <p className="pond-meta mt-0.5 text-[var(--text-muted)]">{item.summary}</p>
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-[var(--border)] pt-2">
                  <span className="text-[12px] font-extrabold text-[var(--blue-pond)]">
                    {Number(item.monthly_price) > 0
                      ? `${formatRupiah(item.monthly_price)}/bln`
                      : 'Termasuk Core'}
                  </span>
                  <button
                    type="button"
                    onClick={() => openEditAddonEditor(item)}
                    className="pond-btn-secondary min-h-[38px] px-3 text-[11.5px]"
                  >
                    Ubah Item
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </AppShell>
  )
}
