"""Layanan katalog add-on & paket default vendor (Basic, Bisnis, Tani & Budidaya).

Menjaga single source of truth untuk:
1) Fitur/add-on yang sudah aktif tersedia (`tersedia`) vs rencana pengembangan (`rencana_addon`).
2) Paket default langganan vendor (`BASIC`, `BISNIS`, `TANI_BUDIDAYA`) yang otomatis mewarisi
   seluruh fitur Paket Utama (Core) tanpa merusak runtime guard `TenantAddon`.
3) Python 3.9 strict & Decimal(18, 2) untuk seluruh nominal harga.
"""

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
from app.services.entitlement_service import ensure_tenant_addons


ADDON_CATALOG_SEED: List[Dict[str, Any]] = [
    {
        "addon_code": "core_erp",
        "name": "Kasir POS, Stok & Kuitansi",
        "category": "core",
        "availability_status": "tersedia",
        "is_core": True,
        "runtime_addon_code": "core_erp",
        "monthly_price": Decimal("99000.00"),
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
        "monthly_price": Decimal("75000.00"),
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
        "monthly_price": Decimal("75000.00"),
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
        "monthly_price": Decimal("50000.00"),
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
        "monthly_price": Decimal("65000.00"),
        "summary": "Bantu rekap catatan harian, input transaksi lewat suara/chat & ringkasan usaha harian.",
        "description": (
            "Asisten pintar berbahasa Indonesia sehari-hari untuk membantu petani mencatat penjualan, "
            "pembelian pakan, serta membaca ringkasan omzet dengan konfirmasi aman sebelum disimpan."
        ),
        "sort_order": 70,
    },
    {
        "addon_code": "employee_payroll",
        "name": "Manajemen Karyawan, Absensi & Penggajian",
        "category": "sdm_aset",
        "availability_status": "rencana_addon",
        "is_core": False,
        "runtime_addon_code": None,
        "monthly_price": Decimal("60000.00"),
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
        "monthly_price": Decimal("55000.00"),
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
        "monthly_price": Decimal("65000.00"),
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
        "monthly_price": Decimal("75000.00"),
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
        "monthly_price": Decimal("75000.00"),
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
        "monthly_price": Decimal("99000.00"),
        "yearly_price": Decimal("990000.00"),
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
        "monthly_price": Decimal("199000.00"),
        "yearly_price": Decimal("1990000.00"),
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
        "monthly_price": Decimal("299000.00"),
        "yearly_price": Decimal("2990000.00"),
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
    "BISNIS": {"core_erp", "multi_branch", "public_marketplace", "ai_assistant"},
    "TANI_BUDIDAYA": {
        "core_erp",
        "multi_branch",
        "pond_management",
        "public_marketplace",
        "ai_assistant",
    },
}


def normalize_plan_code(raw_plan: Optional[str]) -> str:
    """Normalisasi kode paket agar konsisten dengan Basic, Bisnis, atau Tani & Budidaya."""
    cleaned = (raw_plan or "BASIC").strip().upper().replace(" ", "_")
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
    return aliases.get(cleaned, "BASIC")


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

    # 1. Upsert AddonCatalogItem berdasarkan addon_code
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
        else:
            fields_to_sync = (
                "name",
                "category",
                "availability_status",
                "is_core",
                "runtime_addon_code",
                "monthly_price",
                "summary",
                "description",
                "sort_order",
            )
            for fname in fields_to_sync:
                target_val = entry[fname]
                if getattr(item, fname) != target_val:
                    setattr(item, fname, target_val)
                    changed = True

    if changed:
        db.flush()

    # 2. Upsert SubscriptionPlan & SubscriptionPlanFeature
    existing_plans: Dict[str, SubscriptionPlan] = {
        plan.plan_code: plan
        for plan in db.scalars(
            select(SubscriptionPlan).options(selectinload(SubscriptionPlan.features))
        ).all()
    }

    for pkg in DEFAULT_PACKAGES_SEED:
        plan_code = pkg["plan_code"]
        plan = existing_plans.get(plan_code)
        if plan is None:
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
            changed = True
        else:
            for fname in (
                "name",
                "badge_label",
                "description",
                "monthly_price",
                "yearly_price",
                "default_max_branches",
                "inherits_core",
                "is_recommended",
                "sort_order",
            ):
                target_val = pkg[fname]
                if getattr(plan, fname) != target_val:
                    setattr(plan, fname, target_val)
                    changed = True

        existing_features: Dict[str, SubscriptionPlanFeature] = {
            f.addon_code: f for f in (plan.features or [])
        }
        desired_codes: Set[str] = set()
        for idx, feat_tuple in enumerate(pkg["feature_codes"], start=1):
            addon_code, is_inherited_core, note = feat_tuple
            desired_codes.add(addon_code)
            cat_item = catalog_by_code.get(addon_code)
            feature_name = cat_item.name if cat_item is not None else addon_code
            avail_status = (
                cat_item.availability_status if cat_item is not None else "rencana_addon"
            )
            sort_val = idx * 10
            feat = existing_features.get(addon_code)
            if feat is None:
                db.add(
                    SubscriptionPlanFeature(
                        plan_id=plan.id,
                        addon_code=addon_code,
                        feature_name=feature_name,
                        availability_status=avail_status,
                        is_inherited_core=is_inherited_core,
                        note=note,
                        sort_order=sort_val,
                    )
                )
                changed = True
            else:
                if (
                    feat.feature_name != feature_name
                    or feat.availability_status != avail_status
                    or feat.is_inherited_core != is_inherited_core
                    or feat.note != note
                    or feat.sort_order != sort_val
                ):
                    feat.feature_name = feature_name
                    feat.availability_status = avail_status
                    feat.is_inherited_core = is_inherited_core
                    feat.note = note
                    feat.sort_order = sort_val
                    changed = True

        for old_code, old_feat in existing_features.items():
            if old_code not in desired_codes:
                db.delete(old_feat)
                changed = True

    if changed:
        db.flush()
    return changed


def get_packages_catalog(db: Session) -> Tuple[List[SubscriptionPlan], List[AddonCatalogItem]]:
    """Ambil seluruh paket default + katalog add-on (otomatis seed bila kosong)."""
    if ensure_default_packages_and_addons(db):
        db.commit()

    plans = list(
        db.scalars(
            select(SubscriptionPlan)
            .where(SubscriptionPlan.is_active.is_(True))
            .options(selectinload(SubscriptionPlan.features))
            .order_by(SubscriptionPlan.sort_order, SubscriptionPlan.id)
        ).all()
    )
    addons = list(
        db.scalars(
            select(AddonCatalogItem)
            .where(AddonCatalogItem.is_active.is_(True))
            .order_by(AddonCatalogItem.sort_order, AddonCatalogItem.id)
        ).all()
    )
    return plans, addons


def get_packages_catalog_payload(db: Session) -> Dict[str, Any]:
    """Kembalikan payload dict paket default & katalog add-on siap validasi schema."""
    plans, addons = get_packages_catalog(db)
    plan_dicts: List[Dict[str, Any]] = []
    for plan in plans:
        plan_dicts.append(
            {
                "plan_code": plan.plan_code,
                "name": plan.name,
                "badge_label": plan.badge_label,
                "description": plan.description,
                "monthly_price": Decimal(plan.monthly_price),
                "yearly_price": Decimal(plan.yearly_price),
                "default_max_branches": int(plan.default_max_branches),
                "inherits_core": bool(plan.inherits_core),
                "is_recommended": bool(plan.is_recommended),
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
        )

    addon_dicts: List[Dict[str, Any]] = []
    for item in addons:
        addon_dicts.append(
            {
                "addon_code": item.addon_code,
                "name": item.name,
                "category": item.category,
                "availability_status": item.availability_status,
                "is_core": bool(item.is_core),
                "runtime_addon_code": item.runtime_addon_code,
                "monthly_price": Decimal(item.monthly_price),
                "summary": item.summary,
                "description": item.description,
                "sort_order": int(item.sort_order),
            }
        )

    return {
        "plans": plan_dicts,
        "catalog_addons": addon_dicts,
    }


def apply_package_to_tenant(
    db: Session,
    *,
    tenant: Tenant,
    plan_code: str,
    override_max_branches: Optional[int] = None,
) -> Dict[str, Any]:
    """Terapkan paket default (`BASIC`, `BISNIS`, `TANI_BUDIDAYA`) ke tenant beserta add-on aktifnya."""
    if ensure_default_packages_and_addons(db):
        db.flush()

    canonical_code = normalize_plan_code(plan_code)
    plan = db.scalar(
        select(SubscriptionPlan)
        .where(SubscriptionPlan.plan_code == canonical_code)
        .options(selectinload(SubscriptionPlan.features))
    )
    if plan is None:
        raise ValueError(f"Paket '{plan_code}' tidak ditemukan.")

    ensure_tenant_addons(db, tenant)

    target_branches = (
        max(1, int(override_max_branches))
        if override_max_branches is not None
        else max(1, int(plan.default_max_branches))
    )
    enabled_runtime_codes = PLAN_RUNTIME_ADDONS.get(canonical_code, {"core_erp"})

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
            is_multi = "multi_branch" in enabled_runtime_codes and target_branches > 1
            row.is_enabled = is_multi or ("multi_branch" in enabled_runtime_codes)
            row.max_branches = target_branches if row.is_enabled else 1
        elif row.addon_code in enabled_runtime_codes:
            row.is_enabled = True
        else:
            row.is_enabled = False

    db.flush()
    return {
        "plan_code": canonical_code,
        "plan_name": plan.name,
        "max_branches": target_branches,
        "enabled_runtime_addons": sorted(enabled_runtime_codes),
    }
