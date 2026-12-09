#!/usr/bin/env python3
"""
Bộ thu thập tin đăng đất (mogi.vn) -> JSON chuẩn hoá.

Dùng: python3 collect_mogi.py --out ../data/listings.json --pages 8
Chỉ đọc dữ liệu công khai, có delay, không đăng nhập, không phá gì.
"""
import argparse
import json
import re
import sys
import time
import unicodedata
from concurrent.futures import ThreadPoolExecutor
from urllib.error import URLError
from urllib.request import Request, urlopen

UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")

PROVINCES = [
    "ha-noi", "tphcm", "da-nang", "khanh-hoa", "lam-dong", "dong-nai",
    "ba-ria-vung-tau", "quang-ninh", "hai-phong", "can-tho", "hue",
    "nghe-an", "thanh-hoa", "binh-dinh", "quang-ngai", "phu-yen",
]

PROVINCE_NAME = {
    "ha-noi": "Hà Nội", "tphcm": "TP. Hồ Chí Minh", "da-nang": "Đà Nẵng",
    "khanh-hoa": "Khánh Hòa", "lam-dong": "Lâm Đồng", "dong-nai": "Đồng Nai",
    "ba-ria-vung-tau": "Bà Rịa - Vũng Tàu", "quang-ninh": "Quảng Ninh",
    "hai-phong": "Hải Phòng", "can-tho": "Cần Thơ", "hue": "Huế",
    "nghe-an": "Nghệ An", "thanh-hoa": "Thanh Hóa", "binh-dinh": "Bình Định",
    "quang-ngai": "Quảng Ngãi", "phu-yen": "Phú Yên",
}


def strip_tags(s: str) -> str:
    s = re.sub(r"<[^>]+>", " ", s or "")
    s = s.replace("&amp;", "&").replace("&nbsp;", " ").replace("&#39;", "'")
    s = s.replace("&quot;", '"').replace("&lt;", "<").replace("&gt;", ">")
    return re.sub(r"\s+", " ", s).strip()


def norm(s: str) -> str:
    s = unicodedata.normalize("NFD", (s or "").lower())
    s = "".join(c for c in s if unicodedata.category(c) != "Mn")
    return s.replace("đ", "d")


def parse_money(text: str):
    """Trả về (price_vnd, price_per_m2, kind). kind: total|per_m2|unknown"""
    t = norm(strip_tags(text))
    if not t or "thoa thuan" in t or "lien he" in t:
        return None, None, "unknown"
    t = t.replace(".", "").replace(",", ".") if re.search(r"\d[\.,]\d{3}", t) else t
    m = re.search(r"(\d+(?:[.,]\d+)?)", t)
    if not m:
        return None, None, "unknown"
    try:
        val = float(m.group(1).replace(",", "."))
    except ValueError:
        return None, None, "unknown"
    per_m2 = "/m" in t or "m2" in t.split("/")[-1]
    if "ty" in t:
        vnd = val * 1_000_000_000
    elif "trieu" in t:
        vnd = val * 1_000_000
    elif "nghin" in t or "ngan" in t:
        vnd = val * 1_000
    else:
        return None, None, "unknown"
    if per_m2:
        return None, vnd, "per_m2"
    return vnd, None, "total"


def parse_area(text: str):
    t = norm(strip_tags(text)).replace(",", ".")
    m = re.search(r"(\d+(?:\.\d+)?)\s*m", t)
    if not m:
        return None
    try:
        a = float(m.group(1))
    except ValueError:
        return None
    return a if 5 <= a <= 200000 else None


def split_block(block: str):
    title = re.search(r'<h2 class="prop-title">(.*?)</h2>', block, re.S)
    url = re.search(r'<a class="link-overlay" href="([^"]+)"', block)
    addr = re.search(r'<div class="prop-addr">(.*?)</div>', block, re.S)
    attrs = re.search(r'<ul class="prop-attr">(.*?)</ul>', block, re.S)
    price = re.search(r'<div class="price">(.*?)</div>', block, re.S)
    created = re.search(r'<div class="prop-created">(.*?)</div>', block, re.S)
    img = re.search(r'<img srcset="([^" ]+)', block)
    area_txt = ""
    if attrs:
        lis = re.findall(r"<li>(.*?)</li>", attrs.group(1), re.S)
        area_txt = lis[0] if lis else ""
    return {
        "title": strip_tags(title.group(1)) if title else "",
        "url": (url.group(1) if url else "").strip(),
        "addr": strip_tags(addr.group(1)) if addr else "",
        "area_text": strip_tags(area_txt),
        "price_text": strip_tags(price.group(1)) if price else "",
        "posted_text": strip_tags(created.group(1)) if created else "",
        "image": (img.group(1) if img else "").strip(),
    }


def fetch(url: str, tries: int = 3) -> str:
    for i in range(tries):
        try:
            req = Request(url, headers={
                "User-Agent": UA,
                "Accept": "text/html,application/xhtml+xml",
                "Accept-Language": "vi-VN,vi;q=0.9,en;q=0.8",
            })
            with urlopen(req, timeout=25) as r:
                return r.read().decode("utf-8", "ignore")
        except (URLError, TimeoutError, OSError) as e:
            if i == tries - 1:
                print(f"  ! {url} -> {e}", file=sys.stderr)
                return ""
            time.sleep(1.5 * (i + 1))
    return ""


def crawl_province(slug: str, pages: int):
    out, seen = [], set()
    for p in range(1, pages + 1):
        url = f"https://mogi.vn/{slug}/mua-dat" + (f"?cp={p}" if p > 1 else "")
        html = fetch(url)
        if not html:
            continue
        m = re.search(r'<ul class="props">(.*?)</ul>\s*</div>', html, re.S)
        chunk = m.group(1) if m else html
        blocks = re.split(r"<li>\s*<div class=\"prop-img\"", chunk)[1:]
        for b in blocks:
            d = split_block('<div class="prop-img"' + b)
            if not d["title"] or not d["url"]:
                continue
            if d["url"] in seen:
                continue
            seen.add(d["url"])
            area = parse_area(d["area_text"])
            total, per_m2, kind = parse_money(d["price_text"])
            if total and area:
                per_m2 = round(total / area)
            if per_m2 and (per_m2 < 200_000 or per_m2 > 3_000_000_000):
                per_m2 = None
            district = d["addr"].split(",")[0].strip() if d["addr"] else ""
            out.append({
                "id": re.sub(r"\D", "", d["url"].split("-id")[-1]) or d["url"][-12:],
                "source": "mogi.vn",
                "url": d["url"],
                "title": d["title"],
                "addr": d["addr"],
                "district": district,
                "province": PROVINCE_NAME.get(slug, slug),
                "area_m2": area,
                "price_text": d["price_text"],
                "price_vnd": int(total) if total else None,
                "price_per_m2": int(per_m2) if per_m2 else None,
                "price_kind": kind,
                "posted_text": d["posted_text"],
                "image": d["image"],
                "kind": "dat" if "dat" in norm(d["title"]) else "nha",
                "collected_at": time.strftime("%Y-%m-%dT%H:%M:%S"),
            })
        time.sleep(0.6)
    print(f"  {slug}: {len(out)} tin", file=sys.stderr)
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="../data/listings.json")
    ap.add_argument("--pages", type=int, default=6)
    ap.add_argument("--provinces", default="")
    args = ap.parse_args()
    slugs = args.provinces.split(",") if args.provinces else PROVINCES
    all_rows = []
    with ThreadPoolExecutor(max_workers=4) as ex:
        for rows in ex.map(lambda s: crawl_province(s, args.pages), slugs):
            all_rows.extend(rows)
    seen, rows = set(), []
    for r in all_rows:
        key = r["id"]
        if key in seen:
            continue
        seen.add(key)
        rows.append(r)
    rows.sort(key=lambda r: (r["province"], r["district"], -(r["price_per_m2"] or 0)))
    with open(args.out, "w", encoding="utf-8") as f:
        json.dump(rows, f, ensure_ascii=False)
    print(f"TOTAL {len(rows)} tin -> {args.out}")


if __name__ == "__main__":
    main()
