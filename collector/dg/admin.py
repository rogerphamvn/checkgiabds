"""Danh mục hành chính: 63 tỉnh cũ (3 cấp) + 34 tỉnh mới (2 cấp).

Nhiệm vụ:
- tách địa chỉ VN ("Đường 14, P.Tăng Nhơn Phú B, Quận 9, TPHCM") -> ward/district/province
- chuẩn hoá tên để ghép được cả khi tin đăng viết tắt

Nguyên tắc: mọi so khớp chạy trên khoá đã chuẩn hoá (akey), không so chuỗi hiển thị.
"""
import json
import os
import re
from functools import lru_cache

from .text import norm

_WS = re.compile(r"\s+")

_DATA_DIR = os.path.join(os.path.dirname(__file__), "..", "..", "frontend", "public", "data")

PROVINCE_ALIASES = {
    "tphcm": "TP. Hồ Chí Minh", "tp hcm": "TP. Hồ Chí Minh", "hcm": "TP. Hồ Chí Minh",
    "tphcm.": "TP. Hồ Chí Minh", "sai gon": "TP. Hồ Chí Minh", "saigon": "TP. Hồ Chí Minh",
    "ha noi": "Hà Nội", "hn": "Hà Nội", "da nang": "Đà Nẵng", "hai phong": "Hải Phòng",
    "can tho": "Cần Thơ", "hue": "Huế", "dong nai": "Đồng Nai", "lam dong": "Lâm Đồng",
    "khanh hoa": "Khánh Hòa", "ba ria vung tau": "Bà Rịa - Vũng Tàu",
    "vung tau": "Bà Rịa - Vũng Tàu", "binh thuan": "Bình Thuận",
    "quang ninh": "Quảng Ninh", "thanh hoa": "Thanh Hóa", "nghe an": "Nghệ An",
    "binh dinh": "Bình Định", "phu yen": "Phú Yên", "quang ngai": "Quảng Ngãi",
    "gia lai": "Gia Lai", "dak lak": "Đắk Lắk", "dak nong": "Đắk Nông",
    "binh duong": "Bình Dương", "dong thap": "Đồng Tháp", "long an": "Long An",
}

# tiền tố hành chính -> mã ngắn, để "P.Tân Phong" == "Phường Tân Phong"
_PREFIX_RE = re.compile(
    r"^(thanh pho|thi xa|thi tran|tinh|quan|huyen|phuong|tp|tx|tt|q|h|p|x)"
    r"(?=[\s.\d]|$)[\s.]*"
)
_PREFIX_CODE = {
    "thanh pho": "tp", "tp": "tp", "tinh": "", "quan": "q", "q": "q",
    "huyen": "h", "h": "h", "thi xa": "tx", "tx": "tx",
    "thi tran": "tt", "tt": "tt", "phuong": "p", "p": "p", "xa": "x", "x": "x",
}


def akey(name: str) -> str:
    """Khoá so khớp: bỏ dấu, gộp tiền tố ('Phường 4' -> 'p4', 'Q.7' -> 'q7')."""
    if not name:
        return ""
    n = norm(name).replace(".", " ")
    n = _WS.sub(" ", n).strip()
    m = _PREFIX_RE.match(n)
    if m:
        code = _PREFIX_CODE.get(m.group(1), "")
        rest = n[m.end():].strip()
        if not rest:
            return code
        if code and not rest[:1].isdigit():
            return f"{code} {rest}"
        return f"{code}{rest}" if code else rest
    return n


def bare_key(name: str) -> str:
    """Khoá không tiền tố ('Phường Tân Phong' -> 'tan phong')."""
    k = akey(name)
    return re.sub(r"^(p|q|h|x|tt|tx|tp)\s?", "", k).strip()


def _strip_prefix(name: str) -> str:
    return bare_key(name)


@lru_cache(maxsize=1)
def _load():
    with open(os.path.join(_DATA_DIR, "provinces_old.json"), encoding="utf-8") as f:
        old = json.load(f)
    with open(os.path.join(_DATA_DIR, "provinces_new.json"), encoding="utf-8") as f:
        new = json.load(f)

    provinces = {}   # akey(tỉnh) -> tên hiển thị
    districts = {}   # akey(quận) -> [(province_key, tên)]
    wards = {}       # akey(xã) -> [(province_key, district_name, ward_name)]

    for p in old:
        pname = re.sub(r"^(Tỉnh|Thành phố)\s+", "", p["name"])
        pkey = akey(pname)
        provinces[pkey] = pname
        for d in p.get("districts", []):
            dname = d["name"]
            districts.setdefault(akey(dname), []).append((pkey, dname))
            for w in d.get("wards", []):
                wards.setdefault(akey(w), []).append((pkey, dname, w))

    new_provinces = {}
    new_wards = {}
    for p in new:
        pname = re.sub(r"^(Tỉnh|Thành phố)\s+", "", p["name"])
        new_provinces[akey(pname)] = pname
        for w in p.get("wards", []):
            new_wards.setdefault(akey(w["name"]), []).append(pname)

    return {"provinces": provinces, "districts": districts, "wards": wards,
            "new_provinces": new_provinces, "new_wards": new_wards,
            "old_raw": old, "new_raw": new}


def load():
    return _load()


def province_key(name: str) -> str:
    if not name:
        return ""
    n = norm(name).replace(".", " ").replace("  ", " ").strip()
    if n in PROVINCE_ALIASES:
        n = norm(PROVINCE_ALIASES[n])
    n = re.sub(r"^(tinh|thanh pho|tp)(?=[\s]|$)\s*", "", n)
    return akey(n)


def normalize_province(name: str) -> str:
    """Tên tỉnh hiển thị; rỗng nếu không nhận ra."""
    if not name:
        return ""
    k = province_key(name)
    prov = load()["provinces"]
    if k in prov:
        return prov[k]
    for key, val in prov.items():
        if len(k) >= 4 and (k in key or key in k):
            return val
    return ""


def province_new(name: str) -> str:
    """Tỉnh theo địa giới mới (34 tỉnh)."""
    p = normalize_province(name)
    if not p:
        return name or ""
    np = load()["new_provinces"]
    if province_key(p) in np:
        return np[province_key(p)]
    return p


def is_urban_district(district: str) -> bool:
    """Quận / thành phố / thị xã => phường; huyện => xã."""
    k = akey(district)
    return k.startswith("q") or k.startswith("tp") or k.startswith("tx")


def _segments(addr: str) -> list[str]:
    return [s.strip() for s in re.split(r"[,;]", addr or "") if s.strip()]


def _match_segment(seg: str, pkey: str) -> tuple[str, str] | None:
    """Khớp 1 đoạn địa chỉ với danh mục xã/phường của tỉnh. -> (ward, district)"""
    data = load()
    k = akey(seg)
    if not k:
        return None
    # a) khớp đúng khoá (có tiền tố)
    for cand in (k, "p " + k, "x " + k, "tt " + k):
        for pk, d, w in data["wards"].get(cand, []):
            if not pkey or pk == pkey:
                return w, d
    # b) khớp theo tên trần (thiếu tiền tố), chỉ nhận khi tên đủ dài
    bk = bare_key(seg)
    if len(bk) >= 5:
        for cand in ("p " + bk, "x " + bk, "tt " + bk):
            for pk, d, w in data["wards"].get(cand, []):
                if not pkey or pk == pkey:
                    return w, d
    return None


def _match_district(seg: str, pkey: str) -> str | None:
    data = load()
    k = akey(seg)
    if not k:
        return None
    for pk, d in data["districts"].get(k, []):
        if not pkey or pk == pkey:
            return d
    bk = bare_key(seg)
    if len(bk) >= 4:
        for cand in ("q " + bk, "h " + bk, "tp " + bk, "tx " + bk):
            for pk, d in data["districts"].get(cand, []):
                if not pkey or pk == pkey:
                    return d
    return None


def find_ward(text: str, province_hint: str | None = None) -> tuple[str, str] | None:
    pkey = province_key(province_hint) if province_hint else ""
    for seg in reversed(_segments(text)):
        got = _match_segment(seg, pkey)
        if got:
            return got
    return None


def find_district(text: str, province_hint: str | None = None) -> str | None:
    pkey = province_key(province_hint) if province_hint else ""
    for seg in reversed(_segments(text)):
        d = _match_district(seg, pkey)
        if d:
            return d
    return None


def split_address(addr: str, province_hint: str | None = None) -> dict:
    """Địa chỉ VN đọc từ phải sang trái: tỉnh -> quận/huyện -> xã/phường."""
    segs = _segments(addr)
    province = normalize_province(segs[-1]) if segs else ""
    if not province and province_hint:
        province = normalize_province(province_hint)
    pkey = province_key(province)

    district = ""
    ward = ""
    body = segs[:-1] if len(segs) > 1 else []

    dist_idx = -1
    for idx in range(len(body) - 1, -1, -1):
        d = _match_district(body[idx], pkey)
        if d:
            district = d
            dist_idx = idx
            break

    # xã/phường: chỉ tìm ở các đoạn trước quận/huyện (tránh ghép nhầm "Huyện X" -> "Thị trấn X")
    search_end = dist_idx - 1 if dist_idx >= 0 else len(body) - 1
    for i in range(search_end, -1, -1):
        got = _match_segment(body[i], pkey)
        if not got:
            continue
        if not district or got[1] == district:
            ward, d = got
            district = district or d
            break

    if district and not ward:
        # đoán loại đơn vị theo quận/huyện, chỉ để phân loại đất đô thị hay nông thôn
        ward = ""

    return {
        "ward": ward,
        "district": district,
        "province": province,
        "province_new": province_new(province) if province else "",
        "ward_is_phuong": bool(district) and is_urban_district(district),
    }


def ward_exists_in_new(ward: str, province_new_name: str) -> bool:
    """Xã/phường này có trong danh mục 34 tỉnh mới không (cùng tỉnh)."""
    if not ward:
        return False
    return province_new_name in load()["new_wards"].get(akey(ward), [])
