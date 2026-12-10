"""Layanan katalog add-on & paket default vendor (Basic, Bisnis, Tani & Budidaya).

Menjaga single source of truth untuk:
1) Fitur/add-on yang sudah aktif tersedia (`tersedia`) vs rencana pengembangan (`rencana_addon`).
2) Paket default langganan vendor (`BASIC`, `BISNIS`, `TANI_BUDIDAYA`) yang otomatis mewarisi
   seluruh fitur Paket Utama (Core) tanpa merusak runtime guard `TenantAddon`.
3) Python 3.9 strict & Decimal(18, 2) untuk seluruh nominal harga.
"""

import re
from decimal import Decimal
from typing import Any, Dict, List, Optional, Set, Tuple

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.models.tenant import Tenant
from app.models.tenant_entitlement import (
    AddonCatalogItem,
    SubscriptionPlan,
    SubscriptionPlanFeature,
    TenantAddon,
)
from app.services.business_mode_service import (
    is_addon_allowed_for_business_mode,
    normalize_business_mode,
    sync_addons_with_business_mode,
)
from app.services.entitlement_service import ensure_tenant_addons, normalize_addon_code


ADDON_CATALOG_SEED: List[Dict[str, Any]] = [
    {
        "addon_code": "core_erp",
        "name": "Kasir POS, Stok & Kuitansi",
        "category": "core",
        "availability_status": "tersedia",
        "is_core": True,
        "runtime_addon_code": "core_erp",
        "monthly_price": Decimal("50000.00"),
        "summary": "Penjualan harian, wizard transaksi, kartu stok, gudang, piutang KOL, mode offline & cetak thermal.",
        "description": (
            "Paket utama operasional harian: Kasir POS, Wizard Penjualan ramah HP, pelindung harga modal "
            "(Anti-Rugi 2%), scan barcode/CameraX, Kartu Stok & Stock Opname, Kuitansi & Perkiraan Harga, "
            "daftar pelanggan & piutang KOL, 1 cabang utama, serta cetak struk Bluetooth."
        ),
        "sort_order": 10,
    },
    {
        "addon_code": "finance_sak_reports",
        "name": "Pembukuan SAK, PDF A4 & Pajak",
        "category": "core",
        "availability_status": "tersedia",
        "is_core": True,
        "runtime_addon_code": "core_erp",
        "monthly_price": Decimal("0.00"),
        "summary": "Jurnal otomatis SAK, Laba Rugi, Neraca, Arus Kas, Buku Besar, cetak A4 & mode PKP / Non-PKP.",
        "description": (
            "Setiap penjualan, pembelian, biaya operasional, dan pelunasan piutang otomatis terjurnal ke "
            "Pembukuan SAK tanpa input ulang, lengkap dengan laporan Laba Rugi, Neraca, Arus Kas, Pajak UMKM/PKP, "
            "dan ekspor PDF A4 siap cetak."
        ),
        "sort_order": 20,
    },
    {
        "addon_code": "team_rbac",
        "name": "Manajemen Staf & Hak Akses Kustom",
        "category": "core",
        "availability_status": "tersedia",
        "is_core": True,
        "runtime_addon_code": "core_erp",
        "monthly_price": Decimal("0.00"),
        "summary": "Buat peran staf (Kasir, Admin, Gudang) & atur izin buka halaman maupun lihat HPP modal.",
        "description": (
            "Pemilik usaha dapat membuat peran kustom (misalnya Kasir, Penjual, Admin Gudang, atau Akuntan) "
            "dan memilih halaman mana saja yang boleh dibuka serta izin melihat harga modal (HPP)."
        ),
        "sort_order": 30,
    },
    {
        "addon_code": "multi_branch",
        "name": "Multi-Cabang Usaha",
        "category": "bisnis",
        "availability_status": "tersedia",
        "is_core": False,
        "runtime_addon_code": "multi_branch",
        "monthly_price": Decimal("30000.00"),
        "summary": "Kelola cabang ke-2 dan seterusnya, transfer stok antarcabang & pantau omzet tiap cabang.",
        "description": (
            "Tambah cabang/outlet baru, pisahkan stok dan transaksi per cabang, lakukan transfer barang antarcabang, "
            "dan pantau laporan konsolidasi dari satu akun pemilik."
        ),
        "sort_order": 40,
    },
    {
        "addon_code": "pond_management",
        "name": "Manajemen Kolam Ikan & Karantina",
        "category": "budidaya",
        "availability_status": "tersedia",
        "is_core": False,
        "runtime_addon_code": "pond_management",
        "monthly_price": Decimal("40000.00"),
        "summary": "Data kolam, tebar bibit/ikan, pakan harian kolam, ukur kualitas air & catatan karantina.",
        "description": (
            "Catat kondisi kolam (kapasitas, status, panen), pemberian pakan harian, biaya perawatan/obat air, "
            "serta riwayat karantina ikan secara rapi dan terhubung ke pembukuan."
        ),
        "sort_order": 50,
    },
    {
        "addon_code": "public_marketplace",
        "name": "Etalase Toko Online (Marketplace 2 Lapis)",
        "category": "marketplace",
        "availability_status": "tersedia",
        "is_core": False,
        "runtime_addon_code": "public_marketplace",
        "monthly_price": Decimal("10000.00"),
        "summary": "Etalase online publik dengan privasi 2 lapis agar calon pembeli bisa melihat stok pilihan.",
        "description": (
            "Aktifkan toko publik yang hanya menampilkan item/koi berstatus TERSEDIA dan diizinkan tampil online, "
            "tanpa membocorkan harga modal maupun data internal usaha."
        ),
        "sort_order": 60,
    },
    {
        "addon_code": "ai_assistant",
        "name": "Asisten AI Petani & Catat Suara",
        "category": "ai",
        "availability_status": "tersedia",
        "is_core": False,
        "runtime_addon_code": "ai_assistant",
        "monthly_price": Decimal("25000.00"),
        "summary": "Bantu rekap catatan harian, input transaksi lewat suara/chat & ringkasan usaha harian.",
        "description": (
            "Asisten pintar berbahasa Indonesia sehari-hari untuk membantu petani mencatat penjualan, "
            "pembelian pakan, serta membaca ringkasan omzet dengan konfirmasi aman sebelum disimpan."
        ),
        "sort_order": 70,
    },
    {
        "addon_code": "proposal",
        "name": "Proposal / Penawaran",
        "category": "bisnis",
        "availability_status": "tersedia",
        "is_core": False,
        "runtime_addon_code": "proposal",
        "monthly_price": Decimal("15000.00"),
        "summary": "Buat proposal & penawaran barang/jasa dengan AI narasi, ilustrasi PDF & auto-sync master.",
        "description": (
            "Add-On Proposal / Penawaran: susun penawaran barang & jasa lengkap dengan penjabaran "
            "Kenapa/Bagaimana/Apa, alasan penerimaan oleh AI, auto-save, 4 template PDF modern, "
            "serta sinkronisasi item barang baru ke Master & Gudang outlet tanpa memotong jurnal SAK."
        ),
        "sort_order": 75,
    },
    {
        "addon_code": "employee_payroll",
        "name": "Manajemen Karyawan, Absensi & Penggajian",
        "category": "sdm_aset",
        "availability_status": "rencana_addon",
        "is_core": False,
        "runtime_addon_code": None,
        "monthly_price": Decimal("35000.00"),
        "summary": "Data karyawan lengkap, jadwal absen harian, kasbon & slip gaji otomatis ke pembukuan.",
        "description": (
            "Rencana Add-On SDM: pencatatan data pegawai, absensi harian lapangan/kolam, uang makan/lembur, "
            "potongan kasbon, serta hitung slip gaji otomatis yang langsung menjurnal beban gaji ke SAK."
        ),
        "sort_order": 80,
    },
    {
        "addon_code": "fixed_asset_management",
        "name": "Manajemen Aset & Aset Tetap (Fixed Asset)",
        "category": "sdm_aset",
        "availability_status": "rencana_addon",
        "is_core": False,
        "runtime_addon_code": None,
        "monthly_price": Decimal("20000.00"),
        "summary": "Inventaris pompa, blower, kendaraan, bangunan kolam & penyusutan aset tetap SAK.",
        "description": (
            "Rencana Add-On Aset Tetap: daftar aset bernilai besar (lahan, konstruksi kolam, mesin aerator, kendaraan), "
            "penanggung jawab aset, jadwal servis/perawatan, dan jurnal penyusutan bulanan otomatis."
        ),
        "sort_order": 90,
    },
    {
        "addon_code": "fish_keeping",
        "name": "Manajemen Keeping & Penitipan Ikan",
        "category": "budidaya",
        "availability_status": "rencana_addon",
        "is_core": False,
        "runtime_addon_code": "pond_management",
        "monthly_price": Decimal("30000.00"),
        "summary": "Kontrak keeping/penitipan koi milik pelanggan, tarif sewa kolam & laporan foto perkembangan.",
        "description": (
            "Rencana Add-On Keeping: pencatatan ikan titipan per pemilik, masa keeping, tagihan rutin keeping/sewa kolam, "
            "dan histori pertumbuhan ukuran serta foto berkala untuk dikirim via WhatsApp."
        ),
        "sort_order": 100,
    },
    {
        "addon_code": "fish_cultivation",
        "name": "Manajemen Budidaya Ikan Lanjutan",
        "category": "budidaya",
        "availability_status": "rencana_addon",
        "is_core": False,
        "runtime_addon_code": "pond_management",
        "monthly_price": Decimal("50000.00"),
        "summary": "Siklus pemijahan (breeding), grading ukuran burayak, mortalitas & hitung HPP panen per kolam.",
        "description": (
            "Rencana Add-On Budidaya Lanjutan: lacak indukan & batch pemijahan, rasio konversi pakan (FCR), "
            "tingkat hidup/mortalitas, sortir ukuran (grading), hingga kalkulasi HPP otomatis saat panen."
        ),
        "sort_order": 110,
    },
    {
        "addon_code": "palawija_cultivation",
        "name": "Manajemen Budidaya Palawija & Lahan",
        "category": "budidaya",
        "availability_status": "rencana_addon",
        "is_core": False,
        "runtime_addon_code": None,
        "monthly_price": Decimal("40000.00"),
        "summary": "Petak lahan/blok tanam, jadwal tanam-pupuk-panen palawija & hitung biaya produksi per petak.",
        "description": (
            "Rencana Add-On Pertanian & Palawija: manajemen blok lahan, catatan bibit, pemupukan, penyemprotan, "
            "tenaga tanam, serta hasil panen & HPP per komoditas palawija atau kebun terpadu."
        ),
        "sort_order": 120,
    },
]


DEFAULT_PACKAGES_SEED: List[Dict[str, Any]] = [
    {
        "plan_code": "BASIC",
        "name": "Paket Basic (Operasional Harian)",
        "badge_label": "Mulai Usaha",
        "description": (
            "Cocok untuk toko atau petani pemula dengan 1 cabang. Sudah termasuk Kasir POS, Gudang & Stok, "
            "Kuitansi/Perkiraan Harga, Piutang KOL, Pembukuan SAK & Pajak, serta Hak Akses Staf."
        ),
        "monthly_price": Decimal("50000.00"),
        "yearly_price": Decimal("500000.00"),
        "default_max_branches": 1,
        "inherits_core": True,
        "is_recommended": False,
        "sort_order": 10,
        "feature_codes": [
            ("core_erp", False, "Kasir POS, Gudang, Kuitansi & Cetak Thermal (1 cabang)"),
            ("finance_sak_reports", False, "Jurnal SAK otomatis, Laba Rugi, Neraca, Arus Kas & Pajak"),
            ("team_rbac", False, "Atur akun staf & izin lihat HPP modal"),
        ],
    },
    {
        "plan_code": "BISNIS",
        "name": "Paket Bisnis (Multi-Cabang & Toko)",
        "badge_label": "Paling Populer",
        "description": (
            "Untuk usaha berkembang dengan banyak cabang & staf. Mewarisi seluruh fitur Paket Basic ditambah "
            "Multi-Cabang (s/d 3 cabang), Etalase Online, Asisten AI, serta akses roadmap SDM & Aset Tetap."
        ),
        "monthly_price": Decimal("95000.00"),
        "yearly_price": Decimal("950000.00"),
        "default_max_branches": 3,
        "inherits_core": True,
        "is_recommended": True,
        "sort_order": 20,
        "feature_codes": [
            ("core_erp", True, "Mewarisi penuh fitur Paket Basic"),
            ("finance_sak_reports", True, "Mewarisi Pembukuan SAK, PDF A4 & Pajak"),
            ("team_rbac", True, "Mewarisi Manajemen Staf & RBAC Kustom"),
            ("multi_branch", False, "Aktif hingga 3 cabang & transfer stok antarcabang"),
            ("public_marketplace", False, "Etalase Toko Online 2 lapis privasi"),
            ("ai_assistant", False, "Asisten AI Petani & Catat Suara"),
            ("proposal", False, "Add-On Proposal / Penawaran barang & jasa siap ekspor PDF"),
            ("employee_payroll", False, "Roadmap: Penggajian & Absensi Karyawan"),
            ("fixed_asset_management", False, "Roadmap: Manajemen Aset Tetap (Fixed Asset)"),
        ],
    },
    {
        "plan_code": "TANI_BUDIDAYA",
        "name": "Paket Tani & Budidaya (Pro)",
        "badge_label": "Lengkap Farm & Kolam",
        "description": (
            "Paket terlengkap untuk peternak ikan koi, pengelola kolam keeping/budidaya, dan usaha tani terpadu. "
            "Mewarisi fitur Basic & Bisnis ditambah Manajemen Kolam aktif serta add-on Budidaya & Palawija."
        ),
        "monthly_price": Decimal("125000.00"),
        "yearly_price": Decimal("1250000.00"),
        "default_max_branches": 5,
        "inherits_core": True,
        "is_recommended": False,
        "sort_order": 30,
        "feature_codes": [
            ("core_erp", True, "Mewarisi penuh fitur Paket Basic"),
            ("finance_sak_reports", True, "Mewarisi Pembukuan SAK, PDF A4 & Pajak"),
            ("team_rbac", True, "Mewarisi Manajemen Staf & RBAC Kustom"),
            ("multi_branch", False, "Aktif hingga 5 cabang & gudang terpisah"),
            ("pond_management", False, "Manajemen Kolam Ikan, Pakan & Karantina aktif penuh"),
            ("public_marketplace", False, "Etalase Toko Online siap jual stok pilihan"),
            ("ai_assistant", False, "Asisten AI Petani & Catat Suara"),
            ("proposal", False, "Add-On Proposal / Penawaran barang & jasa siap ekspor PDF"),
            ("employee_payroll", False, "Roadmap: Penggajian & Absensi Karyawan"),
            ("fixed_asset_management", False, "Roadmap: Manajemen Aset Tetap (Fixed Asset)"),
            ("fish_keeping", False, "Roadmap: Manajemen Keeping & Penitipan Ikan"),
            ("fish_cultivation", False, "Roadmap: Budidaya Ikan Lanjutan (FCR & Grading)"),
            ("palawija_cultivation", False, "Roadmap: Budidaya Palawija & Lahan"),
        ],
    },
]


PLAN_RUNTIME_ADDONS: Dict[str, Set[str]] = {
    "BASIC": {"core_erp"},
    "BISNIS": {"core_erp", "multi_branch", "public_marketplace", "ai_assistant", "proposal"},
    "TANI_BUDIDAYA": {
        "core_erp",
        "multi_branch",
        "pond_management",
        "public_marketplace",
        "ai_assistant",
        "proposal",
    },
}


def normalize_plan_code(raw_plan: Optional[str], db: Optional[Session] = None) -> str:
    """Normalisasi kode paket (mendukung Basic, Bisnis, Tani & Budidaya, maupun paket kustom)."""
    raw = (raw_plan or "BASIC").strip().upper()
    cleaned = re.sub(r"[^A-Z0-9_]+", "_", raw).strip("_")
    if not cleaned:
        return "BASIC"
    if db is not None:
        existing = db.scalar(
            select(SubscriptionPlan.plan_code).where(SubscriptionPlan.plan_code == cleaned)
        )
        if existing:
            return str(existing)
    aliases = {
        "BASIC": "BASIC",
        "STARTER": "BASIC",
        "PAKET_BASIC": "BASIC",
        "CORE": "BASIC",
        "BISNIS": "BISNIS",
        "BUSINESS": "BISNIS",
        "PAKET_BISNIS": "BISNIS",
        "GROWTH": "BISNIS",
        "TANI_BUDIDAYA": "TANI_BUDIDAYA",
        "FARM": "TANI_BUDIDAYA",
        "FARM_BUDIDAYA": "TANI_BUDIDAYA",
        "PRO": "TANI_BUDIDAYA",
        "PRO_FARM": "TANI_BUDIDAYA",
        "PAKET_TANI_BUDIDAYA": "TANI_BUDIDAYA",
        "ENTERPRISE": "TANI_BUDIDAYA",
    }
    return aliases.get(cleaned, cleaned)


def sanitize_code_identifier(raw_code: str, *, upper: bool = True, max_len: int = 50) -> str:
    """Bersihkan kode paket atau kode add-on menjadi identifier aman [A-Za-z0-9_]."""
    normalized = raw_code.strip().upper() if upper else raw_code.strip().lower()
    cleaned = re.sub(r"[^A-Za-z0-9_]+", "_", normalized).strip("_")
    cleaned = cleaned[:max_len].strip("_")
    if len(cleaned) < 2:
        raise ValueError("Kode minimal terdiri dari 2 huruf/angka.")
    return cleaned


def _quantize_money(value: Decimal) -> Decimal:
    return Decimal(value).quantize(Decimal("0.01"))


def _ensure_package_tables(db: Session) -> None:
    """Pastikan 3 tabel paket & katalog tersedia aman (checkfirst=True) bila auto-migrate server off."""
    bind = db.get_bind()
    for tbl in (
        AddonCatalogItem.__table__,
        SubscriptionPlan.__table__,
        SubscriptionPlanFeature.__table__,
    ):
        tbl.create(bind=bind, checkfirst=True)


def ensure_default_packages_and_addons(db: Session) -> bool:
    """Seed idempoten katalog add-on & paket default vendor ke MySQL/SQLite.

    Aman dipanggil berulang kali saat init_db maupun lazy-check endpoint.
    """
    _ensure_package_tables(db)
    changed = False

    # 1. Seed AddonCatalogItem yang belum ada (non-destructive agar editan Superadmin tetap utuh)
    existing_catalog: Dict[str, AddonCatalogItem] = {
        item.addon_code: item
        for item in db.scalars(select(AddonCatalogItem)).all()
    }
    catalog_by_code: Dict[str, AddonCatalogItem] = dict(existing_catalog)

    for entry in ADDON_CATALOG_SEED:
        code = entry["addon_code"]
        item = existing_catalog.get(code)
        if item is None:
            item = AddonCatalogItem(
                addon_code=code,
                name=entry["name"],
                category=entry["category"],
                availability_status=entry["availability_status"],
                is_core=entry["is_core"],
                runtime_addon_code=entry["runtime_addon_code"],
                monthly_price=entry["monthly_price"],
                summary=entry["summary"],
                description=entry["description"],
                sort_order=entry["sort_order"],
                is_active=True,
            )
            db.add(item)
            catalog_by_code[code] = item
            changed = True

    if changed:
        db.flush()

    # 2. Seed SubscriptionPlan & SubscriptionPlanFeature default yang belum ada (non-destructive)
    existing_plans: Dict[str, SubscriptionPlan] = {
        plan.plan_code: plan
        for plan in db.scalars(
            select(SubscriptionPlan).options(selectinload(SubscriptionPlan.features))
        ).all()
    }

    for pkg in DEFAULT_PACKAGES_SEED:
        plan_code = pkg["plan_code"]
        if plan_code in existing_plans:
            continue
        plan = SubscriptionPlan(
            plan_code=plan_code,
            name=pkg["name"],
            badge_label=pkg["badge_label"],
            description=pkg["description"],
            monthly_price=pkg["monthly_price"],
            yearly_price=pkg["yearly_price"],
            default_max_branches=pkg["default_max_branches"],
            inherits_core=pkg["inherits_core"],
            is_recommended=pkg["is_recommended"],
            sort_order=pkg["sort_order"],
            is_active=True,
        )
        db.add(plan)
        db.flush()
        for idx, feat_tuple in enumerate(pkg["feature_codes"], start=1):
            addon_code, is_inherited_core, note = feat_tuple
            cat_item = catalog_by_code.get(addon_code)
            feature_name = cat_item.name if cat_item is not None else addon_code
            avail_status = (
                cat_item.availability_status if cat_item is not None else "rencana_addon"
            )
            db.add(
                SubscriptionPlanFeature(
                    plan_id=plan.id,
                    addon_code=addon_code,
                    feature_name=feature_name,
                    availability_status=avail_status,
                    is_inherited_core=is_inherited_core,
                    note=note,
                    sort_order=idx * 10,
                )
            )
        changed = True

    if changed:
        db.flush()
    return changed


def serialize_addon_catalog_item(item: AddonCatalogItem) -> Dict[str, Any]:
    return {
        "addon_code": item.addon_code,
        "name": item.name,
        "category": item.category,
        "availability_status": item.availability_status,
        "is_core": bool(item.is_core),
        "runtime_addon_code": item.runtime_addon_code,
        "monthly_price": Decimal(item.monthly_price).quantize(Decimal("0.01")),
        "summary": item.summary,
        "description": item.description,
        "sort_order": int(item.sort_order),
        "is_active": bool(item.is_active),
    }


def serialize_subscription_plan(plan: SubscriptionPlan) -> Dict[str, Any]:
    return {
        "plan_code": plan.plan_code,
        "name": plan.name,
        "badge_label": plan.badge_label,
        "description": plan.description,
        "monthly_price": Decimal(plan.monthly_price).quantize(Decimal("0.01")),
        "yearly_price": Decimal(plan.yearly_price).quantize(Decimal("0.01")),
        "default_max_branches": int(plan.default_max_branches),
        "inherits_core": bool(plan.inherits_core),
        "is_recommended": bool(plan.is_recommended),
        "is_active": bool(plan.is_active),
        "sort_order": int(plan.sort_order),
        "features": [
            {
                "addon_code": feat.addon_code,
                "feature_name": feat.feature_name,
                "availability_status": feat.availability_status,
                "is_inherited_core": bool(feat.is_inherited_core),
                "note": feat.note,
            }
            for feat in (plan.features or [])
        ],
    }


def get_packages_catalog(
    db: Session,
    *,
    include_inactive: bool = False,
) -> Tuple[List[SubscriptionPlan], List[AddonCatalogItem]]:
    """Ambil seluruh paket + katalog add-on (otomatis seed bila kosong)."""
    if ensure_default_packages_and_addons(db):
        db.commit()

    plan_stmt = (
        select(SubscriptionPlan)
        .options(selectinload(SubscriptionPlan.features))
        .order_by(SubscriptionPlan.sort_order, SubscriptionPlan.id)
    )
    addon_stmt = select(AddonCatalogItem).order_by(
        AddonCatalogItem.sort_order, AddonCatalogItem.id
    )
    if not include_inactive:
        plan_stmt = plan_stmt.where(SubscriptionPlan.is_active.is_(True))
        addon_stmt = addon_stmt.where(AddonCatalogItem.is_active.is_(True))

    plans = list(db.scalars(plan_stmt).all())
    addons = list(db.scalars(addon_stmt).all())
    return plans, addons


def get_packages_catalog_payload(
    db: Session,
    *,
    include_inactive: bool = False,
) -> Dict[str, Any]:
    """Kembalikan payload dict paket & katalog add-on siap validasi schema."""
    plans, addons = get_packages_catalog(db, include_inactive=include_inactive)
    return {
        "plans": [serialize_subscription_plan(plan) for plan in plans],
        "catalog_addons": [serialize_addon_catalog_item(item) for item in addons],
    }


def _sync_plan_features(
    db: Session,
    *,
    plan: SubscriptionPlan,
    features: List[Dict[str, Any]],
    inherits_core: bool,
) -> None:
    """Validasi & sinkronkan daftar fitur/add-on di dalam sebuah paket langganan."""
    catalog_items = list(
        db.scalars(select(AddonCatalogItem).order_by(AddonCatalogItem.sort_order)).all()
    )
    catalog_by_code: Dict[str, AddonCatalogItem] = {c.addon_code: c for c in catalog_items}

    ordered_entries: List[Tuple[str, bool, Optional[str]]] = []
    seen_codes: Set[str] = set()

    if inherits_core:
        requested_by_code = {str(f["addon_code"]).strip(): f for f in features}
        for core_item in catalog_items:
            if core_item.is_core and core_item.is_active:
                req = requested_by_code.get(core_item.addon_code)
                note = (
                    (str(req["note"]).strip()[:255] if req and req.get("note") else None)
                    or f"Termasuk inti {core_item.name}"
                )
                is_inh = bool(req.get("is_inherited_core")) if req else (plan.plan_code != "BASIC")
                ordered_entries.append((core_item.addon_code, is_inh, note))
                seen_codes.add(core_item.addon_code)

    for raw_entry in features:
        code = str(raw_entry["addon_code"]).strip()
        if code in seen_codes:
            continue
        if code not in catalog_by_code:
            raise ValueError(f"Fitur/Add-On '{code}' tidak ditemukan di katalog.")
        note_raw = raw_entry.get("note")
        note = str(note_raw).strip()[:255] if note_raw is not None and str(note_raw).strip() else None
        ordered_entries.append((code, bool(raw_entry.get("is_inherited_core", False)), note))
        seen_codes.add(code)

    existing_by_code: Dict[str, SubscriptionPlanFeature] = {
        feat.addon_code: feat for feat in (plan.features or [])
    }
    for old_code, old_feat in existing_by_code.items():
        if old_code not in seen_codes:
            db.delete(old_feat)

    db.flush()

    for idx, (addon_code, is_inh, note) in enumerate(ordered_entries, start=1):
        cat_item = catalog_by_code[addon_code]
        sort_val = idx * 10
        feat_row = existing_by_code.get(addon_code)
        if feat_row is None:
            db.add(
                SubscriptionPlanFeature(
                    plan_id=plan.id,
                    addon_code=addon_code,
                    feature_name=cat_item.name,
                    availability_status=cat_item.availability_status,
                    is_inherited_core=is_inh,
                    note=note,
                    sort_order=sort_val,
                )
            )
        else:
            feat_row.feature_name = cat_item.name
            feat_row.availability_status = cat_item.availability_status
            feat_row.is_inherited_core = is_inh
            feat_row.note = note
            feat_row.sort_order = sort_val

    db.flush()
    db.expire(plan, ["features"])


def create_subscription_plan(
    db: Session,
    *,
    plan_code: str,
    name: str,
    badge_label: str,
    description: str,
    monthly_price: Decimal,
    yearly_price: Decimal,
    default_max_branches: int,
    inherits_core: bool,
    is_recommended: bool,
    is_active: bool,
    sort_order: int,
    features: List[Dict[str, Any]],
) -> SubscriptionPlan:
    """Buat paket langganan vendor baru beserta pilihan fitur & add-on."""
    if ensure_default_packages_and_addons(db):
        db.flush()

    canonical_code = sanitize_code_identifier(plan_code, upper=True, max_len=50)
    existing = db.scalar(
        select(SubscriptionPlan).where(SubscriptionPlan.plan_code == canonical_code)
    )
    if existing is not None:
        raise FileExistsError(f"Kode paket '{canonical_code}' sudah terdaftar.")

    plan = SubscriptionPlan(
        plan_code=canonical_code,
        name=name.strip(),
        badge_label=badge_label.strip(),
        description=description.strip(),
        monthly_price=_quantize_money(monthly_price),
        yearly_price=_quantize_money(yearly_price),
        default_max_branches=max(1, int(default_max_branches)),
        inherits_core=bool(inherits_core),
        is_recommended=bool(is_recommended),
        is_active=bool(is_active),
        sort_order=int(sort_order),
    )
    db.add(plan)
    db.flush()
    _sync_plan_features(
        db,
        plan=plan,
        features=features,
        inherits_core=bool(inherits_core),
    )
    return (
        db.scalar(
            select(SubscriptionPlan)
            .where(SubscriptionPlan.id == plan.id)
            .options(selectinload(SubscriptionPlan.features))
            .execution_options(populate_existing=True)
        )
        or plan
    )


def update_subscription_plan(
    db: Session,
    *,
    plan_code: str,
    updates: Dict[str, Any],
    features: Optional[List[Dict[str, Any]]] = None,
) -> SubscriptionPlan:
    """Perbarui detail paket, status aktif, atau daftar fitur/add-on di dalamnya."""
    if ensure_default_packages_and_addons(db):
        db.flush()

    canonical_code = normalize_plan_code(plan_code, db=db)
    plan = db.scalar(
        select(SubscriptionPlan)
        .where(SubscriptionPlan.plan_code == canonical_code)
        .options(selectinload(SubscriptionPlan.features))
    )
    if plan is None:
        raise LookupError(f"Paket '{plan_code}' tidak ditemukan.")

    if updates.get("name") is not None:
        plan.name = str(updates["name"]).strip()
    if updates.get("badge_label") is not None:
        plan.badge_label = str(updates["badge_label"]).strip()
    if updates.get("description") is not None:
        plan.description = str(updates["description"]).strip()
    if updates.get("monthly_price") is not None:
        plan.monthly_price = _quantize_money(updates["monthly_price"])
    if updates.get("yearly_price") is not None:
        plan.yearly_price = _quantize_money(updates["yearly_price"])
    if updates.get("default_max_branches") is not None:
        plan.default_max_branches = max(1, int(updates["default_max_branches"]))
    if updates.get("inherits_core") is not None:
        plan.inherits_core = bool(updates["inherits_core"])
    if updates.get("is_recommended") is not None:
        plan.is_recommended = bool(updates["is_recommended"])
    if updates.get("is_active") is not None:
        plan.is_active = bool(updates["is_active"])
    if updates.get("sort_order") is not None:
        plan.sort_order = int(updates["sort_order"])

    if features is not None:
        _sync_plan_features(
            db,
            plan=plan,
            features=features,
            inherits_core=bool(plan.inherits_core),
        )
    elif updates.get("inherits_core") is True:
        existing_features = [
            {
                "addon_code": f.addon_code,
                "is_inherited_core": f.is_inherited_core,
                "note": f.note,
            }
            for f in (plan.features or [])
        ]
        _sync_plan_features(
            db,
            plan=plan,
            features=existing_features,
            inherits_core=True,
        )

    db.flush()
    db.expire(plan, ["features"])
    refreshed_plan = (
        db.scalar(
            select(SubscriptionPlan)
            .where(SubscriptionPlan.id == plan.id)
            .options(selectinload(SubscriptionPlan.features))
            .execution_options(populate_existing=True)
        )
        or plan
    )
    if features is not None:
        enabled_runtime_codes = _resolve_runtime_addons_for_plan(db, refreshed_plan)
        proposal_in_plan = "proposal" in enabled_runtime_codes
        for tenant_row in list(db.scalars(select(Tenant)).all()):
            if normalize_plan_code(tenant_row.subscription_plan, db=db) != refreshed_plan.plan_code:
                continue
            addon_rows = ensure_tenant_addons(db, tenant_row)
            for addon_row in addon_rows:
                if addon_row.addon_code == "proposal" and addon_row.expires_at is None:
                    addon_row.is_enabled = proposal_in_plan
        db.flush()
    return refreshed_plan


def create_addon_catalog_item(
    db: Session,
    *,
    addon_code: str,
    name: str,
    category: str,
    availability_status: str,
    is_core: bool,
    runtime_addon_code: Optional[str],
    monthly_price: Decimal,
    summary: str,
    description: str,
    sort_order: int,
    is_active: bool,
) -> AddonCatalogItem:
    """Tambah item katalog fitur / add-on baru ke daftar master Superadmin."""
    if ensure_default_packages_and_addons(db):
        db.flush()

    canonical_code = sanitize_code_identifier(addon_code, upper=False, max_len=60)
    existing = db.scalar(
        select(AddonCatalogItem).where(AddonCatalogItem.addon_code == canonical_code)
    )
    if existing is not None:
        raise FileExistsError(f"Kode fitur/add-on '{canonical_code}' sudah terdaftar.")

    item = AddonCatalogItem(
        addon_code=canonical_code,
        name=name.strip(),
        category=sanitize_code_identifier(category, upper=False, max_len=50),
        availability_status=availability_status,
        is_core=bool(is_core),
        runtime_addon_code=runtime_addon_code,
        monthly_price=_quantize_money(monthly_price),
        summary=summary.strip(),
        description=description.strip(),
        sort_order=int(sort_order),
        is_active=bool(is_active),
    )
    db.add(item)
    db.flush()
    return item


def update_addon_catalog_item(
    db: Session,
    *,
    addon_code: str,
    updates: Dict[str, Any],
) -> AddonCatalogItem:
    """Perbarui item katalog fitur / add-on dan sinkronkan label ke paket yang memakainya."""
    if ensure_default_packages_and_addons(db):
        db.flush()

    clean_code = sanitize_code_identifier(addon_code, upper=False, max_len=60)
    item = db.scalar(
        select(AddonCatalogItem).where(AddonCatalogItem.addon_code == clean_code)
    )
    if item is None:
        raise LookupError(f"Fitur/Add-On '{addon_code}' tidak ditemukan.")

    if updates.get("name") is not None:
        item.name = str(updates["name"]).strip()
    if updates.get("category") is not None:
        item.category = sanitize_code_identifier(
            str(updates["category"]), upper=False, max_len=50
        )
    if updates.get("availability_status") is not None:
        item.availability_status = str(updates["availability_status"])
    if updates.get("is_core") is not None:
        item.is_core = bool(updates["is_core"])
    if updates.get("clear_runtime_addon_code"):
        item.runtime_addon_code = None
    elif updates.get("runtime_addon_code") is not None:
        item.runtime_addon_code = str(updates["runtime_addon_code"])
    if updates.get("monthly_price") is not None:
        item.monthly_price = _quantize_money(updates["monthly_price"])
    if updates.get("summary") is not None:
        item.summary = str(updates["summary"]).strip()
    if updates.get("description") is not None:
        item.description = str(updates["description"]).strip()
    if updates.get("sort_order") is not None:
        item.sort_order = int(updates["sort_order"])
    if updates.get("is_active") is not None:
        item.is_active = bool(updates["is_active"])

    linked_features = list(
        db.scalars(
            select(SubscriptionPlanFeature).where(
                SubscriptionPlanFeature.addon_code == item.addon_code
            )
        ).all()
    )
    for feat in linked_features:
        feat.feature_name = item.name
        feat.availability_status = item.availability_status

    db.flush()
    return item


def _resolve_runtime_addons_for_plan(db: Session, plan: SubscriptionPlan) -> Set[str]:
    """Hitung addon runtime aktif (`core_erp`, `multi_branch`, dll) secara dinamis dari fitur paket."""
    enabled_codes: Set[str] = {"core_erp"}
    catalog_map: Dict[str, AddonCatalogItem] = {
        c.addon_code: c
        for c in db.scalars(select(AddonCatalogItem)).all()
    }
    if plan.features:
        for feat in plan.features:
            cat_item = catalog_map.get(feat.addon_code)
            if cat_item is None or not cat_item.is_active:
                continue
            if (
                cat_item.availability_status == "tersedia"
                and cat_item.runtime_addon_code
            ):
                enabled_codes.add(normalize_addon_code(cat_item.runtime_addon_code))
        return enabled_codes

    return set(PLAN_RUNTIME_ADDONS.get(plan.plan_code, {"core_erp"}))


def get_plan_included_runtime_addons(db: Session, plan_code: Optional[str]) -> Set[str]:
    """Kembalikan daftar kode add-on runtime bawaan untuk kode paket langganan tertentu."""
    canonical = normalize_plan_code(plan_code, db=db)
    try:
        plan = db.scalar(
            select(SubscriptionPlan)
            .where(SubscriptionPlan.plan_code == canonical)
            .options(selectinload(SubscriptionPlan.features))
        )
    except Exception:
        plan = None
    if plan is not None:
        return _resolve_runtime_addons_for_plan(db, plan)
    return set(PLAN_RUNTIME_ADDONS.get(canonical, {"core_erp"}))


def apply_package_to_tenant(
    db: Session,
    *,
    tenant: Tenant,
    plan_code: str,
    override_max_branches: Optional[int] = None,
) -> Dict[str, Any]:
    """Terapkan paket langganan ke tenant beserta add-on aktifnya."""
    if ensure_default_packages_and_addons(db):
        db.flush()

    canonical_code = normalize_plan_code(plan_code, db=db)
    plan = db.scalar(
        select(SubscriptionPlan)
        .where(SubscriptionPlan.plan_code == canonical_code)
        .options(selectinload(SubscriptionPlan.features))
    )
    if plan is None:
        raise ValueError(f"Paket '{plan_code}' tidak ditemukan.")
    if not plan.is_active:
        raise ValueError(f"Paket '{plan.name}' sedang dinonaktifkan dan tidak bisa diterapkan.")

    ensure_tenant_addons(db, tenant)

    target_branches = (
        max(1, int(override_max_branches))
        if override_max_branches is not None
        else max(1, int(plan.default_max_branches))
    )
    enabled_runtime_codes = _resolve_runtime_addons_for_plan(db, plan)

    tenant.subscription_plan = canonical_code
    tenant.max_branches = target_branches

    tenant_addons = list(
        db.scalars(
            select(TenantAddon).where(TenantAddon.tenant_id == tenant.public_id)
        ).all()
    )
    for row in tenant_addons:
        if row.addon_code == "core_erp":
            row.is_enabled = True
            row.max_branches = 1
        elif row.addon_code == "multi_branch":
            is_multi = "multi_branch" in enabled_runtime_codes
            row.is_enabled = is_multi
            row.max_branches = target_branches if is_multi else 1
        elif row.addon_code in enabled_runtime_codes:
            row.is_enabled = True
        else:
            row.is_enabled = False

    sync_addons_with_business_mode(db, tenant, enable_recommended=False)
    mode = normalize_business_mode(getattr(tenant, "business_mode", None))
    effective_enabled = sorted(
        code for code in enabled_runtime_codes if is_addon_allowed_for_business_mode(mode, code)
    )

    db.flush()
    return {
        "plan_code": canonical_code,
        "plan_name": plan.name,
        "max_branches": target_branches,
        "enabled_runtime_addons": effective_enabled,
    }
