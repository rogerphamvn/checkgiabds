"""Chuẩn hoá text, diện tích, giá, ngày tháng. Chỉ dùng thư viện chuẩn."""
import html
import re
import unicodedata

_WS = re.compile(r"\s+")
_TAG = re.compile(r"<[^>]+>")


def clean(s: str) -> str:
    """Bỏ tag, giải entity, gộp khoảng trắng."""
    if not s:
        return ""
    s = _TAG.sub(" ", s)
    s = html.unescape(s)
    s = s.replace("\u00a0", " ").replace("\u200b", " ")
    return _WS.sub(" ", s).strip()


def norm(s: str) -> str:
    """Không dấu, chữ thường, gọn khoảng trắng — để so khớp."""
    s = unicodedata.normalize("NFD", (s or "").lower())
    s = "".join(c for c in s if unicodedata.category(c) != "Mn")
    s = s.replace("đ", "d")
    s = re.sub(r"[^a-z0-9.,/ -]", " ", s)
    return _WS.sub(" ", s).strip()


def slug(s: str) -> str:
    s = norm(s)
    s = re.sub(r"[^a-z0-9]+", "-", s)
    return s.strip("-")


_AREA_UNITS = {
    "ha": 10000.0,
    "hecta": 10000.0,
    "hec ta": 10000.0,
    "cong": 1000.0,       # công Nam Bộ (xấp xỉ 1000 m2)
    "sao": 360.0,         # sào Bắc Bộ (360 m2) — Nam Bộ 1000, dùng mốc phổ biến
    "mau": 10000.0,
}


def _to_float(num: str) -> float | None:
    num = num.strip()
    if not num:
        return None
    # 1.234,5 -> 1234.5   |   1,234.5 -> 1234.5   |  7.5 -> 7.5  | 164 -> 164
    if "," in num and "." in num:
        if num.rfind(",") > num.rfind("."):
            num = num.replace(".", "").replace(",", ".")
        else:
            num = num.replace(",", "")
    elif num.count(".") >= 2:
        num = num.replace(".", "")
    elif "." in num:
        left, _, right = num.partition(".")
        if len(right) == 3 and left.isdigit() and right.isdigit() and int(left) >= 1:
            num = left + right  # 2.374 -> 2374, 14.900 -> 14900, 30.000 -> 30000
    elif "," in num:
        left, _, right = num.partition(",")
        if len(right) == 3 and len(left) <= 3 and left.isdigit():
            num = left + right  # 1,237 -> 1237 (nghìn phân cách)
        else:
            num = left + "." + right
    try:
        return float(num)
    except ValueError:
        return None


def parse_area(text: str) -> float | None:
    """Diện tích -> m2. Hỗ trợ 164m2, 1.237m2, 7,5ha, 7.5 hecta, 2 công, 3 sào."""
    t = norm(clean(text))
    if not t:
        return None
    m = re.search(r"(\d[\d.,]*)\s*(m2|m²|m\s*2|mét\s*vuông|met\s*vuong|m\b)", t)
    if m:
        v = _to_float(m.group(1))
        if v and 5 <= v <= 5_000_000:
            return round(v, 1)
    m = re.search(r"(\d[\d.,]*)\s*(ha|hecta|hec\s*ta)\b", t)
    if m:
        v = _to_float(m.group(1))
        if v and 0.005 <= v <= 500:
            return round(v * 10000, 1)
    m = re.search(r"(\d[\d.,]*)\s*(cong|sao|mau)\b", t)
    if m:
        v = _to_float(m.group(1))
        unit = re.sub(r"\s+", " ", m.group(2))
        if v:
            return round(v * _AREA_UNITS.get(unit, 1.0), 1)
    return None


def parse_money(text: str) -> tuple[int | None, int | None, str]:
    """-> (price_vnd tổng, price_per_m2, kind: total|per_m2|unknown)."""
    t = norm(clean(text))
    if not t or "thoa thuan" in t or "lien he" in t:
        return None, None, "unknown"
    per_m2 = bool(re.search(r"/\s*m2|/\s*m²|/\s*m\b|moi\s*m2|1\s*m2", t))
    m = re.search(r"(\d[\d.,]*)", t)
    if not m:
        return None, None, "unknown"
    val = _to_float(m.group(1))
    if val is None:
        return None, None, "unknown"
    if "ty" in t:
        vnd = val * 1_000_000_000
    elif "trieu" in t:
        vnd = val * 1_000_000
    elif "nghin" in t or "ngan" in t:
        vnd = val * 1_000
    elif val >= 100_000:
        vnd = val  # đã là đồng
    else:
        return None, None, "unknown"
    # "10 tỷ 500 triệu" -> cộng phần lẻ
    m2 = re.search(r"ty\s*(\d+(?:[.,]\d+)?)\s*trieu", t)
    if m2 and "ty" in t:
        vnd += _to_float(m2.group(1)) * 1_000_000
    vnd = int(round(vnd))
    if per_m2:
        return None, vnd, "per_m2"
    return vnd, None, "total"


_ACCEPT_PER_M2 = (20_000, 5_000_000_000)


def price_per_m2(price_vnd: int | None, area_m2: float | None, kind: str,
                 explicit: int | None) -> int | None:
    val = None
    if kind == "per_m2" and explicit:
        val = explicit
    elif price_vnd and area_m2 and area_m2 > 0:
        val = round(price_vnd / area_m2)
    if val and _ACCEPT_PER_M2[0] <= val <= _ACCEPT_PER_M2[1]:
        return int(val)
    return None


def parse_date(text: str) -> str | None:
    """09/12/2026 -> 2026-12-09. Hỗ trợ 'Hôm nay', '2 giờ trước'."""
    t = clean(text).lower()
    if not t:
        return None
    m = re.search(r"(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})", t)
    if m:
        d, mo, y = (int(x) for x in m.groups())
        if 1 <= d <= 31 and 1 <= mo <= 12:
            return f"{y:04d}-{mo:02d}-{d:02d}"
    m = re.search(r"(\d{4})-(\d{2})-(\d{2})", t)
    if m:
        return m.group(0)
    return None


def first_int(text: str) -> int | None:
    m = re.search(r"\d[\d.,]*", text or "")
    if not m:
        return None
    v = _to_float(m.group(0))
    return int(v) if v is not None else None
