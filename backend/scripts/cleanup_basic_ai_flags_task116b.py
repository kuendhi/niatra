"""Skrip pembersihan idempoten flag lama Asisten AI & Catat Suara pada tenant Paket BASIC (TASK_116B).

Penggunaan:
    python scripts/cleanup_basic_ai_flags_task116b.py --dry-run
    python scripts/cleanup_basic_ai_flags_task116b.py
"""

import argparse
import sys
from pathlib import Path
from typing import Optional

from dotenv import load_dotenv

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))
load_dotenv(BACKEND_DIR / ".env")

from app.core.database import SessionLocal  # noqa: E402
from app.services.entitlement_service import cleanup_legacy_basic_ai_flags  # noqa: E402


def main(argv: Optional[list] = None) -> int:
    parser = argparse.ArgumentParser(
        description="Kunci & bersihkan flag lama ai_assistant / ai_api_enabled pada tenant Paket BASIC."
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Simulasikan pengecekan tanpa menulis perubahan ke database.",
    )
    args = parser.parse_args(argv)

    with SessionLocal() as db:
        result = cleanup_legacy_basic_ai_flags(db, dry_run=bool(args.dry_run))
        if not args.dry_run:
            db.commit()

    print(
        "CLEANUP_BASIC_AI_FLAGS_OK",
        f"dry_run={result['dry_run']}",
        f"removed_basic_plan_features={result['removed_basic_plan_features']}",
        f"locked_tenants_count={result['locked_tenants_count']}",
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
