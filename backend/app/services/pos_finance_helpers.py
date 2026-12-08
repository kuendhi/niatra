import csv
import io
from datetime import datetime
from decimal import Decimal, ROUND_HALF_UP
from typing import Any, Dict, List, Optional

from fastapi import HTTPException, Request, Response, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.database import TenantScopedRepository
from app.models.branch import Branch
from app.models.payment_account import PaymentAccount
from app.models.tenant import Tenant
from app.models.tenant_operation import TenantMessageTemplate
from app.models.tenant_setting import DEFAULT_RECEIPT_FOOTER, TenantSetting
from app.models.user import User
from app.services.date_utils import format_tanggal_jam_wib
from app.services.entitlement_service import get_effective_permissions

DEFAULT_RECEIPT_WA_BODY = (
    "Halo {{nama_pelanggan}}, terima kasih telah berbelanja di {{nama_farm}}. "
    "Pembayaran nota {{no_nota}} sebesar {{total}} pada {{tanggal}} telah kami terima. "
    "Info kirim: {{info_kirim}}"
)


def client_ip(request: Request) -> Optional[str]:
    forwarded = request.headers.get("X-Forwarded-For")
    if forwarded:
        return forwarded.split(",")[0].strip()[:45]
    return request.client.host[:45] if request.client else None


def require_user_tenant_id(current_user: User) -> str:
    if not current_user.tenant_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Akun tidak terhubung ke tenant farm mana pun.",
        )
    return current_user.tenant_id


def resolve_tenant_branch(
    db: Session,
    tenant_id: str,
    current_user: User,
    branch_public_id: Optional[str] = None,
) -> Branch:
    """Ambil cabang valid milik tenant aktif (anti-IDOR)."""
    branch_repo = TenantScopedRepository(db, Branch, tenant_id)
    if branch_public_id:
        branch = branch_repo.get_by_public_id(branch_public_id)
        if branch is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Cabang tidak ditemukan pada farm Anda.",
            )
        return branch

    if current_user.branch_id:
        user_branch = branch_repo.get_by_public_id(current_user.branch_id)
        if user_branch is not None:
            return user_branch

    main_branch = db.execute(
        branch_repo.base_query().order_by(Branch.is_main.desc(), Branch.id.asc())
    ).scalars().first()
    if main_branch is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Farm belum memiliki cabang aktif.",
        )
    return main_branch


def resolve_tenant_branch_optional(
    db: Session,
    tenant_id: str,
    current_user: User,
    branch_public_id: Optional[str] = None,
) -> Optional[Branch]:
    """Ambil cabang aktif milik tenant (prioritas branch_public_id -> user.branch_id -> None)."""
    branch_repo = TenantScopedRepository(db, Branch, tenant_id)
    if branch_public_id and branch_public_id.strip():
        return branch_repo.get_by_public_id(branch_public_id.strip())
    if current_user.branch_id:
        return branch_repo.get_by_public_id(current_user.branch_id)
    return None


def resolve_effective_logo_path(
    tenant: Optional[Any],
    branch: Optional[Branch] = None,
) -> Optional[str]:
    """
    Prioritas logo terisolasi tenant_id:
    1) Logo khusus outlet/cabang aktif (branch.logo_path) jika milik tenant yang sama.
    2) Fallback logo vendor/farm utama (tenant.logo_path).
    3) None jika belum ada logo.
    """
    tenant_pub = getattr(tenant, "public_id", None) if tenant is not None else None
    if branch is not None:
        branch_tenant = getattr(branch, "tenant_id", None)
        if tenant_pub is None or branch_tenant == tenant_pub:
            raw_branch_logo = (getattr(branch, "logo_path", None) or "").strip()
            if raw_branch_logo:
                return raw_branch_logo.lstrip("/")
    if tenant is not None:
        raw_tenant_logo = (getattr(tenant, "logo_path", None) or "").strip()
        if raw_tenant_logo:
            return raw_tenant_logo.lstrip("/")
    return None


def resolve_effective_logo_url(
    tenant: Optional[Any],
    branch: Optional[Branch] = None,
) -> Optional[str]:
    """URL media logo aktif (outlet/cabang terlebih dahulu, lalu fallback vendor/tenant)."""
    rel_path = resolve_effective_logo_path(tenant, branch)
    return f"/{rel_path}" if rel_path else None


def _signer_role_label_id(role: Optional[str]) -> str:
    if role == "owner":
        return "Pemilik / Owner"
    if role == "branch_admin":
        return "Admin Outlet"
    if role == "superadmin":
        return "Administrator"
    return "Petugas / Kasir"


def resolve_signer_from_loaded(
    *,
    tenant_id: str,
    tenant: Optional[Tenant],
    owner_user: Optional[User],
    staff_user: Optional[User] = None,
    doc_type: Optional[str] = None,
    doc_number: Optional[str] = None,
    doc_public_id: Optional[str] = None,
    doc_date: Optional[str] = None,
    branch_id: Optional[str] = None,
    branch_name: Optional[str] = None,
) -> Dict[str, Any]:
    """Resolusi sinkron TTD basah terisolasi tenant_id + status missing_signature & token QR terenkripsi."""
    from app.services.signature_verification_service import (
        build_signature_verify_url,
        encrypt_signature_qr_token,
    )

    valid_owner = (
        owner_user
        if (owner_user is not None and owner_user.tenant_id == tenant_id and owner_user.is_active)
        else None
    )
    owner_sig = ""
    if valid_owner is not None and (getattr(valid_owner, "signature_path", None) or "").strip():
        owner_sig = str(valid_owner.signature_path).strip().lstrip("/")
    elif tenant is not None and (getattr(tenant, "owner_signature_path", None) or "").strip():
        owner_sig = str(tenant.owner_signature_path).strip().lstrip("/")

    valid_staff = (
        staff_user
        if (staff_user is not None and staff_user.tenant_id == tenant_id)
        else None
    )
    staff_sig = (
        str(valid_staff.signature_path).strip().lstrip("/")
        if (valid_staff is not None and (getattr(valid_staff, "signature_path", None) or "").strip())
        else ""
    )

    if valid_staff is not None and staff_sig:
        signer_name = valid_staff.full_name
        signer_role = _signer_role_label_id(valid_staff.role)
        signer_pub_id: Optional[str] = valid_staff.public_id
        is_fallback = valid_staff.role == "owner"
        sig_path: Optional[str] = staff_sig
        sig_status = "ready"
        missing_sig = False
    else:
        signer_name = (
            valid_owner.full_name
            if valid_owner is not None
            else (tenant.name if tenant is not None else "Pemilik / Owner")
        )
        signer_role = "Pemilik / Owner"
        signer_pub_id = valid_owner.public_id if valid_owner is not None else None
        is_fallback = True
        sig_path = owner_sig or None
        if owner_sig:
            sig_status = (
                "fallback_owner"
                if (valid_staff is not None and valid_staff.role != "owner")
                else "ready"
            )
            missing_sig = False
        else:
            sig_status = "missing_signature"
            missing_sig = True

    qr_token: Optional[str] = None
    qr_verify_url: Optional[str] = None
    if (doc_number and doc_number.strip()) or (doc_public_id and doc_public_id.strip()):
        qr_token = encrypt_signature_qr_token(
            tenant_id=tenant_id,
            business_name=(tenant.name if tenant is not None else "Usaha Niatra"),
            doc_type=doc_type or "customer_invoice",
            doc_number=(doc_number or doc_public_id or "-").strip(),
            doc_public_id=doc_public_id,
            doc_date=doc_date,
            branch_id=branch_id,
            branch_name=branch_name,
            signer_name=signer_name,
            signer_role_label=signer_role,
            signer_user_public_id=signer_pub_id,
            is_fallback_owner=is_fallback,
            signature_status=sig_status,
        )
        qr_verify_url = build_signature_verify_url(qr_token)

    return {
        "signature_path": sig_path,
        "signature_url": f"/{sig_path}" if sig_path else None,
        "signer_name": signer_name,
        "signer_role_label": signer_role,
        "signer_user_public_id": signer_pub_id,
        "is_fallback_owner": is_fallback,
        "signature_status": sig_status,
        "missing_signature": missing_sig,
        "qr_token": qr_token,
        "qr_verify_url": qr_verify_url,
    }


def resolve_tenant_signer(
    db: Session,
    tenant_id: str,
    *,
    staff_user_id: Optional[int] = None,
    staff_user: Optional[User] = None,
    tenant: Optional[Tenant] = None,
    doc_type: Optional[str] = None,
    doc_number: Optional[str] = None,
    doc_public_id: Optional[str] = None,
    doc_date: Optional[str] = None,
    branch_id: Optional[str] = None,
    branch_name: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Ambil TTD basah petugas terisolasi tenant_id; jika petugas kosong/belum TTD,
    otomatis fallback ke TTD Owner pada tenant yang sama, atau tandai `missing_signature`.
    """
    tenant_obj = tenant or db.execute(
        select(Tenant).where(Tenant.public_id == tenant_id)
    ).scalar_one_or_none()
    owner_user = db.execute(
        select(User)
        .where(
            User.tenant_id == tenant_id,
            User.role == "owner",
            User.is_active.is_(True),
        )
        .order_by(User.id.asc())
        .limit(1)
    ).scalars().first()

    resolved_staff: Optional[User] = None
    if staff_user is not None and staff_user.tenant_id == tenant_id:
        resolved_staff = staff_user
    elif staff_user_id is not None:
        resolved_staff = db.execute(
            select(User).where(User.id == staff_user_id, User.tenant_id == tenant_id)
        ).scalar_one_or_none()

    return resolve_signer_from_loaded(
        tenant_id=tenant_id,
        tenant=tenant_obj,
        owner_user=owner_user,
        staff_user=resolved_staff,
        doc_type=doc_type,
        doc_number=doc_number,
        doc_public_id=doc_public_id,
        doc_date=doc_date,
        branch_id=branch_id,
        branch_name=branch_name,
    )


def load_tenant_signer_context(
    db: Session,
    tenant_id: str,
    user_ids: List[int],
    *,
    tenant: Optional[Tenant] = None,
) -> Dict[str, Any]:
    """Muat tenant, owner, & map user secara massal (anti-N+1) untuk resolusi TTD daftar dokumen."""
    tenant_obj = tenant or db.execute(
        select(Tenant).where(Tenant.public_id == tenant_id)
    ).scalar_one_or_none()
    owner_user = db.execute(
        select(User)
        .where(
            User.tenant_id == tenant_id,
            User.role == "owner",
            User.is_active.is_(True),
        )
        .order_by(User.id.asc())
        .limit(1)
    ).scalars().first()
    clean_ids = list({int(uid) for uid in user_ids if uid is not None})
    user_map: Dict[int, User] = {}
    if clean_ids:
        rows = db.execute(
            select(User).where(User.tenant_id == tenant_id, User.id.in_(clean_ids))
        ).scalars().all()
        user_map = {u.id: u for u in rows}
    return {
        "tenant": tenant_obj,
        "owner": owner_user,
        "users": user_map,
    }


def resolve_payment_account(
    db: Session,
    tenant_id: str,
    *,
    payment_account_public_id: Optional[str] = None,
    payment_account_id: Optional[int] = None,
) -> Optional[PaymentAccount]:
    """Pastikan rekening bank tujuan milik tenant yang sedang login."""
    if not payment_account_public_id and payment_account_id is None:
        return None

    stmt = select(PaymentAccount).where(PaymentAccount.tenant_id == tenant_id)
    if payment_account_public_id:
        stmt = stmt.where(PaymentAccount.public_id == payment_account_public_id)
    else:
        stmt = stmt.where(PaymentAccount.id == payment_account_id)

    account = db.execute(stmt).scalar_one_or_none()
    if account is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Rekening bank tujuan tidak ditemukan pada farm Anda.",
        )
    return account


def get_user_can_view_cost(db: Session, current_user: User, module_code: str = "pos") -> bool:
    """Periksa apakah user boleh melihat HPP/harga modal sesuai RBAC kustom."""
    if current_user.role in ("superadmin", "owner"):
        return True
    perms, _ = get_effective_permissions(db, current_user)
    return bool(perms.get(module_code, {}).get("can_view_cost", False))


def get_or_create_tenant_setting(db: Session, tenant_id: str) -> TenantSetting:
    setting = db.execute(
        select(TenantSetting).where(TenantSetting.tenant_id == tenant_id)
    ).scalar_one_or_none()
    if setting is None:
        try:
            with db.begin_nested():
                setting = TenantSetting(
                    tenant_id=tenant_id,
                    receipt_footer_note=DEFAULT_RECEIPT_FOOTER,
                )
                db.add(setting)
                db.flush()
        except IntegrityError:
            setting = db.execute(
                select(TenantSetting)
                .where(TenantSetting.tenant_id == tenant_id)
                .with_for_update()
            ).scalar_one()
    return setting


def get_receipt_template_body(db: Session, tenant_id: str) -> str:
    tpl = db.execute(
        select(TenantMessageTemplate).where(
            TenantMessageTemplate.tenant_id == tenant_id,
            TenantMessageTemplate.template_code == "receipt_paid",
            TenantMessageTemplate.is_active.is_(True),
        )
    ).scalar_one_or_none()
    if tpl is not None and tpl.body_text.strip():
        return tpl.body_text
    return DEFAULT_RECEIPT_WA_BODY


def format_rupiah(amount: Decimal) -> str:
    """Format Decimal ke teks Rupiah Indonesia tanpa memakai float."""
    whole = amount.quantize(Decimal("1"), rounding=ROUND_HALF_UP)
    sign = "-" if whole < 0 else ""
    digits = str(abs(int(whole)))
    grouped = f"{int(digits):,}".replace(",", ".")
    return f"{sign}Rp {grouped}"


def render_whatsapp_receipt_text(
    *,
    template_body: str,
    customer_name: str,
    farm_name: str,
    invoice_number: str,
    grand_total: Decimal,
    sale_date: datetime,
    shipping_provider: Optional[str],
    shipping_fee: Decimal,
) -> str:
    if shipping_provider and shipping_fee > Decimal("0.00"):
        info_kirim = f"{shipping_provider} (Ongkir {format_rupiah(shipping_fee)})"
    elif shipping_provider:
        info_kirim = shipping_provider
    else:
        info_kirim = "Ambil langsung di tempat usaha"

    rendered = template_body
    replacements = {
        "{{nama_pelanggan}}": customer_name,
        "{{nama_farm}}": farm_name,
        "{{no_nota}}": invoice_number,
        "{{total}}": format_rupiah(grand_total),
        "{{tanggal}}": format_tanggal_jam_wib(sale_date, with_wib=False),
        "{{info_kirim}}": info_kirim,
    }
    for placeholder, val in replacements.items():
        rendered = rendered.replace(placeholder, val)
    return rendered


def sanitize_csv_cell(value: Any) -> str:
    """Sanitasi sel CSV terhadap CSV Formula Injection (Excel/Google Sheets)."""
    if value is None:
        return ""
    text = str(value)
    if text and text[0] in ("=", "+", "-", "@", "\t", "\r"):
        return "'" + text
    return text


def build_csv_response(rows: List[List[Any]], filename: str) -> Response:
    """Susun response CSV UTF-8 BOM aman anti-Formula Injection."""
    output = io.StringIO()
    writer = csv.writer(output)
    for row in rows:
        writer.writerow([sanitize_csv_cell(cell) for cell in row])
    csv_bytes = ("\ufeff" + output.getvalue()).encode("utf-8")
    return Response(
        content=csv_bytes,
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
