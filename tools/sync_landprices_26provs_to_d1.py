#!/usr/bin/env python3
"""
Chuẩn hóa, khử trùng, đóng gói backup CSV.GZ và nạp toàn bộ bảng giá đất nhà nước 26 tỉnh bổ sung
vào bảng `land_prices` trên Cloudflare D1 (`checkgiabds`).

An toàn chạy lại (idempotent: INSERT OR IGNORE + checkpoint từng tỉnh trong d1_synced.json).
"""
from __future__ import annotations

import csv
import gzip
import hashlib
import json
import pathlib
import subprocess
import sys
import tempfile
import time
from datetime import datetime, timezone

ROOT = pathlib.Path(r"d:\antigravity\app 27 - check giá đất")
BY_PROV = ROOT / "data" / "land_prices_26provs" / "by_prov"
CKPT_FILE = ROOT / "data" / "land_prices_26provs" / "d1_synced.json"
BACKUP_GZ = ROOT / "data" / "land_prices_26provs" / "land_prices_26provs_backup.csv.gz"
WORKER = ROOT / "worker"
WRANGLER = WORKER / "node_modules" / ".bin" / "wrangler.cmd"


def sql_str(v: str | None) -> str:
    if v is None:
        return "''"
    return "'" + str(v).replace("'", "''") + "'"


def make_id(r: dict) -> str:
    key = f"{r['province']}|{r['district_old']}|{r['ward']}|{r['road']}|{r['segment']}|{r['land_type']}|{r['price_per_m2']}"
    return "lp26_" + hashlib.sha1(key.encode("utf-8")).hexdigest()[:14]


def run_d1_file(sql_path: pathlib.Path, label: str) -> None:
    cmd = [str(WRANGLER), "d1", "execute", "checkgiabds", "--remote", "--yes", "--file", str(sql_path)]
    for attempt in range(3):
        res = subprocess.run(cmd, cwd=str(WORKER), capture_output=True, text=True, encoding="utf-8", errors="replace")
        if res.returncode == 0:
            return
        if attempt < 2:
            time.sleep(2 * (attempt + 1))
        else:
            print(f"D1_FAIL [{label}]:\n{res.stdout}\n{res.stderr}", file=sys.stderr)
            raise RuntimeError(f"D1 execute failed for {label}")


def main() -> int:
    t0 = time.perf_counter()
    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")
    files = sorted(fp for fp in BY_PROV.glob("*.jsonl") if (BY_PROV / f"{fp.stem}.done").exists())
    if not files:
        print("No completed (.done) JSONL files found in", BY_PROV)
        return 1

    synced: set[str] = set()
    if CKPT_FILE.exists():
        try:
            synced = set(json.loads(CKPT_FILE.read_text(encoding="utf-8")))
        except Exception:
            synced = set()

    # 1) Tạo file backup CSV.GZ nén gọn cho toàn bộ 26 tỉnh (để lưu Google Drive)
    all_backup_rows = 0
    seen_global: set[str] = set()
    with gzip.open(BACKUP_GZ, "wt", encoding="utf-8-sig", newline="") as gz:
        w = csv.writer(gz)
        w.writerow(["id", "province", "province_old", "district_old", "ward", "road", "segment", "land_type", "price_per_m2", "decision_no", "effective_date", "source_url", "note"])
        for fp in files:
            for line in open(fp, encoding="utf-8"):
                r = json.loads(line)
                rid = make_id(r)
                if rid in seen_global:
                    continue
                seen_global.add(rid)
                all_backup_rows += 1
                w.writerow([
                    rid, r["province"], r["province_old"], r["district_old"], r["ward"],
                    r["road"], r["segment"], r["land_type"], r["price_per_m2"],
                    r["decision_no"], r["effective_date"], r["source_url"], r["note"],
                ])
    print(f"BACKUP_CSV_GZ_OK: {all_backup_rows:,} unique rows -> {BACKUP_GZ} ({BACKUP_GZ.stat().st_size / 1e6:.2f} MB)", flush=True)

    # 2) Nạp từng tỉnh vào Cloudflare D1 (multi-row VALUES 250 dòng/lệnh, 2.500 dòng/file để cực nhanh & ít round-trip!)
    total_pushed = 0
    with tempfile.TemporaryDirectory() as td:
        tdir = pathlib.Path(td)
        for idx, fp in enumerate(files, 1):
            stem = fp.stem
            if stem in synced:
                continue
            rows = []
            local_seen = set()
            for line in open(fp, encoding="utf-8"):
                r = json.loads(line)
                rid = make_id(r)
                if rid in local_seen:
                    continue
                local_seen.add(rid)
                rows.append((rid, r))

            if not rows:
                synced.add(stem)
                CKPT_FILE.write_text(json.dumps(sorted(synced)), encoding="utf-8")
                continue

            # Gom 40 dòng/INSERT VALUES (~18 KB << 100 KB giới hạn SQLite D1), 5000 dòng/batch file
            file_batch = 5000
            for bstart in range(0, len(rows), file_batch):
                chunk = rows[bstart : bstart + file_batch]
                stmts = []
                for istart in range(0, len(chunk), 40):
                    sub = chunk[istart : istart + 40]
                    vals = []
                    for rid, r in sub:
                        vals.append(
                            f"({sql_str(rid)},{sql_str(r['province'])},{sql_str(r['province_old'])},{sql_str(r['ward'])},{sql_str(r['district_old'])},{sql_str(r['road'])},{sql_str(r['segment'])},{sql_str(r['land_type'])},{int(r['price_per_m2'])},{sql_str(r['decision_no'])},{sql_str(r['effective_date'])},{sql_str(r['source_url'])},{sql_str(r['note'])},0,{sql_str(now_iso)},{sql_str(now_iso)})"
                        )
                    stmts.append(
                        "INSERT OR IGNORE INTO land_prices(id,province,province_old,ward,district_old,road,segment,land_type,price_per_m2,decision_no,effective_date,source_url,note,is_sample,created,updated) VALUES\n"
                        + ",\n".join(vals)
                        + ";"
                    )
                sql_file = tdir / f"{stem}_{bstart}.sql"
                sql_file.write_text("\n".join(stmts), encoding="utf-8")
                run_d1_file(sql_file, f"{stem} {bstart}-{bstart+len(chunk)}/{len(rows)}")

            total_pushed += len(rows)
            synced.add(stem)
            CKPT_FILE.write_text(json.dumps(sorted(synced)), encoding="utf-8")
            print(f"[{idx:02d}/{len(files)}] D1_OK {stem:<18} +{len(rows):>6,} rows (cum={total_pushed:,}, {time.perf_counter()-t0:.0f}s)", flush=True)

    print(f"=== D1_SYNC_26PROVS_COMPLETE: pushed={total_pushed:,} rows across {len(files)} files in {time.perf_counter()-t0:.0f}s ===", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
