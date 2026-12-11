#!/usr/bin/env python3
"""
Nạp khối dữ liệu 32.816.287 thửa đất toàn quốc vào DuckDB & nghiệm thu đủ 5 cổng G1–G5.

Ràng buộc cứng tuân thủ:
  - BỎ QUA yen-bai.csv.gz (thùng rác 55.552 thửa sai tỉnh)
  - Nạp phần vá qua data/parcels_chua_gan_fixed.csv.gz (28.537 thửa về đúng 31 tỉnh + 27.015 NULL)
  - Không xóa dòng khi in_qhxd rỗng (rỗng = false, ngoài QHXD đã số hóa)
  - Nạp trước, tạo index (lat, lng) + (province_slug) SAU khi nạp xong
  - Không sửa file gốc
"""
from __future__ import annotations

import csv
import math
import pathlib
import sys
import time
import duckdb

ROOT = pathlib.Path(r"D:\antigravity\app 27 - check giá đất\data\parcels_national")
DB_PATH = ROOT / "parcels.duckdb"
THUA_DIR = ROOT / "data" / "thua_theo_tinh"
FIX_FILE = ROOT / "data" / "parcels_chua_gan_fixed.csv.gz"
SUMMARY_FILE = ROOT / "data" / "summary_by_province_fixed.csv"

EXPECT_TOTAL = 32_816_287
EXPECT_QHXD = 14_227_505
EXPECT_PROVINCES = 59


def haversine_m(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(min(1.0, a)))


def main() -> int:
    t0 = time.perf_counter()
    if DB_PATH.exists():
        DB_PATH.unlink()
    wal = pathlib.Path(str(DB_PATH) + ".wal")
    if wal.exists():
        wal.unlink()

    con = duckdb.connect(str(DB_PATH))
    con.execute("PRAGMA threads=8;")
    con.execute("""
        CREATE TABLE parcels (
            province_slug VARCHAR,
            lat DOUBLE NOT NULL,
            lng DOUBLE NOT NULL,
            area_m2 REAL,
            in_qhxd BOOLEAN NOT NULL
        );
    """)

    files = sorted(THUA_DIR.glob("*.csv.gz"))
    loaded_provs = 0
    for f in files:
        slug = f.name.replace(".csv.gz", "")
        if slug == "yen-bai":
            print("SKIP yen-bai.csv.gz (xem SETUP §4 — thùng rác 55.552 thửa)", flush=True)
            continue
        f_sql = str(f).replace("\\", "/")
        con.execute(f"""
            INSERT INTO parcels
            SELECT
                '{slug}'::VARCHAR AS province_slug,
                TRY_CAST(lat AS DOUBLE) AS lat,
                TRY_CAST(lng AS DOUBLE) AS lng,
                TRY_CAST(area_m2 AS REAL) AS area_m2,
                COALESCE(TRIM(CAST(in_qhxd AS VARCHAR)) = '1', FALSE) AS in_qhxd
            FROM read_csv('{f_sql}', header=true, all_varchar=true, ignore_errors=false)
            WHERE TRY_CAST(lat AS DOUBLE) IS NOT NULL AND TRY_CAST(lng AS DOUBLE) IS NOT NULL;
        """)
        loaded_provs += 1

    # Nạp file vá parcels_chua_gan_fixed.csv.gz (55.552 dòng)
    fix_sql = str(FIX_FILE).replace("\\", "/")
    con.execute(f"""
        INSERT INTO parcels
        SELECT
            NULLIF(TRIM(province_slug), '')::VARCHAR AS province_slug,
            TRY_CAST(lat AS DOUBLE) AS lat,
            TRY_CAST(lng AS DOUBLE) AS lng,
            TRY_CAST(area_m2 AS REAL) AS area_m2,
            COALESCE(TRIM(CAST(in_qhxd AS VARCHAR)) = '1', FALSE) AS in_qhxd
        FROM read_csv('{fix_sql}', header=true, all_varchar=true, ignore_errors=false)
        WHERE TRY_CAST(lat AS DOUBLE) IS NOT NULL AND TRY_CAST(lng AS DOUBLE) IS NOT NULL;
    """)

    t_load = time.perf_counter() - t0
    print(f"LOADED {loaded_provs} province files + fix patch in {t_load:.1f}s", flush=True)

    # Tạo index SAU khi nạp xong (ràng buộc #8)
    t_idx0 = time.perf_counter()
    con.execute("CREATE INDEX parcels_ll ON parcels(lat, lng);")
    con.execute("CREATE INDEX parcels_prov ON parcels(province_slug);")
    con.execute("ANALYZE;")
    t_idx = time.perf_counter() - t_idx0
    print(f"INDEXED + ANALYZED in {t_idx:.1f}s | DB size = {DB_PATH.stat().st_size / (1024**3):.2f} GB", flush=True)

    # === CHẠY 5 CỔNG NGHIỆM THU G1–G5 ===
    gates_ok = True

    # G1: Tổng số dòng = 32.816.287 (±0)
    total = con.execute("SELECT count(*) FROM parcels").fetchone()[0]
    g1 = total == EXPECT_TOTAL
    gates_ok &= g1
    print(f"G1 {'PASS' if g1 else 'FAIL'}: total = {total:,} (expect {EXPECT_TOTAL:,})")

    # G2: Khớp từng tỉnh với summary_by_province_fixed.csv (sai lệch 0, yen-bai = 0)
    want: dict[str, int] = {}
    with open(SUMMARY_FILE, encoding="utf-8-sig") as fh:
        for row in csv.DictReader(fh):
            sl = (row.get("slug") or "").strip()
            prov_name = (row.get("province") or "").strip()
            if not sl or prov_name in ("TỔNG", "NGOÀI RANH GIỚI"):
                continue
            want[sl] = int(row["parcels"])
    got_rows = con.execute("""
        SELECT COALESCE(province_slug, '__NULL__'), count(*)
        FROM parcels GROUP BY 1
    """).fetchall()
    got = {k: v for k, v in got_rows}
    yb_cnt = got.get("yen-bai", 0)
    null_cnt = got.get("__NULL__", 0)
    diffs = []
    for sl, exp in want.items():
        if got.get(sl, 0) != exp:
            diffs.append((sl, got.get(sl, 0), exp))
    n_provs = len([k for k in got if k != "__NULL__"])
    g2 = (len(diffs) == 0) and (yb_cnt == 0) and (n_provs == EXPECT_PROVINCES)
    gates_ok &= g2
    print(f"G2 {'PASS' if g2 else 'FAIL'}: matched {len(want) - len(diffs)}/{len(want)} provinces | n_provs={n_provs} | yen-bai={yb_cnt} | null(outside)={null_cnt:,}")
    for d in diffs[:8]:
        print("   DIFF:", d)

    # G4: in_qhxd = 14.227.505
    qhxd_cnt = con.execute("SELECT count(*) FROM parcels WHERE in_qhxd").fetchone()[0]
    g4 = qhxd_cnt == EXPECT_QHXD
    gates_ok &= g4
    print(f"G4 {'PASS' if g4 else 'FAIL'}: in_qhxd = {qhxd_cnt:,} (expect {EXPECT_QHXD:,})")

    # G3 & G5: Tra 5 tọa độ thật trên 5 tỉnh (<30m & <200ms)
    # Lấy 5 tọa độ thật quanh khu dân cư 5 tỉnh lớn (HCM, Hà Nội, Đà Nẵng, Đồng Nai, Lâm Đồng)
    test_pts = [
        ("TP.HCM (Q.1)", 10.7769, 106.7009),
        ("Hà Nội (Hoàn Kiếm)", 21.0285, 105.8542),
        ("Đà Nẵng (Hải Châu)", 16.0544, 108.2022),
        ("Đồng Nai (Biên Hòa)", 10.9465, 106.8235),
        ("Lâm Đồng (Đà Lạt)", 11.9404, 108.4583),
    ]
    # Warm up 1 query
    con.execute("""
        SELECT province_slug, lat, lng, area_m2, in_qhxd
        FROM parcels WHERE lat BETWEEN 10.7763 AND 10.7775 AND lng BETWEEN 106.7003 AND 106.7015 LIMIT 1
    """).fetchone()

    g3_ok = True
    latencies = []
    for label, lat, lng in test_pts:
        ts = time.perf_counter()
        r = con.execute("""
            SELECT province_slug, lat, lng, area_m2, in_qhxd
            FROM parcels
            WHERE lat BETWEEN ? - 0.0006 AND ? + 0.0006
              AND lng BETWEEN ? - 0.0006 AND ? + 0.0006
            ORDER BY (lat - ?) * (lat - ?) + (lng - ?) * (lng - ?)
            LIMIT 1
        """, [lat, lat, lng, lng, lat, lat, lng, lng]).fetchone()
        ms = (time.perf_counter() - ts) * 1000.0
        latencies.append(ms)
        if not r:
            g3_ok = False
            print(f"   PT {label}: NOT FOUND ({ms:.1f} ms)")
        else:
            dm = haversine_m(lat, lng, r[1], r[2])
            if dm >= 30.0:
                g3_ok = False
            print(f"   PT {label}: prov={r[0]} area={r[3]:.1f}m2 qhxd={r[4]} dist={dm:.1f}m ({ms:.1f} ms)")

    max_ms = max(latencies)
    avg_ms = sum(latencies) / len(latencies)
    g5 = max_ms < 200.0
    gates_ok &= g3_ok and g5
    print(f"G3 {'PASS' if g3_ok else 'FAIL'}: 5/5 coordinates nearest parcel < 30 m")
    print(f"G5 {'PASS' if g5 else 'FAIL'}: lookup latency avg={avg_ms:.1f} ms, max={max_ms:.1f} ms (< 200 ms)")

    print("-" * 60)
    print("PARCELS_DUCKDB_ALL_GATES_OK" if gates_ok else "PARCELS_DUCKDB_GATES_FAIL")
    con.close()
    return 0 if gates_ok else 1


if __name__ == "__main__":
    sys.exit(main())
