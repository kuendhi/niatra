import { Link } from 'react-router-dom'
import { NiatraBrandMark } from '../components/NiatraLogoLoader'

export type LegalDocKind = 'terms-and-conditions' | 'terms-of-service'

interface LegalDocumentPageProps {
  initialDoc: LegalDocKind
}

const DEVELOPER_INFO = {
  appName: 'Niatra — POS, ERP & Pembukuan SAK Petani Koi',
  pic: 'Andi Setiawan',
  company: 'AI Lab Blitar / Abadi Innovation Lab Blitar',
  address: 'Jalan Abadi RT 3 RW 8 Dusun Kuwut, Desa Kemloko, Kabupaten Blitar 66181',
  email: 'quendhi@gmail.com',
  whatsappDisplay: '085646555212',
  whatsappUrl: 'https://wa.me/6285646555212',
  websiteDisplay: 'www.aplikasi.cv',
  websiteUrl: 'https://www.aplikasi.cv',
  updatedAt: '6 Desember 2026',
}

interface LegalSection {
  title: string
  paragraphs: string[]
  bullets?: string[]
}

const TERMS_AND_CONDITIONS_SECTIONS: LegalSection[] = [
  {
    title: '1. Pengenalan & Ruang Lingkup Aplikasi',
    paragraphs: [
      'Niatra adalah aplikasi manajemen usaha perikanan koi berbasis web dan aplikasi Android hybrid (Kasir POS, Pembukuan SAK, Stok & Stock Opname, Kolam, Manajemen Pelanggan/Piutang, serta Marketplace Publik opsional).',
      'Dengan mengakses halaman ini atau menggunakan aplikasi Niatra, Anda dianggap telah membaca, memahami, dan menyetujui seluruh Syarat & Ketentuan (Terms & Conditions) yang ditetapkan oleh pengembang AI Lab Blitar / Abadi Innovation Lab Blitar.',
    ],
  },
  {
    title: '2. Akun Usaha, Isolasi Data & Tanggung Jawab Pengguna',
    paragraphs: [
      'Setiap usaha atau farm memiliki ruang data terisolasi (multi-tenant isolation). Data transaksi, stok, HPP, pelanggan, dan laporan keuangan milik usaha Anda bersifat privat dan tidak dicampur dengan usaha lain.',
    ],
    bullets: [
      'Pengguna bertanggung jawab menjaga kerahasiaan nomor HP/email masuk, kata sandi, dan perangkat yang digunakan untuk masuk ke Niatra.',
      'Pemilik usaha (Owner) bertanggung jawab mengatur hak akses tim/karyawan (Admin Cabang, Kasir, atau Staff) sesuai wewenang operasional masing-masing.',
      'Katalog Marketplace Publik hanya menayangkan produk yang secara sadar diaktifkan oleh pemilik usaha melalui pengaturan Privasi 2 Lapis.',
    ],
  },
  {
    title: '3. Transparansi Izin Perangkat & Privasi (Standar Google Play)',
    paragraphs: [
      'Aplikasi Niatra hanya meminta izin perangkat secara tepat waktu (on-demand) sesuai tombol fitur yang Anda tekan sendiri. Niatra tidak menyadap suara, lokasi, maupun galeri di latar belakang.',
    ],
    bullets: [
      'Mikrofon / Input Suara (RECORD_AUDIO): Aktif hanya ketika Anda menekan tombol "Dikte Suara" untuk membantu mengisi catatan atau keterangan form tanpa mengetik panjang. Rekaman langsung diubah menjadi teks dan dihentikan saat Anda menekan "Stop Mic".',
      'Lokasi / GPS (ACCESS_FINE_LOCATION / ACCESS_COARSE_LOCATION): Aktif hanya ketika Anda menekan tombol "Ambil Alamat GPS" untuk mengisi titik koordinat dan alamat pengiriman, cabang, atau farm secara cepat.',
      'Kamera & Galeri / Penyimpanan Media: Aktif hanya ketika Anda memilih atau mengambil foto ikan koi, nota transaksi, resi ekspedisi, bukti transfer pajak, atau logo usaha.',
      'Penyimpanan Lokal Perangkat (Mode Offline): Data kerja sementara dan antrean transaksi dapat disimpan di penyimpanan lokal perangkat agar operasional di area kolam minim sinyal tetap berjalan dan tersinkronisasi saat internet aktif.',
    ],
  },
  {
    title: '4. Larangan Penyalahgunaan Layanan',
    paragraphs: [
      'Pengguna dilarang keras memanfaatkan layanan Niatra untuk aktivitas yang melanggar hukum Republik Indonesia atau merugikan pihak lain.',
    ],
    bullets: [
      'Dilarang mencoba membobol autentikasi, mengambil data tenant lain (scraping/IDOR), atau mengganggu stabilitas server.',
      'Dilarang mengunggah konten penipuan, pelanggaran hak cipta, barang terlarang, atau informasi palsu di etalase publik maupun dokumen transaksi.',
      'Pengembang berhak membatasi atau menangguhkan akun apabila ditemukan pelanggaran keamanan maupun penyalahgunaan sistem.',
    ],
  },
  {
    title: '5. Pembatasan Tanggung Jawab, Penghapusan Data & Pembaruan',
    paragraphs: [
      'Layanan disediakan sebagaimana adanya ("as is") dengan upaya terbaik menjaga keandalan, pencadangan, dan akurasi perhitungan pembukuan. Pengembang tidak bertanggung jawab atas kerugian tidak langsung akibat kesalahan input pengguna, kelalaian menjaga perangkat/sandi, atau gangguan jaringan pihak ketiga di luar kendali pengembang.',
      'Anda berhak mengajukan permintaan koreksi atau penghapusan akun beserta data usaha yang terkait kapan saja dengan menghubungi Penanggung Jawab Support resmi melalui email atau WhatsApp di bawah ini. Ketentuan ini dapat diperbarui sewaktu-waktu dan versi terbaru selalu berlaku pada halaman publik ini.',
    ],
  },
]

const TERMS_OF_SERVICE_SECTIONS: LegalSection[] = [
  {
    title: '1. Ketentuan Penggunaan Layanan (Service Scope)',
    paragraphs: [
      'Terms of Service ini mengatur hubungan layanan antara Pengguna/Pemilik Farm Koi dan Pengembang resmi Niatra (AI Lab Blitar / Abadi Innovation Lab Blitar) atas penggunaan platform web, API, maupun aplikasi Android Niatra.',
      'Pengguna memperoleh hak akses non-eksklusif sesuai paket modul aktif (Paket Utama POS/SAK/Gudang serta Add-On Opsional seperti Multi-Cabang, Manajemen Kolam, Marketplace Publik, atau Asisten AI).',
    ],
  },
  {
    title: '2. Operasional Online, Sinkronisasi Offline & Keandalan',
    paragraphs: [
      'Niatra mendukung pengoperasian online maupun offline terbatas di perangkat agar kasir dan pencatatan harian di kolam tetap lancar.',
    ],
    bullets: [
      'Data yang diinput saat perangkat offline tersimpan aman di penyimpanan lokal aplikasi/browser dan otomatis dikirim ke server ketika koneksi internet kembali stabil.',
      'Pengguna disarankan melakukan sinkronisasi berkala dan tidak menghapus data aplikasi/cache browser sebelum status antrean sinkronisasi menampilkan 0 tertunda.',
      'Pemeliharaan rutin atau pembaruan keamanan sistem dapat dilakukan oleh tim teknis dengan meminimalkan gangguan operasional pengguna.',
    ],
  },
  {
    title: '3. Keterbukaan Penggunaan Mikrofon, GPS & Kamera',
    paragraphs: [
      'Demi kepatuhan kebijakan privasi pengguna dan tinjauan Google Play Store, seluruh sensor perangkat dikendalikan langsung oleh pengguna:',
    ],
    bullets: [
      'Izin Mikrofon digunakan semata-mata untuk dikte suara ke teks pada kotak catatan/keterangan dengan fitur anti-gema agar petani mudah mencatat tanpa mengetik.',
      'Izin Lokasi/GPS digunakan semata-mata untuk mendeteksi alamat dan koordinat lokasi saat mengisi form alamat farm, cabang, pelanggan, atau tujuan kirim.',
      'Izin Kamera/Media digunakan semata-mata untuk lampiran foto produk koi dan bukti transaksi/pembayaran terkompresi.',
      'Data sensor perangkat tidak dijual, tidak disewakan, dan tidak dibagikan kepada pihak ketiga untuk keperluan iklan.',
    ],
  },
  {
    title: '4. Hak Kekayaan Intelektual & Kepemilikan Data Usaha',
    paragraphs: [
      'Seluruh kode sumber, desain antarmuka, alur sistem, dan merek Niatra merupakan hak milik AI Lab Blitar / Abadi Innovation Lab Blitar.',
      'Sebaliknya, seluruh data operasional usaha (daftar ikan, catatan transaksi, buku besar keuangan, dan daftar pelanggan milik tenant) tetap sepenuhnya menjadi milik Pengguna/Pemilik Usaha terkait.',
    ],
  },
  {
    title: '5. Dukungan Teknis, Penghapusan Akun & Penyelesaian Masalah',
    paragraphs: [
      'Jika Anda memerlukan bantuan teknis, pelaporan kendala aplikasi, permintaan penghapusan akun/data, atau pertanyaan terkait kepatuhan layanan, silakan hubungi tim resmi kami melalui kontak terverifikasi di bagian bawah halaman ini.',
      'Permintaan penghapusan akun dan data akan diproses oleh tim support setelah verifikasi kepemilikan akun demi mencegah penghapusan sepihak oleh pihak tidak berwenang.',
    ],
  },
]

export function LegalDocumentPage({ initialDoc }: LegalDocumentPageProps) {
  const isTermsConditions = initialDoc === 'terms-and-conditions'
  const pageTitle = isTermsConditions
    ? 'Terms & Conditions (Syarat & Ketentuan)'
    : 'Terms of Service (Ketentuan Layanan)'
  const sections = isTermsConditions
    ? TERMS_AND_CONDITIONS_SECTIONS
    : TERMS_OF_SERVICE_SECTIONS

  return (
    <main className="min-h-dvh bg-[var(--blue-water-bg)] px-[8px] py-[10px] text-[var(--blue-navy-text)] lg:px-6 lg:py-8">
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-[10px] lg:gap-4">
        {/* Bar Navigasi Publik (Tanpa Perlu Login) */}
        <nav
          aria-label="Navigasi Halaman Legal Publik"
          className="flex flex-wrap items-center justify-between gap-2"
        >
          <Link
            to="/"
            className="anim-bounce-btn inline-flex min-h-[44px] items-center gap-1.5 rounded-[12px] border border-[var(--border)] bg-white px-3.5 text-[12.5px] font-bold text-[var(--blue-deep)] shadow-[var(--shadow-card)] hover:border-[var(--blue-pond)] hover:text-[var(--blue-pond)]"
          >
            <span aria-hidden="true">&larr;</span>
            <span>Beranda</span>
          </Link>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              to="/marketplace"
              className="anim-bounce-btn inline-flex min-h-[44px] items-center rounded-[12px] border border-[var(--border)] bg-white px-3.5 text-[12.5px] font-bold text-[var(--blue-deep)] shadow-[var(--shadow-card)] hover:border-[var(--blue-pond)] hover:text-[var(--blue-pond)]"
            >
              Marketplace
            </Link>
            <Link
              to="/login"
              className="pond-btn-primary inline-flex min-h-[44px] items-center px-4 text-[12.5px] font-bold"
            >
              Masuk Aplikasi
            </Link>
          </div>
        </nav>

        {/* Hero Judul & Switch Tab Terms & Conditions <-> Terms of Service */}
        <header className="pond-hero anim-panel-enter rounded-[18px] p-4 text-white lg:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="pond-chip inline-flex items-center bg-white/15 px-3 py-1 text-[11px] font-bold text-[var(--aqua-soft)]">
              Dokumen Legal Publik &bull; Akses Terbuka
            </span>
            <span className="text-[11.5px] font-semibold text-[#CBEAFB]">
              Pembaruan: {DEVELOPER_INFO.updatedAt}
            </span>
          </div>

          <div className="mt-2.5 flex items-center gap-3">
            <NiatraBrandMark sizeClass="h-11 w-11 p-1.5" />
            <h1 className="text-[20px] font-extrabold leading-tight lg:text-[26px]">
              {pageTitle}
            </h1>
          </div>
          <p className="mt-1 text-[12.5px] leading-relaxed text-[#D9F0FB] lg:text-[14px]">
            Berlaku untuk seluruh pengguna aplikasi web &amp; Android{' '}
            <strong className="font-bold text-white">{DEVELOPER_INFO.appName}</strong>.
          </p>

          <div className="mt-3.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
            <Link
              to="/terms-and-conditions"
              data-testid="legal-tab-tc"
              aria-current={isTermsConditions ? 'page' : undefined}
              className={`anim-bounce-btn inline-flex min-h-[44px] items-center justify-center rounded-[12px] px-4 text-[13px] font-extrabold ${
                isTermsConditions
                  ? 'bg-white text-[#063A5E] shadow-sm'
                  : 'border border-white/30 bg-white/10 text-white hover:bg-white/20'
              }`}
            >
              Terms &amp; Conditions (Syarat &amp; Ketentuan)
            </Link>
            <Link
              to="/terms-of-service"
              data-testid="legal-tab-tos"
              aria-current={!isTermsConditions ? 'page' : undefined}
              className={`anim-bounce-btn inline-flex min-h-[44px] items-center justify-center rounded-[12px] px-4 text-[13px] font-extrabold ${
                !isTermsConditions
                  ? 'bg-white text-[#063A5E] shadow-sm'
                  : 'border border-white/30 bg-white/10 text-white hover:bg-white/20'
              }`}
            >
              Terms of Service (Ketentuan Layanan)
            </Link>
          </div>
        </header>

        {/* Kartu Identitas Resmi Pengembang & Dukungan (Standar Review Google Play Store) */}
        <section
          aria-labelledby="identitas-pengembang-heading"
          className="pond-card border-[#0A6EBD]/25 p-3.5 lg:p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-soft)] pb-2.5">
            <h2
              id="identitas-pengembang-heading"
              className="text-[14px] font-extrabold text-[#063A5E] lg:text-[16px]"
            >
              Identitas Pengembang &amp; Penanggung Jawab Resmi
            </h2>
            <span className="pond-chip bg-[#D9F0FB] px-2.5 py-0.5 text-[10.5px] font-extrabold text-[#0A6EBD]">
              Terverifikasi Publik
            </span>
          </div>

          <dl className="mt-3 grid grid-cols-1 gap-2.5 text-[12.5px] sm:grid-cols-2 lg:text-[13.5px]">
            <div className="rounded-[12px] bg-[#EFF8FD] p-2.5">
              <dt className="text-[11px] font-bold uppercase tracking-wide text-[var(--text-muted)]">
                Penanggung Jawab / Support
              </dt>
              <dd className="mt-0.5 font-extrabold text-[#063A5E]">{DEVELOPER_INFO.pic}</dd>
            </div>

            <div className="rounded-[12px] bg-[#EFF8FD] p-2.5">
              <dt className="text-[11px] font-bold uppercase tracking-wide text-[var(--text-muted)]">
                Nama Perusahaan / Pengembang
              </dt>
              <dd className="mt-0.5 font-extrabold text-[#063A5E]">{DEVELOPER_INFO.company}</dd>
            </div>

            <div className="rounded-[12px] bg-[#EFF8FD] p-2.5 sm:col-span-2">
              <dt className="text-[11px] font-bold uppercase tracking-wide text-[var(--text-muted)]">
                Alamat Resmi
              </dt>
              <dd className="mt-0.5 font-bold text-[#0B2A3F]">{DEVELOPER_INFO.address}</dd>
            </div>

            <div className="rounded-[12px] bg-[#EFF8FD] p-2.5">
              <dt className="text-[11px] font-bold uppercase tracking-wide text-[var(--text-muted)]">
                Email Support Resmi
              </dt>
              <dd className="mt-1">
                <a
                  href={`mailto:${DEVELOPER_INFO.email}`}
                  className="inline-flex min-h-[44px] items-center rounded-[10px] border border-[#0A6EBD]/30 bg-white px-3 font-extrabold text-[#0A6EBD] hover:bg-[#D9F0FB]"
                >
                  {DEVELOPER_INFO.email}
                </a>
              </dd>
            </div>

            <div className="rounded-[12px] bg-[#EFF8FD] p-2.5">
              <dt className="text-[11px] font-bold uppercase tracking-wide text-[var(--text-muted)]">
                WhatsApp Support Resmi
              </dt>
              <dd className="mt-1">
                <a
                  href={DEVELOPER_INFO.whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[44px] items-center rounded-[10px] border border-[#0A6EBD]/30 bg-white px-3 font-extrabold text-[#0A6EBD] hover:bg-[#D9F0FB]"
                >
                  WA {DEVELOPER_INFO.whatsappDisplay}
                </a>
              </dd>
            </div>

            <div className="rounded-[12px] bg-[#EFF8FD] p-2.5 sm:col-span-2">
              <dt className="text-[11px] font-bold uppercase tracking-wide text-[var(--text-muted)]">
                Website Resmi
              </dt>
              <dd className="mt-1">
                <a
                  href={DEVELOPER_INFO.websiteUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[44px] items-center rounded-[10px] border border-[#0A6EBD]/30 bg-white px-3 font-extrabold text-[#0A6EBD] hover:bg-[#D9F0FB]"
                >
                  {DEVELOPER_INFO.websiteDisplay}
                </a>
              </dd>
            </div>
          </dl>
        </section>

        {/* Isi Pasal Dokumen */}
        <div className="flex flex-col gap-[8px] lg:gap-3">
          {sections.map((section) => (
            <section key={section.title} className="pond-card p-3.5 lg:p-5">
              <h2 className="text-[14.5px] font-extrabold text-[#063A5E] lg:text-[16.5px]">
                {section.title}
              </h2>
              <div className="mt-2 space-y-2 text-[12.5px] leading-relaxed text-[#0B2A3F] lg:text-[13.5px]">
                {section.paragraphs.map((text) => (
                  <p key={text}>{text}</p>
                ))}
              </div>
              {section.bullets && section.bullets.length > 0 && (
                <ul className="mt-2.5 list-disc space-y-1.5 pl-5 text-[12.5px] leading-relaxed text-[#0B2A3F] lg:text-[13.5px]">
                  {section.bullets.map((bullet) => (
                    <li key={bullet}>{bullet}</li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>

        {/* Footer Kontak & Tautan Cepat */}
        <footer className="pond-card flex flex-col gap-3 p-3.5 lg:flex-row lg:items-center lg:justify-between lg:p-5">
          <div className="min-w-0">
            <p className="text-[12.5px] font-extrabold text-[#063A5E] lg:text-[13.5px]">
              Butuh Bantuan atau Permintaan Penghapusan Akun/Data?
            </p>
            <p className="mt-0.5 text-[11.5px] text-[var(--text-muted)] lg:text-[12.5px]">
              Hubungi {DEVELOPER_INFO.pic} ({DEVELOPER_INFO.company}) melalui{' '}
              <a
                href={`mailto:${DEVELOPER_INFO.email}`}
                className="font-bold text-[#0A6EBD] underline"
              >
                {DEVELOPER_INFO.email}
              </a>{' '}
              atau WhatsApp{' '}
              <a
                href={DEVELOPER_INFO.whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="font-bold text-[#0A6EBD] underline"
              >
                {DEVELOPER_INFO.whatsappDisplay}
              </a>{' '}
              &bull; Website:{' '}
              <a
                href={DEVELOPER_INFO.websiteUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="font-bold text-[#0A6EBD] underline"
              >
                {DEVELOPER_INFO.websiteDisplay}
              </a>
              .
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Link
              to={isTermsConditions ? '/terms-of-service' : '/terms-and-conditions'}
              className="inline-flex min-h-[44px] items-center justify-center rounded-[12px] border border-[#0A6EBD]/30 bg-[#E6F4FB] px-3.5 text-[12.5px] font-extrabold text-[#063A5E] hover:bg-[#D5ECFA]"
            >
              {isTermsConditions ? 'Lihat Terms of Service' : 'Lihat Terms & Conditions'}
            </Link>
            <Link
              to="/login"
              className="pond-btn-primary inline-flex min-h-[44px] items-center justify-center px-4 text-[12.5px] font-extrabold"
            >
              Ke Halaman Masuk
            </Link>
          </div>
        </footer>
      </div>
    </main>
  )
}

export default LegalDocumentPage
