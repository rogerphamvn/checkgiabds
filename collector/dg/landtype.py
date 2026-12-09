"""Phân loại loại đất từ tiêu đề / mô tả / URL tin đăng."""
import re
from .text import norm

# code -> (nhãn hiển thị, nhóm)
LAND_TYPES = {
    "ODT": ("Đất ở đô thị", "o"),
    "ONT": ("Đất ở nông thôn", "o"),
    "O": ("Đất ở / thổ cư", "o"),
    "CLN": ("Đất trồng cây lâu năm", "nn"),
    "LUC": ("Đất trồng lúa", "nn"),
    "HNK": ("Đất trồng cây hằng năm", "nn"),
    "NTS": ("Đất nuôi trồng thuỷ sản", "nn"),
    "RSX": ("Đất rừng sản xuất", "nn"),
    "LNP": ("Đất lâm nghiệp", "nn"),
    "SKC": ("Đất sản xuất, kinh doanh", "pnn"),
    "TMD": ("Đất thương mại, dịch vụ", "pnn"),
    "DVH": ("Đất xây dựng", "pnn"),
    "KCN": ("Đất khu công nghiệp", "pnn"),
    "DGT": ("Đất giao thông", "pnn"),
    "DAT": ("Đất (chưa rõ loại)", "dat"),
    "DAT_NN": ("Đất nông nghiệp", "nn"),
}

GROUP_LABEL = {
    "o": "Đất ở",
    "nn": "Đất nông nghiệp",
    "pnn": "Đất phi nông nghiệp khác",
    "dat": "Chưa rõ loại",
}

_CODE_RE = re.compile(r"\b(ODT|ONT|CLN|LUC|HNK|NTS|RSX|LNP|SKC|TMD|DVH)\b")

_RULES = [
    ("LUC", [r"\bdat\s+lua\b", r"\btrong\s+lua\b", r"dat\s+trong\s+lua", r"ruong\s+lua"]),
    ("CLN", [r"cay\s+lau\s+nam", r"lau\s+nam", r"ca\s+phe", r"cafe", r"cao\s+su",
             r"(?:vuon|trong|dat)\s+dieu\b", r"ho\s+tieu", r"(?:vuon|trong)\s+tieu\b",
             r"sau\s+rieng", r"(?:vuon|trong)\s+mit\b", r"(?:vuon|trong)\s+xoai\b",
             r"(?:vuon|trong)\s+nhan\b", r"chom\s+chom",
             r"cay\s+an\s+trai", r"vuon\s+cay", r"dat\s+vuon", r"nha\s+vuon", r"dat\s+ray",
             r"trang\s+trai", r"trai\s+cay", r"keo\s+lai"]),
    ("HNK", [r"cay\s+hang\s+nam", r"hoa\s+mau", r"rau\s+mau", r"dat\s+trong\s+rau",
             r"(?:dat|trong)\s+mia\b", r"(?:dat|trong)\s+san\b", r"(?:dat|trong)\s+khoai\b",
             r"(?:dat|trong)\s+bap\b", r"(?:dat|trong)\s+ngo\b", r"(?:dat|trong)\s+lac\b",
             r"dau\s+tuong"]),
    ("NTS", [r"nuoi\s+trong\s+thuy\s+san", r"thuy\s+san", r"ao\s+ca", r"nuoi\s+tom",
             r"vuong\s+tom", r"ca\s+tra", r"nuoi\s+ca"]),
    ("RSX", [r"rung\s+san\s+xuat", r"dat\s+rung\b", r"lam\s+nghiep", r"dat\s+lam\s+nghiep"]),
    ("SKC", [r"sxkd", r"sx-kd", r"san\s+xuat\s+kinh\s+doanh", r"dat\s+cong\s+nghiep",
             r"kho\s+xuong", r"nha\s+xuong", r"dat\s+xuong", r"dat\s+kho"]),
    ("TMD", [r"dat\s+thuong\s+mai", r"thuong\s+mai\s+dich\s+vu", r"shophouse",
             r"mat\s+tien\s+kinh\s+doanh", r"dat\s+kinh\s+doanh"]),
    ("KCN", [r"dat\s+khu\s+cong\s+nghiep", r"dat\s+kcn\b", r"dat\s+cum\s+cong\s+nghiep"]),
    ("DVH", [r"dat\s+xay\s+dung", r"dat\s+o\s+xay\s+dung"]),
]

_RES_RE = [r"tho\s+cu", r"\bont\b", r"\bodt\b", r"dat\s+o\b", r"dat\s+o\b", r"o\s+do\s+thi",
           r"dat\s+o\s+do\s+thi", r"o\s+nong\s+thon", r"dat\s+o\s+nong\s+thon",
           r"nha\s+o", r"dat\s+nen", r"nen\s+dat", r"lo\s+dat\s+o"]
_AGRI_RE = [r"dat\s+nong\s+nghiep", r"\bnong\s+nghiep\b", r"dat\s+trong\s+cay",
            r"dat\s+ruong", r"dat\s+vuon", r"dat\s+nong\s+nghiep"]

_CAT_HINT = {
    "tho-cu": "O",
    "nong-nghiep": "DAT_NN",
    "nong-lam-nghiep": "DAT_NN",
    "cong-nghiep": "SKC",
    "kho-xuong": "SKC",
    "du-an": "DAT",
    "mua-dat": "DAT",
}


def classify(title: str, desc: str = "", url: str = "", ward_is_phuong: bool = False) -> dict:
    """Trả {code, label, group, group_label, basis}."""
    blob = norm(" ".join([title or "", desc or ""]))[:6000]
    url_l = (url or "").lower()

    def out(code, basis):
        label, group = LAND_TYPES.get(code, LAND_TYPES["DAT"])
        return {"code": code, "label": label, "group": group,
                "group_label": GROUP_LABEL[group], "basis": basis}

    m = _CODE_RE.search(blob.upper())
    if m:
        return out(m.group(1), "ma loai dat trong tin")

    for code, pats in _RULES:
        for p in pats:
            if re.search(p, blob):
                return out(code, f"tu khoa: {p}")

    if any(re.search(p, blob) for p in _RES_RE):
        return out("ODT" if ward_is_phuong else "ONT", "co cho tho cu / dat o")

    if any(re.search(p, blob) for p in _AGRI_RE):
        return out("DAT_NN", "ghi dat nong nghiep")

    for hint, code in _CAT_HINT.items():
        if hint in url_l:
            if code == "DAT_NN":
                return out("DAT_NN", "chuyen muc dat nong nghiep")
            if code == "O":
                return out("ODT" if ward_is_phuong else "ONT", "chuyen muc dat tho cu")
            return out(code, "chuyen muc tin dang")

    return out("DAT", "khong du thong tin")


def is_agricultural(code: str) -> bool:
    return LAND_TYPES.get(code, ("", "dat"))[1] == "nn"


def group_of(code: str) -> str:
    return LAND_TYPES.get(code, ("", "dat"))[1]
