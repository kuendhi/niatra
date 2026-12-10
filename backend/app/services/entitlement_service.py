import re
from datetime import datetime
from typing import Any, Dict, List, Optional, Set, Tuple

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.models.tenant import Tenant
from app.models.tenant_entitlement import (
    AddonPurchaseOrder,
    SubscriptionPlan,
    SubscriptionPlanFeature,
    TenantAddon,
    TenantRole,
    TenantRolePermission,
)
from app.models.user import User
from app.services.audit_service import log_audit
from app.services.business_mode_service import (
    is_addon_allowed_for_business_mode,
    normalize_business_mode,
    resolve_effective_business_mode,
)
from app.services.security_utils import slugify_name, utcnow, ensure_utc

ADDON_CATALOG: List[Dict[str, object]] = [
    {
        "addon_code": "core_erp",
        "name": "Paket Utama (Core ERP)",
        "description": "POS Sales-First, Keuangan SAK, Gudang Fallback, 1 Cabang Utama, & Pajak PKP/Non-PKP.",
        "is_core": True,
    },
    {
        "addon_code": "multi_branch",
        "name": "Add-On Multi-Cabang",
        "description": "Buka penambahan cabang ke-2 dan seterusnya beserta pembagian stok/tim cabang.",
        "is_core": False,
    },
    {
        "addon_code": "pond_management",
        "name": "Add-On Manajemen Kolam & Budidaya",
        "description": "Manajemen kolam koi detail, karantina, keeping, dan riwayat perawatan kolam.",
        "is_core": False,
    },
    {
        "addon_code": "public_marketplace",
        "name": "Add-On Marketplace Publik",
        "description": "Etalase online publik 2 lapis dengan tombol order WhatsApp langsung ke farm.",
        "is_core": False,
    },
    {
        "addon_code": "ai_assistant",
        "name": "Add-On Asisten AI Petani",
        "description": "Asisten pintar bahasa Indonesia untuk rekap jual/beli dan saran budidaya koi.",
        "is_core": False,
    },
    {
        "addon_code": "proposal",
        "name": "Proposal / Penawaran",
        "description": "Susun penawaran barang & jasa lengkap dengan narasi AI, auto-save, & 4 template PDF.",
        "is_core": False,
    },
]

MODULE_DEFINITIONS: List[Dict[str, Optional[str]]] = [
    {"module_code": "dashboard", "label": "Ringkasan Beranda", "addon_code": None},
    {"module_code": "pos", "label": "Kasir POS & Penjualan", "addon_code": None},
    {"module_code": "inventory", "label": "Katalog Koi & Gudang", "addon_code": None},
    {"module_code": "finance_sak", "label": "Keuangan & Jurnal SAK", "addon_code": None},
    {"module_code": "tax_report", "label": "Laporan Pajak PKP/UMKM", "addon_code": None},
    {"module_code": "settings", "label": "Pengaturan Farm", "addon_code": None},
    {"module_code": "proposal", "label": "Proposal / Penawaran", "addon_code": "proposal"},
    {"module_code": "branches", "label": "Multi-Cabang", "addon_code": "multi_branch"},
    {"module_code": "ponds", "label": "Kolam & Budidaya", "addon_code": "pond_management"},
    {"module_code": "marketplace", "label": "Marketplace Publik", "addon_code": "public_marketplace"},
    {"module_code": "ai_assistant", "label": "Asisten AI Petani", "addon_code": "ai_assistant"},
]

ALL_MODULE_CODES: List[str] = [str(m["module_code"]) for m in MODULE_DEFINITIONS]
VALID_ADDON_CODES: List[str] = [str(a["addon_code"]) for a in ADDON_CATALOG]
_BASIC_PLAN_ALIASES: Set[str] = {"BASIC", "STARTER", "PAKET_BASIC", "CORE", ""}

ADDON_CODE_ALIASES: Dict[str, str] = {
    "core_erp": "core_erp",
    "core": "core_erp",
    "finance_sak_reports": "core_erp",
    "team_rbac": "core_erp",
    "multi_branch": "multi_branch",
    "multi_cabang": "multi_branch",
    "pond_management": "pond_management",
    "ponds": "pond_management",
    "pond_cultivation": "pond_management",
    "fish_keeping": "pond_management",
    "fish_cultivation": "pond_management",
    "manajemen_kolam": "pond_management",
    "public_marketplace": "public_marketplace",
    "marketplace": "public_marketplace",
    "marketplace_publik": "public_marketplace",
    "marketplace_public": "public_marketplace",
    "toko_online": "public_marketplace",
    "toko_online_publik": "public_marketplace",
    "etalase_online": "public_marketplace",
    "etalase_toko_online": "public_marketplace",
    "online_store": "public_marketplace",
    "storefront": "public_marketplace",
    "public_store": "public_marketplace",
    "ai_assistant": "ai_assistant",
    "ai_asisten": "ai_assistant",
    "asisten_ai": "ai_assistant",
    "catat_suara": "ai_assistant",
    "proposal": "proposal",
    "proposal_penawaran": "proposal",
}


def normalize_addon_code(raw_code: Optional[str]) -> str:
    """Normalisasi kunci add-on / alias (termasuk marketplace/toko online) ke kunci kanonik katalog."""
    cleaned = re.sub(r"[^a-z0-9]+", "_", str(raw_code or "").strip().lower()).strip("_")
    if not cleaned:
        return ""
    return ADDON_CODE_ALIASES.get(cleaned, cleaned)


def get_addon_code_variants(raw_code: Optional[str]) -> List[str]:
    """Kembalikan kunci kanonik beserta seluruh alias yang memetakan ke kunci add-on tersebut."""
    cleaned = re.sub(r"[^a-z0-9]+", "_", str(raw_code or "").strip().lower()).strip("_")
    canon = normalize_addon_code(raw_code)
    variants: List[str] = []
    for candidate in (canon, cleaned):
        if candidate and candidate not in variants:
            variants.append(candidate)
    if canon:
        for alias, target in ADDON_CODE_ALIASES.items():
            if target == canon and alias not in variants:
                variants.append(alias)
    return variants


def is_basic_subscription_plan(raw_plan: Optional[str]) -> bool:
    """True apabila kode paket tergolong Paket BASIC."""
    cleaned = re.sub(r"[^A-Z0-9_]+", "_", str(raw_plan or "BASIC").strip().upper()).strip("_")
    return cleaned in _BASIC_PLAN_ALIASES


def _get_valid_paid_addon_order_codes(
    db: Session, tenant_id: str, *, now: Optional[datetime] = None
) -> Set[str]:
    """Kembalikan kode add-on yang memiliki transaksi pembelian/ACC aktif & belum kedaluwarsa."""
    ref_now = ensure_utc(now) or utcnow()
    orders = (
        db.execute(
            select(AddonPurchaseOrder).where(
                AddonPurchaseOrder.tenant_id == tenant_id,
                AddonPurchaseOrder.payment_status.in_(("paid", "active")),
            )
        )
        .scalars()
        .all()
    )
    valid_codes: Set[str] = set()
    for ord_row in orders:
        period_end = ensure_utc(ord_row.period_end_at)
        if period_end is not None and period_end <= ref_now:
            continue
        if ord_row.addon_code:
            canon_code = normalize_addon_code(ord_row.addon_code)
            if canon_code:
                valid_codes.add(canon_code)
        if ord_row.runtime_addon_code:
            canon_runtime = normalize_addon_code(ord_row.runtime_addon_code)
            if canon_runtime:
                valid_codes.add(canon_runtime)
    return valid_codes


def is_addon_row_legitimately_active(
    db: Session,
    tenant: Tenant,
    addon_code: str,
    row: Optional[TenantAddon],
    *,
    mode: Optional[str] = None,
    paid_order_codes: Optional[Set[str]] = None,
    now: Optional[datetime] = None,
) -> Tuple[bool, str]:
    """Evaluasi ketat status aktif add-on termasuk penguncian flag lama ai_assistant & public_marketplace di Paket BASIC."""
    canon_code = normalize_addon_code(addon_code)
    if canon_code == "core_erp":
        return True, "Paket Utama aktif."

    resolved_mode = normalize_business_mode(
        mode if mode is not None else getattr(tenant, "business_mode", None)
    )
    if not is_addon_allowed_for_business_mode(resolved_mode, canon_code):
        return (
            False,
            f"Add-On '{canon_code}' dinonaktifkan otomatis karena tidak sesuai dengan mode usaha vendor.",
        )

    if row is None or not bool(row.is_enabled):
        if canon_code == "public_marketplace":
            return (
                False,
                "Fitur toko online/marketplace ini perlu add-on aktif dulu. Silakan buka Toko Add-On untuk menyewa atau membelinya.",
            )
        return False, "Fitur ini perlu add-on aktif dulu sebelum dipakai."

    ref_now = ensure_utc(now) or utcnow()
    exp = ensure_utc(row.expires_at)
    if exp is not None and exp <= ref_now:
        return False, f"Masa aktif Add-On '{canon_code}' telah berakhir."

    if canon_code in ("ai_assistant", "public_marketplace") and is_basic_subscription_plan(
        getattr(tenant, "subscription_plan", None)
    ):
        paid_codes = (
            paid_order_codes
            if paid_order_codes is not None
            else _get_valid_paid_addon_order_codes(db, tenant.public_id, now=ref_now)
        )
        has_valid_expiry = exp is not None and exp > ref_now
        if not (has_valid_expiry or canon_code in paid_codes):
            if canon_code == "public_marketplace":
                return (
                    False,
                    "Fitur toko online/marketplace ini perlu add-on aktif dulu. Silakan buka Toko Add-On untuk menyewa atau membelinya.",
                )
            return (
                False,
                "Asisten AI Petani & Catat Suara tidak aktif di Paket Basic. Fitur ini perlu add-on aktif dulu sebelum dipakai.",
            )

    return True, "Aktif."


def _full_perm_dict(allow: bool = True) -> Dict[str, bool]:
    return {
        "can_view": allow,
        "can_create_edit": allow,
        "can_delete": allow,
        "can_view_cost": allow,
    }


def _preset_matrix(preset: str) -> Dict[str, Dict[str, bool]]:
    if preset == "owner":
        return {code: _full_perm_dict(True) for code in ALL_MODULE_CODES}

    if preset == "accounting":
        matrix: Dict[str, Dict[str, bool]] = {code: _full_perm_dict(False) for code in ALL_MODULE_CODES}
        for code in ("dashboard", "pos", "inventory", "finance_sak", "tax_report"):
            matrix[code] = {
                "can_view": True,
                "can_create_edit": code in ("finance_sak", "tax_report", "inventory"),
                "can_delete": False,
                "can_view_cost": True,
            }
        matrix["settings"] = {
            "can_view": True,
            "can_create_edit": False,
            "can_delete": False,
            "can_view_cost": True,
        }
        return matrix

    if preset == "seller":
        matrix = {code: _full_perm_dict(False) for code in ALL_MODULE_CODES}
        for code in ("dashboard", "pos", "inventory", "marketplace", "ponds"):
            matrix[code] = {
                "can_view": True,
                "can_create_edit": code in ("pos", "marketplace"),
                "can_delete": False,
                "can_view_cost": False,
            }
        return matrix

    return {code: _full_perm_dict(False) for code in ALL_MODULE_CODES}


def ensure_tenant_addons(db: Session, tenant: Tenant) -> List[TenantAddon]:
    """Pastikan setiap tenant memiliki core_erp aktif dan baris seluruh Add-On."""
    rows = db.execute(
        select(TenantAddon).where(TenantAddon.tenant_id == tenant.public_id)
    ).scalars().all()
    row_map = {r.addon_code: r for r in rows}
    changed = False

    for spec in ADDON_CATALOG:
        code = str(spec["addon_code"])
        if code not in row_map:
            if code == "core_erp":
                enabled = True
                max_b = 1
            elif code == "multi_branch":
                enabled = int(tenant.max_branches or 1) > 1
                max_b = max(1, int(tenant.max_branches or 1))
            elif code in ("proposal", "public_marketplace"):
                plan_raw = str(getattr(tenant, "subscription_plan", "") or "").strip().upper()
                if plan_raw in ("PRO", "PRO_FARM", "ENTERPRISE", "TANI_BUDIDAYA", "FARM", "FARM_BUDIDAYA", "PAKET_TANI_BUDIDAYA"):
                    enabled = True
                elif plan_raw in ("BISNIS", "BUSINESS", "PAKET_BISNIS", "GROWTH"):
                    enabled = True
                else:
                    enabled = False
                max_b = 1
            else:
                enabled = False
                max_b = 1

            addon = TenantAddon(
                tenant_id=tenant.public_id,
                addon_code=code,
                is_enabled=enabled,
                max_branches=max_b,
            )
            db.add(addon)
            row_map[code] = addon
            changed = True

    core_row = row_map["core_erp"]
    if not core_row.is_enabled:
        core_row.is_enabled = True
        changed = True

    if changed:
        db.flush()

    return [row_map[code] for code in VALID_ADDON_CODES]


def is_addon_enabled(db: Session, tenant_id: str, addon_code: str) -> Tuple[bool, str]:
    """Cek apakah add-on aktif, belum kedaluwarsa, sah dibeli (untuk BASIC), & sesuai mode usaha."""
    canon_code = normalize_addon_code(addon_code)
    if canon_code == "core_erp":
        return True, "Paket Utama aktif."

    tenant = db.execute(
        select(Tenant).where(Tenant.public_id == tenant_id)
    ).scalar_one_or_none()
    if tenant is None:
        return False, "Akun usaha tidak ditemukan."

    variants = get_addon_code_variants(canon_code or addon_code)
    matching_rows = (
        db.execute(
            select(TenantAddon).where(
                TenantAddon.tenant_id == tenant_id,
                TenantAddon.addon_code.in_(variants),
            )
        )
        .scalars()
        .all()
    )
    if not matching_rows:
        return is_addon_row_legitimately_active(db, tenant, canon_code or addon_code, None)

    ordered_rows = sorted(
        matching_rows,
        key=lambda r: (0 if r.addon_code == canon_code else 1, 0 if r.is_enabled else 1, r.id),
    )
    last_msg = "Fitur ini perlu add-on aktif dulu sebelum dipakai."
    for candidate_row in ordered_rows:
        ok, msg = is_addon_row_legitimately_active(
            db, tenant, canon_code or candidate_row.addon_code, candidate_row
        )
        if ok:
            return True, msg
        last_msg = msg
    return False, last_msg


def get_pending_addon_order_status(
    db: Session, tenant_id: str, addon_code: str
) -> Optional[str]:
    """Kembalikan status pesanan add-on yang belum disetujui bila tenant sudah membuat order."""
    if not tenant_id or not addon_code:
        return None
    variants = get_addon_code_variants(addon_code)
    pending_row = (
        db.execute(
            select(AddonPurchaseOrder.payment_status)
            .where(
                AddonPurchaseOrder.tenant_id == tenant_id,
                (AddonPurchaseOrder.runtime_addon_code.in_(variants))
                | (AddonPurchaseOrder.addon_code.in_(variants)),
                AddonPurchaseOrder.payment_status.in_(
                    ("pending", "waiting_verification", "paid")
                ),
            )
            .order_by(AddonPurchaseOrder.id.desc())
            .limit(1)
        )
        .scalars()
        .first()
    )
    return str(pending_row) if pending_row else None


def is_tenant_marketplace_public_effective(db: Session, tenant_id: str) -> bool:
    """True hanya jika saklar toko Lapis 1 ON dan add-on public_marketplace aktif sah."""
    flag = db.execute(
        select(Tenant.is_public_marketplace).where(Tenant.public_id == tenant_id)
    ).scalar_one_or_none()
    if not bool(flag):
        return False
    enabled, _ = is_addon_enabled(db, tenant_id, "public_marketplace")
    return bool(enabled)


def require_active_addon_for_action_or_raise(
    db: Session,
    current_user: User,
    target_tenant_id: str,
    addon_code: str,
    *,
    addon_label: str,
    action_desc: str = "Fitur ini",
) -> None:
    """Blokir aksi/pengaturan add-on bila tenant belum memesan & mengaktifkan add-on terkait."""
    if getattr(current_user, "role", None) == "superadmin":
        return

    enabled, _ = is_addon_enabled(db, target_tenant_id, addon_code)
    if enabled:
        return

    pending_status = get_pending_addon_order_status(db, target_tenant_id, addon_code)
    if pending_status in ("waiting_verification", "paid", "pending"):
        detail = (
            f"{action_desc} belum bisa dilakukan karena pesanan add-on {addon_label} masih menunggu "
            "verifikasi & persetujuan (ACC) Super Admin. Silakan cek statusnya di Toko Add-On."
        )
    else:
        detail = (
            f"{action_desc} belum bisa dilakukan karena add-on {addon_label} belum dipesan atau aktif "
            "untuk usaha Anda. Silakan buka Toko Add-On untuk menyewa atau membelinya."
        )
    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=detail)


def require_active_addon_for_api_config(
    db: Session,
    current_user: User,
    target_tenant_id: str,
    addon_code: str,
    *,
    addon_label: str = "Asisten AI",
) -> None:
    """Blokir input/uji/simpan API add-on bila tenant belum memesan & mengaktifkan add-on terkait."""
    require_active_addon_for_action_or_raise(
        db,
        current_user,
        target_tenant_id,
        addon_code,
        addon_label=addon_label,
        action_desc="Input API",
    )


def get_active_addons_summary(
    db: Session,
    tenant: Tenant,
    *,
    branch_business_mode: Optional[str] = None,
) -> Tuple[List[str], int, List[TenantAddon]]:
    """Kembalikan daftar kode add-on aktif sah (ternormalisasi kanonik) serta batas maksimum cabang efektif."""
    addons = ensure_tenant_addons(db, tenant)
    all_rows = list(
        db.execute(
            select(TenantAddon).where(TenantAddon.tenant_id == tenant.public_id)
        )
        .scalars()
        .all()
    )
    mode = resolve_effective_business_mode(
        getattr(tenant, "business_mode", None), branch_business_mode
    )
    now = utcnow()
    paid_codes = _get_valid_paid_addon_order_codes(db, tenant.public_id, now=now)
    active_codes: List[str] = []
    effective_max_branches = 1

    seen_rows: Set[int] = set()
    for row in list(addons) + all_rows:
        if row.id in seen_rows:
            continue
        seen_rows.add(row.id)
        canon_code = normalize_addon_code(row.addon_code)
        valid, _ = is_addon_row_legitimately_active(
            db,
            tenant,
            canon_code,
            row,
            mode=mode,
            paid_order_codes=paid_codes,
            now=now,
        )
        if valid:
            if canon_code not in active_codes:
                active_codes.append(canon_code)
            if canon_code == "multi_branch":
                effective_max_branches = max(effective_max_branches, int(row.max_branches or 1))

    if "multi_branch" in active_codes:
        effective_max_branches = max(effective_max_branches, int(tenant.max_branches or 1))

    return active_codes, effective_max_branches, addons


def cleanup_legacy_basic_ai_flags(
    db: Session,
    *,
    actor_user_id: Optional[int] = None,
    ip_address: Optional[str] = None,
    dry_run: bool = False,
) -> Dict[str, Any]:
    """Matikan idempoten flag lama ai_assistant & ai_api_enabled pada tenant Paket BASIC tanpa order sah."""
    now = utcnow()
    removed_plan_features = 0
    locked_tenant_ids: List[str] = []

    basic_plan = db.execute(
        select(SubscriptionPlan).where(SubscriptionPlan.plan_code == "BASIC")
    ).scalar_one_or_none()
    if basic_plan is not None:
        bad_feats = (
            db.execute(
                select(SubscriptionPlanFeature).where(
                    SubscriptionPlanFeature.plan_id == basic_plan.id,
                    SubscriptionPlanFeature.addon_code == "ai_assistant",
                )
            )
            .scalars()
            .all()
        )
        for feat in bad_feats:
            removed_plan_features += 1
            if not dry_run:
                db.delete(feat)

    fallback_admin_uid = actor_user_id
    if fallback_admin_uid is None:
        fallback_admin_uid = db.execute(
            select(User.id).where(User.role == "superadmin", User.is_active.is_(True)).limit(1)
        ).scalar_one_or_none()

    tenants = db.execute(select(Tenant)).scalars().all()
    for tenant in tenants:
        if not is_basic_subscription_plan(getattr(tenant, "subscription_plan", None)):
            continue

        paid_codes = _get_valid_paid_addon_order_codes(db, tenant.public_id, now=now)
        ai_row = db.execute(
            select(TenantAddon).where(
                TenantAddon.tenant_id == tenant.public_id,
                TenantAddon.addon_code == "ai_assistant",
            )
        ).scalar_one_or_none()

        ai_exp = ensure_utc(ai_row.expires_at) if ai_row is not None else None
        has_valid_purchase = ("ai_assistant" in paid_codes) or (
            ai_row is not None
            and bool(ai_row.is_enabled)
            and ai_exp is not None
            and ai_exp > now
        )
        if has_valid_purchase:
            continue

        row_dirty = bool(
            ai_row is not None
            and (bool(ai_row.is_enabled) or ai_row.expires_at is not None or ai_row.started_at is not None)
        )
        tenant_flag_dirty = bool(getattr(tenant, "ai_api_enabled", False))
        if not (row_dirty or tenant_flag_dirty):
            continue

        before_data = {
            "subscription_plan": tenant.subscription_plan,
            "tenant_ai_api_enabled": tenant_flag_dirty,
            "addon_is_enabled": bool(ai_row.is_enabled) if ai_row is not None else False,
            "addon_expires_at": ai_exp,
        }
        after_data = {
            "subscription_plan": tenant.subscription_plan,
            "tenant_ai_api_enabled": False,
            "addon_is_enabled": False,
            "addon_expires_at": None,
        }
        locked_tenant_ids.append(tenant.public_id)

        if not dry_run:
            if ai_row is not None:
                ai_row.is_enabled = False
                ai_row.started_at = None
                ai_row.expires_at = None
            if tenant_flag_dirty:
                tenant.ai_api_enabled = False

            audit_uid = fallback_admin_uid
            if audit_uid is None:
                audit_uid = db.execute(
                    select(User.id)
                    .where(User.tenant_id == tenant.public_id)
                    .order_by(User.id.asc())
                    .limit(1)
                ).scalar_one_or_none()
            if audit_uid is not None:
                log_audit(
                    db,
                    user_id=int(audit_uid),
                    tenant_id=tenant.public_id,
                    action="BASIC_LEGACY_AI_FLAG_LOCK",
                    entity_type="tenant_addon",
                    entity_public_id=(
                        f"{tenant.public_id}:ai_assistant" if ai_row is not None else tenant.public_id
                    ),
                    before_data=before_data,
                    after_data=after_data,
                    ip_address=ip_address,
                )

    if not dry_run and (removed_plan_features > 0 or locked_tenant_ids):
        db.flush()

    return {
        "dry_run": dry_run,
        "removed_basic_plan_features": removed_plan_features,
        "locked_tenants_count": len(locked_tenant_ids),
        "locked_tenant_ids": locked_tenant_ids,
    }


def create_role_with_preset(
    db: Session,
    *,
    tenant_id: str,
    name: str,
    preset: str = "blank",
    is_system_owner: bool = False,
) -> TenantRole:
    """Buat TenantRole beserta matriks izinnya untuk 10 modul Niatra."""
    base_slug = slugify_name(name)[:70]
    slug = base_slug
    idx = 1
    while (
        db.execute(
            select(TenantRole.id).where(
                TenantRole.tenant_id == tenant_id,
                TenantRole.slug == slug,
            )
        ).scalar_one_or_none()
        is not None
    ):
        idx += 1
        slug = f"{base_slug}-{idx}"

    role = TenantRole(
        tenant_id=tenant_id,
        name=name.strip(),
        slug=slug,
        is_system_owner=is_system_owner,
        is_active=True,
    )
    db.add(role)
    db.flush()

    matrix = _preset_matrix("owner" if is_system_owner else preset)
    for mod_code in ALL_MODULE_CODES:
        perm_spec = matrix.get(mod_code, _full_perm_dict(False))
        db.add(
            TenantRolePermission(
                tenant_id=tenant_id,
                role_id=role.id,
                module_code=mod_code,
                can_view=bool(perm_spec.get("can_view", False)),
                can_create_edit=bool(perm_spec.get("can_create_edit", False)),
                can_delete=bool(perm_spec.get("can_delete", False)),
                can_view_cost=bool(perm_spec.get("can_view_cost", False)),
            )
        )
    db.flush()
    return role


def ensure_default_roles(db: Session, tenant_id: str) -> List[TenantRole]:
    """Otomatis seed 3 role awal (Owner terkunci, Accounting, Seller) bila belum ada."""
    existing = (
        db.execute(
            select(TenantRole)
            .options(selectinload(TenantRole.permissions))
            .where(TenantRole.tenant_id == tenant_id)
            .order_by(TenantRole.is_system_owner.desc(), TenantRole.id.asc())
        )
        .scalars()
        .all()
    )
    if existing:
        return list(existing)

    create_role_with_preset(
        db, tenant_id=tenant_id, name="Owner", preset="owner", is_system_owner=True
    )
    create_role_with_preset(
        db, tenant_id=tenant_id, name="Accounting", preset="accounting", is_system_owner=False
    )
    create_role_with_preset(
        db, tenant_id=tenant_id, name="Seller", preset="seller", is_system_owner=False
    )
    db.flush()

    return list(
        db.execute(
            select(TenantRole)
            .options(selectinload(TenantRole.permissions))
            .where(TenantRole.tenant_id == tenant_id)
            .order_by(TenantRole.is_system_owner.desc(), TenantRole.id.asc())
        )
        .scalars()
        .all()
    )


def get_effective_permissions(
    db: Session, user: User
) -> Tuple[Dict[str, Dict[str, bool]], Optional[str]]:
    """Hitung dictionary izin efektif per modul dan nama custom role (jika ada)."""
    if user.role in ("superadmin", "owner"):
        return {code: _full_perm_dict(True) for code in ALL_MODULE_CODES}, (
            "Super Admin" if user.role == "superadmin" else "Owner"
        )

    if user.custom_role_id and user.tenant_id:
        role_row = db.execute(
            select(TenantRole)
            .options(selectinload(TenantRole.permissions))
            .where(
                TenantRole.id == user.custom_role_id,
                TenantRole.tenant_id == user.tenant_id,
            )
        ).scalar_one_or_none()
        if role_row is not None:
            if not role_row.is_active:
                return {code: _full_perm_dict(False) for code in ALL_MODULE_CODES}, role_row.name
            perm_map = {p.module_code: p for p in role_row.permissions}
            effective: Dict[str, Dict[str, bool]] = {}
            for code in ALL_MODULE_CODES:
                p = perm_map.get(code)
                if p is None:
                    effective[code] = _full_perm_dict(False)
                else:
                    effective[code] = {
                        "can_view": bool(p.can_view),
                        "can_create_edit": bool(p.can_create_edit),
                        "can_delete": bool(p.can_delete),
                        "can_view_cost": bool(p.can_view_cost),
                    }
            return effective, role_row.name

    # Fallback aman dari kolom role existing jika custom_role_id NULL
    if user.role == "branch_admin":
        fallback: Dict[str, Dict[str, bool]] = {}
        for code in ALL_MODULE_CODES:
            fallback[code] = {
                "can_view": True,
                "can_create_edit": code not in ("branches", "finance_sak", "tax_report"),
                "can_delete": code in ("inventory", "ponds"),
                "can_view_cost": True,
            }
        fallback["settings"] = {
            "can_view": True,
            "can_create_edit": True,
            "can_delete": False,
            "can_view_cost": False,
        }
        return fallback, None

    # role == 'staff'
    staff_fallback: Dict[str, Dict[str, bool]] = {
        code: _full_perm_dict(False) for code in ALL_MODULE_CODES
    }
    for code in ("dashboard", "pos", "inventory", "ponds", "marketplace"):
        staff_fallback[code] = {
            "can_view": True,
            "can_create_edit": code == "pos",
            "can_delete": False,
            "can_view_cost": False,
        }
    return staff_fallback, None
