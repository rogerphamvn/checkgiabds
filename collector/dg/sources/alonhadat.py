"""Nguồn alonhadat.com.vn — tin đăng bán đất (thổ cư, nông lâm nghiệp, đất nền dự án).

Chỉ dùng thư viện chuẩn Python (I5). Trang danh sách đã có sẵn địa chỉ cũ/mới tới xã/phường,
giá VND, diện tích, mô tả ngắn và ngày đăng theo schema.org nên không cần tải thêm trang chi tiết.
"""
import re

from .. import admin
from ..http import fetch
from ..landtype import LAND_TYPES, GROUP_LABEL, classify
from ..text import clean, norm, parse_area, parse_date, parse_money, price_per_m2, slug

SOURCE = "alonhadat.com.vn"
BASE = "https://alonhadat.com.vn"
NEEDS_DETAIL = False

CATEGORIES = [
    "can-ban-dat-tho-cu-dat-o",
    "can-ban-dat-nong-lam-nghiep",
    "can-ban-dat-nen-lien-ke-dat-du-an",
]

# slug chuẩn -> (slug alonhadat, tên tỉnh)
PROVINCES = {
    "ha-noi": ("ha-noi", "Hà Nội"),
    "tphcm": ("ho-chi-minh", "TP. Hồ Chí Minh"),
    "ho-chi-minh": ("ho-chi-minh", "TP. Hồ Chí Minh"),
    "tp-ho-chi-minh": ("ho-chi-minh", "TP. Hồ Chí Minh"),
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


def _split_article(block: str) -> dict:
    url_m = re.search(r"<a[^>]+href=['\"]([^'\"]+)['\"][^>]+itemprop=['\"]url['\"]", block)
    if not url_m:
        url_m = re.search(r"<a[^>]+class=['\"][^'\"]*link[^'\"]*['\"][^>]+href=['\"]([^'\"]+)['\"]", block)
    title_m = re.search(r"<h3[^>]*class=['\"][^'\"]*property-title[^'\"]*['\"][^>]*>(.*?)</h3>", block, re.S)
    dt_m = re.search(r"<time[^>]+datetime=['\"]([^'\"]+)['\"][^>]*>(.*?)</time>", block, re.S)
    desc_m = re.search(r"<p[^>]*class=['\"][^'\"]*brief[^'\"]*['\"][^>]*>(.*?)</p>", block, re.S)
    img_m = re.search(r"<div[^>]*class=['\"][^'\"]*thumbnail[^'\"]*['\"][^>]*>\s*<img[^>]+src=['\"]([^'\"]+)['\"]", block, re.S)

    price_m = re.search(
        r"<span[^>]+itemprop=['\"]price['\"][^>]*content=['\"](\d+)['\"][^>]*>(.*?)</span>",
        block,
        re.S,
    )
    if not price_m:
        price_txt_m = re.search(r"<span[^>]+itemprop=['\"]price['\"][^>]*>(.*?)</span>", block, re.S)
        price_vnd_attr = None
        price_text = clean(price_txt_m.group(1)) if price_txt_m else ""
    else:
        price_vnd_attr = int(price_m.group(1))
        price_text = clean(price_m.group(2))

    area_val_m = re.search(r"<span[^>]+itemprop=['\"]value['\"][^>]*>(.*?)</span>", block, re.S)
    area_unit_m = re.search(r"<span[^>]+itemprop=['\"]unitText['\"][^>]*>(.*?)</span>", block, re.S)
    area_text = ""
    if area_val_m:
        unit = clean(area_unit_m.group(1)) if area_unit_m else "m²"
        area_text = f"{clean(area_val_m.group(1))} {unit}"

    old_addr_m = re.search(r"<p[^>]*class=['\"][^'\"]*old-address[^'\"]*['\"][^>]*>(.*?)</p>", block, re.S)
    new_addr_m = re.search(r"<p[^>]*class=['\"][^'\"]*new-address[^'\"]*['\"][^>]*>(.*?)</p>", block, re.S)
    old_addr = clean(old_addr_m.group(1)) if old_addr_m else ""
    old_addr = re.sub(r"\(cũ\)\s*$", "", old_addr).strip(" ,")
    new_addr = clean(new_addr_m.group(1)) if new_addr_m else ""
    new_addr = re.sub(r"\s*,\s*", ", ", new_addr).strip(" ,")

    img = (img_m.group(1) if img_m else "").strip()
    if img and img.startswith("/"):
        img = "" if "default.jpg" in img else BASE + img

    desc = clean(desc_m.group(1)) if desc_m else ""
    desc = re.sub(r"<<\s*Xem tiếp\s*>>", "", desc).strip()

    return {
        "title": clean(title_m.group(1)) if title_m else "",
        "url": (url_m.group(1) if url_m else "").strip(),
        "desc": desc,
        "old_addr": old_addr,
        "new_addr": new_addr,
        "area_text": area_text,
        "price_text": price_text,
        "price_vnd_attr": price_vnd_attr,
        "posted_at": (dt_m.group(1).strip() if dt_m else ""),
        "posted_text": clean(dt_m.group(2)) if dt_m else "",
        "image": img,
    }


def list_page(province_slug: str, category: str = "can-ban-dat-tho-cu-dat-o", page: int = 1,
              *, min_interval: float = 2.0) -> list[dict]:
    sl = slug(province_slug)
    site_slug, pname = PROVINCES.get(sl, (sl, ""))
    url = f"{BASE}/{category}/{site_slug}" + (f"/trang-{page}" if page > 1 else "")
    html = fetch(url, tries=3, min_interval=min_interval)
    if not html:
        return []
    arts = re.findall(r"<article[^>]+class=['\"][^'\"]*property-item[^'\"]*['\"][^>]*>.*?</article>", html, re.S)
    rows = []
    for a in arts:
        d = _split_article(a)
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
    addr_full = row.get("old_addr") or row.get("new_addr") or ""
    province_hint = row.get("province_hint") or ""

    loc = admin.split_address(addr_full, province_hint)
    if not loc["ward"] and row.get("new_addr"):
        loc2 = admin.split_address(row["new_addr"], province_hint)
        if loc2["ward"]:
            loc["ward"] = loc2["ward"]

    area = parse_area(row.get("area_text") or "") or parse_area(title) or parse_area(desc)
    price_text = row.get("price_text") or ""
    total, per_m2_explicit, kind = parse_money(price_text)
    if not total and row.get("price_vnd_attr"):
        attr_v = row["price_vnd_attr"]
        if attr_v > 0:
            total = attr_v
            if kind == "unknown":
                kind = "total"
    per_m2 = price_per_m2(total, area, kind, per_m2_explicit)

    cat = row.get("category") or ""
    lt = classify(title, desc, f"{url} {cat}", loc["ward_is_phuong"])
    # Nếu ở mục đất nông lâm nghiệp mà classify rơi về DAT, gán DAT_NN
    if "nong-lam-nghiep" in cat and lt["code"] == "DAT":
        label, group = LAND_TYPES["DAT_NN"]
        lt = {
            "code": "DAT_NN",
            "label": label,
            "group": group,
            "group_label": GROUP_LABEL[group],
            "basis": "alonhadat chuyen muc nong lam nghiep",
        }

    posted = parse_date(row.get("posted_at") or row.get("posted_text") or "") or ""
    m = re.search(r"-(\d+)\.html$", url)
    listing_id = m.group(1) if m else re.sub(r"\W", "", url[-16:])

    return {
        "id": f"alonhadat-{listing_id}",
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
        "posted_at": posted,
        "image": row.get("image") or "",
        "kind": "dat",
        "land_type": lt["code"],
        "land_type_label": lt["label"],
        "land_group": lt["group"],
        "land_type_basis": lt["basis"],
    }
