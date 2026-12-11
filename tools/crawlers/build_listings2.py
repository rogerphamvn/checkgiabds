#!/usr/bin/env python3
"""Gộp + chuẩn hoá tin đăng từ nhiều đợt cào (data_listings, data_listings2...).
Khử trùng theo mã tin; tách tỉnh đúng kể cả URL cấp phường/quận/huyện/đường."""
import argparse, csv, json, re, statistics
from collections import defaultdict
from pathlib import Path

UNIT = {"tỷ": 1e9, "ty": 1e9, "triệu": 1e6, "trieu": 1e6, "tr": 1e6,
        "nghìn": 1e3, "nghin": 1e3, "ngàn": 1e3}
PREFIX = ("mua-ban-dat-tho-cu-", "mua-ban-nha-dat-", "mua-ban-dat-", "mua-ban-")
SUB = ("-quan-", "-huyen-", "-phuong-", "-xa-", "-thi-tran-", "-thi-xa-", "-duong-")


def num(s):
    if not s:
        return None
    s = s.strip().replace(" ", "")
    if "," in s and "." in s:
        s = s.replace(".", "").replace(",", ".") if s.rfind(",") > s.rfind(".") else s.replace(",", "")
    elif "," in s:
        s = s.replace(",", ".")
    try:
        return float(s)
    except Exception:
        return None


def money(txt, unit):
    v = num(txt)
    return None if v is None else v * UNIT.get((unit or "").lower(), 1)


def load_provinces(areas_file):
    provs = set()
    for l in Path(areas_file).read_text().splitlines():
        l = l.strip()
        if not l:
            continue
        s = l.rstrip("/").split("/")[-1]
        for p in PREFIX:
            if s.startswith(p):
                s = s[len(p):]
                break
        provs.add(s)
    return sorted(provs, key=len, reverse=True)


def prov_from_url(u, provs):
    seg = u.split("?")[0].rstrip("/").split("/")[-1]
    for p in PREFIX:
        if seg.startswith(p):
            seg = seg[len(p):]
            break
    # cấp phường/quận/đường -> tỉnh là hậu tố
    for pr in provs:
        if seg == pr or seg.endswith("-" + pr):
            return pr
    return seg or None


def parse(t):
    t = t or ""
    out = {}
    m = re.search(r"([\d.,]+)\s*(tỷ|triệu|tr)\b", t, re.I)
    if m:
        out["price_vnd"] = money(m.group(1), m.group(2))
    m = re.search(r"([\d.,]+)\s*m²", t, re.I)
    if m:
        out["area_m2"] = num(m.group(1))
    m = re.search(r"([\d.,]+)\s*(nghìn|triệu|tr|ngàn)\s*/\s*m²", t, re.I)
    if m:
        out["price_per_m2"] = money(m.group(1), m.group(2))
    m = re.search(r"([\d.,]+)\s*(triệu|tr)\s*/\s*m\s*ngang", t, re.I)
    if m:
        out["price_per_m_front"] = money(m.group(1), m.group(2))
    m = re.search(r"\(Mới\)", t)
    out["address_new"] = t.split("(Mới)")[0].strip()[-160:] if m else None
    return out


def q(vals, t):
    vals = sorted(vals)
    return vals[int(round((len(vals) - 1) * t))]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--inputs", nargs="+", default=["data_listings/listings.jsonl",
                                                    "data_listings2/listings.jsonl"])
    ap.add_argument("--areas", default="areas_all.txt")
    ap.add_argument("--out", default="data_listings_all/build")
    a = ap.parse_args()

    provs = load_provinces(a.areas)
    od = Path(a.out); od.mkdir(parents=True, exist_ok=True)
    seen = {}
    n = 0
    for f in a.inputs:
        p = Path(f)
        if not p.exists():
            continue
        for line in open(p, encoding="utf8"):
            try:
                r = json.loads(line)
            except Exception:
                continue
            n += 1
            key = r.get("ma_tin") or (r.get("text") or "")[:80]
            rec = {**r, **parse(r.get("text"))}
            pu = r.get("page_url") or ""
            rec["province_slug"] = prov_from_url(pu, provs)
            rec["kind"] = "nha" if "mua-ban-nha-dat" in pu else "dat"
            seen[key] = rec
    rows = list(seen.values())

    cols = ["ma_tin", "province_slug", "kind", "price_vnd", "area_m2", "price_per_m2",
            "price_per_m_front", "address_new", "link", "page_url", "ts", "text"]
    with open(od / "listings_guland.jsonl", "w", encoding="utf8") as f:
        for r in rows:
            f.write(json.dumps({k: r.get(k) for k in cols}, ensure_ascii=False) + "\n")
    with open(od / "listings_guland_excel.csv", "w", newline="", encoding="utf-8-sig") as f:
        wr = csv.DictWriter(f, fieldnames=cols, extrasaction="ignore")
        wr.writeheader(); wr.writerows(rows)

    by = defaultdict(list)
    odd = 0
    for r in rows:
        p, pr, ar = r.get("province_slug"), r.get("price_vnd"), r.get("area_m2")
        if p and pr and ar and ar >= 20:
            v = pr / ar
            if 50_000 <= v <= 2_000_000_000:
                by[p].append(v)
            else:
                odd += 1

    cnt = defaultdict(int)
    for r in rows:
        cnt[r.get("province_slug")] += 1
    with open(od / "price_stats_by_province.csv", "w", newline="", encoding="utf-8-sig") as f:
        wr = csv.writer(f)
        wr.writerow(["province_slug", "n_listings", "n_with_price",
                     "median_vnd_per_m2", "p25", "p75", "min", "max"])
        for p, vals in sorted(by.items(), key=lambda x: -len(x[1])):
            wr.writerow([p, cnt[p], len(vals), int(statistics.median(vals)),
                         int(q(vals, .25)), int(q(vals, .75)), int(min(vals)), int(max(vals))])

    byk = defaultdict(list)
    for r in rows:
        p, pr, ar = r.get("province_slug"), r.get("price_vnd"), r.get("area_m2")
        if p and pr and ar and ar >= 20:
            v = pr / ar
            if 50_000 <= v <= 2_000_000_000:
                byk[(p, r.get("kind"))].append(v)
    with open(od / "price_stats_by_province_kind.csv", "w", newline="", encoding="utf-8-sig") as f:
        wr = csv.writer(f)
        wr.writerow(["province_slug", "kind", "n", "median_vnd_per_m2", "p25", "p75"])
        for (p, k), vals in sorted(byk.items(), key=lambda x: -len(x[1])):
            wr.writerow([p, k, len(vals), int(statistics.median(vals)),
                         int(q(vals, .25)), int(q(vals, .75))])

    stats = {"raw_rows": n, "unique_listings": len(rows),
             "with_price": sum(1 for r in rows if r.get("price_vnd")),
             "with_area": sum(1 for r in rows if r.get("area_m2")),
             "with_both": sum(1 for r in rows if r.get("price_vnd") and r.get("area_m2")),
             "provinces": len({r.get("province_slug") for r in rows if r.get("province_slug")}),
             "outlier_dropped": odd}
    (od / "stats.json").write_text(json.dumps(stats, ensure_ascii=False, indent=1))
    print(json.dumps(stats, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
