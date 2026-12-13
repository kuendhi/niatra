"""Log aktivitas per owner akun untuk Dashboard Super Admin (TASK_125).

Sumber data: tabel audit_logs immutable yang sudah dicatat seluruh aksi penting.
Filter periode memakai kalender WIB untuk harian dan jendela bergulir untuk
bulanan/3-bulanan; urutan wajib terbaru paling atas. Data sebelum/sesudah
disanitasi dari kunci rahasia sebelum dikirim ke frontend. Python 3.9 strict.
"""

from datetime import datetime, time, timedelta, timezone
from decimal import Decimal
from typing import Any, Dict, List, Optional, Tuple

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models.audit_log import AuditLog
from app.models.tenant import Tenant
from app.models.user import User
from app.schemas.superadmin_schema import (
    SuperAdminActivityLogItemResponse,
    SuperAdminActivityLogResponse,
)
from app.services.security_utils import ensure_utc

WIB_TZ = timezone(timedelta(hours=7))

PERIOD_ALIASES: Dict[str, str] = {
    "day": "day",
    "today": "day",
    "1d": "day",
    "month": "month",
    "1m": "month",
    "30d": "month",
    "quarter": "quarter",
    "3m": "quarter",
    "90d": "quarter",
}

PERIOD_LABELS: Dict[str, str] = {
    "day": "Hari Ini",
    "month": "1 Bulan Terakhir",
    "quarter": "3 Bulan Terakhir",
}

ACTION_SUMMARIES: Dict[str, str] = {
    "login_success": "Berhasil masuk ke aplikasi",
    "login_failed": "Gagal masuk (akun atau PIN tidak cocok)",
    "login_rate_limited": "Terlalu banyak percobaan masuk, akses dibatasi sementara",
    "login_biometric_success": "Berhasil masuk dengan sidik jari/biometrik",
    "login_biometric_failed": "Gagal masuk dengan sidik jari/biometrik",
    "POS_SALE_CREATE": "Mencatat penjualan kasir baru",
    "POS_SALE_UPDATE": "Mengubah catatan penjualan kasir",
    "POS_SALE_DELETE": "Menghapus catatan penjualan kasir",
    "POS_RETURN_CREATE": "Mencatat retur penjualan",
    "OPERATIONAL_INCOME_CREATE": "Mencatat pemasukan harian",
    "OPERATIONAL_INCOME_UPDATE": "Mengubah catatan pemasukan",
    "OPERATIONAL_INCOME_DELETE": "Menghapus catatan pemasukan",
    "OPERATIONAL_EXPENSE_CREATE": "Mencatat pengeluaran harian",
    "OPERATIONAL_EXPENSE_UPDATE": "Mengubah catatan pengeluaran",
    "OPERATIONAL_EXPENSE_DELETE": "Menghapus catatan pengeluaran",
    "customer_invoice_created": "Membuat tagihan/kuitansi pelanggan",
    "customer_invoice_paid": "Menerima pembayaran tagihan",
    "customer_invoice_updated": "Mengubah tagihan pelanggan",
    "customer_invoice_recurring_generated": "Tagihan rutin bulanan terbit otomatis",
    "customer_invoices_bulk_imported": "Mengimpor tagihan pelanggan secara massal",
    "customer_auto_registered": "Pelanggan baru terdaftar otomatis dari transaksi",
    "customer_auto_registered_invoice": "Pelanggan baru terdaftar otomatis dari tagihan",
    "CUSTOMER_CREATE": "Menambah data pelanggan",
    "customer_updated": "Mengubah data pelanggan",
    "customer_deactivated": "Menonaktifkan pelanggan",
    "RECEIVABLE_PAYMENT_CREATE": "Mencatat pelunasan piutang",
    "RECURRING_SCHEDULE_CREATE": "Membuat jadwal pemasukan/pengeluaran rutin",
    "RECURRING_SCHEDULE_UPDATE": "Mengubah jadwal rutin",
    "RECURRING_SCHEDULE_TOGGLE": "Mengaktifkan/menonaktifkan jadwal rutin",
    "RECURRING_INVOICE_GENERATE": "Tagihan rutin terbit dari jadwal",
    "RECURRING_INVOICE_PAY": "Melunasi tagihan rutin",
    "price_estimate_created": "Membuat perkiraan harga untuk pelanggan",
    "price_estimate_converted": "Perkiraan harga diubah menjadi kuitansi resmi",
    "price_estimate_deleted": "Menghapus perkiraan harga",
    "proposal_created": "Membuat dokumen penawaran",
    "proposal_updated": "Mengubah dokumen penawaran",
    "proposal_deleted": "Menghapus dokumen penawaran",
    "STOCK_OPNAME_CREATE": "Melakukan stock opname gudang",
    "INVENTORY_STOCK_IN": "Mencatat stok masuk gudang",
    "INVENTORY_MOVEMENT_HPP_UPDATE": "Mengisi/mengubah HPP barang gudang",
    "INVENTORY_MOVEMENT_BARCODE_UPDATE": "Mengisi/mengubah barcode barang",
    "INVENTORY_MOVEMENT_MARKETPLACE_UPDATE": "Mengatur tampil barang di etalase online",
    "INVENTORY_STOCK_PDF_EXPORT": "Mengekspor daftar stok ke PDF",
    "MASTER_ITEM_CREATE": "Menambah master barang",
    "MASTER_ITEM_UPDATE": "Mengubah master barang",
    "MASTER_ITEM_DELETE": "Menghapus master barang",
    "MASTER_ITEM_MARKETPLACE_UPDATE": "Mengatur tampil master barang di etalase",
    "MASTER_ITEM_BULK_IMPORT": "Mengimpor master barang massal",
    "KOI_CREATE": "Menambah katalog koi",
    "KOI_UPDATE": "Mengubah katalog koi",
    "KOI_DELETE": "Menghapus katalog koi",
    "KOI_MEDIA_UPLOAD": "Mengunggah foto/video koi",
    "KOI_MEDIA_DELETE": "Menghapus foto/video koi",
    "KOI_TOGGLE_ONLINE": "Mengatur koi tampil online",
    "tax_payment_confirmed": "Mengonfirmasi pembayaran pajak",
    "AI_DAILY_RECAP_GENERATED": "Membuat rekap AI harian",
    "AI_RECAP_PROVIDER_ERROR": "Rekap AI gagal karena penyedia AI",
    "AI_RECAP_PROVIDER_TIMEOUT": "Rekap AI timeout dari penyedia AI",
    "SETTINGS_PROFILE_UPDATE": "Mengubah profil usaha",
    "SETTINGS_POS_UPDATE": "Mengubah pengaturan kasir/struk/pajak",
    "SETTINGS_AI_CONFIG_UPDATE": "Mengubah pengaturan API AI",
    "AI_INTEGRATION_SAVE": "Menyimpan integrasi AI (LLM)",
    "AI_INTEGRATION_TEST": "Menguji koneksi AI (LLM)",
    "EMAIL_INTEGRATION_SAVE": "Menyimpan integrasi email (SMTP)",
    "EMAIL_INTEGRATION_TEST": "Menguji koneksi email",
    "PAYMENT_GATEWAY_SAVE": "Menyimpan payment gateway",
    "PAYMENT_GATEWAY_TEST": "Menguji payment gateway",
    "WA_GATEWAY_SAVE": "Menyimpan WhatsApp gateway",
    "WA_GATEWAY_TEST": "Menguji WhatsApp gateway",
    "SETTINGS_QRIS_UPLOAD": "Mengunggah gambar QRIS",
    "SETTINGS_LOGO_UPLOAD": "Mengunggah logo usaha",
    "account_profile_updated": "Mengubah profil akun sendiri",
    "account_pin_changed": "Mengganti PIN akun sendiri",
    "account_avatar_updated": "Mengganti foto profil akun",
    "account_avatar_deleted": "Menghapus foto profil akun",
    "biometric_device_registered": "Mendaftarkan perangkat sidik jari",
    "TEAM_MEMBER_CREATE": "Menambah anggota tim",
    "TEAM_MEMBER_UPDATE": "Mengubah anggota tim",
    "RBAC_ROLE_CREATE": "Membuat peran akses tim",
    "RBAC_ROLE_AUTOSAVE": "Mengubah izin peran tim (auto-simpan)",
    "RBAC_ROLE_DELETE": "Menghapus peran akses tim",
    "BACKUP_CSV_EXPORT": "Mengekspor backup data (CSV)",
    "REPORT_CSV_EXPORT": "Mengekspor laporan keuangan (CSV)",
    "REPORT_PDF_EXPORT": "Mengekspor laporan keuangan (PDF)",
    "CASHFLOW_PDF_EXPORT": "Mengekspor arus kas (PDF)",
    "PRACTICAL_FINANCE_PDF_EXPORT": "Mengekspor Laporan Praktis (PDF)",
    "SAK_JOURNAL_RECONCILE": "Rekonsiliasi jurnal SAK",
    "TRANSACTION_IMAGE_UPLOAD": "Mengunggah bukti foto transaksi",
    "SUPERADMIN_CREATE_VENDOR": "Super Admin membuat vendor baru",
    "SUPERADMIN_UPDATE_TENANT": "Super Admin mengubah data vendor",
    "SUPERADMIN_UPDATE_VENDOR_SUBSCRIPTION": "Super Admin mengubah langganan vendor",
    "SUPERADMIN_APPLY_PACKAGE": "Super Admin menerapkan paket ke vendor",
    "SUPERADMIN_UPDATE_PACKAGE": "Super Admin mengubah paket langganan",
    "SUPERADMIN_CREATE_PACKAGE": "Super Admin membuat paket baru",
    "SUPERADMIN_RESET_OWNER_PASSWORD": "Super Admin me-reset PIN owner",
    "SUPERADMIN_APPROVE_ADDON_ORDER": "Super Admin menyetujui (ACC) pesanan add-on",
    "SUPERADMIN_REJECT_ADDON_ORDER": "Super Admin menolak pesanan add-on",
    "SUPERADMIN_TENANT_AI_CONFIG_UPDATE": "Super Admin mengubah API AI vendor",
    "SUPERADMIN_TENANT_AI_CONFIG_TEST": "Super Admin menguji API AI vendor",
    "SUPERADMIN_UPDATE_GRACE_PERIOD": "Super Admin mengubah masa tenggang vendor",
    "SUPERADMIN_CONFIRM_BILLING_PAYMENT": "Super Admin mengonfirmasi pembayaran sewa vendor",
    "ADDON_PURCHASE_CREATE": "Owner memesan add-on",
    "ADDON_PURCHASE_CONFIRM": "Owner mengonfirmasi pembayaran add-on",
}

_SECRET_KEY_FRAGMENTS: Tuple[str, ...] = (
    "password",
    "pin_hash",
    "api_key",
    "secret",
    "credential",
    "jwt",
    "private_key",
    "access_token",
    "refresh_token",
    "csrf",
)


def sanitize_audit_data(value: Any) -> Any:
    """Buang kunci rahasia dari before/after sebelum ditampilkan ke Super Admin."""
    if isinstance(value, dict):
        cleaned: Dict[str, Any] = {}
        for key, item in value.items():
            clean_key = str(key)
            lower_key = clean_key.lower()
            if lower_key.endswith("_masked"):
                cleaned[clean_key] = item
                continue
            if lower_key == "token_type":
                cleaned[clean_key] = item
                continue
            if any(fragment in lower_key for fragment in _SECRET_KEY_FRAGMENTS):
                continue
            if lower_key == "pin" or lower_key.endswith("_pin"):
                continue
            cleaned[clean_key] = sanitize_audit_data(item)
        return cleaned
    if isinstance(value, list):
        return [sanitize_audit_data(item) for item in value]
    if isinstance(value, Decimal):
        return str(value)
    if isinstance(value, datetime):
        return value.isoformat()
    if isinstance(value, str) and len(value) > 1000:
        return value[:1000] + "…"
    return value


def summarize_action(action: str) -> str:
    """Ringkasan aktivitas satu kalimat bahasa sehari-hari."""
    known = ACTION_SUMMARIES.get(action)
    if known:
        return known
    clean = action.replace("SUPERADMIN_", "").lower().replace("_", " ").strip()
    return ("Aktivitas: " + clean[:1].upper() + clean[1:]) if clean else "Aktivitas tercatat"


def resolve_activity_period(period_raw: str) -> Tuple[str, datetime]:
    """Normalisasi alias filter + hitung awal periode (UTC aware) secara konsisten."""
    canonical = PERIOD_ALIASES.get((period_raw or "").strip().lower())
    if canonical is None:
        raise ValueError(
            "Filter periode tidak dikenal. Pilih: Hari Ini, 1 Bulan, atau 3 Bulan."
        )
    now_utc = datetime.now(timezone.utc)
    if canonical == "day":
        today_wib = now_utc.astimezone(WIB_TZ).date()
        start_wib = datetime.combine(today_wib, time(0, 0), tzinfo=WIB_TZ)
        return canonical, start_wib.astimezone(timezone.utc)
    if canonical == "month":
        return canonical, now_utc - timedelta(days=30)
    return canonical, now_utc - timedelta(days=90)


def build_superadmin_activity_log(
    db: Session,
    *,
    period_raw: str = "month",
    tenant_public_id: Optional[str] = None,
    page: int = 1,
    page_size: int = 50,
) -> SuperAdminActivityLogResponse:
    """Ambil log aktivitas lintas tenant (khusus superadmin), terbaru paling atas."""
    canonical_period, start_utc = resolve_activity_period(period_raw)
    clean_tenant = tenant_public_id.strip() if tenant_public_id and tenant_public_id.strip() else None

    tenant_name_map: Dict[str, str] = {}
    owner_by_tenant: Dict[str, User] = {}
    if clean_tenant:
        tenant_row = db.execute(
            select(Tenant).where(Tenant.public_id == clean_tenant)
        ).scalar_one_or_none()
        if tenant_row is None:
            raise LookupError("Vendor/usaha tidak ditemukan.")
        tenant_name_map[tenant_row.public_id] = tenant_row.name
    else:
        for tid, tname in db.execute(select(Tenant.public_id, Tenant.name)).all():
            tenant_name_map[str(tid)] = str(tname)

    stmt = select(AuditLog).where(AuditLog.created_at >= start_utc)
    if clean_tenant:
        stmt = stmt.where(AuditLog.tenant_id == clean_tenant)

    total = db.execute(
        select(func.count()).select_from(stmt.subquery())
    ).scalar_one()
    safe_page = max(1, page)
    safe_page_size = min(max(1, page_size), 200)
    rows = (
        db.execute(
            stmt.order_by(AuditLog.created_at.desc(), AuditLog.id.desc())
            .offset((safe_page - 1) * safe_page_size)
            .limit(safe_page_size)
        )
        .scalars()
        .all()
    )

    # Peta aktor + owner tiap tenant pada halaman ini saja (hemat query)
    actor_ids = sorted({row.user_id for row in rows})
    actor_map: Dict[int, User] = {}
    if actor_ids:
        for user_row in db.execute(select(User).where(User.id.in_(actor_ids))).scalars().all():
            actor_map[int(user_row.id)] = user_row
    needed_tenants = sorted({str(row.tenant_id) for row in rows if row.tenant_id})
    if needed_tenants:
        for owner_row in (
            db.execute(
                select(User).where(
                    User.tenant_id.in_(needed_tenants),
                    User.role == "owner",
                    User.is_active.is_(True),
                )
            )
            .scalars()
            .all()
        ):
            owner_by_tenant.setdefault(str(owner_row.tenant_id), owner_row)

    items: List[SuperAdminActivityLogItemResponse] = []
    for row in rows:
        actor = actor_map.get(int(row.user_id))
        tenant_key = str(row.tenant_id) if row.tenant_id else None
        owner_row = owner_by_tenant.get(tenant_key) if tenant_key else None
        is_owner_actor = bool(actor is not None and actor.role == "owner")
        created_utc = ensure_utc(row.created_at)
        items.append(
            SuperAdminActivityLogItemResponse(
                id=int(row.id),
                tenant_public_id=tenant_key,
                tenant_name=tenant_name_map.get(tenant_key) if tenant_key else None,
                owner_name=(owner_row.full_name if owner_row else None),
                owner_identifier=(owner_row.identifier if owner_row else None),
                actor_name=(actor.full_name if actor else None),
                actor_role=(actor.role if actor else None),
                is_owner_actor=is_owner_actor,
                action=row.action,
                summary=summarize_action(row.action),
                entity_type=row.entity_type,
                entity_public_id=row.entity_public_id,
                before_data=sanitize_audit_data(row.before_data) if row.before_data else None,
                after_data=sanitize_audit_data(row.after_data) if row.after_data else None,
                ip_address=row.ip_address,
                created_at=created_utc or row.created_at,
            )
        )

    return SuperAdminActivityLogResponse(
        period=canonical_period,  # type: ignore[arg-type]
        period_start=start_utc,
        tenant_public_id=clean_tenant,
        total=int(total),
        page=safe_page,
        page_size=safe_page_size,
        items=items,
    )
