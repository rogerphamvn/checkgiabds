"""Nguồn mogi.vn — tin đăng đất, có trang chi tiết chứa địa chỉ đầy đủ tới xã/phường."""
import re

from .. import admin
from ..http import fetch
from ..landtype import classify
from ..text import clean, norm, parse_area, parse_date, parse_money, price_per_m2

SOURCE = "mogi.vn"
BASE = "https://mogi.vn"

# slug -> tên tỉnh (mogi vẫn dùng địa giới trước sáp nhập)
PROVINCES = {
    "ha-noi": "Hà Nội", "tphcm": "TP. Hồ Chí Minh", "da-nang": "Đà Nẵng",
    "hai-phong": "Hải Phòng", "can-tho": "Cần Thơ", "hue": "Huế",
    "dong-nai": "Đồng Nai", "lam-dong": "Lâm Đồng", "khanh-hoa": "Khánh Hòa",
    "ba-ria-vung-tau": "Bà Rịa - Vũng Tàu", "binh-duong": "Bình Dương",
    "quang-ninh": "Quảng Ninh", "thanh-hoa": "Thanh Hóa", "nghe-an": "Nghệ An",
    "binh-dinh": "Bình Định", "phu-yen": "Phú Yên", "quang-ngai": "Quảng Ngãi",
    "gia-lai": "Gia Lai", "dak-lak": "Đắk Lắk", "dak-nong": "Đắk Nông",
    "lam-dong-cu": "Lâm Đồng", "ba-ria": "Bà Rịa - Vũng Tàu",
    "an-giang": "An Giang", "dong-thap": "Đồng Tháp", "long-an": "Long An",
    "tien-giang": "Tiền Giang", "ben-tre": "Bến Tre", "vinh-long": "Vĩnh Long",
    "tra-vinh": "Trà Vinh", "soc-trang": "Sóc Trăng", "bac-lieu": "Bạc Liêu",
    "ca-mau": "Cà Mau", "kien-giang": "Kiên Giang", "hau-giang": "Hậu Giang",
    "tay-ninh": "Tây Ninh", "binh-phuoc": "Bình Phước", "ninh-thuan": "Ninh Thuận",
    "quang-tri": "Quảng Trị", "quang-binh": "Quảng Bình", "ha-tinh": "Hà Tĩnh",
    "quang-nam": "Quảng Nam", "thua-thien-hue": "Huế", "quang-ngai-cu": "Quảng Ngãi",
    "kon-tum": "Kon Tum", "yen-bai": "Yên Bái", "lao-cai": "Lào Cai",
    "son-la": "Sơn La", "hoa-binh": "Hòa Bình", "phu-tho": "Phú Thọ",
    "thai-nguyen": "Thái Nguyên", "bac-giang": "Bắc Giang", "bac-ninh": "Bắc Ninh",
    "hung-yen": "Hưng Yên", "hai-duong": "Hải Dương", "thai-binh": "Thái Bình",
    "nam-dinh": "Nam Định", "ha-nam": "Hà Nam", "ninh-binh": "Ninh Bình",
    "vinh-phuc": "Vĩnh Phúc", "bac-can": "Bắc Kạn", "cao-bang": "Cao Bằng",
    "lang-son": "Lạng Sơn", "quang-ninh2": "Quảng Ninh", "dien-bien": "Điện Biên",
    "lai-chau": "Lai Châu", "tuyen-quang": "Tuyên Quang", "ha-giang": "Hà Giang",
}

CATEGORIES = ["mua-dat", "mua-dat-tho-cu", "mua-dat-nong-nghiep", "mua-dat-kho-xuong"]


def _split_block(block: str) -> dict:
    title = re.search(r'<h2 class="prop-title">(.*?)</h2>', block, re.S)
    url = re.search(r'<a class="link-overlay" href="([^"]+)"', block)
    addr = re.search(r'<div class="prop-addr">(.*?)</div>', block, re.S)
    attrs = re.search(r'<ul class="prop-attr">(.*?)</ul>', block, re.S)
    price = re.search(r'<div class="price">(.*?)</div>', block, re.S)
    created = re.search(r'<div class="prop-created">(.*?)</div>', block, re.S)
    img = re.search(r'<img srcset="([^" ]+)', block) or re.search(r'<img[^>]+data-src="([^"]+)"', block)
    area_txt = ""
    if attrs:
        lis = re.findall(r"<li>(.*?)</li>", attrs.group(1), re.S)
        area_txt = clean(lis[0]) if lis else ""
    return {
        "title": clean(title.group(1)) if title else "",
        "url": (url.group(1) if url else "").strip(),
        "addr": clean(addr.group(1)) if addr else "",
        "area_text": area_txt,
        "price_text": clean(price.group(1)) if price else "",
        "posted_text": clean(created.group(1)) if created else "",
        "image": (img.group(1) if img else "").strip(),
    }


def list_page(province_slug: str, category: str, page: int) -> list[dict]:
    url = f"{BASE}/{province_slug}/{category}" + (f"?cp={page}" if page > 1 else "")
    html = fetch(url)
    if not html:
        return []
    m = re.search(r'<ul class="props">(.*?)</ul>\s*</div>', html, re.S)
    chunk = m.group(1) if m else html
    blocks = re.split(r'<li>\s*<div class="prop-img"', chunk)[1:]
    rows = []
    for b in blocks:
        d = _split_block('<div class="prop-img"' + b)
        if not d["title"] or not d["url"]:
            continue
        d["province_slug"] = province_slug
        d["category"] = category
        rows.append(d)
    return rows


def detail(url: str) -> dict:
    html = fetch(url)
    if not html:
        return {}
    out = {}
    m = re.search(r'<div class="address">\s*(.*?)\s*</div>', html, re.S)
    if m:
        out["addr_full"] = clean(m.group(1))
    m = re.search(r'<div class="title">\s*<h1>(.*?)</h1>', html, re.S)
    if m:
        out["title"] = clean(m.group(1))
    m = re.search(r'<div class="price">\s*(.*?)\s*</div>', html, re.S)
    if m:
        out["price_text"] = clean(m.group(1))
    m = re.search(r"Diện tích đất</span>\s*<span>(.*?)</span>", html, re.S)
    if m:
        out["area_text"] = clean(m.group(1))
    m = re.search(r"Ngày đăng</span>\s*<span>(.*?)</span>", html, re.S)
    if m:
        out["posted_text"] = clean(m.group(1))
    m = re.search(r"Mức giá</span>\s*<span>(.*?)</span>", html, re.S)
    if m and not out.get("price_text"):
        out["price_text"] = clean(m.group(1))
    return out


def build(row: dict, det: dict | None = None) -> dict | None:
    det = det or {}
    url = row["url"]
    if url.startswith("/"):
        url = BASE + url
    title = det.get("title") or row["title"]
    addr_full = det.get("addr_full") or row["addr"]
    province_hint = PROVINCES.get(row.get("province_slug", ""), "")
    loc = admin.split_address(addr_full, province_hint)
    area = parse_area(det.get("area_text") or row["area_text"]) or parse_area(title)
    price_text = det.get("price_text") or row["price_text"]
    total, per_m2_explicit, kind = parse_money(price_text)
    per_m2 = price_per_m2(total, area, kind, per_m2_explicit)
    lt = classify(title, "", url, loc["ward_is_phuong"])
    posted = parse_date(det.get("posted_text") or row["posted_text"]) or ""
    listing_id = ""
    m = re.search(r"-id(\d+)$", url)
    if m:
        listing_id = m.group(1)
    else:
        listing_id = re.sub(r"\W", "", url[-16:])
    return {
        "id": f"mogi-{listing_id}",
        "source": SOURCE,
        "url": url,
        "title": title,
        "addr": addr_full,
        "ward": loc["ward"],
        "district": loc["district"],
        "province": loc["province"] or province_hint,
        "province_new": loc.get("province_new") or "",
        "area_m2": area,
        "price_text": price_text,
        "price_vnd": total,
        "price_per_m2": per_m2,
        "price_kind": kind,
        "posted_text": row["posted_text"],
        "posted_at": posted,
        "image": row["image"],
        "kind": "dat" if "dat" in norm(title) else "nha",
        "land_type": lt["code"],
        "land_type_label": lt["label"],
        "land_group": lt["group"],
        "land_type_basis": lt["basis"],
    }
