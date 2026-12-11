#!/usr/bin/env python3
"""Gộp toàn bộ dữ liệu quy hoạch Guland (+ qhviet metadata) thành 1 catalog quốc gia.

Nguồn:
  data2/layers2.jsonl        — lớp từ trang soi-quy-hoach cấp tỉnh/quận/huyện/đường (crawl.py|crawl2.py)
  data3/wards.jsonl          — lớp riêng của từng phường/xã (crawl_ward_async.py)
  ../zoning-kit/data/zoning-catalog-national.json — catalog cũ đã gộp (guland + qhviet)

Ra:
  national/zoning_layers_national.jsonl   — 1 dòng / lớp (đã khử trùng theo tile)
  national/zoning_layers_national.csv
  national/wards_index.csv                — 1 dòng / phường đã cào
  national/coverage_by_province.csv       — độ phủ từng tỉnh
  national/stats.json
"""
import argparse, csv, json, re, unicodedata
from collections import Counter, defaultdict
from pathlib import Path

KIND_RULES = [
    ("detail_1_500", r"1\s*/\s*500|1-500|tỷ lệ 1/500"),
    ("phankhu",      r"phân khu|phan khu|1\s*/\s*2000|1-2000|qhpk"),
    ("kh_nam",       r"^\s*kh\s*20\d\d|kế hoạch sử dụng đất|ke hoach su dung dat|kế hoạch sdđ"),
    ("sud_2030",     r"2030|sử dụng đất|su dung dat|sdđ|sdd|qhsdd"),
    ("xd",           r"qpxd|qhxd|qh-xd|xây dựng|xay dung|nông thôn mới|nong thon moi"),
    ("chung",        r"chung|qhc|tổng thể|tong the|định hướng|dinh huong|ranh giới|ranh gioi|liên hệ vùng"),
]

KIND_LABEL = {
    "sud_2030": "Quy hoạch sử dụng đất đến 2030",
    "detail_1_500": "Quy hoạch chi tiết 1/500",
    "phankhu": "Quy hoạch phân khu 1/2000",
    "xd": "Quy hoạch xây dựng",
    "chung": "Quy hoạch chung / định hướng",
    "kh_nam": "Kế hoạch sử dụng đất theo năm",
    "khac": "Khác",
}


def kind_of(name: str) -> str:
    n = (name or "").lower()
    for k, pat in KIND_RULES:
        if re.search(pat, n):
            return k
    return "khac"


ALIAS = {
    "tp-ho-chi-minh": "TP. Hồ Chí Minh",
    "ho-chi-minh": "TP. Hồ Chí Minh",
    "hcm": "TP. Hồ Chí Minh",
    "ba-ria-vung-tau": "Bà Rịa - Vũng Tàu",
    "thua-thien-hue": "Thừa Thiên Huế",
    "dak-lak": "Đắk Lắk",
    "dak-nong": "Đắk Nông",
}


def slugify(s: str) -> str:
    s = unicodedata.normalize("NFD", s or "")
    s = "".join(c for c in s if unicodedata.category(c) != "Mn")
    s = s.replace("đ", "d").replace("Đ", "D").lower()
    s = re.sub(r"[^a-z0-9]+", "-", s).strip("-")
    return s


def norm_tile(t: str) -> str:
    if not t:
        return ""
    t = t.split("?")[0].strip().lower()
    t = t.replace("/{z}/{x}/{y}.png", "/{z}/{x}/{y}.png")
    return t.rstrip("/")


URL_RE = re.compile(r"guland\.vn/soi-quy-hoach/([^/?#]+)(?:/([^/?#]+))?(?:/([^/?#]+))?")


def parse_url(url: str):
    """-> (province_slug, district_slug|null, ward_slug|null)"""
    m = URL_RE.search(url or "")
    if not m:
        return None, None, None
    p, a, b = m.groups()
    if b:
        return p, a, b
    return p, None, a


def host_of(t: str) -> str:
    m = re.match(r"^https?://([^/]+)", t or "")
    return m.group(1) if m else ""


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base-catalog", default="../zoning-kit/data/zoning-catalog-national.json")
    ap.add_argument("--layers2", default="data2/layers2.jsonl")
    ap.add_argument("--wards", default="data3/wards.jsonl")
    ap.add_argument("--urls", default="urls_ward.txt")
    ap.add_argument("--provinces", default="../qhviet-crawl/bulk/out/provinces.json")
    ap.add_argument("--out", default="national")
    a = ap.parse_args()

    od = Path(a.out); od.mkdir(parents=True, exist_ok=True)

    # slug -> tên tỉnh (34 tỉnh sau sáp nhập 2025)
    prov_by_slug = {}
    try:
        pj = json.loads(Path(a.provinces).read_text(encoding="utf8"))
        for p in pj.get("data", []):
            prov_by_slug[slugify(p["name"])] = p["name"]
            for c in p.get("childs", []):
                prov_by_slug.setdefault(slugify(c["name"]), c["name"])
    except Exception:
        pass

    layers = {}          # tile -> dict
    order = []
    stat = Counter()

    def add(rec, src):
        t = norm_tile(rec.get("tile"))
        if not t or "{z}" not in t:
            stat["skip_no_tile"] += 1
            return
        if t in layers:
            stat["dup"] += 1
            ex = layers[t]
            # giữ tên dài hơn / có nghĩa hơn, bổ sung toạ độ nếu thiếu
            if rec.get("name") and len(str(rec["name"])) > len(str(ex.get("name") or "")):
                ex["name"] = rec["name"]
            for k in ("fly_lat", "fly_lng", "min_zoom", "max_zoom", "tile_2030"):
                if not ex.get(k) and rec.get(k):
                    ex[k] = rec.get(k)
            return
        pslug = rec.get("province_slug") or rec.get("province")
        pslug = slugify(pslug) if pslug else None
        rec["tile"] = t
        rec["host"] = host_of(t)
        rec["province_slug"] = pslug
        rec["province"] = (prov_by_slug.get(pslug) or ALIAS.get(pslug)
                           or (rec.get("province") if rec.get("province") and "-" not in str(rec.get("province")) else None))
        rec["kind"] = kind_of(rec.get("name"))
        rec["kind_label"] = KIND_LABEL[rec["kind"]]
        rec["source"] = src
        rec["id"] = f"{src}:{len(order)+1}"
        layers[t] = rec
        order.append(t)
        stat[f"added_{src}"] += 1

    # 1) catalog cũ (guland cấp tỉnh/huyện + qhviet)
    base_n = 0
    bp = Path(a.base_catalog)
    if bp.exists():
        base = json.loads(bp.read_text(encoding="utf8"))
        for l in base.get("layers", []):
            base_n += 1
            add({"name": l.get("name"), "tile": l.get("tile"),
                 "tile_2030": l.get("tile_alt") or l.get("tile_2030"),
                 "min_zoom": l.get("min_zoom"), "max_zoom": l.get("max_zoom"),
                 "fly_lat": None, "fly_lng": None,
                 "province_slug": l.get("province") if isinstance(l.get("province"), str) and "-" in (l.get("province") or "") else None,
                 "province": l.get("province") if isinstance(l.get("province"), str) and "-" not in (l.get("province") or "") else None,
                 "district": l.get("district"), "ward": l.get("ward"),
                 "page": l.get("page")}, l.get("source") or "guland")

    # 2) data2 — trang soi-quy-hoach cấp tỉnh/huyện
    province_by_path = {}
    try:
        for line in Path(a.layers2).read_text(encoding="utf8").splitlines():
            if not line.strip():
                continue
            r = json.loads(line)
            url = r.get("source_page") or ""
            pslug, dslug, wslug = parse_url(url)
            if pslug:
                province_by_path[pslug] = True
            add({"name": r.get("name"), "tile": r.get("tile"),
                 "tile_2030": r.get("tile_2030"),
                 "min_zoom": r.get("min_zoom"), "max_zoom": r.get("max_zoom"),
                 "fly_lat": r.get("fly_lat"), "fly_lng": r.get("fly_lng"),
                 "province_slug": pslug, "district": dslug, "ward": wslug,
                 "page": url}, "guland")
        stat["layers2_rows"] = base_n and stat.get("layers2_rows") or 0
    except Exception as e:
        print("layers2 skip", e)

    # 3) data3 — lớp riêng từng phường
    wards = []
    wp = Path(a.wards)
    if wp.exists():
        for line in wp.read_text(encoding="utf8").splitlines():
            if not line.strip():
                continue
            try:
                w = json.loads(line)
            except Exception:
                continue
            ps, ds, ws = parse_url(w.get("url") or "")
            w["province"], w["district"], w["ward"] = ps, ds, ws
            wards.append(w)
            for L in w.get("layers") or []:
                add({"name": L.get("name"), "tile": L.get("tile"),
                     "tile_2030": L.get("t2030"),
                     "min_zoom": L.get("minz"), "max_zoom": L.get("maxz"),
                     "fly_lat": L.get("lat"), "fly_lng": L.get("lng"),
                     "province_slug": w.get("province"), "district": w.get("district"),
                     "ward": w.get("ward"), "page": w.get("url")}, "guland")

    # ghi jsonl + csv
    cols = ["id", "source", "name", "kind", "kind_label", "province", "province_slug",
            "district", "ward", "tile", "tile_2030", "min_zoom", "max_zoom",
            "fly_lat", "fly_lng", "host", "page"]
    with open(od / "zoning_layers_national.jsonl", "w", encoding="utf8") as f:
        for t in order:
            f.write(json.dumps(layers[t], ensure_ascii=False) + "\n")
    with open(od / "zoning_layers_national.csv", "w", newline="", encoding="utf-8") as f:
        wr = csv.DictWriter(f, fieldnames=cols, extrasaction="ignore")
        wr.writeheader()
        for t in order:
            wr.writerow(layers[t])

    # bản Excel-friendly (UTF-8 BOM) — mở bằng Excel không lỗi dấu
    with open(od / "zoning_layers_national_excel.csv", "w", newline="", encoding="utf-8-sig") as f:
        wr = csv.DictWriter(f, fieldnames=cols, extrasaction="ignore")
        wr.writeheader()
        for t in order:
            wr.writerow(layers[t])

    # wards_index + ward_layers
    with open(od / "wards_index.csv", "w", newline="", encoding="utf-8") as f:
        wr = csv.writer(f)
        wr.writerow(["province_slug", "province", "district", "ward", "title",
                     "n_layers", "layer_names", "n_unique_tiles", "url"])
        for w in wards:
            lns = [L.get("name") or "" for L in (w.get("layers") or [])]
            wr.writerow([w.get("province"), prov_by_slug.get(w.get("province")),
                         w.get("district"), w.get("ward"),
                         (w.get("title") or "").replace("\n", " "), w.get("n_layers"),
                         " | ".join(lns),
                         len({norm_tile(L.get("tile")) for L in (w.get("layers") or [])}),
                         w.get("url")])

    by_ward = {}
    for w in wards:
        key = f"{w.get('province')}/{w.get('district')}/{w.get('ward')}"
        by_ward[key] = {"province": prov_by_slug.get(w.get("province")),
                        "title": w.get("title"),
                        "layers": [{**L, "kind": kind_of(L.get("name"))}
                                   for L in (w.get("layers") or [])],
                        "source": w.get("url")}
    json.dump(by_ward, open(od / "ward_layers.json", "w"), ensure_ascii=False)

    # coverage theo tỉnh
    all_urls = []
    up = Path(a.urls)
    if up.exists():
        all_urls = [l.strip() for l in up.read_text(encoding="utf8").splitlines() if l.strip()]
    total_by_prov = Counter()
    for u in all_urls:
        ps, _d, _w = parse_url(u)
        if ps:
            total_by_prov[ps] += 1
    done_by_prov = Counter(w.get("province") for w in wards)
    lay_by_prov = Counter()
    for t in order:
        lay_by_prov[layers[t].get("province_slug")] += 1
    with open(od / "coverage_by_province.csv", "w", newline="", encoding="utf-8") as f:
        wr = csv.writer(f)
        wr.writerow(["province_slug", "province", "wards_total", "wards_crawled",
                     "pct", "layers"])
        for p in sorted(total_by_prov, key=lambda x: -total_by_prov[x]):
            tot = total_by_prov[p]; dn = done_by_prov.get(p, 0)
            wr.writerow([p, prov_by_slug.get(p, ""), tot, dn,
                         round(dn * 100.0 / tot, 1) if tot else 0, lay_by_prov.get(p, 0)])

    kinds = Counter(layers[t]["kind"] for t in order)
    hosts = Counter(layers[t]["host"] for t in order)
    out = {
        "generated_at": __import__("datetime").datetime.now().isoformat(timespec="seconds"),
        "layers_total": len(order),
        "layers_by_kind": dict(kinds),
        "layers_by_kind_label": {KIND_LABEL[k]: v for k, v in kinds.items()},
        "hosts": dict(hosts.most_common(15)),
        "wards_crawled": len(wards),
        "wards_total_in_list": len(all_urls),
        "wards_with_layers": sum(1 for w in wards if w.get("n_layers")),
        "layer_rows_raw": sum(w.get("n_layers") or 0 for w in wards),
        "provinces_covered": len({layers[t].get("province_slug") for t in order}),
        "dedup": dict(stat),
    }
    try:
        pj = json.loads(Path(a.provinces).read_text(encoding="utf8"))
        rows = []
        for p in pj.get("data", []):
            for c in p.get("childs", []):
                rows.append({"old_province": c["name"], "old_slug": slugify(c["name"]),
                             "new_province": p["name"], "new_slug": slugify(p["name"]),
                             "is_main": bool(c.get("is_main"))})
        with open(od / "province_merger_2025.csv", "w", newline="", encoding="utf-8") as f:
            wr = csv.DictWriter(f, fieldnames=["old_slug", "old_province", "new_slug",
                                               "new_province", "is_main"])
            wr.writeheader(); wr.writerows(rows)
    except Exception as e:
        print("merger skip", e)

    json.dump(out, open(od / "stats.json", "w"), ensure_ascii=False, indent=1)
    print(json.dumps(out, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
