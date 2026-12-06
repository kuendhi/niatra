"""Helper format tanggal standar Indonesia (Tanggal Bulan Tahun, e.g. '6 Desember 2026')."""

from datetime import date, datetime, timedelta, timezone
from typing import Dict, Optional, Union

WIB_TZ = timezone(timedelta(hours=7))

ID_MONTH_NAMES: Dict[int, str] = {
    1: "Januari",
    2: "Februari",
    3: "Maret",
    4: "April",
    5: "Mei",
    6: "Juni",
    7: "Juli",
    8: "Agustus",
    9: "September",
    10: "Oktober",
    11: "November",
    12: "Desember",
}


def format_tanggal_id(value: Union[date, datetime, str, None]) -> str:
    """Format date/datetime/ISO string menjadi '6 Desember 2026'."""
    if value is None:
        return "-"
    if isinstance(value, datetime):
        d_val = value.date()
        return f"{d_val.day} {ID_MONTH_NAMES[d_val.month]} {d_val.year}"
    if isinstance(value, date):
        return f"{value.day} {ID_MONTH_NAMES[value.month]} {value.year}"
    raw = str(value).strip()
    if not raw:
        return "-"
    date_part = raw[:10]
    try:
        d_val = date.fromisoformat(date_part)
        return f"{d_val.day} {ID_MONTH_NAMES[d_val.month]} {d_val.year}"
    except ValueError:
        return raw


def format_tanggal_jam_wib(
    dt: Optional[datetime],
    *,
    with_wib: bool = True,
) -> str:
    """Format datetime menjadi '6 Desember 2026, 20:05 WIB' (atau tanpa suffix WIB)."""
    if dt is None:
        return "-"
    target = dt.replace(tzinfo=timezone.utc).astimezone(WIB_TZ) if dt.tzinfo is None else dt.astimezone(WIB_TZ)
    base = f"{target.day} {ID_MONTH_NAMES[target.month]} {target.year}, {target:%H:%M}"
    return f"{base} WIB" if with_wib else base
