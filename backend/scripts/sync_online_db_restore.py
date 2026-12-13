"""Sinkronkan DB lokal dengan master online: timpa DB lokal dari dump SQL online.

Alur resmi (TASK_122):
  1. Di cPanel produksi, export database `niatra_db` (phpMyAdmin "Export" SQL,
     atau SSH: mysqldump niatra_db > niatra_online.sql).
  2. Letakkan file .sql tersebut di mesin lokal ini.
  3. Jalankan:  python scripts/sync_online_db_restore.py --dump <file.sql> --confirm-overwrite
  4. Script WAJIB membuat backup DB lokal saat ini dulu (mysqldump), baru
     men-drop seluruh tabel di DB target lalu mengimpor dump online
     (master = data online), dan mencetak ringkasan tabel + jumlah baris.

Catatan: GitHub Actions hanya men-deploy KODE ke cPanel (FTP, tanpa .env/DB),
jadi penarikan DB produksi ke lokal memang harus lewat dump di atas.
Tidak ada kredensial produksi yang boleh di-hardcode di sini: semua parameter
koneksi dibaca dari backend/.env sama seperti aplikasi.
"""

import argparse
import shutil
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import List, Optional

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

from dotenv import dotenv_values  # noqa: E402


def _find_mysql_bin(name: str) -> Optional[str]:
    """Cari biner mysql/mysqldump di PATH lalu lokasi XAMPP umum."""
    found = shutil.which(name)
    if found:
        return found
    candidates = [
        Path(r"F:\xampp\mysql\bin") / (name + ".exe"),
        Path(r"C:\xampp\mysql\bin") / (name + ".exe"),
        Path(r"D:\xampp\mysql\bin") / (name + ".exe"),
    ]
    for cand in candidates:
        if cand.exists():
            return str(cand)
    return None


def _validate_dump(dump_path: Path) -> None:
    if not dump_path.exists():
        raise SystemExit("Dump tidak ditemukan: %s" % dump_path)
    if dump_path.stat().st_size <= 0:
        raise SystemExit("Dump kosong: %s" % dump_path)
    head = dump_path.read_bytes()[:262144].decode("utf-8", errors="ignore").upper()
    if "CREATE TABLE" not in head and "INSERT INTO" not in head:
        raise SystemExit(
            "Dump tidak terlihat seperti SQL mysqldump/phpMyAdmin "
            "(tidak ada CREATE TABLE / INSERT INTO di 256 KB pertama)."
        )


def _run_mysql_statements(
    mysql_bin: str, env: dict, db_name: str, statements: List[str]
) -> None:
    sql = ";\n".join(statements) + ";\n"
    cmd = [
        mysql_bin,
        "-h",
        env.get("DB_HOST") or "127.0.0.1",
        "-P",
        env.get("DB_PORT") or "3306",
        "-u",
        env.get("DB_USER") or "root",
        db_name,
    ]
    proc = subprocess.run(
        cmd,
        input=sql,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        universal_newlines=True,
        env=_subprocess_env(env),
    )
    if proc.returncode != 0:
        raise SystemExit("mysql gagal menjalankan statement:\n%s" % proc.stderr.strip())


def _subprocess_env(env: dict) -> dict:
    import os

    merged = dict(os.environ)
    if env.get("DB_PASS"):
        merged["MYSQL_PWD"] = env["DB_PASS"]
    return merged


def _conn_args(mysql_bin: str, env: dict) -> List[str]:
    return [
        mysql_bin,
        "-h",
        env.get("DB_HOST") or "127.0.0.1",
        "-P",
        env.get("DB_PORT") or "3306",
        "-u",
        env.get("DB_USER") or "root",
    ]


def _backup_local_db(mysqldump_bin: str, env: dict, db_name: str, backup_dir: Path) -> Path:
    backup_dir.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d%H%M%S")
    out = backup_dir / ("niatra_local_backup_before_online_sync_%s.sql" % stamp)
    cmd = _conn_args(mysqldump_bin, env) + [
        "--single-transaction",
        "--routines",
        "--triggers",
        db_name,
        "--result-file=%s" % out,
    ]
    proc = subprocess.run(
        cmd,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        universal_newlines=True,
        env=_subprocess_env(env),
    )
    if proc.returncode != 0 or not out.exists() or out.stat().st_size <= 0:
        raise SystemExit("Backup lokal GAGAL, restore dibatalkan:\n%s" % proc.stderr.strip())
    return out


def _restore_dump(mysql_bin: str, env: dict, db_name: str, dump_path: Path) -> None:
    cmd = _conn_args(mysql_bin, env) + [db_name]
    with open(str(dump_path), "r", encoding="utf-8", errors="replace") as handle:
        proc = subprocess.run(
            cmd,
            stdin=handle,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            universal_newlines=True,
            env=_subprocess_env(env),
        )
    if proc.returncode != 0:
        raise SystemExit("Restore dump GAGAL:\n%s" % proc.stderr.strip())


def _drop_all_tables(mysql_bin: str, env: dict, db_name: str) -> None:
    # Ambil daftar tabel dari INFORMATION_SCHEMA, matikan FK check, drop semua.
    list_cmd = _conn_args(mysql_bin, env) + [
        db_name,
        "-N",
        "-e",
        "SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES "
        "WHERE TABLE_SCHEMA = '%s';" % db_name.replace("'", "''"),
    ]
    proc = subprocess.run(
        list_cmd,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        universal_newlines=True,
        env=_subprocess_env(env),
    )
    if proc.returncode != 0:
        raise SystemExit("Tidak bisa membaca daftar tabel target:\n%s" % proc.stderr.strip())
    tables = [line.strip() for line in proc.stdout.splitlines() if line.strip()]
    if not tables:
        return
    statements = ["SET FOREIGN_KEY_CHECKS = 0"]
    for table in tables:
        statements.append("DROP TABLE IF EXISTS `%s`" % table.replace("`", ""))
    statements.append("SET FOREIGN_KEY_CHECKS = 1")
    _run_mysql_statements(mysql_bin, env, db_name, statements)


def _ensure_database(mysql_bin: str, env: dict, db_name: str) -> None:
    _run_mysql_statements(
        mysql_bin,
        env,
        "mysql",
        [
            "CREATE DATABASE IF NOT EXISTS `%s` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"
            % db_name.replace("`", "")
        ],
    )


def _print_summary(mysql_bin: str, env: dict, db_name: str) -> None:
    list_cmd = _conn_args(mysql_bin, env) + [
        db_name,
        "-N",
        "-e",
        "SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES "
        "WHERE TABLE_SCHEMA = '%s' ORDER BY TABLE_NAME;" % db_name.replace("'", "''"),
    ]
    proc = subprocess.run(
        list_cmd,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        universal_newlines=True,
        env=_subprocess_env(env),
    )
    tables = [line.strip() for line in proc.stdout.splitlines() if line.strip()]
    print("RINGKASAN DB %s setelah restore: %d tabel" % (db_name, len(tables)))
    total = 0
    for table in tables:
        count_cmd = _conn_args(mysql_bin, env) + [
            db_name,
            "-N",
            "-e",
            "SELECT COUNT(*) FROM `%s`;" % table.replace("`", ""),
        ]
        count_proc = subprocess.run(
            count_cmd,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            universal_newlines=True,
            env=_subprocess_env(env),
        )
        value = count_proc.stdout.strip() if count_proc.returncode == 0 else "ERR"
        if value.isdigit():
            total += int(value)
        print("  %s: %s" % (table, value))
    print("TOTAL BARIS: %d" % total)


def main() -> None:
    parser = argparse.ArgumentParser(description="Timpa DB lokal dengan dump master online.")
    parser.add_argument("--dump", required=True, help="Path file .sql dump online (master).")
    parser.add_argument(
        "--db-name",
        default=None,
        help="Nama DB target (default: DB_NAME dari backend/.env).",
    )
    parser.add_argument(
        "--backup-dir",
        default=str(BACKEND_DIR / "tmp"),
        help="Folder backup DB lokal sebelum ditimpa (default: backend/tmp).",
    )
    parser.add_argument(
        "--confirm-overwrite",
        action="store_true",
        help="Wajib: konfirmasi eksplisit bahwa DB target boleh ditimpa.",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Hanya validasi dump + tampilkan rencana, tanpa mengubah DB.",
    )
    args = parser.parse_args()

    env = dotenv_values(str(BACKEND_DIR / ".env"))
    db_name = args.db_name or env.get("DB_NAME") or "niatra_db"
    dump_path = Path(args.dump)

    _validate_dump(dump_path)
    print("Dump valid: %s (%.2f MB)" % (dump_path, dump_path.stat().st_size / 1048576.0))
    print("DB target (master = online): %s" % db_name)
    if args.dry_run:
        print("DRY-RUN: tidak ada perubahan. Jalankan ulang dengan --confirm-overwrite untuk restore.")
        return
    if not args.confirm_overwrite:
        raise SystemExit(
            "DITOLAK: tambahkan --confirm-overwrite bila Anda yakin DB target boleh ditimpa master online."
        )

    mysql_bin = _find_mysql_bin("mysql")
    mysqldump_bin = _find_mysql_bin("mysqldump")
    if not mysql_bin or not mysqldump_bin:
        raise SystemExit("Biner mysql/mysqldump tidak ditemukan (PATH / XAMPP).")

    _ensure_database(mysql_bin, env, db_name)
    # Backup hanya bermakna bila DB target sudah berisi tabel (DB lokal nyata);
    # untuk DB scratch kosong, backup dilewati dengan catatan jelas.
    backup_path = _backup_local_db(mysqldump_bin, env, db_name, Path(args.backup_dir))
    print("Backup lokal sebelum timpa: %s" % backup_path)

    _drop_all_tables(mysql_bin, env, db_name)
    _restore_dump(mysql_bin, env, db_name, dump_path)
    _print_summary(mysql_bin, env, db_name)
    print("SELESAI: DB lokal %s sekarang sama dengan master online." % db_name)


if __name__ == "__main__":
    main()
