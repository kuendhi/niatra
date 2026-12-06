import { Link, Navigate, useSearchParams } from 'react-router-dom'
import { AccessGuardNotice } from '../../components/AccessGuardNotice'
import { AppShell } from '../../components/AppShell'
import { useAuth } from '../../stores/authStore'
import { useAccess } from '../../utils/access'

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
  ownerOnly?: boolean
}

export function SettingsHubPage() {
  const { user } = useAuth()
  const { canAccess } = useAccess()
  const [searchParams] = useSearchParams()

  const legacyTab = (searchParams.get('tab') || '').toLowerCase()
  if (legacyTab && LEGACY_TAB_REDIRECTS[legacyTab]) {
    return <Navigate to={LEGACY_TAB_REDIRECTS[legacyTab]} replace />
  }

  const canViewSettings = canAccess('settings', 'view')
  const isOwner = user?.role === 'owner'

  const generalCards: SettingMenuCard[] = [
    {
      to: '/app/account',
      badge: 'Akun',
      title: 'Akun & Password Login',
      desc: 'Foto profil WebP, email, No. HP/WA & sandi login',
    },
    {
      to: '/app/settings/profile',
      badge: 'Profil',
      title: 'Profil Farm & Marketplace',
      desc: 'Logo WebP, alamat, WA, & saklar toko online',
    },
    {
      to: '/app/invoices',
      badge: 'Kuitansi',
      title: 'Buat Kuitansi',
      desc: 'Buat kuitansi/tagihan 1x & rutin, A4/thermal, WA, & otomatis stok gudang',
    },
    {
      to: '/app/customers',
      badge: 'Member',
      title: 'Data Pelanggan',
      desc: 'Auto-member pembeli, kontak WA, toko, & riwayat belanja',
    },
    {
      to: '/app/finance/analytics-report',
      badge: 'Analitik',
      title: 'Analitik Item & Pelanggan',
      desc: 'Item terlaris, margin laba, & pelanggan loyal/bermasalah',
    },
    {
      to: '/app/stock-opname',
      badge: 'Stok & SAK',
      title: 'Stock Opname',
      desc: 'Cek stok fisik gudang/kolam & sinkronkan ke Laba Rugi',
    },
    {
      to: '/app/settings/branches',
      badge: 'Lokasi',
      title: 'Cabang & Kolam',
      desc: 'Kelola cabang, kolam koi, & gudang pakan',
    },
    {
      to: '/app/settings/pos-tax',
      badge: 'PKP & Struk',
      title: 'Kasir, Pajak & Struk',
      desc: 'Switch PKP/UMKM, PPN %, kertas 58/80mm',
    },
    {
      to: '/app/settings/payment-methods',
      badge: 'Kas & QRIS',
      title: 'Pembayaran & QRIS',
      desc: 'Metode bayar, rekening bank, & QRIS statis',
    },
    {
      to: '/app/settings/team',
      badge: 'Owner',
      title: 'Daftar Tim',
      desc: 'Akun staf kasir/admin & tautkan peran kustom',
      ownerOnly: true,
    },
    {
      to: '/app/settings/rbac',
      badge: 'Auto-Save',
      title: 'Peran & RBAC',
      desc: 'Atur hak akses halaman & izin lihat HPP',
      ownerOnly: true,
    },
    {
      to: '/app/settings/addons',
      badge: 'Paket',
      title: 'Paket & Add-On',
      desc: 'Core ERP, kuota cabang, & modul berbayar',
      ownerOnly: true,
    },
  ].filter((c) => !c.ownerOnly || isOwner)

  const operationalCards: SettingMenuCard[] = [
    {
      to: '/app/settings/templates',
      badge: 'WA / Email',
      title: 'Template Pesan',
      desc: 'Nota lunas, pengingat tempo, resi & chip variabel',
    },
    {
      to: '/app/settings/shipping-packing',
      badge: 'Logistik',
      title: 'Ekspedisi & Packing',
      desc: 'Tarif bus/kereta & biaya box styrofoam oksigen',
    },
    {
      to: '/app/settings/backup',
      badge: 'CSV Excel',
      title: 'Backup Data (CSV)',
      desc: 'Unduh mandiri katalog, kolam, & transaksi',
      ownerOnly: true,
    },
  ].filter((c) => !c.ownerOnly || isOwner)

  const integrationCards: SettingMenuCard[] = [
    {
      to: '/app/settings/integrations/ai',
      badge: 'Multi-LLM',
      title: 'AI (Multi-LLM)',
      desc: 'Gemini, OpenAI, Claude, Groq, DeepSeek, OpenRouter',
    },
    {
      to: '/app/settings/integrations/email',
      badge: 'SMTP',
      title: 'Email (SMTP)',
      desc: 'Server pengirim nota & notifikasi email farm',
    },
    {
      to: '/app/settings/integrations/payment',
      badge: 'Gateway',
      title: 'Payment Gateway',
      desc: 'Midtrans, Xendit, Duitku, Tripay & callback URL',
    },
    {
      to: '/app/settings/integrations/whatsapp',
      badge: 'Notifikasi',
      title: 'WhatsApp Gateway',
      desc: 'Fonnte, Wablas, & Starsender dengan tes kirim',
    },
  ]

  function renderSection(title: string, cards: SettingMenuCard[]) {
    return (
      <section className="flex flex-col gap-1.5 lg:gap-2.5">
        <h2 className="pond-h2 px-0.5 text-[var(--blue-deep)]">{title}</h2>
        <div className="grid grid-cols-2 gap-[6px] lg:grid-cols-4 lg:gap-3">
          {cards.map((card) => (
            <Link
              key={card.to}
              to={card.to}
              className="pond-card flex min-h-[86px] flex-col justify-between p-2.5 transition hover:border-[var(--blue-pond)] hover:shadow-[var(--shadow-card-hover)] lg:min-h-[108px] lg:p-4"
            >
              <span className="pond-chip pond-meta w-fit bg-[var(--aqua-soft)] px-2 py-0.5 font-bold text-[var(--blue-pond)]">
                {card.badge}
              </span>
              <div className="mt-1.5">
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
      title="Pengaturan Farm"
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
          <section className="pond-hero rounded-[16px] p-3 shadow-[var(--shadow-card)] lg:rounded-[20px] lg:p-5">
            <p className="pond-meta font-bold uppercase tracking-wider text-[var(--aqua-soft)]">
              Pusat Pengaturan Farm
            </p>
            <h1 className="pond-h1 mt-0.5 text-white">
              {user?.tenant?.name || 'Pengaturan Usaha Koi'}
            </h1>
            <p className="pond-meta mt-0.5 text-[var(--aqua-soft)]">
              Setiap fitur memiliki halaman khusus yang lega agar mudah diatur dari HP maupun PC.
            </p>
          </section>

          {renderSection('Umum & Akses', generalCards)}
          {renderSection('Operasional', operationalCards)}
          {isOwner && renderSection('Integrasi Vendor (Khusus Owner)', integrationCards)}
        </div>
      )}
    </AppShell>
  )
}
