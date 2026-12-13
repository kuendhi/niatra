import json
from datetime import date
from decimal import Decimal, ROUND_HALF_UP
from typing import Any, Dict, List, Optional

from fastapi import HTTPException, status
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, selectinload

from app.models.branch import Branch
from app.models.proposal import Proposal, ProposalItem
from app.models.tenant import Tenant
from app.models.user import User
from app.schemas.auth_schema import SignerInfoResponse
from app.schemas.proposal_schema import (
    MONEY_QUANT,
    ProposalAiGeneratePayload,
    ProposalAiNarrativeResponse,
    ProposalItemIn,
    ProposalItemResponse,
    ProposalListResponse,
    ProposalResponse,
    ProposalSavePayload,
    ProposalSyncSummary,
)
from app.services.accounting_service import ZERO_MONEY, to_decimal
from app.services.ai_recap_service import (
    _call_external_llm,
    _extract_json_dict,
    resolve_tenant_ai_credentials,
)
from app.services.audit_service import log_audit
from app.services.auto_item_registry_service import ensure_transaction_item_registered
from app.services.inventory_service import get_or_create_default_warehouse
from app.services.pos_finance_helpers import (
    load_tenant_signer_context,
    resolve_signer_from_loaded,
    resolve_tenant_branch,
    resolve_tenant_branch_optional,
    resolve_tenant_signer,
)
from app.services.security_utils import ensure_utc, utcnow, wib_today


def _q2(value: Decimal) -> Decimal:
    return value.quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)


def _format_rupiah_id(amount: Decimal) -> str:
    whole = _q2(amount).quantize(Decimal("1"), rounding=ROUND_HALF_UP)
    return f"Rp {whole:,}".replace(",", ".")


def _clean_opt_text(value: Optional[str], max_len: int) -> Optional[str]:
    if value is None:
        return None
    cleaned = str(value).strip()[:max_len]
    return cleaned or None


def _normalize_reasons(reasons: List[str]) -> List[str]:
    out: List[str] = []
    for raw in reasons or []:
        cleaned = " ".join(str(raw or "").strip().split())[:400]
        if cleaned and cleaned not in out:
            out.append(cleaned)
        if len(out) >= 10:
            break
    return out


def _decode_reasons_json(raw_json: Optional[str]) -> List[str]:
    if not raw_json:
        return []
    try:
        parsed = json.loads(raw_json)
        if isinstance(parsed, list):
            return _normalize_reasons([str(x) for x in parsed])
    except Exception:
        pass
    return []


def _next_proposal_no(db: Session, tenant_id: str, prop_date: date) -> str:
    prefix = f"PRP-{prop_date.strftime('%Y%m%d')}-"
    existing_nos = db.execute(
        select(Proposal.proposal_no).where(
            Proposal.tenant_id == tenant_id,
            Proposal.proposal_no.like(f"{prefix}%"),
        )
    ).scalars().all()
    max_seq = 0
    for code in existing_nos:
        tail = str(code)[len(prefix) :]
        if tail.isdigit():
            val = int(tail)
            if val > max_seq:
                max_seq = val
    return f"{prefix}{max_seq + 1:04d}"


VALID_PROPOSAL_PDF_TEMPLATES = (
    "brosur_ilustrasi",
    "kedinasan",
    "masyarakat_umum",
    "informal",
)


def _normalize_pdf_template(raw: Optional[str]) -> str:
    val = str(raw or "").strip().lower()
    return val if val in VALID_PROPOSAL_PDF_TEMPLATES else "brosur_ilustrasi"


def _serialize_proposal(
    prop: Proposal,
    *,
    branch_name: Optional[str] = None,
    sync_summary: Optional[ProposalSyncSummary] = None,
    signer_info: Optional[Dict[str, Any]] = None,
) -> ProposalResponse:
    valid_statuses = ("draft", "sent", "accepted", "archived")
    prop_status = prop.status if prop.status in valid_statuses else "draft"
    prop_template = _normalize_pdf_template(getattr(prop, "pdf_template", None))
    return ProposalResponse(
        public_id=prop.public_id,
        branch_id=prop.branch_id,
        branch_name=branch_name,
        proposal_no=prop.proposal_no,
        title=prop.title,
        recipient_name=prop.recipient_name,
        recipient_company=prop.recipient_company,
        recipient_whatsapp=prop.recipient_whatsapp,
        proposal_date=prop.proposal_date,
        valid_until=prop.valid_until,
        status=prop_status,  # type: ignore[arg-type]
        pdf_template=prop_template,  # type: ignore[arg-type]
        why_text=prop.why_text,
        how_text=prop.how_text,
        what_text=prop.what_text,
        illustration_summary=prop.illustration_summary,
        acceptance_reasons=_decode_reasons_json(prop.acceptance_reasons_json),
        closing_notes=prop.closing_notes,
        total_amount=_q2(to_decimal(prop.total_amount)),
        ai_generated_at=ensure_utc(prop.ai_generated_at) if prop.ai_generated_at else None,
        last_autosaved_at=(
            ensure_utc(prop.last_autosaved_at) if prop.last_autosaved_at else None
        ),
        created_at=ensure_utc(prop.created_at) or utcnow(),
        items=[
            ProposalItemResponse(
                id=it.id,
                item_type=it.item_type if it.item_type in ("goods", "service") else "goods",  # type: ignore[arg-type]
                master_item_public_id=it.master_item_public_id,
                item_name=it.item_name,
                description=it.description,
                qty=_q2(to_decimal(it.qty)),
                unit=it.unit,
                unit_price=_q2(to_decimal(it.unit_price)),
                subtotal=_q2(to_decimal(it.subtotal)),
                sync_status=it.sync_status,
            )
            for it in (prop.items or [])
        ],
        sync_summary=sync_summary or ProposalSyncSummary(),
        signer_info=SignerInfoResponse(**signer_info) if signer_info else None,
    )


def _build_and_sync_proposal_items(
    db: Session,
    *,
    tenant_id: str,
    branch_id: str,
    proposal_public_id: str,
    items_in: List[ProposalItemIn],
) -> Dict[str, Any]:
    """
    Bangun item proposal (Decimal 18,2) sekaligus auto-sync item barang baru
    ke MasterItem pusat & gudang outlet/vendor (stok awal 0, tanpa efek mutasi SAK).
    """
    target_wh = get_or_create_default_warehouse(db, tenant_id, branch_id)
    built_items: List[ProposalItem] = []
    total_amount = ZERO_MONEY
    master_created_count = 0
    warehouse_registered_count = 0
    synced_names: List[str] = []

    for item_in in items_in:
        qty_dec = _q2(to_decimal(item_in.qty))
        price_dec = _q2(to_decimal(item_in.unit_price))
        sub_dec = _q2(qty_dec * price_dec)
        total_amount = _q2(total_amount + sub_dec)
        clean_name = item_in.item_name.strip()[:150]
        clean_unit = item_in.unit.strip()[:30] or "unit"

        master_public_id: Optional[str] = None
        sync_status = "service_only"
        canonical_name = clean_name

        if item_in.item_type == "goods":
            reg = ensure_transaction_item_registered(
                db,
                tenant_id=tenant_id,
                branch_id=branch_id,
                item_name=clean_name,
                category="Penawaran Barang",
                unit_label=clean_unit,
                cost_price=ZERO_MONEY,
                sell_price=price_dec,
                source_tag="auto_proposal",
                warehouse=target_wh,
                warehouse_movement_handled=False,
                reference_type="proposal_sync",
                reference_id=proposal_public_id,
                qty=0,
                is_listed_online=False,
            )
            master_row = reg.get("master_item")
            if master_row is not None:
                master_public_id = master_row.public_id
            canonical_name = str(reg.get("canonical_name") or clean_name)[:150]
            if reg.get("master_created"):
                master_created_count += 1
            if reg.get("warehouse_created"):
                warehouse_registered_count += 1
            if reg.get("master_created") or reg.get("warehouse_created"):
                if canonical_name not in synced_names:
                    synced_names.append(canonical_name)
                sync_status = "newly_synced"
            else:
                sync_status = "existing_synced"

        built_items.append(
            ProposalItem(
                tenant_id=tenant_id,
                branch_id=branch_id,
                item_type=item_in.item_type,
                master_item_public_id=master_public_id,
                item_name=canonical_name,
                description=_clean_opt_text(item_in.description, 600),
                qty=qty_dec,
                unit=clean_unit,
                unit_price=price_dec,
                subtotal=sub_dec,
                sync_status=sync_status,
            )
        )

    return {
        "items": built_items,
        "total_amount": _q2(total_amount),
        "sync_summary": ProposalSyncSummary(
            master_created_count=master_created_count,
            warehouse_registered_count=warehouse_registered_count,
            synced_item_names=synced_names,
        ),
    }


def list_proposals(
    db: Session,
    *,
    tenant_id: str,
    current_user: User,
    branch_id: Optional[str] = None,
    q: Optional[str] = None,
    status_filter: Optional[str] = None,
    page: int = 1,
    per_page: int = 10,
) -> ProposalListResponse:
    safe_page = max(1, int(page))
    safe_per_page = max(1, min(int(per_page), 50))

    stmt = (
        select(Proposal)
        .options(selectinload(Proposal.items))
        .where(Proposal.tenant_id == tenant_id)
    )
    count_stmt = select(func.count(Proposal.id)).where(Proposal.tenant_id == tenant_id)

    if branch_id:
        branch = resolve_tenant_branch(db, tenant_id, current_user, branch_id)
        stmt = stmt.where(Proposal.branch_id == branch.public_id)
        count_stmt = count_stmt.where(Proposal.branch_id == branch.public_id)

    if status_filter and status_filter in ("draft", "sent", "accepted", "archived"):
        stmt = stmt.where(Proposal.status == status_filter)
        count_stmt = count_stmt.where(Proposal.status == status_filter)

    if q and q.strip():
        kw = f"%{q.strip()}%"
        cond = or_(
            Proposal.proposal_no.ilike(kw),
            Proposal.title.ilike(kw),
            Proposal.recipient_name.ilike(kw),
            Proposal.recipient_company.ilike(kw),
        )
        stmt = stmt.where(cond)
        count_stmt = count_stmt.where(cond)

    total_count = int(db.execute(count_stmt).scalar() or 0)
    total_pages = max(1, (total_count + safe_per_page - 1) // safe_per_page)
    offset = (safe_page - 1) * safe_per_page

    rows = (
        db.execute(
            stmt.order_by(Proposal.updated_at.desc(), Proposal.id.desc())
            .offset(offset)
            .limit(safe_per_page)
        )
        .scalars()
        .all()
    )

    user_ids = [int(row.created_by) for row in rows if row.created_by is not None]
    signer_ctx = load_tenant_signer_context(db, tenant_id, user_ids)
    branch_rows = (
        db.execute(select(Branch).where(Branch.tenant_id == tenant_id)).scalars().all()
    )
    branch_map = {b.public_id: b.name for b in branch_rows}
    user_map = signer_ctx.get("user_map", {})
    serialized = [
        _serialize_proposal(
            row,
            branch_name=branch_map.get(row.branch_id or ""),
            signer_info=resolve_signer_from_loaded(
                tenant_id=tenant_id,
                tenant=signer_ctx.get("tenant"),
                owner_user=signer_ctx.get("owner_user"),
                staff_user=user_map.get(row.created_by) if row.created_by else None,
                doc_type="proposal",
                doc_public_id=row.public_id,
                doc_number=row.proposal_no,
                doc_date=row.proposal_date.isoformat() if row.proposal_date else wib_today().isoformat(),
                branch_id=row.branch_id,
                branch_name=branch_map.get(row.branch_id or ""),
            ),
        )
        for row in rows
    ]
    return ProposalListResponse(
        items=serialized,
        total_count=total_count,
        page=safe_page,
        per_page=safe_per_page,
        total_pages=total_pages,
    )


def create_proposal(
    db: Session,
    *,
    tenant_id: str,
    current_user: User,
    payload: ProposalSavePayload,
    ip_address: Optional[str] = None,
) -> ProposalResponse:
    branch = resolve_tenant_branch(db, tenant_id, current_user, payload.branch_id)
    prop_date = payload.proposal_date or wib_today()
    now_ts = utcnow()
    proposal_no = _next_proposal_no(db, tenant_id, prop_date)
    clean_reasons = _normalize_reasons(payload.acceptance_reasons)

    prop = Proposal(
        tenant_id=tenant_id,
        branch_id=branch.public_id,
        proposal_no=proposal_no,
        title=payload.title.strip()[:200] or "Draf Proposal Penawaran",
        recipient_name=_clean_opt_text(payload.recipient_name, 120),
        recipient_company=_clean_opt_text(payload.recipient_company, 150),
        recipient_whatsapp=_clean_opt_text(payload.recipient_whatsapp, 30),
        proposal_date=prop_date,
        valid_until=payload.valid_until,
        status=payload.status,
        pdf_template=_normalize_pdf_template(payload.pdf_template),
        why_text=_clean_opt_text(payload.why_text, 4000),
        how_text=_clean_opt_text(payload.how_text, 4000),
        what_text=_clean_opt_text(payload.what_text, 4000),
        illustration_summary=_clean_opt_text(payload.illustration_summary, 4000),
        acceptance_reasons_json=json.dumps(clean_reasons, ensure_ascii=False),
        closing_notes=_clean_opt_text(payload.closing_notes, 2000),
        total_amount=ZERO_MONEY,
        ai_generated_at=now_ts if payload.mark_ai_generated else None,
        last_autosaved_at=now_ts,
        created_by=current_user.id,
    )
    db.add(prop)
    db.flush()

    synced_bundle = _build_and_sync_proposal_items(
        db,
        tenant_id=tenant_id,
        branch_id=branch.public_id,
        proposal_public_id=prop.public_id,
        items_in=payload.items,
    )
    prop.items = synced_bundle["items"]
    prop.total_amount = synced_bundle["total_amount"]
    db.flush()

    sync_summary: ProposalSyncSummary = synced_bundle["sync_summary"]
    log_audit(
        db,
        tenant_id=tenant_id,
        action="proposal_created",
        entity_type="proposal",
        entity_public_id=prop.public_id,
        user_id=current_user.id,
        ip_address=ip_address,
        after_data={
            "proposal_no": prop.proposal_no,
            "branch_id": prop.branch_id,
            "pdf_template": prop.pdf_template,
            "total_amount": str(prop.total_amount),
            "items_count": len(prop.items),
            "master_created_count": sync_summary.master_created_count,
            "warehouse_registered_count": sync_summary.warehouse_registered_count,
        },
    )
    db.commit()
    db.refresh(prop)

    signer_info = resolve_tenant_signer(
        db,
        tenant_id,
        branch_id=prop.branch_id,
        branch_name=branch.name,
        staff_user_id=prop.created_by,
        doc_type="proposal",
        doc_public_id=prop.public_id,
        doc_number=prop.proposal_no,
        doc_date=prop.proposal_date.isoformat(),
    )
    return _serialize_proposal(
        prop,
        branch_name=branch.name,
        sync_summary=sync_summary,
        signer_info=signer_info,
    )


def get_proposal_detail(
    db: Session,
    *,
    tenant_id: str,
    public_id: str,
) -> ProposalResponse:
    prop = db.execute(
        select(Proposal)
        .options(selectinload(Proposal.items))
        .where(
            Proposal.tenant_id == tenant_id,
            Proposal.public_id == public_id,
        )
    ).scalar_one_or_none()
    if prop is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Dokumen proposal tidak ditemukan.",
        )

    branch_name: Optional[str] = None
    if prop.branch_id:
        branch_obj = db.execute(
            select(Branch).where(Branch.tenant_id == tenant_id, Branch.public_id == prop.branch_id)
        ).scalar_one_or_none()
        branch_name = branch_obj.name if branch_obj is not None else None

    signer_info = resolve_tenant_signer(
        db,
        tenant_id,
        branch_id=prop.branch_id,
        branch_name=branch_name,
        staff_user_id=prop.created_by,
        doc_type="proposal",
        doc_public_id=prop.public_id,
        doc_number=prop.proposal_no,
        doc_date=prop.proposal_date.isoformat(),
    )
    return _serialize_proposal(
        prop,
        branch_name=branch_name,
        signer_info=signer_info,
    )


def update_proposal(
    db: Session,
    *,
    tenant_id: str,
    current_user: User,
    public_id: str,
    payload: ProposalSavePayload,
    ip_address: Optional[str] = None,
) -> ProposalResponse:
    prop = db.execute(
        select(Proposal)
        .options(selectinload(Proposal.items))
        .where(
            Proposal.tenant_id == tenant_id,
            Proposal.public_id == public_id,
        )
    ).scalar_one_or_none()
    if prop is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Dokumen proposal tidak ditemukan.",
        )

    before_snapshot = {
        "title": prop.title,
        "status": prop.status,
        "total_amount": str(prop.total_amount),
        "items_count": len(prop.items or []),
    }

    requested_branch_id = payload.branch_id.strip() if payload.branch_id else None
    if requested_branch_id:
        target_branch = resolve_tenant_branch(
            db, tenant_id, current_user, requested_branch_id
        )
    else:
        target_branch = resolve_tenant_branch_optional(
            db, tenant_id, current_user, prop.branch_id
        )
        if target_branch is None:
            target_branch = resolve_tenant_branch(db, tenant_id, current_user, None)
    now_ts = utcnow()
    clean_reasons = _normalize_reasons(payload.acceptance_reasons)

    prop.branch_id = target_branch.public_id
    prop.title = payload.title.strip()[:200] or prop.title
    prop.recipient_name = _clean_opt_text(payload.recipient_name, 120)
    prop.recipient_company = _clean_opt_text(payload.recipient_company, 150)
    prop.recipient_whatsapp = _clean_opt_text(payload.recipient_whatsapp, 30)
    if payload.proposal_date is not None:
        prop.proposal_date = payload.proposal_date
    prop.valid_until = payload.valid_until
    prop.status = payload.status
    prop.pdf_template = _normalize_pdf_template(payload.pdf_template)
    prop.why_text = _clean_opt_text(payload.why_text, 4000)
    prop.how_text = _clean_opt_text(payload.how_text, 4000)
    prop.what_text = _clean_opt_text(payload.what_text, 4000)
    prop.illustration_summary = _clean_opt_text(payload.illustration_summary, 4000)
    prop.acceptance_reasons_json = json.dumps(clean_reasons, ensure_ascii=False)
    prop.closing_notes = _clean_opt_text(payload.closing_notes, 2000)
    prop.last_autosaved_at = now_ts
    if payload.mark_ai_generated:
        prop.ai_generated_at = now_ts

    prop.items.clear()
    db.flush()

    synced_bundle = _build_and_sync_proposal_items(
        db,
        tenant_id=tenant_id,
        branch_id=target_branch.public_id,
        proposal_public_id=prop.public_id,
        items_in=payload.items,
    )
    for new_item in synced_bundle["items"]:
        prop.items.append(new_item)
    prop.total_amount = synced_bundle["total_amount"]
    db.flush()

    sync_summary: ProposalSyncSummary = synced_bundle["sync_summary"]
    log_audit(
        db,
        tenant_id=tenant_id,
        action="proposal_updated",
        entity_type="proposal",
        entity_public_id=prop.public_id,
        user_id=current_user.id,
        ip_address=ip_address,
        before_data=before_snapshot,
        after_data={
            "title": prop.title,
            "status": prop.status,
            "pdf_template": prop.pdf_template,
            "total_amount": str(prop.total_amount),
            "items_count": len(prop.items),
            "master_created_count": sync_summary.master_created_count,
            "warehouse_registered_count": sync_summary.warehouse_registered_count,
        },
    )
    db.commit()
    db.refresh(prop)

    signer_info = resolve_tenant_signer(
        db,
        tenant_id,
        branch_id=prop.branch_id,
        branch_name=target_branch.name,
        staff_user_id=prop.created_by,
        doc_type="proposal",
        doc_public_id=prop.public_id,
        doc_number=prop.proposal_no,
        doc_date=prop.proposal_date.isoformat(),
    )
    return _serialize_proposal(
        prop,
        branch_name=target_branch.name,
        sync_summary=sync_summary,
        signer_info=signer_info,
    )


def delete_proposal(
    db: Session,
    *,
    tenant_id: str,
    current_user: User,
    public_id: str,
    ip_address: Optional[str] = None,
) -> None:
    prop = db.execute(
        select(Proposal).where(
            Proposal.tenant_id == tenant_id,
            Proposal.public_id == public_id,
        )
    ).scalar_one_or_none()
    if prop is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Dokumen proposal tidak ditemukan.",
        )

    before_snapshot = {
        "proposal_no": prop.proposal_no,
        "title": prop.title,
        "total_amount": str(prop.total_amount),
    }
    db.delete(prop)
    log_audit(
        db,
        tenant_id=tenant_id,
        action="proposal_deleted",
        entity_type="proposal",
        entity_public_id=public_id,
        user_id=current_user.id,
        ip_address=ip_address,
        before_data=before_snapshot,
    )
    db.commit()


def _build_proposal_deterministic_narrative(
    *,
    tenant_name: str,
    branch_name: str,
    payload: ProposalAiGeneratePayload,
) -> Dict[str, Any]:
    target_label = (
        payload.recipient_company
        or payload.recipient_name
        or "Bapak/Ibu Penerima Tawaran"
    ).strip()
    goods_items = [it for it in payload.items if it.item_type == "goods"]
    service_items = [it for it in payload.items if it.item_type == "service"]

    grand_total = ZERO_MONEY
    line_summaries: List[str] = []
    for it in payload.items:
        q = _q2(to_decimal(it.qty))
        p = _q2(to_decimal(it.unit_price))
        sub = _q2(q * p)
        grand_total = _q2(grand_total + sub)
        q_str = str(int(q)) if q == q.to_integral_value() else str(q)
        kind_lbl = "Barang" if it.item_type == "goods" else "Jasa"
        line_summaries.append(
            f"{it.item_name} ({kind_lbl}, {q_str} {it.unit}, {_format_rupiah_id(sub)})"
        )

    all_names = ", ".join([it.item_name for it in payload.items[:6]]) or "paket pengadaan & layanan usaha"
    why_text = (
        f"Proposal '{payload.title}' disusun khusus bagi {target_label} untuk menjawab kebutuhan "
        f"pengadaan dan dukungan {all_names} secara terukur, rapi, dan tepat waktu tanpa proses berbelit."
    )
    if payload.context_notes:
        why_text += f" Fokus utama: {payload.context_notes.strip()}."

    how_parts: List[str] = [f"Pelaksanaan ditangani langsung oleh {tenant_name} ({branch_name})."]
    if goods_items:
        goods_names = ", ".join(it.item_name for it in goods_items[:4])
        how_parts.append(
            f"Untuk item barang ({goods_names}), seluruh stok disiapkan, diperiksa kelayakannya, "
            f"dan dikirim sesuai jadwal yang disepakati."
        )
    if service_items:
        svc_names = ", ".join(it.item_name for it in service_items[:4])
        how_parts.append(
            f"Untuk item jasa ({svc_names}), tim lapangan mendampingi pengerjaan dari awal sampai serah terima selesai."
        )
    how_text = " ".join(how_parts)

    if line_summaries:
        what_text = (
            f"Melalui penawaran ini, {target_label} akan menerima rincian paket senilai total "
            f"{_format_rupiah_id(grand_total)} meliputi: " + "; ".join(line_summaries[:8]) + "."
        )
    else:
        what_text = (
            f"Penawaran ini mencakup paket pengadaan barang dan layanan pendampingan dari {tenant_name} "
            f"yang dapat disesuaikan kebutuhannya."
        )

    if goods_items and service_items:
        illustration = (
            f"Ilustrasi singkat: {target_label} memperoleh {len(goods_items)} jenis barang siap pakai "
            f"({', '.join(i.item_name for i in goods_items[:3])}) sekaligus {len(service_items)} layanan "
            f"pengerjaan/pendampingan ({', '.join(i.item_name for i in service_items[:3])}) dalam satu paket terpadu."
        )
    elif goods_items:
        illustration = (
            f"Ilustrasi singkat: Paket pengadaan berisi {len(goods_items)} item barang terukur "
            f"({', '.join(i.item_name for i in goods_items[:4])}) dengan rincian jumlah dan harga yang transparan."
        )
    elif service_items:
        illustration = (
            f"Ilustrasi singkat: Paket layanan jasa meliputi {len(service_items)} pekerjaan utama "
            f"({', '.join(i.item_name for i in service_items[:4])}) hingga siap digunakan oleh {target_label}."
        )
    else:
        illustration = (
            f"Ilustrasi singkat: Penawaran fleksibel dari {tenant_name} yang menyatukan kebutuhan barang dan jasa dalam satu nota penawaran jelas."
        )

    reasons: List[str] = [
        f"Kebutuhan {all_names} ditangani dalam satu pintu oleh {tenant_name} sehingga lebih hemat waktu koordinasi."
    ]
    if grand_total > ZERO_MONEY:
        reasons.append(
            f"Total nilai penawaran ({_format_rupiah_id(grand_total)}) sudah dirinci per jumlah & satuan secara jelas tanpa biaya tersembunyi."
        )
    if goods_items and service_items:
        reasons.append(
            f"Kombinasi barang ({goods_items[0].item_name}) dan jasa ({service_items[0].item_name}) memastikan hasil langsung terpasang/berjalan siap pakai."
        )
    elif goods_items:
        reasons.append(
            f"Spesifikasi item barang seperti {goods_items[0].item_name} tercatat jelas sehingga memudahkan pemeriksaan saat barang diterima."
        )
    elif service_items:
        reasons.append(
            f"Pekerjaan jasa {service_items[0].item_name} memiliki ruang lingkup terarah hingga serah terima hasil."
        )
    reasons.append(
        "Didukung nota resmi dan pencatatan digital Niatra yang memudahkan administrasi penerima tawaran."
    )

    return {
        "why_text": why_text,
        "how_text": how_text,
        "what_text": what_text,
        "illustration_summary": illustration,
        "acceptance_reasons": reasons[:5],
    }


def _build_proposal_llm_prompt(
    *,
    tenant_name: str,
    branch_name: str,
    payload: ProposalAiGeneratePayload,
) -> str:
    items_summary = []
    grand_total = ZERO_MONEY
    for it in payload.items:
        q = _q2(to_decimal(it.qty))
        p = _q2(to_decimal(it.unit_price))
        sub = _q2(q * p)
        grand_total = _q2(grand_total + sub)
        items_summary.append(
            {
                "jenis": "Barang" if it.item_type == "goods" else "Jasa",
                "nama": it.item_name,
                "jumlah": str(q),
                "satuan": it.unit,
                "harga_satuan": _format_rupiah_id(p),
                "subtotal": _format_rupiah_id(sub),
                "keterangan": it.description or "",
            }
        )

    context_json = json.dumps(
        {
            "pengirim_usaha": tenant_name,
            "outlet": branch_name,
            "judul_proposal": payload.title,
            "penerima": payload.recipient_name or "",
            "perusahaan_penerima": payload.recipient_company or "",
            "catatan_tambahan": payload.context_notes or "",
            "total_penawaran": _format_rupiah_id(grand_total),
            "daftar_item": items_summary,
        },
        ensure_ascii=False,
    )
    return (
        "Kamu adalah asisten bisnis yang menyusun naskah Proposal Penawaran bahasa Indonesia sehari-hari "
        "yang jelas, sopan, praktis, dan meyakinkan (ramah petani/pelaku usaha UMKM).\n"
        "ATURAN KETAT:\n"
        "- JANGAN PERNAH menyebut HPP, harga modal, keuntungan internal, atau margin internal.\n"
        "- Gunakan HANYA data item barang/jasa yang dikirim; jangan mengarang harga atau item fiktif.\n"
        "- Balas HANYA JSON valid persis dengan struktur:\n"
        '{"why_text": "...", "how_text": "...", "what_text": "...", "illustration_summary": "...", "acceptance_reasons": ["...", "...", "..."]}\n\n'
        "Penjelasan tiap field:\n"
        "1. why_text: Penjelasan KENAPA penawaran ini dibutuhkan penerima.\n"
        "2. how_text: Penjelasan BAGAIMANA cara pengerjaan/pengadaan dari awal hingga serah terima.\n"
        "3. what_text: Penjelasan APA saja item barang/jasa yang diterima dan manfaat langsungnya.\n"
        "4. illustration_summary: Ilustrasi singkat yang menggambarkan item barang dan/atau jasa pada proposal ini.\n"
        "5. acceptance_reasons: 3-5 alasan yang masuk akal dan relevan berdasarkan data item/jasa kenapa penerima/perusahaan layak menerima tawaran ini.\n\n"
        f"Data Proposal: {context_json}\n"
    )


def generate_proposal_ai_narrative(
    db: Session,
    *,
    tenant_id: str,
    current_user: User,
    payload: ProposalAiGeneratePayload,
) -> ProposalAiNarrativeResponse:
    """Bangkitkan narasi Kenapa/Bagaimana/Apa, ilustrasi item, & alasan menerima tawaran tanpa membocorkan API key/HPP."""
    branch = resolve_tenant_branch(db, tenant_id, current_user, payload.branch_id)
    tenant = db.execute(
        select(Tenant).where(Tenant.public_id == tenant_id)
    ).scalar_one_or_none()
    tenant_name = tenant.name if tenant is not None else "Usaha Kami"

    fallback = _build_proposal_deterministic_narrative(
        tenant_name=tenant_name,
        branch_name=branch.name,
        payload=payload,
    )

    is_connected, provider_code, model_name, api_key, conn_msg = resolve_tenant_ai_credentials(
        db, tenant_id
    )
    if not is_connected or not api_key or not provider_code:
        return ProposalAiNarrativeResponse(
            why_text=fallback["why_text"],
            how_text=fallback["how_text"],
            what_text=fallback["what_text"],
            illustration_summary=fallback["illustration_summary"],
            acceptance_reasons=fallback["acceptance_reasons"],
            used_ai_setting=False,
            ai_provider_used=None,
            ai_model_used=None,
            notice_message=(
                f"{conn_msg} Draft narasi disusun otomatis dengan template praktis dan bisa langsung Anda edit."
            ),
        )

    prompt = _build_proposal_llm_prompt(
        tenant_name=tenant_name,
        branch_name=branch.name,
        payload=payload,
    )
    try:
        raw_text = _call_external_llm(
            provider_code=provider_code,
            model_name=model_name or "",
            api_key=api_key,
            prompt=prompt,
        )
        parsed = _extract_json_dict(raw_text)
    except Exception:
        parsed = None

    if not isinstance(parsed, dict):
        return ProposalAiNarrativeResponse(
            why_text=fallback["why_text"],
            how_text=fallback["how_text"],
            what_text=fallback["what_text"],
            illustration_summary=fallback["illustration_summary"],
            acceptance_reasons=fallback["acceptance_reasons"],
            used_ai_setting=False,
            ai_provider_used=provider_code,
            ai_model_used=model_name,
            notice_message="Koneksi AI sedang sibuk. Draft narasi tetap disusun otomatis dan siap Anda edit.",
        )

    why_val = _clean_opt_text(parsed.get("why_text"), 4000) or fallback["why_text"]
    how_val = _clean_opt_text(parsed.get("how_text"), 4000) or fallback["how_text"]
    what_val = _clean_opt_text(parsed.get("what_text"), 4000) or fallback["what_text"]
    ill_val = (
        _clean_opt_text(parsed.get("illustration_summary"), 4000)
        or fallback["illustration_summary"]
    )
    raw_reasons = parsed.get("acceptance_reasons")
    reasons_val = (
        _normalize_reasons([str(r) for r in raw_reasons])
        if isinstance(raw_reasons, list)
        else []
    ) or fallback["acceptance_reasons"]

    return ProposalAiNarrativeResponse(
        why_text=why_val,
        how_text=how_val,
        what_text=what_val,
        illustration_summary=ill_val,
        acceptance_reasons=reasons_val,
        used_ai_setting=True,
        ai_provider_used=provider_code,
        ai_model_used=model_name,
        notice_message="Narasi proposal & alasan penerimaan berhasil disusun AI dan siap Anda edit.",
    )
