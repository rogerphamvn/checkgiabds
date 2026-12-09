"""Nguồn homedy.com — tin đăng bán đất theo tỉnh, huyện và loại đất (thổ cư, nông lâm nghiệp, công nghiệp).

Chỉ dùng thư viện chuẩn Python (I5). Trang danh sách chứa sẵn địa chỉ đầy đủ tới xã/phường
trong thuộc tính title của <li class="address">, giá, diện tích và mô tả ngắn.
"""
import re

from .. import admin
from ..http import fetch
from ..landtype import LAND_TYPES, GROUP_LABEL, classify
from ..text import clean, parse_area, parse_date, parse_money, price_per_m2, slug

SOURCE = "homedy.com"
BASE = "https://homedy.com"
NEEDS_DETAIL = False

CATEGORIES = [
    "ban-dat",
    "ban-dat-nong-lam-nghiep",
    "ban-dat-cong-nghiep",
    "ban-dat-nen-du-an",
]

# slug chuẩn -> (slug homedy, tên tỉnh)
PROVINCES = {
    "ha-noi": ("ha-noi", "Hà Nội"),
    "tphcm": ("tp-ho-chi-minh", "TP. Hồ Chí Minh"),
    "ho-chi-minh": ("tp-ho-chi-minh", "TP. Hồ Chí Minh"),
    "tp-ho-chi-minh": ("tp-ho-chi-minh", "TP. Hồ Chí Minh"),
    "da-nang": ("da-nang", "Đà Nẵng"),
    "hai-phong": ("hai-phong", "Hải Phòng"),
    "can-tho": ("can-tho", "Cần Thơ"),
    "dong-nai": ("dong-nai", "Đồng Nai"),
    "lam-dong": ("lam-dong", "Lâm Đồng"),
    "binh-thuan": ("binh-thuan", "Bình Thuận"),
    "dak-nong": ("dak-nong", "Đắk Nông"),
    "khanh-hoa": ("khanh-hoa", "Khánh Hòa"),
    "ninh-thuan": ("ninh-thuan", "Ninh Thuận"),
    "ba-ria-vung-tau": ("ba-ria-vung-tau", "Bà Rịa - Vũng Tàu"),
    "binh-duong": ("binh-duong", "Bình Dương"),
    "binh-phuoc": ("binh-phuoc", "Bình Phước"),
    "tay-ninh": ("tay-ninh", "Tây Ninh"),
    "long-an": ("long-an", "Long An"),
    "dak-lak": ("dak-lak", "Đắk Lắk"),
    "gia-lai": ("gia-lai", "Gia Lai"),
}


def _split_block(block: str) -> dict:
    head = re.search(r'<h3[^>]*>\s*<a[^>]+href="([^"]+)"[^>]*>(.*?)</a>\s*</h3>', block, re.S)
    desc = re.search(r'<div class="description[^"]*">(.*?)</div>', block, re.S)
    price = re.search(r'<span class="price">(.*?)</span>', block, re.S)
    area = re.search(r'<span class="acreage">(.*?)</span>', block, re.S)
    addr_title = re.search(r'<li class="address"[^>]+title="([^"]+)"', block)
    addr_inner = re.search(r'<li class="address"[^>]*>(.*?)</li>', block, re.S)
    img = re.search(r"data-src=['\"]([^'\"]+)['\"]", block)
    time_m = re.search(r'<div class="time">\s*(.*?)\s*</div>', block, re.S)
    id_m = re.search(r'data-id="(\d+)"', block)

    addr = clean(addr_title.group(1)) if addr_title else (clean(addr_inner.group(1)) if addr_inner else "")
    img_url = (img.group(1) if img else "").strip()
    # Lấy ngày từ URL ảnh (vd /store/images/2026/09/08/...) nếu ô time trống
    posted_text = clean(time_m.group(1)) if time_m else ""
    posted_at = parse_date(posted_text) or ""
    if not posted_at and img_url:
        dm = re.search(r"/images/(\d{4})/(\d{2})/(\d{2})/", img_url)
        if dm:
            posted_at = f"{dm.group(1)}-{dm.group(2)}-{dm.group(3)}"

    return {
        "title": clean(head.group(2)) if head else "",
        "url": (head.group(1) if head else "").strip(),
        "desc": clean(desc.group(1)) if desc else "",
        "price_text": clean(price.group(1)) if price else "",
        "area_text": clean(area.group(1)) if area else "",
        "addr": addr,
        "posted_text": posted_text,
        "posted_at": posted_at,
        "image": img_url,
        "listing_id": id_m.group(1) if id_m else "",
    }


def list_page(
    province_slug: str,
    category: str = "ban-dat",
    page: int = 1,
    *,
    area_slug: str | None = None,
    min_interval: float = 2.0,
) -> list[dict]:
    sl = slug(province_slug)
    site_slug, pname = PROVINCES.get(sl, (sl, ""))
    if area_slug:
        asl = slug(area_slug)
        target_slug = f"{asl}-{site_slug}"
    else:
        target_slug = site_slug
    url = f"{BASE}/{category}-{target_slug}" + (f"/p{page}" if page > 1 else "")
    html = fetch(url, tries=3, min_interval=min_interval)
    if not html:
        return []
    blocks = re.split(r'<div class="\s*product-item\s*">', html)[1:]
    rows = []
    for b in blocks:
        d = _split_block(b)
        if not d["title"] or not d["url"]:
            continue
        if d["url"].startswith("/"):
            d["url"] = BASE + d["url"]
        d["province_slug"] = sl
        d["province_hint"] = pname
        d["category"] = category
        rows.append(d)
    return rows


def detail(url: str) -> dict:
    return {}


def build(row: dict, det: dict | None = None) -> dict | None:
    url = row.get("url") or ""
    if not url:
        return None
    if url.startswith("/"):
        url = BASE + url

    title = row.get("title") or ""
    if not title:
        return None
    desc = row.get("desc") or ""
    addr_full = row.get("addr") or ""
    province_hint = row.get("province_hint") or ""

    loc = admin.split_address(addr_full, province_hint)
    area = parse_area(row.get("area_text") or "") or parse_area(title) or parse_area(desc)
    price_text = row.get("price_text") or ""
    total, per_m2_explicit, kind = parse_money(price_text)
    per_m2 = price_per_m2(total, area, kind, per_m2_explicit)

    cat = row.get("category") or ""
    lt = classify(title, desc, f"{url} {cat}", loc["ward_is_phuong"])
    if "nong-lam-nghiep" in cat and lt["code"] == "DAT":
        label, group = LAND_TYPES["DAT_NN"]
        lt = {
            "code": "DAT_NN",
            "label": label,
            "group": group,
            "group_label": GROUP_LABEL[group],
            "basis": "homedy chuyen muc nong lam nghiep",
        }
    elif "cong-nghiep" in cat and lt["code"] == "DAT":
        label, group = LAND_TYPES["SKC"]
        lt = {
            "code": "SKC",
            "label": label,
            "group": group,
            "group_label": GROUP_LABEL[group],
            "basis": "homedy chuyen muc cong nghiep",
        }

    listing_id = row.get("listing_id") or ""
    if not listing_id:
        m = re.search(r"-es(\d+)$", url)
        listing_id = m.group(1) if m else re.sub(r"\W", "", url[-16:])

    return {
        "id": f"homedy-{listing_id}",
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
        "posted_text": row.get("posted_text") or "",
        "posted_at": row.get("posted_at") or "",
        "image": row.get("image") or "",
        "kind": "dat",
        "land_type": lt["code"],
        "land_type_label": lt["label"],
        "land_group": lt["group"],
        "land_type_basis": lt["basis"],
    }
