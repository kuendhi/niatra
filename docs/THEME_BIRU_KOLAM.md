# THEME_BIRU_KOLAM.md — Sumber Kebenaran Tunggal Tampilan Niatra

Dokumen ini mengunci identitas visual **Tema Biru Kolam Ikan** untuk seluruh antarmuka web dan mobile-web **Niatra**.

## 1. Token Warna (CSS Variables)
| Kategori | Token | Nilai | Penggunaan |
| :--- | :--- | :--- | :--- |
| Utama | `--blue-pond` | `#0A6EBD` | Aksi utama, tombol primer, menu aktif, status sukses |
| Utama Cerah | `--blue-pond-bright` | `#0E7CC7` | Hover tombol primer & gradasi |
| Biru Dalam | `--blue-deep` | `#063A5E` | Teks kontras tinggi pada badge biru & hero |
| Biru Dalam 2 | `--blue-deep-2` | `#0A3552` | Aksen gelap hero & bayangan |
| Teks Utama | `--blue-navy-text` | `#0B2A3F` | Teks judul & isi utama (keterbacaan outdoor) |
| Aqua | `--aqua` | `#2EC5E6` | Aksen air segar & akhir gradasi |
| Aqua Cerah | `--aqua-bright` | `#38BDF8` | Aksen interaktif sekunder |
| Aqua Lembut | `--aqua-soft` | `#D9F0FB` | Latar menu aktif, badge sukses/info, chip |
| Latar Air 1 | `--blue-water-bg` | `#E6F4FB` | Latar kanvas utama aplikasi |
| Latar Air 2 | `--blue-water-bg-2` | `#EFF8FD` | Latar kartu/panel sekunder |
| Putih | `--white` | `#FFFFFF` | Latar kartu, sidebar, bottom nav, input |
| Teks Redup | `--text-muted` | `#5B7A8C` | Label sekunder & keterangan |
| Border | `--border` | `#D6EBF7` | Garis tepi kartu & pemisah |
| Border Halus | `--border-soft` | `#EAF4FA` | Garis tepi baris tabel/list |
| Sukses | `--success` | `#0A6EBD` | Status berhasil/aktif (**BIRU, bukan hijau**) |
| Peringatan | `--warning` | `#F59E0B` | Status perhatian & bintang rating |
| Latar Peringatan | `--warning-bg` | `#FEF3C7` | Latar badge peringatan |
| Bahaya | `--danger` | `#EF4444` | Error, suspend, hapus |
| Latar Bahaya | `--danger-bg` | `#FEE2E2` | Latar pesan error & badge bahaya |

## 2. Gradasi, Radius, & Shadow
- `--gradient-hero`: `linear-gradient(135deg, #063A5E 0%, #0A6EBD 55%, #2EC5E6 100%)`
- `--gradient-primary`: `linear-gradient(135deg, #0A6EBD 0%, #0E7CC7 100%)`
- `--gradient-aqua`: `linear-gradient(135deg, #2EC5E6 0%, #38BDF8 100%)`
- `--radius-card`: `16px`, `--radius-card-lg`: `20px`, `--radius-button`: `14px`, `--radius-input`: `12px`, `--radius-chip`: `999px`
- `--shadow-card`: `0 2px 12px rgba(6,58,94,0.06)`
- `--shadow-card-hover`: `0 8px 24px rgba(6,58,94,0.10)`
- `--shadow-sticky`: `0 -4px 20px rgba(6,58,94,0.10)`

## 3. Larangan Keras
- **DILARANG:** Hijau emerald, emas/kuning keemasan (kecuali `#F59E0B` untuk bintang rating dan status peringatan), neon/glow, gradasi ungu/pink, serta latar gelap total.

## 4. Tipografi & Ukuran Kontrol
- Font family: `Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif`.
- Harga & total nominal wajib `font-weight: 800`.
- Tombol utama minimal tinggi `48px` agar mudah ditekan petani di lapangan.

## 5. Aturan Layout Responsif
### HP Super Compact (`360–767px`) — Zero Ruang Kosong
- Padding kontainer kiri-kanan: `10–12px` (dilarang `16px+`).
- Gap antar kartu: `8px`; gap antar section: `10–12px`.
- Header sticky max tinggi `52–56px`; Bottom Nav fixed tinggi `56–60px` (`padding-bottom: 80px` pada konten utama).
- Grid statistik & kartu menu wajib **2 kolom rapat**.
- Modal di HP berbentuk **Bottom-Sheet** (`max-height: 88dvh`, radius atas `16px`).

### PC Lega (`1024px+`)
- Sidebar kiri fixed `260–280px` (latar putih, menu aktif latar `--aqua-soft` + teks `--blue-pond` + bar kiri `4px`).
- Padding konten `28–32px`, `max-width: 1440px`.
