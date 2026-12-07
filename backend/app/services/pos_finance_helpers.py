import csv
import io
from datetime import datetime
from decimal import Decimal, ROUND_HALF_UP
from typing import Any, List, Optional

from fastapi import HTTPException, Request, Response, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.database import TenantScopedRepository
from app.models.branch import Branch
from app.models.payment_account import PaymentAccount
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
        info_kirim = "Ambil langsung di farm"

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
