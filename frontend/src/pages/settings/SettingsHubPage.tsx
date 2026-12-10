import type { ReactNode } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router-dom'
import { AccessGuardNotice } from '../../components/AccessGuardNotice'
import { AppShell } from '../../components/AppShell'
import { DevicePermissionsCard } from '../../components/DevicePermissionsCard'
import { useAuth } from '../../stores/authStore'
import { useAccess } from '../../utils/access'
import { getBusinessModeConfig } from '../../utils/businessModeConfig'
import { getStaggerStyle } from '../../utils/staggerAnimation'

const LEGACY_TAB_REDIRECTS: Record<string, string> = {
  profile: '/app/settings/profile',
  branches: '/app/settings/branches',
  pos: '/app/settings/pos-tax',
  payments: '/app/settings/payment-methods',
  payment: '/app/settings/payment-methods',
  team: '/app/settings/team',
  rbac: '/app/settings/rbac',
  addons: '/app/settings/addons',
  operations: '/app/settings/templates',
  templates: '/app/settings/templates',
  shipping: '/app/settings/shipping-packing',
  backup: '/app/settings/backup',
  integrations: '/app/settings/integrations/ai',
}

interface SettingMenuCard {
  to: string
  badge: string
  title: string
  desc: string
  iconPath: string
  ownerOnly?: boolean
}

function SettingCardIcon({ d }: { d: string }): ReactNode {
  return (
    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-[#E6F4FB] text-[#0A6EBD]">
      <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
        <path d={d} />
      </svg>
    </span>
  )
}

export function SettingsHubPage() {
  const { user } = useAuth()
  const { canAccess, hasAddon, activeAddons } = useAccess()
  const [searchParams] = useSearchParams()
  const aiAddonActive = hasAddon('ai_assistant')
  const activeExtraAddonsCount = activeAddons.filter((c) => c !== 'core_erp').length

  const legacyTab = (searchParams.get('tab') || '').toLowerCase()
  if (legacyTab && LEGACY_TAB_REDIRECTS[legacyTab]) {
    return <Navigate to={LEGACY_TAB_REDIRECTS[legacyTab]} replace />
  }

  const canViewSettings = canAccess('settings', 'view')
  const isOwner = user?.role === 'owner'
  const modeCfg = getBusinessModeConfig(user?.tenant?.business_mode)
  const modeLabels = modeCfg.menuLabels

  const generalCards: SettingMenuCard[] = [
    {
      to: '/app/account',
      badge: 'Akun',
      title: 'Akun & PIN Login',
      desc: 'Foto profil, email, No. HP/WA & PIN 6 angka',
      iconPath: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 8a7 7 0 0 1 14 0',
    },
    {
      to: '/app/settings/profile',
      badge: 'Profil',
      title: modeLabels.profileMenu,
      desc: 'Logo usaha, alamat, WA, & tanda tangan QR owner',
      iconPath: 'M3 10.5 12 4l9 6.5V20H3v-9.5ZM9 20v-5h6v5',
    },
    {
      to: '/app/invoices',
      badge: 'Kuitansi',
      title: 'Buat Kuitansi',
      desc: 'Kuitansi/tagihan 1x & rutin, A4/thermal, & kirim WA',
      iconPath: 'M6 3h12v18l-3-2-3 2-3-2-3 2V3Zm3 5h6M9 12h6',
    },
    {
      to: '/app/customers',
      badge: 'Pelanggan',
      title: modeLabels.customerMenu,
      desc: 'Daftar pembeli tetap, kontak WA, & riwayat belanja',
      iconPath: 'M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm-6 9a6 6 0 0 1 12 0m3-10a2.5 2.5 0 1 0 0-5',
    },
    {
      to: '/app/finance/analytics-report',
      badge: 'Analitik',
      title: 'Analitik Item & Pelanggan',
      desc: 'Produk terlaris, untung, & pembeli setia',
      iconPath: 'M4 19h16M7 15v-4m5 4V7m5 8v-6',
    },
    {
      to: '/app/stock-opname',
      badge: 'Cek Stok',
      title: 'Stock Opname',
      desc: `Hitung stok fisik ${modeLabels.warehouseMenu.toLowerCase()} & sesuaikan catatan`,
      iconPath: 'M9 3h6v3H9zM4 6h16v14H4zM8 13l2.5 2.5L16 10',
    },
    {
      to: '/app/settings/branches',
      badge: 'Lokasi',
      title: modeLabels.branchesAndPondsMenu,
      desc: `Kelola cabang & ${modeLabels.warehouseMenu.toLowerCase()} usaha Anda`,
      iconPath: 'M3 12c2.5-2 5-2 7.5 0s5 2 7.5 0M3 17c2.5-2 5-2 7.5 0s5 2 7.5 0',
    },
    {
      to: '/app/settings/pos-tax',
      badge: 'Pajak & Struk',
      title: 'Kasir, Pajak & Struk',
      desc: 'Pilihan pajak PKP/UMKM, PPN %, & ukuran kertas struk',
      iconPath: 'M4 5h16v14H4zM8 9h8M8 13h5',
    },
    {
      to: '/app/settings/payment-methods',
      badge: 'Kas & QRIS',
      title: 'Pembayaran & QRIS',
      desc: 'Cara bayar tunai/transfer, rekening bank, & QRIS',
      iconPath: 'M3 7h18v11H3zM16 12h5v2h-5z',
    },
    {
      to: '/app/settings/team',
      badge: 'Owner',
      title: 'Daftar Tim',
      desc: 'Akun staf, TTD QR masing-masing, & peran',
      iconPath: 'M16 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM6 13a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm-3 7a5 5 0 0 1 8 0m4 0a5 5 0 0 1 6 0',
      ownerOnly: true,
    },
    {
      to: '/app/settings/rbac',
      badge: 'Hak Akses',
      title: 'Peran & Hak Akses',
      desc: 'Atur akses halaman & izin lihat modal (simpan otomatis)',
      iconPath: 'M12 3 4 7v5c0 5 3.4 9.4 8 10.5 4.6-1.1 8-5.5 8-10.5V7l-8-4Z',
      ownerOnly: true,
    },
    {
      to: '/app/settings/addons',
      badge: activeExtraAddonsCount > 0 ? `${activeExtraAddonsCount} Add-On Aktif` : 'Paket Dasar',
      title: 'Paket & Add-On',
      desc: 'Paket utama, kuota cabang, & pesan add-on berbayar',
      iconPath: 'M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3Z',
      ownerOnly: true,
    },
  ].filter((c) => !c.ownerOnly || isOwner)

  const operationalCards: SettingMenuCard[] = [
    {
      to: '/app/settings/templates',
      badge: 'Pesan WA',
      title: 'Template Pesan',
      desc: 'Format nota lunas, pengingat tempo, & resi kirim',
      iconPath: 'M4 5h16v11H8l-4 4V5Z',
    },
    {
      to: '/app/settings/shipping-packing',
      badge: 'Pengiriman',
      title: 'Ekspedisi & Packing',
      desc: 'Ongkir bus/kereta & biaya box styrofoam oksigen',
      iconPath: 'M3 7h12v10H3zM15 10h4l2 3v4h-6z',
    },
    {
      to: '/app/settings/backup',
      badge: 'Excel CSV',
      title: 'Unduh Data (Backup)',
      desc: 'Simpan salinan daftar koi, kolam, & transaksi ke HP/PC',
      iconPath: 'M12 3v12m-5-5 5 5 5-5M5 20h14',
      ownerOnly: true,
    },
  ].filter((c) => !c.ownerOnly || isOwner)

  const integrationCards: SettingMenuCard[] = [
    {
      to: '/app/settings/integrations/ai',
      badge: aiAddonActive ? 'AI Aktif' : 'Perlu Add-On',
      title: 'Asisten AI',
      desc: aiAddonActive
        ? 'Hubungkan Gemini, OpenAI, atau layanan AI pilihan'
        : 'Perlu pesan & aktifkan Add-On Asisten AI sebelum isi API Key',
      iconPath: 'm12 3 1.8 4.6L18.5 9l-4.7 1.4L12 15l-1.8-4.6L5.5 9l4.7-1.4L12 3Z',
    },
    {
      to: '/app/settings/integrations/email',
      badge: 'Email',
      title: 'Email Nota Otomatis',
      desc: 'Pengirim nota & pemberitahuan lewat email usaha',
      iconPath: 'M4 6h16v12H4zM4 7l8 6 8-6',
    },
    {
      to: '/app/settings/integrations/payment',
      badge: 'Bayar Online',
      title: 'Payment Gateway',
      desc: 'Transfer & QRIS otomatis (Midtrans, Xendit, Duitku, Tripay)',
      iconPath: 'M3 7h18v10H3zM3 11h18',
    },
    {
      to: '/app/settings/integrations/whatsapp',
      badge: 'WA Otomatis',
      title: 'WhatsApp Gateway',
      desc: 'Kirim WA otomatis lewat Fonnte, Wablas, & Starsender',
      iconPath: 'M4 5h16v11H8l-4 4V5Zm5 5h6',
    },
  ]

  function renderSection(title: string, cards: SettingMenuCard[]) {
    return (
      <section className="flex flex-col gap-1.5 lg:gap-2.5">
        <h2 className="pond-h2 px-0.5 text-[var(--blue-deep)]">{title}</h2>
        <div className="grid grid-cols-2 gap-[6px] lg:grid-cols-4 lg:gap-3">
          {cards.map((card, idx) => (
            <Link
              key={card.to}
              to={card.to}
              style={getStaggerStyle(idx)}
              className="pond-card anim-bounce-card anim-stagger-card flex min-h-[96px] flex-col justify-between p-2.5 hover:border-[var(--blue-pond)] hover:shadow-[var(--shadow-card-hover)] lg:min-h-[116px] lg:p-4"
            >
              <div className="flex items-center justify-between gap-2">
                <SettingCardIcon d={card.iconPath} />
                <span className="pond-chip pond-meta bg-[var(--aqua-soft)] px-2 py-0.5 font-bold text-[var(--blue-pond)]">
                  {card.badge}
                </span>
              </div>
              <div className="mt-2">
                <p className="pond-h2 text-[var(--blue-navy-text)]">{card.title}</p>
                <p className="pond-meta mt-0.5 text-[var(--text-muted)]">{card.desc}</p>
              </div>
            </Link>
          ))}
        </div>
      </section>
    )
  }

  return (
    <AppShell
      title={`Pengaturan ${modeCfg.shortBadge}`}
      subtitle={user?.tenant?.name || 'Pusat Pengaturan Usaha'}
    >
      {!canViewSettings ? (
        <AccessGuardNotice
          badgeText="Akses Terbatas"
          title="Pengaturan Farm Terkunci"
          message="Peran Anda belum memiliki izin untuk membuka halaman Pengaturan Farm."
        />
      ) : (
        <div className="flex flex-col gap-3 lg:gap-5">
          <section className="pond-hero anim-panel-enter rounded-[16px] p-3 shadow-[var(--shadow-card)] lg:rounded-[20px] lg:p-5">
            <p className="pond-meta font-bold uppercase tracking-wider text-[var(--aqua-soft)]">
              Pusat Pengaturan &bull; Mode: {modeCfg.label}
            </p>
            <h1 className="pond-h1 mt-0.5 text-white">
              {user?.tenant?.name || modeLabels.entitySingular}
            </h1>
            <p className="pond-meta mt-0.5 text-[var(--aqua-soft)]">
              Setiap fitur memiliki halaman khusus yang lega agar mudah diatur dari HP maupun PC.
            </p>
          </section>

          {renderSection('Umum & Akses', generalCards)}
          {renderSection('Operasional', operationalCards)}
          {isOwner && renderSection('Integrasi Vendor (Khusus Owner)', integrationCards)}

          <DevicePermissionsCard />
        </div>
      )}
    </AppShell>
  )
}
