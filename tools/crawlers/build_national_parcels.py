#!/usr/bin/env python3
"""Tổng hợp thửa đất toàn quốc: gán tỉnh, tách theo tỉnh, ra bảng thống kê.

Input : data_national/shard*/parcels.csv.gz  (lat,lng,area_m2,in_qhxd)
Output: data_national/build/parcels_by_province/<slug>.csv.gz
        data_national/build/summary_by_province.csv
        data_national/build/totals.json
"""
import csv, gzip, json, math, os, re, sys, unicodedata
from pathlib import Path
from collections import defaultdict

from shapely.geometry import shape
from shapely import contains_xy
import numpy as np

ROOT = Path(__file__).resolve().parent
SRC = ROOT / "data_national"
OUT = SRC / "build"
BOUND = ROOT / "geo" / "vn_adm1.geojson"

STEP = 0.01  # ~1.1 km
LNG0, LAT0, LNG1, LAT1 = 102.0, 8.2, 110.0, 23.6
NX = int((LNG1 - LNG0) / STEP) + 1
NY = int((LAT1 - LAT0) / STEP) + 1


def slugify(s):
    s = unicodedata.normalize("NFD", s or "")
    s = "".join(c for c in s if unicodedata.category(c) != "Mn")
    s = s.replace("đ", "d").replace("Đ", "D")
    s = re.sub(r"[^a-zA-Z0-9]+", "-", s).strip("-").lower()
    return s or "unknown"


def build_grid():
    g = json.load(open(BOUND, encoding="utf8"))
    names = [f["properties"].get("shapeName") for f in g["features"]]
    geoms = [shape(f["geometry"]) for f in g["features"]]
    xs = LNG0 + (np.arange(NX) + 0.5) * STEP
    ys = LAT0 + (np.arange(NY) + 0.5) * STEP
    XX, YY = np.meshgrid(xs, ys)
    grid = np.full((NY, NX), -1, dtype=np.int16)
    for i, gm in enumerate(geoms):
        try:
            m = contains_xy(gm, XX, YY)
        except Exception:
            continue
        grid[m & (grid < 0)] = i
    hit = int((grid >= 0).sum())
    print(f"grid {NX}x{NY}, {hit} ô có tỉnh, {len(names)} tỉnh", flush=True)
    return grid, names


def read_rows(pattern):
    for p in sorted(SRC.glob(pattern)):
        with gzip.open(p, "rt") as f:
            for line in f:
                parts = line.rstrip("\n").split(",")
                if len(parts) < 4:
                    continue
                try:
                    lat = float(parts[0]); lng = float(parts[1])
                except ValueError:
                    continue
                yield lat, lng, parts[2], parts[3]


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    byp = OUT / "parcels_by_province"
    byp.mkdir(exist_ok=True)
    grid, names = build_grid()
    slugs = [slugify(n) for n in names]

    writers = {}
    counts = defaultdict(int)
    areas = defaultdict(float)
    qh = defaultdict(int)
    total = 0
    nomatch = 0

    def w_for(i):
        if i not in writers:
            writers[i] = gzip.open(byp / f"{slugs[i]}.csv.gz", "wt", compresslevel=6)
            writers[i].write("lat,lng,area_m2,in_qhxd\n")
        return writers[i]

    for lat, lng, ar, flag in read_rows("shard*/parcels.csv.gz"):
        total += 1
        ix = int((lng - LNG0) / STEP)
        iy = int((lat - LAT0) / STEP)
        i = int(grid[iy, ix]) if (0 <= ix < NX and 0 <= iy < NY) else -1
        if i < 0:
            nomatch += 1
            key = "unknown"
        else:
            key = slugs[i]
            counts[key] += 1
            try:
                areas[key] += float(ar)
            except ValueError:
                pass
            if flag == "1":
                qh[key] += 1
        if i >= 0:
            w_for(i).write(f"{lat:.7f},{lng:.7f},{ar},{flag}\n")
        else:
            w_for(-1).write(f"{lat:.7f},{lng:.7f},{ar},{flag}\n")
        if total % 2_000_000 == 0:
            print(f"  {total:,} dòng ...", flush=True)

    for f in writers.values():
        f.close()

    rows = []
    for i, n in enumerate(names):
        k = slugs[i]
        c = counts.get(k, 0)
        if c == 0:
            continue
        rows.append({
            "province": n, "slug": k, "parcels": c,
            "area_ha": round(areas[k] / 10000.0, 1),
            "parcels_in_qhxd": qh.get(k, 0),
        })
    rows.sort(key=lambda r: -r["parcels"])
    with open(OUT / "summary_by_province.csv", "w", newline="", encoding="utf8") as f:
        w = csv.DictWriter(f, fieldnames=["province", "slug", "parcels", "area_ha", "parcels_in_qhxd"])
        w.writeheader()
        w.writerows(rows)
        w.writerow({"province": "TỔNG", "slug": "", "parcels": sum(r["parcels"] for r in rows),
                    "area_ha": round(sum(r["area_ha"] for r in rows), 1),
                    "parcels_in_qhxd": sum(r["parcels_in_qhxd"] for r in rows)})
    json.dump({
        "parcels_total": total,
        "parcels_assigned": total - nomatch,
        "parcels_outside_boundary": nomatch,
        "provinces_with_data": len(rows),
        "area_ha_total": round(sum(r["area_ha"] for r in rows), 1),
        "parcels_in_qhxd": sum(r["parcels_in_qhxd"] for r in rows),
    }, open(OUT / "totals.json", "w"), ensure_ascii=False, indent=1)
    print(f"DONE total={total:,} assigned={total-nomatch:,} provinces={len(rows)}", flush=True)


if __name__ == "__main__":
    main()
