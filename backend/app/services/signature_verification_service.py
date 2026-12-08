import base64
import hashlib
import json
import zlib
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional
from urllib.parse import quote

from cryptography.fernet import Fernet, InvalidToken
from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models.branch import Branch
from app.models.tenant import Tenant
from app.models.user import User
from app.schemas.auth_schema import SignerInfoResponse
from app.schemas.signature_schema import (
    PublicSignatureVerifyResponse,
    SignatureOverviewResponse,
    SignatureQrTokenResponse,
    SignatureStaffStatusItem,
)
from app.services.date_utils import format_tanggal_jam_wib

_DOC_TYPE_LABELS: Dict[str, str] = {
    "customer_invoice": "Kuitansi / Invoice Resmi",
    "invoice": "Kuitansi / Invoice Resmi",
    "pos_sale": "Nota Penjualan Kasir POS",
    "price_estimate": "Perkiraan Harga / Penawaran",
    "recurring_invoice": "Tagihan Rutin Bulanan",
    "ai_recap": "Laporan Rekapitulasi AI",
    "report": "Laporan Keuangan Resmi",
    "financial_report": "Laporan Keuangan Resmi",
    "receivable": "Kartu Piutang Pelanggan",
}


def _get_signature_qr_fernet() -> Fernet:
    """
    Bangun kunci Fernet khusus QR tanda tangan dengan pemisahan domain
    memakai secret dari `.env` (SIGNATURE_QR_SECRET_KEY / INTEGRATION_ENCRYPTION_KEY / SECRET_KEY / JWT_SECRET_KEY).
    """
    settings = get_settings()
    raw_secret = (
        (getattr(settings, "SIGNATURE_QR_SECRET_KEY", None) or "").strip()
        or (settings.INTEGRATION_ENCRYPTION_KEY or "").strip()
        or (settings.SECRET_KEY or "").strip()
        or settings.JWT_SECRET_KEY.strip()
    )
    if not raw_secret:
        raise RuntimeError("Kunci rahasia enkripsi QR belum dikonfigurasi pada .env.")
    digest = hashlib.sha256(b"niatra-signature-qr-v1:" + raw_secret.encode("utf-8")).digest()
    return Fernet(base64.urlsafe_b64encode(digest))


def build_signature_verify_url(token: str) -> str:
    """Susun URL publik verifikasi tanda tangan untuk di-encode ke QR Code."""
    app_url = (get_settings().APP_URL or "").strip().rstrip("/")
    encoded_tok = quote(token, safe="")
    if app_url:
        return f"{app_url}/verify-signature?token={encoded_tok}"
    return f"/verify-signature?token={encoded_tok}"


def _format_doc_type_label(doc_type: Optional[str]) -> str:
    clean = (doc_type or "").strip().lower()
    if clean in _DOC_TYPE_LABELS:
        return _DOC_TYPE_LABELS[clean]
    if clean:
        return clean.replace("_", " ").title()
    return "Dokumen Usaha Resmi"


def _format_wib_timestamp(epoch_seconds: Any) -> Optional[str]:
    try:
        ts_val = int(epoch_seconds)
    except (TypeError, ValueError):
        return None
    if ts_val <= 0:
        return None
    dt_utc = datetime.fromtimestamp(ts_val, tz=timezone.utc)
    return format_tanggal_jam_wib(dt_utc)


def encrypt_signature_qr_token(
    *,
    tenant_id: str,
    business_name: str,
    doc_type: str,
    doc_number: str,
    signer_name: str,
    signer_role_label: str,
    is_fallback_owner: bool,
    signature_status: str,
    doc_public_id: Optional[str] = None,
    doc_date: Optional[str] = None,
    branch_id: Optional[str] = None,
    branch_name: Optional[str] = None,
    signer_user_public_id: Optional[str] = None,
    issued_at_epoch: Optional[int] = None,
) -> str:
    """Enkripsi & tandatangani payload verifikasi tanda tangan dengan Fernet + zlib agar ringkas di QR."""
    iat = (
        int(issued_at_epoch)
        if issued_at_epoch is not None
        else int(datetime.now(timezone.utc).timestamp())
    )
    payload: Dict[str, Any] = {
        "v": 1,
        "tid": tenant_id,
        "tn": (business_name or "Usaha Niatra").strip()[:90],
        "bid": (branch_id or "").strip()[:36] or None,
        "bn": (branch_name or "").strip()[:80] or None,
        "dt": (doc_type or "customer_invoice").strip()[:40],
        "dn": (doc_number or "-").strip()[:80],
        "dp": (doc_public_id or "").strip()[:64] or None,
        "dd": (doc_date or "").strip()[:32] or None,
        "sn": (signer_name or "Pemilik / Owner").strip()[:90],
        "sr": (signer_role_label or "Pemilik / Owner").strip()[:60],
        "sp": (signer_user_public_id or "").strip()[:36] or None,
        "fb": bool(is_fallback_owner),
        "st": signature_status if signature_status in ("ready", "fallback_owner", "missing_signature") else "ready",
        "iat": iat,
    }
    compact_json = json.dumps(payload, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    compressed = zlib.compress(compact_json, level=9)
    return _get_signature_qr_fernet().encrypt(compressed).decode("utf-8")


def decrypt_and_verify_signature_token(
    db: Session,
    token: str,
) -> PublicSignatureVerifyResponse:
    """
    Dekripsi & verifikasi token QR tanda tangan secara aman untuk halaman publik scan QR.
    Tidak membocorkan `tenant_id`, path internal, maupun data sensitif lainnya.
    """
    clean_tok = (token or "").strip()
    if not clean_tok:
        return PublicSignatureVerifyResponse(
            valid=False,
            status="invalid",
            is_official=False,
            is_legal=False,
            is_encrypted=False,
            verification_badge="TIDAK VALID / KOSONG",
            message="Kode QR tanda tangan kosong atau tidak terbaca.",
        )

    try:
        raw_compressed = _get_signature_qr_fernet().decrypt(clean_tok.encode("utf-8"))
        try:
            raw_bytes = zlib.decompress(raw_compressed)
        except zlib.error:
            raw_bytes = raw_compressed
        data = json.loads(raw_bytes.decode("utf-8"))
        if not isinstance(data, dict):
            raise ValueError("Payload bukan objek JSON")
    except (InvalidToken, ValueError, UnicodeDecodeError, TypeError):
        return PublicSignatureVerifyResponse(
            valid=False,
            status="invalid",
            is_official=False,
            is_legal=False,
            is_encrypted=False,
            verification_badge="TIDAK VALID / BERPOTENSI PALSU",
            message=(
                "Kode QR tanda tangan tidak valid, rusak, atau telah diubah. "
                "Dokumen ini tidak dikenali sebagai tanda tangan resmi terenkripsi sistem."
            ),
        )

    tid = str(data.get("tid") or "").strip()
    if not tid:
        return PublicSignatureVerifyResponse(
            valid=False,
            status="invalid",
            is_official=False,
            is_legal=False,
            is_encrypted=False,
            verification_badge="TIDAK VALID / PALSU",
            message="Identitas usaha penerbit tanda tangan tidak ditemukan pada token QR.",
        )

    tenant = db.execute(select(Tenant).where(Tenant.public_id == tid)).scalar_one_or_none()
    if tenant is None or not tenant.is_active:
        return PublicSignatureVerifyResponse(
            valid=False,
            status="invalid",
            is_official=False,
            is_legal=False,
            is_encrypted=True,
            verification_badge="TIDAK VALID / USAHA NONAKTIF",
            message="Usaha penerbit dokumen tidak ditemukan atau sudah tidak aktif di sistem.",
        )

    bid = str(data.get("bid") or "").strip()
    live_outlet_name: Optional[str] = (data.get("bn") or None)
    if bid:
        branch_row = db.execute(
            select(Branch).where(
                Branch.tenant_id == tid,
                Branch.public_id == bid,
            )
        ).scalar_one_or_none()
        if branch_row is not None:
            live_outlet_name = branch_row.name

    sig_stat = str(data.get("st") or "ready").strip()
    signer_name = str(data.get("sn") or "").strip() or "Pemilik / Owner"
    signer_role = str(data.get("sr") or "").strip() or "Pemilik / Owner"
    is_fallback = bool(data.get("fb", False))
    doc_type = str(data.get("dt") or "").strip() or None
    doc_type_label = _format_doc_type_label(doc_type)
    doc_number = str(data.get("dn") or "").strip() or None
    doc_date = str(data.get("dd") or "").strip() or None
    signed_at_wib = _format_wib_timestamp(data.get("iat"))
    business_name = (tenant.name or str(data.get("tn") or "")).strip() or "Usaha Niatra"

    if sig_stat == "missing_signature":
        return PublicSignatureVerifyResponse(
            valid=False,
            status="missing_signature",
            is_official=False,
            is_legal=False,
            is_encrypted=True,
            verification_badge="TANDA TANGAN BELUM DIATUR",
            message=(
                "QR terenkripsi dikenali, tetapi tanda tangan staf maupun Owner belum diatur "
                "pada menu Pengaturan usaha. Hubungi pemilik usaha untuk melengkapinya."
            ),
            signer_name=signer_name,
            signer_role_label=signer_role,
            is_fallback_owner=is_fallback,
            business_name=business_name,
            outlet_name=live_outlet_name or business_name,
            document_type=doc_type,
            document_type_label=doc_type_label,
            document_number=doc_number,
            document_date=doc_date,
            signed_at_wib=signed_at_wib,
        )

    role_note = (
        f" Menggunakan tanda tangan resmi {signer_role} sebagai fallback Owner."
        if is_fallback and "owner" in signer_role.lower()
        else ""
    )
    return PublicSignatureVerifyResponse(
        valid=True,
        status="valid",
        is_official=True,
        is_legal=True,
        is_encrypted=True,
        verification_badge="TANDA TANGAN RESMI & SAH (TERENKRIPSI)",
        message=(
            f"Terverifikasi: tanda tangan pada dokumen {doc_type_label} "
            f"({doc_number or '-'}) dari {business_name} bersifat RESMI (official), "
            f"sah/legal untuk transaksi usaha, dan terenkripsi aman.{role_note}"
        ),
        signer_name=signer_name,
        signer_role_label=signer_role,
        is_fallback_owner=is_fallback,
        business_name=business_name,
        outlet_name=live_outlet_name or business_name,
        document_type=doc_type,
        document_type_label=doc_type_label,
        document_number=doc_number,
        document_date=doc_date,
        signed_at_wib=signed_at_wib,
    )


def get_tenant_signature_overview(
    db: Session,
    *,
    tenant_id: str,
    current_user: User,
    branch_public_id: Optional[str] = None,
) -> SignatureOverviewResponse:
    """Ambil ringkasan status tanda tangan Owner & Staf per tenant/cabang beserta status missing_signature."""
    from app.services.pos_finance_helpers import resolve_signer_from_loaded

    tenant = db.execute(select(Tenant).where(Tenant.public_id == tenant_id)).scalar_one_or_none()
    if tenant is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Usaha / outlet tidak ditemukan.",
        )

    clean_branch = branch_public_id.strip() if branch_public_id and branch_public_id.strip() else None
    target_branch: Optional[Branch] = None
    if clean_branch:
        target_branch = db.execute(
            select(Branch).where(
                Branch.tenant_id == tenant_id,
                Branch.public_id == clean_branch,
            )
        ).scalar_one_or_none()
        if target_branch is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Cabang / outlet tidak ditemukan pada usaha Anda.",
            )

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

    branches = (
        db.execute(select(Branch).where(Branch.tenant_id == tenant_id))
        .scalars()
        .all()
    )
    branch_name_map = {b.public_id: b.name for b in branches}

    owner_resolved = resolve_signer_from_loaded(
        tenant_id=tenant_id,
        tenant=tenant,
        owner_user=owner_user,
        staff_user=None,
    )
    owner_configured = not bool(owner_resolved.get("missing_signature", False))

    users_stmt = (
        select(User)
        .where(
            User.tenant_id == tenant_id,
            User.is_active.is_(True),
        )
        .order_by(User.id.asc())
    )
    if target_branch is not None:
        users_stmt = users_stmt.where(User.branch_id == target_branch.public_id)
    members = db.execute(users_stmt).scalars().all()

    staff_items: List[SignatureStaffStatusItem] = []
    for member in members:
        has_own = bool((getattr(member, "signature_path", None) or "").strip())
        resolved = resolve_signer_from_loaded(
            tenant_id=tenant_id,
            tenant=tenant,
            owner_user=owner_user,
            staff_user=member,
        )
        sig_stat = str(resolved.get("signature_status") or "missing_signature")
        eff_source = (
            "staff"
            if has_own
            else ("fallback_owner" if sig_stat != "missing_signature" else "missing_signature")
        )
        staff_items.append(
            SignatureStaffStatusItem(
                user_public_id=member.public_id,
                full_name=member.full_name,
                role=member.role,
                role_label=str(resolved.get("signer_role_label") or member.role),
                branch_id=member.branch_id,
                branch_name=branch_name_map.get(member.branch_id or "", None),
                has_own_signature=has_own,
                signature_url=resolved.get("signature_url"),
                effective_source=eff_source,  # type: ignore[arg-type]
                signature_status=sig_stat,  # type: ignore[arg-type]
                missing_signature=bool(resolved.get("missing_signature", False)),
                signer_name=str(resolved.get("signer_name") or member.full_name),
                signer_role_label=str(resolved.get("signer_role_label") or "Pemilik / Owner"),
                is_fallback_owner=bool(resolved.get("is_fallback_owner", True)),
            )
        )

    eff_current_raw = resolve_signer_from_loaded(
        tenant_id=tenant_id,
        tenant=tenant,
        owner_user=owner_user,
        staff_user=current_user,
    )
    eff_current = SignerInfoResponse(**eff_current_raw)
    missing_global = not owner_configured and bool(eff_current.missing_signature)
    if missing_global:
        notice = (
            "Tanda tangan Owner maupun staf belum diatur. Silakan atur tanda tangan "
            "di menu Pengaturan agar dokumen cetak/PDF dilengkapi TTD sah & QR terenkripsi."
        )
    elif not owner_configured:
        notice = (
            "Tanda tangan default Owner masih kosong; disarankan mengaturnya di Pengaturan "
            "sebagai fallback resmi bila ada staf yang belum memiliki tanda tangan."
        )
    else:
        notice = (
            "Tanda tangan resmi siap digunakan. Staf tanpa tanda tangan pribadi "
            "otomatis memakai fallback tanda tangan Owner."
        )

    return SignatureOverviewResponse(
        tenant_name=tenant.name,
        branch_public_id=target_branch.public_id if target_branch else None,
        branch_name=target_branch.name if target_branch else None,
        owner_configured=owner_configured,
        owner_signer_name=str(owner_resolved.get("signer_name") or tenant.name),
        owner_signature_url=owner_resolved.get("signature_url"),
        missing_signature=missing_global,
        setup_notice=notice,
        effective_current_user=eff_current,
        staff_signatures=staff_items,
    )


def issue_signature_qr_token_for_document(
    db: Session,
    *,
    tenant_id: str,
    current_user: User,
    doc_type: str,
    doc_number: str,
    doc_public_id: Optional[str] = None,
    doc_date: Optional[str] = None,
    branch_public_id: Optional[str] = None,
    staff_user_public_id: Optional[str] = None,
) -> SignatureQrTokenResponse:
    """Terbitkan token QR terenkripsi + SignerInfo untuk dokumen tertentu pada tenant aktif."""
    from app.services.pos_finance_helpers import resolve_tenant_signer

    tenant = db.execute(select(Tenant).where(Tenant.public_id == tenant_id)).scalar_one_or_none()
    if tenant is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Usaha / outlet tidak ditemukan.",
        )

    branch_name: Optional[str] = None
    clean_branch = branch_public_id.strip() if branch_public_id and branch_public_id.strip() else None
    if clean_branch:
        branch_row = db.execute(
            select(Branch).where(Branch.tenant_id == tenant_id, Branch.public_id == clean_branch)
        ).scalar_one_or_none()
        if branch_row is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Cabang / outlet tidak ditemukan pada usaha Anda.",
            )
        branch_name = branch_row.name

    target_staff: Optional[User] = current_user
    if staff_user_public_id and staff_user_public_id.strip():
        target_staff = db.execute(
            select(User).where(
                User.tenant_id == tenant_id,
                User.public_id == staff_user_public_id.strip(),
            )
        ).scalar_one_or_none()
        if target_staff is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Pengguna / staf tidak ditemukan pada usaha Anda.",
            )

    signer_dict = resolve_tenant_signer(
        db,
        tenant_id,
        staff_user=target_staff,
        tenant=tenant,
        doc_type=doc_type,
        doc_number=doc_number,
        doc_public_id=doc_public_id,
        doc_date=doc_date,
        branch_id=clean_branch,
        branch_name=branch_name,
    )
    signer_resp = SignerInfoResponse(**signer_dict)
    return SignatureQrTokenResponse(
        qr_token=signer_resp.qr_token or "",
        qr_verify_url=signer_resp.qr_verify_url or "",
        signature_status=signer_resp.signature_status,
        missing_signature=signer_resp.missing_signature,
        signer_info=signer_resp,
    )
