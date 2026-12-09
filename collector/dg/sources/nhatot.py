"""Nguồn nhatot.com (Nhà Tốt / Chợ Tốt BĐS) — dùng API công khai gateway.chotot.com.

Chỉ dùng thư viện chuẩn Python (I5). Trả về bản ghi theo hợp đồng mogi.py,
kèm toạ độ GPS (lat, lng) và phân loại đất chi tiết (ODT/ONT/CLN/LUC/HNK/SKC/TMD/DAT_NN).
"""
import datetime
import json
import re
import threading
import urllib.parse

from .. import admin
from ..http import fetch
from ..landtype import LAND_TYPES, GROUP_LABEL, classify
from ..text import clean, norm, parse_area, price_per_m2, slug

SOURCE = "nhatot.com"
BASE = "https://www.nhatot.com"
API_LIST = "https://gateway.chotot.com/v1/public/ad-listing"
API_REGIONS = "https://gateway.chotot.com/v1/public/web-proxy-api/loadRegions"
NEEDS_DETAIL = False

CATEGORIES = ["all", "tho-cu", "nong-nghiep", "cong-nghiep", "du-an"]
LAND_TYPE_PARAM = {
    "all": None,
    "tho-cu": 1,
    "du-an": 2,
    "cong-nghiep": 3,
    "nong-nghiep": 4,
}

# slug chuẩn -> (region_v2, tên tỉnh, name_url trên nhatot)
PROVINCES = {
    "ha-noi": (12000, "Hà Nội", "ha-noi"),
    "tphcm": (13000, "TP. Hồ Chí Minh", "tp-ho-chi-minh"),
    "ho-chi-minh": (13000, "TP. Hồ Chí Minh", "tp-ho-chi-minh"),
    "tp-ho-chi-minh": (13000, "TP. Hồ Chí Minh", "tp-ho-chi-minh"),
    "da-nang": (3017, "Đà Nẵng", "da-nang"),
    "hai-phong": (4019, "Hải Phòng", "hai-phong"),
    "can-tho": (5027, "Cần Thơ", "can-tho"),
    "dong-nai": (2013, "Đồng Nai", "dong-nai"),
    "lam-dong": (9057, "Lâm Đồng", "lam-dong"),
    "binh-thuan": (7042, "Bình Thuận", "binh-thuan"),
    "dak-nong": (9054, "Đắk Nông", "dak-nong"),
    "khanh-hoa": (7044, "Khánh Hòa", "khanh-hoa"),
    "ninh-thuan": (7045, "Ninh Thuận", "ninh-thuan"),
    "ba-ria-vung-tau": (2010, "Bà Rịa - Vũng Tàu", "ba-ria-vung-tau"),
    "binh-duong": (2011, "Bình Dương", "binh-duong"),
    "binh-phuoc": (2012, "Bình Phước", "binh-phuoc"),
    "tay-ninh": (2014, "Tây Ninh", "tay-ninh"),
    "long-an": (5032, "Long An", "long-an"),
    "dak-lak": (9053, "Đắk Lắk", "dak-lak"),
    "gia-lai": (9056, "Gia Lai", "gia-lai"),
}

_REG_LOCK = threading.Lock()
_REG_CACHE: dict | None = None


def _load_regions() -> dict:
    """Tải bảng region_v2 -> {name, name_url, areas: {area_v2: {name, name_url}}}."""
    global _REG_CACHE
    with _REG_LOCK:
        if _REG_CACHE is not None:
            return _REG_CACHE
        raw = fetch(
            API_REGIONS,
            tries=2,
            min_interval=0.5,
            extra_headers={"Accept": "application/json"},
        )
        by_id = {}
        by_slug = {}
        if raw:
            try:
                data = json.loads(raw)
                regs = data.get("regionFollowId", {}).get("entities", {}).get("regions", {})
                for rid_s, r in regs.items():
                    rid = int(rid_s)
                    r_url = r.get("name_url") or slug(r.get("name", ""))
                    areas = {}
                    area_by_slug = {}
                    for aid_s, a in (r.get("area") or {}).items():
                        aid = int(aid_s)
                        a_url = a.get("name_url") or slug(a.get("name", ""))
                        a_name = a.get("name", "")
                        areas[aid] = {"id": aid, "name": a_name, "name_url": a_url}
                        area_by_slug[a_url] = aid
                        # thêm biến thể bỏ tiền tố huyen-/quan-/thanh-pho-/thi-xa-
                        bare = re.sub(r"^(huyen|quan|thanh-pho|thi-xa)-", "", a_url)
                        if bare:
                            area_by_slug.setdefault(bare, aid)
                    entry = {
                        "id": rid,
                        "name": r.get("name", ""),
                        "name_url": r_url,
                        "areas": areas,
                        "area_by_slug": area_by_slug,
                    }
                    by_id[rid] = entry
                    by_slug[r_url] = rid
                    if r_url == "tp-ho-chi-minh":
                        by_slug["tphcm"] = rid
                        by_slug["ho-chi-minh"] = rid
            except (ValueError, KeyError, TypeError):
                pass
        _REG_CACHE = {"by_id": by_id, "by_slug": by_slug}
        return _REG_CACHE


def resolve_region(province_slug: str) -> tuple[int | None, str, str]:
    """slug -> (region_v2, display_name, name_url)."""
    sl = slug(province_slug)
    if sl in PROVINCES:
        return PROVINCES[sl]
    regs = _load_regions()
    rid = regs["by_slug"].get(sl)
    if rid and rid in regs["by_id"]:
        e = regs["by_id"][rid]
        return rid, e["name"], e["name_url"]
    return None, "", sl


def resolve_area(province_slug: str, area_slug: str) -> int | None:
    """Tìm area_v2 từ tên/slug quận/huyện thuộc tỉnh."""
    rid, _, _ = resolve_region(province_slug)
    if not rid:
        return None
    regs = _load_regions()
    entry = regs["by_id"].get(rid)
    if not entry:
        return None
    asl = slug(area_slug)
    if asl in entry["area_by_slug"]:
        return entry["area_by_slug"][asl]
    bare = re.sub(r"^(huyen|quan|thanh-pho|thi-xa)-", "", asl)
    return entry["area_by_slug"].get(bare)


def _canonical_url(ad: dict) -> str:
    list_id = ad.get("list_id")
    if not list_id:
        return ""
    regs = _load_regions()
    rid = ad.get("region_v2")
    aid = ad.get("area_v2")
    r_url = ""
    a_url = ""
    if rid and rid in regs["by_id"]:
        r_entry = regs["by_id"][rid]
        r_url = r_entry.get("name_url") or ""
        if aid and aid in r_entry["areas"]:
            a_url = r_entry["areas"][aid].get("name_url") or ""
    if not r_url:
        r_url = slug(ad.get("region_name") or "")
    if not a_url:
        a_url = slug(ad.get("area_name") or "")
    if a_url and r_url:
        return f"{BASE}/mua-ban-dat-{a_url}-{r_url}/{list_id}.htm"
    if r_url:
        return f"{BASE}/mua-ban-dat-{r_url}/{list_id}.htm"
    return f"{BASE}/mua-ban-dat/{list_id}.htm"


def list_page(
    province_slug: str,
    category: str = "all",
    page: int = 1,
    *,
    area_slug: str | None = None,
    query: str | None = None,
    limit: int = 50,
    min_interval: float = 2.0,
) -> list[dict]:
    """Lấy 1 trang tin mua bán đất (cg=1040) từ API công khai Nhà Tốt."""
    rid, pname, _ = resolve_region(province_slug)
    params = {
        "cg": "1040",
        "st": "s,k",
        "limit": str(limit),
        "o": str(max(0, (page - 1) * limit)),
    }
    if rid:
        params["region_v2"] = str(rid)
    if area_slug:
        aid = resolve_area(province_slug, area_slug)
        if aid:
            params["area_v2"] = str(aid)
    lt_param = LAND_TYPE_PARAM.get(category)
    if lt_param is not None:
        params["land_type"] = str(lt_param)
    if query:
        params["q"] = query

    url = API_LIST + "?" + urllib.parse.urlencode(params)
    raw = fetch(
        url,
        tries=3,
        min_interval=min_interval,
        extra_headers={"Accept": "application/json"},
    )
    if not raw:
        return []
    try:
        data = json.loads(raw)
    except ValueError:
        return []
    ads = data.get("ads") or []
    rows = []
    for ad in ads:
        if not ad.get("list_id") or not ad.get("subject"):
            continue
        ad["_province_slug"] = province_slug
        ad["_province_hint"] = pname
        ad["_category"] = category
        ad["url"] = _canonical_url(ad)
        rows.append(ad)
    return rows


def detail(url: str) -> dict:
    return {}


def _lt_obj(code: str, basis: str) -> dict:
    label, group = LAND_TYPES.get(code, LAND_TYPES["DAT"])
    return {
        "code": code,
        "label": label,
        "group": group,
        "group_label": GROUP_LABEL[group],
        "basis": basis,
    }


def _classify_nhatot(title: str, body: str, url: str, ward_is_phuong: bool, lt_num) -> dict:
    """Kết hợp phân loại từ khoá (CLN/LUC/HNK/TMD/SKC...) với field land_type của Nhà Tốt."""
    lt = classify(title, body, url, ward_is_phuong)
    title_norm = norm(title)
    blob_up = (f"{title} {body}").upper()
    has_explicit_res = bool(re.search(r"\b(ODT|ONT)\b", blob_up)) or ("tho cu" in title_norm)

    if lt_num == 4:  # Đất nông nghiệp
        if lt["group"] == "nn":
            return lt
        if lt["code"] == "DAT" or not has_explicit_res:
            return _lt_obj("DAT_NN", "nhatot land_type=4 (dat nong nghiep)")
    elif lt_num == 3:  # Đất công nghiệp
        if lt["code"] == "DAT":
            return _lt_obj("SKC", "nhatot land_type=3 (dat cong nghiep)")
    elif lt_num == 1:  # Đất thổ cư
        if lt["code"] == "DAT":
            return _lt_obj("ODT" if ward_is_phuong else "ONT", "nhatot land_type=1 (dat tho cu)")
    elif lt_num == 2:  # Đất nền dự án
        if lt["code"] == "DAT":
            return _lt_obj("ODT" if ward_is_phuong else "ONT", "nhatot land_type=2 (dat nen du an)")
    return lt


def _parse_area_ad(ad: dict, title: str, body: str) -> float | None:
    size = ad.get("size")
    if size is not None:
        try:
            v = float(size)
            unit = ad.get("size_unit")
            unit_str = (ad.get("size_unit_string") or "").strip().lower()
            if unit == 2 or "hecta" in unit_str or unit_str == "ha":
                v = v * 10_000.0
            if 5.0 <= v <= 5_000_000.0:
                return round(v, 1)
        except (ValueError, TypeError):
            pass
    return parse_area(title) or parse_area(body)


def _strip_paren(s: str) -> str:
    return re.sub(r"\s*\([^)]*\)", "", s or "").strip()


def build(row: dict, det: dict | None = None) -> dict | None:
    list_id = row.get("list_id")
    url = row.get("url") or _canonical_url(row)
    if not url or not list_id:
        return None

    title = clean(row.get("subject") or "")
    body = clean(row.get("body") or "")
    if not title:
        return None

    street = clean(row.get("street_name") or "")
    ward_raw = clean(row.get("ward_name") or "")
    ward_clean = _strip_paren(ward_raw)
    area_name = clean(row.get("area_name") or "")
    region_name = clean(row.get("region_name") or row.get("_province_hint") or "")

    addr_parts = [p for p in (street, ward_clean, area_name, region_name) if p]
    addr_full = ", ".join(addr_parts)

    province_hint = admin.normalize_province(region_name) or row.get("_province_hint") or region_name
    district = admin.find_district(area_name, province_hint) or area_name
    ward = ""
    if ward_clean:
        got_w = admin.find_ward(ward_clean, province_hint)
        if got_w and (not district or got_w[1] == district):
            ward = got_w[0]
        else:
            ward = ward_clean
    province = admin.normalize_province(region_name) or province_hint
    province_new = admin.province_new(province) if province else ""
    ward_is_phuong = bool(district) and admin.is_urban_district(district)

    area = _parse_area_ad(row, title, body)

    total = None
    if row.get("price") is not None:
        try:
            pv = int(round(float(row["price"])))
            if pv > 0:
                total = pv
        except (ValueError, TypeError):
            total = None

    price_text = clean(row.get("price_string") or "")
    kind = "total" if total else "unknown"
    per_m2 = price_per_m2(total, area, kind, None)

    lt = _classify_nhatot(title, body, url, ward_is_phuong, row.get("land_type"))

    posted_at = ""
    lt_ms = row.get("list_time")
    if lt_ms:
        try:
            ts = float(lt_ms)
            if ts > 1e12:
                ts /= 1000.0
            posted_at = datetime.datetime.fromtimestamp(ts, datetime.timezone.utc).strftime("%Y-%m-%d")
        except (ValueError, TypeError, OSError):
            posted_at = ""

    rec = {
        "id": f"nhatot-{list_id}",
        "source": SOURCE,
        "url": url,
        "title": title,
        "addr": addr_full,
        "ward": ward,
        "district": district,
        "province": province,
        "province_new": province_new,
        "area_m2": area,
        "price_text": price_text,
        "price_vnd": total,
        "price_per_m2": per_m2,
        "price_kind": kind,
        "posted_text": clean(row.get("date") or ""),
        "posted_at": posted_at,
        "image": (row.get("image") or "").strip(),
        "kind": "dat",
        "land_type": lt["code"],
        "land_type_label": lt["label"],
        "land_group": lt["group"],
        "land_type_basis": lt["basis"],
    }

    lat = row.get("latitude")
    lng = row.get("longitude")
    if lat is not None and lng is not None:
        try:
            lat_f = float(lat)
            lng_f = float(lng)
            if 8.0 <= lat_f <= 24.0 and 102.0 <= lng_f <= 110.5:
                rec["lat"] = round(lat_f, 6)
                rec["lng"] = round(lng_f, 6)
        except (ValueError, TypeError):
            pass

    return rec
