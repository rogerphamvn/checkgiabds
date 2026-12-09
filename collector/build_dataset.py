#!/usr/bin/env python3
"""
Dung dataset thi truong tu du lieu cao tho -> bo file JSON tinh cho web.

Vao:  ../data/listings-v2.json  (mang ban ghi tu dg.run)
Ra:   ../frontend/public/data/v2/index.json
      ../frontend/public/data/v2/prov/<slug>.json
      ../data/qc/report.md

Chay:  python3 build_dataset.py
"""
import json
import pathlib
import re
import statistics
import sys
import unicodedata
from collections import Counter, defaultdict

ROOT = pathlib.Path(__file__).resolve().parent
DATA = ROOT.parent / "data"
OUT = ROOT.parent / "frontend" / "public" / "data" / "v2"
QC = DATA / "qc"

GROUP_LABEL = {
    "o": "Đất ở",
    "nn": "Đất nông nghiệp",
    "pnn": "Đất phi nông nghiệp khác",
    "khac": "Khác / chưa rõ",
}
LT_LABEL = {
    "ODT": "Đất ở đô thị (ODT)",
    "ONT": "Đất ở nông thôn (ONT)",
    "O": "Đất ở / thổ cư (O)",
    "CLN": "Đất trồng cây lâu năm (CLN)",
    "HNK": "Đất trồng cây hằng năm (HNK)",
    "LUC": "Đất lúa (LUC)",
    "NTS": "Đất nuôi trồng thủy sản (NTS)",
    "BHK": "Đất bằng chưa sử dụng (BHK)",
    "RSX": "Đất rừng sản xuất (RSX)",
    "LNP": "Đất lâm nghiệp (LNP)",
    "SKC": "Đất cơ sở sản xuất kinh doanh (SKC)",
    "TMD": "Đất thương mại dịch vụ (TMD)",
    "KCN": "Đất khu công nghiệp (KCN)",
    "DVH": "Đất xây dựng (DVH)",
    "DAT_NN": "Đất nông nghiệp (chưa rõ loại)",
    "DAT": "Đất (chưa rõ loại)",
    "KHAC": "Chưa xác định",
}


def slug(s: str) -> str:
    s = s.replace("Đ", "D").replace("đ", "d")
    s = unicodedata.normalize("NFD", s)
    s = "".join(c for c in s if unicodedata.category(c) != "Mn")
    s = re.sub(r"[^a-zA-Z0-9]+", "-", s).strip("-").lower()
    return s


def median(v):
    v = [x for x in v if x]
    return round(statistics.median(v)) if v else 0


def quantile(v, q):
    v = sorted(x for x in v if x)
    if not v:
        return 0
    i = min(len(v) - 1, max(0, int(round(q * (len(v) - 1)))))
    return v[i]


def clean_key(s):
    return re.sub(r"\s+", " ", (s or "").strip())


def resolve_group(land_type: str, land_group: str = "") -> str:
    if land_group in ("o", "nn", "pnn", "dat", "khac"):
        return land_group
    if land_type in ("ODT", "ONT", "O"):
        return "o"
    if land_type in ("CLN", "HNK", "LUC", "NTS", "RSX", "LNP", "DAT_NN"):
        return "nn"
    if land_type in ("SKC", "TMD", "KCN", "DVH", "DGT"):
        return "pnn"
    return "khac"


def valid(r):
    a = r.get("area_m2") or 0
    p = r.get("price_per_m2") or 0
    if a < 10 or a > 2_000_000:
        return "area"
    lt = (r.get("land_type") or "KHAC").upper()
    grp = resolve_group(lt, r.get("land_group") or "")
    min_p = 20_000 if grp == "nn" else (100_000 if grp == "o" else 50_000)
    if p < min_p or p > 3_000_000_000:
        return "price"
    return None


def main():
    src = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else DATA / "listings-v2.json"
    rows = json.loads(src.read_text(encoding="utf-8"))
    n_raw = len(rows)

    drop_reason = Counter()
    seen = set()
    kept = []
    for r in rows:
        url = (r.get("url") or "").strip()
        key = url or f"{r.get('title')}|{r.get('area_m2')}|{r.get('price_vnd')}"
        if key in seen:
            drop_reason["trung url"] += 1
            continue
        seen.add(key)
        bad = valid(r)
        if bad:
            drop_reason[f"loai bo: {bad}"] += 1
            continue
        r["province"] = clean_key(r.get("province") or "")
        r["province_new"] = clean_key(r.get("province_new") or r.get("province") or "")
        r["district"] = clean_key(r.get("district") or "")
        r["ward"] = clean_key(r.get("ward") or "")
        r["land_type"] = (r.get("land_type") or "KHAC").upper()
        r["land_group"] = resolve_group(r["land_type"], r.get("land_group") or "")
        kept.append(r)

    # outlier theo tung tinh + nhom dat (p2..p98), chi de danh dau, khong xoa
    buckets = defaultdict(list)
    for r in kept:
        buckets[(r["province_new"], r["land_group"])].append(r["price_per_m2"])
    bounds = {k: (quantile(v, 0.02), quantile(v, 0.98)) for k, v in buckets.items()}
    n_out = 0
    for r in kept:
        lo, hi = bounds[(r["province_new"], r["land_group"])]
        is_out = bool(lo and hi) and (r["price_per_m2"] < lo or r["price_per_m2"] > hi)
        r["outlier"] = is_out
        if is_out:
            n_out += 1

    stat_rows = [r for r in kept if not r["outlier"]]

    # ---- aggregate ----
    wards = defaultdict(list)
    for r in stat_rows:
        wards[(r["province_new"], r["district"], r["ward"])].append(r)

    def agg(rows_):
        by_group = defaultdict(list)
        by_type = defaultdict(list)
        for r in rows_:
            by_group[r["land_group"]].append(r["price_per_m2"])
            by_type[r["land_type"]].append(r["price_per_m2"])
        return {
            "n": len(rows_),
            "median": median([r["price_per_m2"] for r in rows_]),
            "p25": quantile([r["price_per_m2"] for r in rows_], 0.25),
            "p75": quantile([r["price_per_m2"] for r in rows_], 0.75),
            "min": min((r["price_per_m2"] for r in rows_), default=0),
            "max": max((r["price_per_m2"] for r in rows_), default=0),
            "by_group": {g: {"n": len(v), "median": median(v)} for g, v in by_group.items()},
            "by_type": {
                lt: {
                    "n": len(v),
                    "median": median(v),
                    "p25": quantile(v, 0.25),
                    "p75": quantile(v, 0.75),
                }
                for lt, v in sorted(by_type.items(), key=lambda kv: -len(kv[1]))
            },
        }

    prov_map = defaultdict(lambda: {"rows": [], "districts": defaultdict(list)})
    for r in kept:
        prov_map[r["province_new"]]["rows"].append(r)
        prov_map[r["province_new"]]["districts"][r["district"] or "(chưa rõ)"].append(r)

    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "prov").mkdir(parents=True, exist_ok=True)
    QC.mkdir(parents=True, exist_ok=True)

    index_provs = []
    for pname, pdata in prov_map.items():
        sl = slug(pname)
        stat_p = [r for r in pdata["rows"] if not r["outlier"]]
        a = agg(stat_p)
        dists = []
        for dname, drows in sorted(pdata["districts"].items(), key=lambda kv: -len(kv[1])):
            stat_d = [r for r in drows if not r["outlier"]]
            ward_list = []
            for (pp, dd, wname), wrows in wards.items():
                if pp != pname or dd != dname:
                    continue
                ward_list.append({"name": wname or "(chưa rõ)", **agg([r for r in wrows])})
            ward_list.sort(key=lambda x: -x["n"])
            dists.append({"name": dname, **agg(stat_d), "wards": ward_list})

        listings = []
        for r in sorted(stat_p, key=lambda x: x.get("posted_at") or "", reverse=True):
            item = {
                "id": r.get("id"),
                "u": r.get("url"),
                "t": r.get("title"),
                "a": r.get("addr"),
                "w": r.get("ward"),
                "d": r.get("district"),
                "lt": r.get("land_type"),
                "g": r.get("land_group"),
                "ar": round(r["area_m2"], 1),
                "p": r["price_vnd"],
                "pm": round(r["price_per_m2"]),
                "pt": r.get("price_text"),
                "at": r.get("posted_at"),
                "img": r.get("image"),
                "src": r.get("source"),
            }
            lat = r.get("lat")
            lng = r.get("lng")
            if isinstance(lat, (int, float)) and isinstance(lng, (int, float)):
                if 8.0 <= lat <= 24.0 and 102.0 <= lng <= 110.5:
                    item["lat"] = round(float(lat), 6)
                    item["lng"] = round(float(lng), 6)
            listings.append(item)
        (OUT / "prov" / f"{sl}.json").write_text(json.dumps({
            "slug": sl, "province": pname, "stats": a,
            "districts": dists, "listings": listings,
        }, ensure_ascii=False), encoding="utf-8")
        index_provs.append({
            "slug": sl, "name": pname, "n": len(stat_p), "median": a["median"],
            "by_group": a["by_group"],
            "by_type": a["by_type"],
            "n_ward": sum(len(d["wards"]) for d in dists),
            "n_district": len(dists),
        })

    index_provs.sort(key=lambda x: -x["n"])
    n_ward_total = len({(r["province_new"], r["district"], r["ward"]) for r in stat_rows})
    index = {
        "generated_at": __import__("datetime").datetime.now(__import__("datetime").timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "source_file": src.name,
        "n_posts": len(stat_rows),
        "n_raw": n_raw,
        "n_kept": len(kept),
        "n_outlier": sum(1 for r in kept if r["outlier"]),
        "n_ward": n_ward_total,
        "n_province": len(index_provs),
        "land_types": [{"code": k, "label": LT_LABEL.get(k, k)} for k in sorted({r["land_type"] for r in kept})],
        "groups": [{"code": k, "label": v} for k, v in GROUP_LABEL.items()],
        "provinces": index_provs,
    }
    (OUT / "index.json").write_text(json.dumps(index, ensure_ascii=False), encoding="utf-8")

    # ---- QC ----
    miss_ward = sum(1 for r in kept if not r["ward"])
    miss_price = sum(1 for r in rows if not r.get("price_per_m2"))
    unk = sum(1 for r in kept if r["land_type"] == "KHAC")
    thin_n = sum(1 for w in wards.values() if len(w) < 3)
    lines = [
        "# QC dữ liệu thị trường",
        "",
        f"- Sinh lúc: {index['generated_at']} UTC",
        f"- Nguồn thô: `{src.name}` — {n_raw} bản ghi",
        f"- Giữ lại: **{len(kept)}** · bỏ khi làm sạch: {n_raw - len(kept)}",
        f"- Trùng lặp bỏ: {drop_reason.get('trung url', 0)}",
        f"- Ngoại lai (p2–p98 theo tỉnh×nhóm đất, không dùng để tính trung vị): {n_out} ({n_out / max(1, len(kept)) * 100:.1f}%)",
        f"- Thiếu phường/xã: {miss_ward} ({miss_ward / max(1, len(kept)) * 100:.1f}%) · thiếu giá/m²: {miss_price}",
        f"- Loại đất chưa xác định: {unk} ({unk / max(1, len(kept)) * 100:.1f}%)",
        f"- Đơn vị quá mỏng (<3 tin, không nên hiển thị như giá đại diện): {thin_n}",
        f"- Tổng: {len(stat_rows)} tin dùng được · {n_ward_total} phường/xã · {len(index_provs)} tỉnh/thành",
        "",
        "## Theo tỉnh",
        "",
        "| Tỉnh/thành | Tin | Phường/xã | Trung vị đ/m² |",
        "|---|---:|---:|---:|",
    ]
    for p in index_provs:
        lines.append(f"| {p['name']} | {p['n']} | {p['n_ward']} | {p['median']:,} |")
    lines += ["", "## Theo loại đất", "", "| Loại | Tin | Trung vị đ/m² |", "|---|---:|---:|"]
    for k in sorted({r["land_type"] for r in kept}):
        v = [r["price_per_m2"] for r in kept if r["land_type"] == k]
        lines.append(f"| {LT_LABEL.get(k, k)} | {len(v)} | {median(v):,} |")
    lines += ["", "## Bỏ vì lý do", ""]
    for k, v in drop_reason.most_common():
        lines.append(f"- {k}: {v}")
    (QC / "report.md").write_text("\n".join(lines) + "\n", encoding="utf-8")

    print(json.dumps({
        "n_raw": n_raw,
        "n_kept": len(kept),
        "n_outlier": sum(1 for r in kept if r["outlier"]),
        "n_used": len(stat_rows),
        "n_ward": n_ward_total, "n_province": len(index_provs),
        "outlier": n_out, "miss_ward_pct": round(miss_ward / max(1, len(kept)) * 100, 1),
        "files": str(OUT), "qc": str(QC / "report.md"),
    }, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
