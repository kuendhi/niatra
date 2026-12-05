import csv
import io
from decimal import Decimal
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy.orm import Session

from app.core.database import TenantScopedRepository, get_db
from app.middlewares.auth_guard import require_tenant_user
from app.models.branch import Branch
from app.models.core_operations import SalesTransaction
from app.models.koi_item import KoiItem
from app.models.pond_warehouse import PondWarehouse
from app.models.tenant_operation import (
    TenantMessageTemplate,
    TenantPackingFee,
    TenantShippingRate,
)
from app.models.user import User
from app.schemas.operations_schema import (
    ExportDataset,
    MessageTemplateResponse,
    MessageTemplateUpdateRequest,
    PackingFeeCreateRequest,
    PackingFeeResponse,
    PackingFeeUpdateRequest,
    ShippingRateCreateRequest,
    ShippingRateResponse,
    ShippingRateUpdateRequest,
    TemplateCode,
)
from app.services.audit_service import log_audit
from app.services.security_utils import utcnow

router = APIRouter(prefix="/api/v1/settings/operations", tags=["OperationsSettings"])

DEFAULT_MESSAGE_TEMPLATES: List[Dict[str, str]] = [
    {
        "template_code": "receipt_paid",
        "channel": "whatsapp",
        "title": "Nota Pembayaran Lunas",
        "subject": "Nota Pembayaran {{no_nota}} - {{nama_farm}}",
        "body_text": (
            "Halo {{nama_pelanggan}}, terima kasih telah berbelanja di {{nama_farm}}. "
            "Pembayaran nota {{no_nota}} sebesar {{total}} pada {{tanggal}} telah kami terima. "
            "Info kirim: {{info_kirim}}"
        ),
    },
    {
        "template_code": "debt_reminder",
        "channel": "whatsapp",
        "title": "Pengingat Tagihan / Tempo",
        "subject": "Pengingat Tagihan {{no_nota}} - {{nama_farm}}",
        "body_text": (
            "Halo {{nama_pelanggan}}, kami mengingatkan tagihan nota {{no_nota}} di {{nama_farm}} "
            "sebesar {{total}} (tanggal {{tanggal}}). Mohon konfirmasi jika sudah melakukan pembayaran."
        ),
    },
    {
        "template_code": "shipping_info",
        "channel": "whatsapp",
        "title": "Info Pengiriman & Resi Koi",
        "subject": "Update Pengiriman Koi {{no_nota}} - {{nama_farm}}",
        "body_text": (
            "Halo {{nama_pelanggan}}, paket ikan koi untuk nota {{no_nota}} dari {{nama_farm}} "
            "sudah berangkat pada {{tanggal}}. Detail pengiriman: {{info_kirim}}"
        ),
    },
    {
        "template_code": "order_confirm",
        "channel": "both",
        "title": "Konfirmasi Pesanan Baru",
        "subject": "Konfirmasi Pesanan {{no_nota}} - {{nama_farm}}",
        "body_text": (
            "Halo {{nama_pelanggan}}, pesanan Anda di {{nama_farm}} (No. {{no_nota}}) "
            "senilai {{total}} tanggal {{tanggal}} sedang kami siapkan. Info: {{info_kirim}}"
        ),
    },
]

TEMPLATE_ORDER: Dict[str, int] = {
    item["template_code"]: idx for idx, item in enumerate(DEFAULT_MESSAGE_TEMPLATES)
}


def _client_ip(request: Request) -> Optional[str]:
    forwarded = request.headers.get("X-Forwarded-For")
    if forwarded:
        return forwarded.split(",")[0].strip()[:45]
    return request.client.host[:45] if request.client else None


def _quantize_money(amount: Decimal) -> Decimal:
    return amount.quantize(Decimal("0.01"))


def _sanitize_csv_cell(value: Any) -> str:
    """Sanitasi sel CSV untuk mencegah CSV Formula Injection di Excel/Sheets."""
    if value is None:
        return ""
    text = str(value)
    if text and text[0] in ("=", "+", "-", "@", "\t", "\r"):
        return "'" + text
    return text


def _ensure_default_templates(db: Session, tenant_id: str) -> List[TenantMessageTemplate]:
    repo = TenantScopedRepository(db, TenantMessageTemplate, tenant_id)
    rows = db.execute(repo.base_query()).scalars().all()
    existing_codes = {row.template_code for row in rows}
    created_any = False

    for preset in DEFAULT_MESSAGE_TEMPLATES:
        if preset["template_code"] not in existing_codes:
            row = TenantMessageTemplate(
                tenant_id=tenant_id,
                template_code=preset["template_code"],
                channel=preset["channel"],
                title=preset["title"],
                subject=preset["subject"],
                body_text=preset["body_text"],
                is_active=True,
            )
            db.add(row)
            created_any = True

    if created_any:
        db.commit()
        rows = db.execute(repo.base_query()).scalars().all()

    return sorted(rows, key=lambda r: TEMPLATE_ORDER.get(r.template_code, 99))


# ==================== 1. TEMPLATE PESAN ====================


@router.get("/templates", response_model=List[MessageTemplateResponse])
def list_message_templates(
    current_user: User = Depends(require_tenant_user("owner", "branch_admin")),
    db: Session = Depends(get_db),
) -> List[MessageTemplateResponse]:
    rows = _ensure_default_templates(db, current_user.tenant_id or "")
    return [MessageTemplateResponse.model_validate(row) for row in rows]


@router.put("/templates/{template_code}", response_model=MessageTemplateResponse)
def update_message_template(
    template_code: TemplateCode,
    payload: MessageTemplateUpdateRequest,
    request: Request,
    current_user: User = Depends(require_tenant_user("owner", "branch_admin")),
    db: Session = Depends(get_db),
) -> MessageTemplateResponse:
    tenant_id = current_user.tenant_id or ""
    rows = _ensure_default_templates(db, tenant_id)
    row = next((r for r in rows if r.template_code == template_code), None)
    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Template tidak ditemukan.")

    before_data = {
        "channel": row.channel,
        "subject": row.subject,
        "is_active": row.is_active,
    }
    if payload.channel is not None:
        row.channel = payload.channel
    if payload.title is not None:
        row.title = payload.title.strip()
    if payload.subject is not None:
        row.subject = payload.subject.strip() or None
    row.body_text = payload.body_text.strip()
    if payload.is_active is not None:
        row.is_active = payload.is_active

    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=tenant_id,
        action="MESSAGE_TEMPLATE_UPDATE",
        entity_type="tenant_message_template",
        entity_public_id=row.public_id,
        before_data=before_data,
        after_data={
            "template_code": row.template_code,
            "channel": row.channel,
            "subject": row.subject,
            "is_active": row.is_active,
        },
        ip_address=_client_ip(request),
    )
    db.commit()
    db.refresh(row)
    return MessageTemplateResponse.model_validate(row)


# ==================== 2. EKSPEDISI KOI ====================


@router.get("/shipping", response_model=List[ShippingRateResponse])
def list_shipping_rates(
    current_user: User = Depends(require_tenant_user("owner", "branch_admin")),
    db: Session = Depends(get_db),
) -> List[ShippingRateResponse]:
    repo = TenantScopedRepository(db, TenantShippingRate, current_user.tenant_id or "")
    stmt = repo.base_query().order_by(
        TenantShippingRate.sort_order.asc(), TenantShippingRate.created_at.asc()
    )
    rows = db.execute(stmt).scalars().all()
    return [ShippingRateResponse.model_validate(row) for row in rows]


@router.post("/shipping", response_model=ShippingRateResponse, status_code=status.HTTP_201_CREATED)
def create_shipping_rate(
    payload: ShippingRateCreateRequest,
    request: Request,
    current_user: User = Depends(require_tenant_user("owner", "branch_admin")),
    db: Session = Depends(get_db),
) -> ShippingRateResponse:
    tenant_id = current_user.tenant_id or ""
    row = TenantShippingRate(
        tenant_id=tenant_id,
        method_type=payload.method_type,
        provider_name=payload.provider_name.strip(),
        region_note=payload.region_note.strip() if payload.region_note else None,
        base_fee=_quantize_money(payload.base_fee),
        is_active=payload.is_active,
        sort_order=payload.sort_order,
    )
    db.add(row)
    db.flush()

    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=tenant_id,
        action="SHIPPING_RATE_CREATE",
        entity_type="tenant_shipping_rate",
        entity_public_id=row.public_id,
        after_data={
            "method_type": row.method_type,
            "provider_name": row.provider_name,
            "base_fee": row.base_fee,
        },
        ip_address=_client_ip(request),
    )
    db.commit()
    db.refresh(row)
    return ShippingRateResponse.model_validate(row)


@router.put("/shipping/{public_id}", response_model=ShippingRateResponse)
def update_shipping_rate(
    public_id: str,
    payload: ShippingRateUpdateRequest,
    request: Request,
    current_user: User = Depends(require_tenant_user("owner", "branch_admin")),
    db: Session = Depends(get_db),
) -> ShippingRateResponse:
    tenant_id = current_user.tenant_id or ""
    repo = TenantScopedRepository(db, TenantShippingRate, tenant_id)
    row = repo.get_by_public_id(public_id)
    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Ekspedisi tidak ditemukan.")

    before_data = {
        "method_type": row.method_type,
        "provider_name": row.provider_name,
        "base_fee": row.base_fee,
        "is_active": row.is_active,
    }
    if payload.method_type is not None:
        row.method_type = payload.method_type
    if payload.provider_name is not None:
        row.provider_name = payload.provider_name.strip()
    if payload.region_note is not None:
        row.region_note = payload.region_note.strip() or None
    if payload.base_fee is not None:
        row.base_fee = _quantize_money(payload.base_fee)
    if payload.is_active is not None:
        row.is_active = payload.is_active
    if payload.sort_order is not None:
        row.sort_order = payload.sort_order

    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=tenant_id,
        action="SHIPPING_RATE_UPDATE",
        entity_type="tenant_shipping_rate",
        entity_public_id=row.public_id,
        before_data=before_data,
        after_data={
            "method_type": row.method_type,
            "provider_name": row.provider_name,
            "base_fee": row.base_fee,
            "is_active": row.is_active,
        },
        ip_address=_client_ip(request),
    )
    db.commit()
    db.refresh(row)
    return ShippingRateResponse.model_validate(row)


@router.delete("/shipping/{public_id}")
def delete_shipping_rate(
    public_id: str,
    request: Request,
    current_user: User = Depends(require_tenant_user("owner", "branch_admin")),
    db: Session = Depends(get_db),
) -> Dict[str, str]:
    tenant_id = current_user.tenant_id or ""
    repo = TenantScopedRepository(db, TenantShippingRate, tenant_id)
    row = repo.get_by_public_id(public_id)
    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Ekspedisi tidak ditemukan.")

    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=tenant_id,
        action="SHIPPING_RATE_DELETE",
        entity_type="tenant_shipping_rate",
        entity_public_id=row.public_id,
        before_data={"provider_name": row.provider_name, "base_fee": row.base_fee},
        ip_address=_client_ip(request),
    )
    db.delete(row)
    db.commit()
    return {"status": "ok"}


# ==================== 3. BIAYA PACKING STYROFOAM & OKSIGEN ====================


@router.get("/packing", response_model=List[PackingFeeResponse])
def list_packing_fees(
    current_user: User = Depends(require_tenant_user("owner", "branch_admin")),
    db: Session = Depends(get_db),
) -> List[PackingFeeResponse]:
    repo = TenantScopedRepository(db, TenantPackingFee, current_user.tenant_id or "")
    stmt = repo.base_query().order_by(
        TenantPackingFee.sort_order.asc(), TenantPackingFee.created_at.asc()
    )
    rows = db.execute(stmt).scalars().all()
    return [PackingFeeResponse.model_validate(row) for row in rows]


@router.post("/packing", response_model=PackingFeeResponse, status_code=status.HTTP_201_CREATED)
def create_packing_fee(
    payload: PackingFeeCreateRequest,
    request: Request,
    current_user: User = Depends(require_tenant_user("owner", "branch_admin")),
    db: Session = Depends(get_db),
) -> PackingFeeResponse:
    tenant_id = current_user.tenant_id or ""
    row = TenantPackingFee(
        tenant_id=tenant_id,
        pack_name=payload.pack_name.strip(),
        capacity_note=payload.capacity_note.strip() if payload.capacity_note else None,
        fee_amount=_quantize_money(payload.fee_amount),
        is_active=payload.is_active,
        sort_order=payload.sort_order,
    )
    db.add(row)
    db.flush()

    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=tenant_id,
        action="PACKING_FEE_CREATE",
        entity_type="tenant_packing_fee",
        entity_public_id=row.public_id,
        after_data={"pack_name": row.pack_name, "fee_amount": row.fee_amount},
        ip_address=_client_ip(request),
    )
    db.commit()
    db.refresh(row)
    return PackingFeeResponse.model_validate(row)


@router.put("/packing/{public_id}", response_model=PackingFeeResponse)
def update_packing_fee(
    public_id: str,
    payload: PackingFeeUpdateRequest,
    request: Request,
    current_user: User = Depends(require_tenant_user("owner", "branch_admin")),
    db: Session = Depends(get_db),
) -> PackingFeeResponse:
    tenant_id = current_user.tenant_id or ""
    repo = TenantScopedRepository(db, TenantPackingFee, tenant_id)
    row = repo.get_by_public_id(public_id)
    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Paket packing tidak ditemukan.")

    before_data = {
        "pack_name": row.pack_name,
        "fee_amount": row.fee_amount,
        "is_active": row.is_active,
    }
    if payload.pack_name is not None:
        row.pack_name = payload.pack_name.strip()
    if payload.capacity_note is not None:
        row.capacity_note = payload.capacity_note.strip() or None
    if payload.fee_amount is not None:
        row.fee_amount = _quantize_money(payload.fee_amount)
    if payload.is_active is not None:
        row.is_active = payload.is_active
    if payload.sort_order is not None:
        row.sort_order = payload.sort_order

    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=tenant_id,
        action="PACKING_FEE_UPDATE",
        entity_type="tenant_packing_fee",
        entity_public_id=row.public_id,
        before_data=before_data,
        after_data={
            "pack_name": row.pack_name,
            "fee_amount": row.fee_amount,
            "is_active": row.is_active,
        },
        ip_address=_client_ip(request),
    )
    db.commit()
    db.refresh(row)
    return PackingFeeResponse.model_validate(row)


@router.delete("/packing/{public_id}")
def delete_packing_fee(
    public_id: str,
    request: Request,
    current_user: User = Depends(require_tenant_user("owner", "branch_admin")),
    db: Session = Depends(get_db),
) -> Dict[str, str]:
    tenant_id = current_user.tenant_id or ""
    repo = TenantScopedRepository(db, TenantPackingFee, tenant_id)
    row = repo.get_by_public_id(public_id)
    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Paket packing tidak ditemukan.")

    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=tenant_id,
        action="PACKING_FEE_DELETE",
        entity_type="tenant_packing_fee",
        entity_public_id=row.public_id,
        before_data={"pack_name": row.pack_name, "fee_amount": row.fee_amount},
        ip_address=_client_ip(request),
    )
    db.delete(row)
    db.commit()
    return {"status": "ok"}


# ==================== 4. BACKUP & EKSPOR CSV MANDIRI (OWNER ONLY) ====================


@router.get("/export/{dataset}")
def export_tenant_dataset_csv(
    dataset: ExportDataset,
    request: Request,
    current_user: User = Depends(require_tenant_user("owner")),
    db: Session = Depends(get_db),
) -> Response:
    tenant_id = current_user.tenant_id or ""
    output = io.StringIO()
    writer = csv.writer(output)
    exported_rows = 0

    def write_safe_row(cells: List[Any]) -> None:
        writer.writerow([_sanitize_csv_cell(cell) for cell in cells])

    if dataset == "koi":
        write_safe_row(
            [
                "SKU",
                "Nama Koi",
                "Varietas",
                "Ukuran (cm)",
                "Gender",
                "Harga Modal (Rp)",
                "Harga Jual (Rp)",
                "Harga Promo (Rp)",
                "Stok",
                "Status",
                "Tampil Online",
            ]
        )
        koi_repo = TenantScopedRepository(db, KoiItem, tenant_id)
        items = db.execute(
            koi_repo.base_query()
            .where(KoiItem.deleted_at.is_(None))
            .order_by(KoiItem.created_at.desc())
        ).scalars().all()
        for item in items:
            write_safe_row(
                [
                    item.sku,
                    item.name,
                    item.variety,
                    str(item.size_cm),
                    item.gender,
                    str(item.cost_price),
                    str(item.sell_price),
                    str(item.promo_price) if item.promo_price is not None else "",
                    item.stock_qty,
                    item.status,
                    "YA" if item.is_listed_online else "TIDAK",
                ]
            )
            exported_rows += 1

    elif dataset == "branches_ponds":
        write_safe_row(
            [
                "Kategori",
                "Cabang",
                "Nama Unit",
                "Tipe Unit",
                "Alamat / Kapasitas",
                "Telepon / Catatan",
                "Status",
            ]
        )
        branch_repo = TenantScopedRepository(db, Branch, tenant_id)
        branches = db.execute(
            branch_repo.base_query().order_by(Branch.is_main.desc(), Branch.created_at.asc())
        ).scalars().all()
        branch_names = {b.public_id: b.name for b in branches}

        for b in branches:
            write_safe_row(
                [
                    "CABANG",
                    b.name,
                    b.name,
                    "PUSAT" if b.is_main else "CABANG",
                    b.address or "",
                    b.phone or "",
                    "AKTIF" if b.is_active else "NONAKTIF",
                ]
            )
            exported_rows += 1

        pond_repo = TenantScopedRepository(db, PondWarehouse, tenant_id)
        ponds = db.execute(
            pond_repo.base_query().order_by(PondWarehouse.created_at.asc())
        ).scalars().all()
        for p in ponds:
            write_safe_row(
                [
                    "KOLAM/GUDANG",
                    branch_names.get(p.branch_id, ""),
                    p.name,
                    p.type,
                    p.capacity_info or "",
                    p.notes or "",
                    p.status,
                ]
            )
            exported_rows += 1

    elif dataset == "shipping_packing":
        write_safe_row(
            [
                "Kategori",
                "Jenis / Metode",
                "Nama Layanan / Paket",
                "Wilayah / Kapasitas",
                "Tarif / Biaya (Rp)",
                "Status",
            ]
        )
        ship_repo = TenantScopedRepository(db, TenantShippingRate, tenant_id)
        ships = db.execute(
            ship_repo.base_query().order_by(TenantShippingRate.sort_order.asc())
        ).scalars().all()
        for s in ships:
            write_safe_row(
                [
                    "EKSPEDISI",
                    s.method_type,
                    s.provider_name,
                    s.region_note or "",
                    str(s.base_fee),
                    "AKTIF" if s.is_active else "NONAKTIF",
                ]
            )
            exported_rows += 1

        pack_repo = TenantScopedRepository(db, TenantPackingFee, tenant_id)
        packs = db.execute(
            pack_repo.base_query().order_by(TenantPackingFee.sort_order.asc())
        ).scalars().all()
        for pk in packs:
            write_safe_row(
                [
                    "PACKING",
                    "BOX_OKSIGEN",
                    pk.pack_name,
                    pk.capacity_note or "",
                    str(pk.fee_amount),
                    "AKTIF" if pk.is_active else "NONAKTIF",
                ]
            )
            exported_rows += 1

    elif dataset == "transactions":
        write_safe_row(
            [
                "No Nota",
                "Tanggal",
                "Nama Pelanggan",
                "Metode Pembayaran",
                "DPP Kena Pajak (Rp)",
                "Titipan Ongkir (Rp)",
                "PPN (Rp)",
                "Total (Rp)",
                "Status Pembayaran",
                "Catatan",
            ]
        )
        sales_repo = TenantScopedRepository(db, SalesTransaction, tenant_id)
        sales = (
            db.execute(
                sales_repo.base_query().order_by(
                    SalesTransaction.sale_date.desc(), SalesTransaction.id.desc()
                )
            )
            .scalars()
            .all()
        )
        for s in sales:
            write_safe_row(
                [
                    s.invoice_number,
                    s.sale_date.strftime("%Y-%m-%d %H:%M"),
                    s.customer_name,
                    s.payment_method,
                    str(s.dpp_amount),
                    str(s.shipping_fee),
                    str(s.tax_amount),
                    str(s.grand_total),
                    s.payment_status,
                    s.notes or "",
                ]
            )
            exported_rows += 1

    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=tenant_id,
        action="BACKUP_CSV_EXPORT",
        entity_type="export",
        entity_public_id=dataset,
        after_data={"dataset": dataset, "row_count": exported_rows},
        ip_address=_client_ip(request),
    )
    db.commit()

    date_suffix = utcnow().strftime("%Y%m%d")
    csv_bytes = ("\ufeff" + output.getvalue()).encode("utf-8")
    return Response(
        content=csv_bytes,
        media_type="text/csv; charset=utf-8",
        headers={
            "Content-Disposition": f'attachment; filename="niatra_{dataset}_{date_suffix}.csv"'
        },
    )
