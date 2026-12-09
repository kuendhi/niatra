from typing import Dict, List, Optional, Tuple

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.models.tenant import Tenant
from app.models.tenant_entitlement import TenantAddon, TenantRole, TenantRolePermission
from app.models.user import User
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
            elif code == "public_marketplace":
                enabled = bool(tenant.is_public_marketplace)
                max_b = 1
            elif code == "proposal":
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
    """Cek apakah add-on aktif, belum kedaluwarsa, dan diizinkan oleh mode usaha tenant."""
    if addon_code == "core_erp":
        return True, "Paket Utama aktif."

    tenant_mode = db.execute(
        select(Tenant.business_mode).where(Tenant.public_id == tenant_id)
    ).scalar_one_or_none()
    if not is_addon_allowed_for_business_mode(normalize_business_mode(tenant_mode), addon_code):
        return (
            False,
            f"Add-On '{addon_code}' dinonaktifkan otomatis karena tidak sesuai dengan mode usaha vendor.",
        )

    row = db.execute(
        select(TenantAddon).where(
            TenantAddon.tenant_id == tenant_id,
            TenantAddon.addon_code == addon_code,
        )
    ).scalar_one_or_none()

    if row is None or not row.is_enabled:
        return False, f"Fitur ini membutuhkan Add-On '{addon_code}' yang aktif."

    exp = ensure_utc(row.expires_at)
    if exp is not None and exp <= utcnow():
        return False, f"Masa aktif Add-On '{addon_code}' telah berakhir."

    return True, "Aktif."


def get_active_addons_summary(
    db: Session,
    tenant: Tenant,
    *,
    branch_business_mode: Optional[str] = None,
) -> Tuple[List[str], int, List[TenantAddon]]:
    """Kembalikan daftar kode add-on aktif serta batas maksimum cabang efektif."""
    addons = ensure_tenant_addons(db, tenant)
    mode = resolve_effective_business_mode(
        getattr(tenant, "business_mode", None), branch_business_mode
    )
    now = utcnow()
    active_codes: List[str] = []
    effective_max_branches = 1

    for row in addons:
        exp = ensure_utc(row.expires_at)
        allowed_by_mode = is_addon_allowed_for_business_mode(mode, row.addon_code)
        valid = allowed_by_mode and row.is_enabled and (exp is None or exp > now)
        if row.addon_code == "core_erp":
            valid = True
        if valid:
            active_codes.append(row.addon_code)
            if row.addon_code == "multi_branch":
                effective_max_branches = max(effective_max_branches, int(row.max_branches or 1))

    if "multi_branch" in active_codes:
        effective_max_branches = max(effective_max_branches, int(tenant.max_branches or 1))

    return active_codes, effective_max_branches, addons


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
