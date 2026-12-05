# TASK_04F — Backend Operasional Pengaturan (Template Pesan, Ekspedisi/Packing Koi & Backup CSV)

## [Scope]
File yang dibuat / diubah:
- `backend/app/models/tenant_operation.py` — 3 model ORM (`TenantMessageTemplate`, `TenantShippingRate`, `TenantPackingFee`) dengan `DECIMAL(18,2)` untuk seluruh tarif/biaya.
- `backend/app/models/__init__.py` & `backend/app/core/init_db.py` — Registrasi 3 model baru agar migrasi idempoten berjalan mulus.
- `backend/app/schemas/operations_schema.py` — Skema Pydantic v2 (`Decimal`, Python 3.9 typing `Optional`/`List`).
- `backend/app/controllers/operations_controller.py` — Endpoint `/api/v1/settings/operations/{templates,shipping,packing,export/{dataset}}` dengan Auth JWT + CSRF + Tenant Guard + RBAC + Audit Log + CSV UTF-8 BOM & anti-CSV Formula Injection.
- `backend/app/main.py` — Mount router `operations_controller`.
- `backend/tests/verify_task_04f.py` — Uji otomatis migrasi, CRUD template/ekspedisi/packing (`Decimal`), ekspor CSV (`koi`, `branches_ponds`, `shipping_packing`, `transactions`), anti-CSV formula injection, RBAC (`staff` -> `403`, `branch_admin` -> `403` untuk backup), dan anti-IDOR lintas tenant.
- `docs/PROGRESS.md` — Update progres `TASK_04F`.

## [Check & Balance]
- Independen dari TASK_04D/04E dan seluruh fitur existing (`settings`, `integrations`, `koi`, `branches`, `ponds`).
- Python 3.9 strict typing (`Optional[...]`, `List[...]`, `Dict[...]`, `Union[...]`).
- Seluruh tarif/biaya memakai `Decimal(18,2)` (`DECIMAL(18,2)` di MySQL, dilarang `float`).

## [Implementasi]
1. Model `tenant_message_templates`, `tenant_shipping_rates`, `tenant_packing_fees`.
2. Endpoint template otomatis terisi 4 preset (`receipt_paid`, `debt_reminder`, `shipping_info`, `order_confirm`), CRUD ekspedisi & packing, serta ekspor CSV aman (UTF-8 BOM + prefix `'` anti-formula injection).

## [Verifikasi Lokal]
- `python app/core/init_db.py` idempoten membentuk 3 tabel baru.
- `verify_task_04f.py` lulus seluruh skenario RBAC, anti-IDOR, presisi `Decimal`, dan ekspor CSV aman.
