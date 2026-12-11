#!/usr/bin/env python3
"""Chuẩn hoá dữ liệu ranh thửa: CSV (không polygon) + thống kê theo phường + GeoJSON.gz chia khúc."""
import argparse, csv, gzip, json, statistics
from collections import defaultdict
from pathlib import Path


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dir", default="data_parcels")
    ap.add_argument("--chunk-bytes", type=int, default=8_000_000)
    a = ap.parse_args()

    root = Path(a.dir)
    rows_total = 0
    summary = []
    for d in sorted(p for p in root.iterdir() if p.is_dir() and p.name != "test_baoloc"):
        src = d / "parcels.jsonl"
        if not src.exists():
            continue
        out = d / "build"
        out.mkdir(exist_ok=True)
        stats = defaultdict(lambda: [0, 0.0])
        n = 0
        with open(out / "parcels.csv", "w", newline="", encoding="utf-8-sig") as fcsv:
            w = csv.writer(fcsv)
            w.writerow(["lng", "lat", "area_m2", "in_qhxd", "ward", "province", "tile"])
            # geojson chunks
            chunk_idx = 0
            chunk_feats = []
            chunk_bytes = 0
            fgz = gzip.open(out / f"parcels_part{chunk_idx:02d}.geojson.gz", "wt", encoding="utf8")
            fgz.write('{"type":"FeatureCollection","features":[')
            first = True

            for line in open(src, encoding="utf8"):
                try:
                    r = json.loads(line)
                except Exception:
                    continue
                n += 1
                w.writerow([r.get("lng"), r.get("lat"), r.get("area_m2"), r.get("in_qhxd"),
                            r.get("ward"), r.get("province"), r.get("tile")])
                key = r.get("ward") or "?"
                stats[key][0] += 1
                stats[key][1] += float(r.get("area_m2") or 0)
                if r.get("poly"):
                    feat = json.dumps({"type": "Feature",
                                       "properties": {"area_m2": r.get("area_m2"),
                                                      "ward": r.get("ward"),
                                                      "province": r.get("province"),
                                                      "in_qhxd": r.get("in_qhxd")},
                                       "geometry": {"type": "Polygon", "coordinates": r["poly"]}},
                                      ensure_ascii=False)
                    if not first:
                        fgz.write(",")
                    fgz.write(feat)
                    first = False
                    chunk_bytes += len(feat)
                    if chunk_bytes > a.chunk_bytes:
                        fgz.write("]}")
                        fgz.close()
                        chunk_idx += 1
                        fgz = gzip.open(out / f"parcels_part{chunk_idx:02d}.geojson.gz", "wt", encoding="utf8")
                        fgz.write('{"type":"FeatureCollection","features":[')
                        first = True
                        chunk_bytes = 0
            fgz.write("]}")
            fgz.close()

        with open(out / "stats_by_ward.csv", "w", newline="", encoding="utf-8-sig") as f:
            wr = csv.writer(f)
            wr.writerow(["ward", "parcels", "area_m2_total", "area_m2_avg"])
            tot = 0
            for k, (c, s) in sorted(stats.items(), key=lambda x: -x[1][0]):
                wr.writerow([k, c, round(s, 1), round(s / c, 1) if c else 0])
                tot += c
        summary.append({"area": d.name, "parcels": n,
                        "wards": len(stats),
                        "area_ha": round(sum(v[1] for v in stats.values()) / 10000, 1),
                        "chunks": chunk_idx + 1})
        rows_total += n
        print(d.name, n, "thua |", chunk_idx + 1, "chunk geojson", flush=True)

    (root / "summary.json").write_text(json.dumps(summary, ensure_ascii=False, indent=1))
    print("TOTAL", rows_total)


if __name__ == "__main__":
    main()
