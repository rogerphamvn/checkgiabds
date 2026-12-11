#!/usr/bin/env python3
"""
Cào bổ sung Bảng giá đất nhà nước đầy đủ cho 26 tỉnh/thành mới còn thiếu (49 tỉnh cũ):
  - Nguồn 1 (2026 sau sáp nhập): luatvietnam.vn (landPriceYearRangeId=3) -> Tỉnh Cà Mau (60 trang ~6.000 dòng 2026)
  - Nguồn 2 (chi tiết từng tuyến đường hiện hành 2020-2025): thuviennhadat.vn/bang-gia-dat/<slug>?trang=N (200 dòng/trang)
    cho 47 tỉnh cũ còn lại (ưu tiên Đợt 1: 8 tỉnh nóng, liền mạch Đợt 2: 18 tỉnh còn lại).

Mỗi tỉnh ghi riêng ra `data/land_prices_26provs/by_prov/<slug>.jsonl` + marker `.done` → resume 100% an toàn.
Tuyệt đối trung thực về nguồn (`source_url`) và thời kỳ hiệu lực (`effective_date`: '2026-01-01' vs '2020-2025').
"""
from __future__ import annotations

import concurrent.futures
import html as htmlmod
import json
import pathlib
import re
import sys
import time
import urllib.error
import urllib.request

ROOT = pathlib.Path(r"d:\antigravity\app 27 - check giá đất")
OUT_DIR = ROOT / "data" / "land_prices_26provs" / "by_prov"
OUT_DIR.mkdir(parents=True, exist_ok=True)

UA = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    "Accept-Language": "vi-VN,vi;q=0.9,en;q=0.8",
}

# Ánh xạ 47 slug tỉnh cũ (thuviennhadat) -> (province_new_34, province_old_display, max_pages_cap)
# Sắp xếp ưu tiên: Đợt 1 (8 tỉnh nóng) trước -> Đợt 2 (18 tỉnh còn lại) liền mạch
TVND_TARGETS: list[tuple[str, str, str, int]] = [
    # --- ĐỢT 1: 8 TỈNH NÓNG ---
    ("dong-nai", "Tỉnh Đồng Nai", "Tỉnh Đồng Nai", 0),
    ("binh-phuoc", "Tỉnh Đồng Nai", "Tỉnh Bình Phước", 0),
    ("lam-dong", "Tỉnh Lâm Đồng", "Tỉnh Lâm Đồng", 0),
    ("binh-thuan", "Tỉnh Lâm Đồng", "Tỉnh Bình Thuận", 0),
    ("dak-nong", "Tỉnh Lâm Đồng", "Tỉnh Đắk Nông", 0),
    ("khanh-hoa", "Tỉnh Khánh Hòa", "Tỉnh Khánh Hòa", 0),
    ("ninh-thuan", "Tỉnh Khánh Hòa", "Tỉnh Ninh Thuận", 0),
    ("bac-ninh", "Tỉnh Bắc Ninh", "Tỉnh Bắc Ninh", 0),
    ("bac-giang", "Tỉnh Bắc Ninh", "Tỉnh Bắc Giang", 0),
    ("hung-yen", "Tỉnh Hưng Yên", "Tỉnh Hưng Yên", 0),
    ("thai-binh", "Tỉnh Hưng Yên", "Tỉnh Thái Bình", 0),
    ("quang-ninh", "Tỉnh Quảng Ninh", "Tỉnh Quảng Ninh", 0),
    ("can-tho", "Thành phố Cần Thơ", "Thành phố Cần Thơ", 0),
    ("soc-trang", "Thành phố Cần Thơ", "Tỉnh Sóc Trăng", 0),
    ("hau-giang", "Thành phố Cần Thơ", "Tỉnh Hậu Giang", 0),
    # Nghệ An có 2.121 trang (424k thửa xóm nhỏ) -> giới hạn 160 trang đầu (32.000 dòng đường/tuyến chính) để không làm phình D1 vô ích
    ("nghe-an", "Tỉnh Nghệ An", "Tỉnh Nghệ An", 160),

    # --- ĐỢT 2: 17 TỈNH CÒN LẠI (Cà Mau + Bạc Liêu lấy bản 2026 từ LuatVietnam riêng!) ---
    ("an-giang", "Tỉnh An Giang", "Tỉnh An Giang", 0),
    ("kien-giang", "Tỉnh An Giang", "Tỉnh Kiên Giang", 0),
    ("dong-thap", "Tỉnh Đồng Tháp", "Tỉnh Đồng Tháp", 0),
    ("tien-giang", "Tỉnh Đồng Tháp", "Tỉnh Tiền Giang", 0),
    ("vinh-long", "Tỉnh Vĩnh Long", "Tỉnh Vĩnh Long", 0),
    ("ben-tre", "Tỉnh Vĩnh Long", "Tỉnh Bến Tre", 0),
    ("tra-vinh", "Tỉnh Vĩnh Long", "Tỉnh Trà Vinh", 0),
    ("dak-lak", "Tỉnh Đắk Lắk", "Tỉnh Đắk Lắk", 0),
    ("phu-yen", "Tỉnh Đắk Lắk", "Tỉnh Phú Yên", 0),
    ("gia-lai", "Tỉnh Gia Lai", "Tỉnh Gia Lai", 0),
    ("binh-dinh", "Tỉnh Gia Lai", "Tỉnh Bình Định", 0),
    ("quang-ngai", "Tỉnh Quảng Ngãi", "Tỉnh Quảng Ngãi", 0),
    ("kon-tum", "Tỉnh Quảng Ngãi", "Tỉnh Kon Tum", 0),
    ("quang-tri", "Tỉnh Quảng Trị", "Tỉnh Quảng Trị", 0),
    ("quang-binh", "Tỉnh Quảng Trị", "Tỉnh Quảng Bình", 0),
    ("thua-thien-hue", "Thành phố Huế", "Thành phố Huế", 0),
    ("ha-tinh", "Tỉnh Hà Tĩnh", "Tỉnh Hà Tĩnh", 0),
    ("ninh-binh", "Tỉnh Ninh Bình", "Tỉnh Ninh Bình", 0),
    ("ha-nam", "Tỉnh Ninh Bình", "Tỉnh Hà Nam", 0),
    ("nam-dinh", "Tỉnh Ninh Bình", "Tỉnh Nam Định", 0),
    ("phu-tho", "Tỉnh Phú Thọ", "Tỉnh Phú Thọ", 0),
    ("vinh-phuc", "Tỉnh Phú Thọ", "Tỉnh Vĩnh Phúc", 0),
    ("hoa-binh", "Tỉnh Phú Thọ", "Tỉnh Hòa Bình", 0),
    ("lao-cai", "Tỉnh Lào Cai", "Tỉnh Lào Cai", 0),
    ("yen-bai", "Tỉnh Lào Cai", "Tỉnh Yên Bái", 0),
    ("lang-son", "Tỉnh Lạng Sơn", "Tỉnh Lạng Sơn", 0),
    ("tuyen-quang", "Tỉnh Tuyên Quang", "Tỉnh Tuyên Quang", 0),
    ("ha-giang", "Tỉnh Tuyên Quang", "Tỉnh Hà Giang", 0),
    ("cao-bang", "Tỉnh Cao Bằng", "Tỉnh Cao Bằng", 0),
    ("son-la", "Tỉnh Sơn La", "Tỉnh Sơn La", 0),
    ("dien-bien", "Tỉnh Điện Biên", "Tỉnh Điện Biên", 0),
]

LT_MAP = [
    ("đất ở tại đô thị", "ODT"),
    ("đất ở đô thị", "ODT"),
    ("đất ở tại nông thôn", "ONT"),
    ("đất ở nông thôn", "ONT"),
    ("đất ở", "OTC"),
    ("tm-dv", "TMD"),
    ("thương mại", "TMD"),
    ("sx-kd", "SKC"),
    ("sản xuất", "SKC"),
    ("cây lâu năm", "CLN"),
    ("trồng lúa", "LUC"),
    ("cây hằng năm", "HNK"),
    ("cây hàng năm", "HNK"),
    ("thủy sản", "NTS"),
    ("thuỷ sản", "NTS"),
    ("rừng sản xuất", "RSX"),
    ("rừng phòng hộ", "RPH"),
    ("rừng đặc dụng", "RDD"),
    ("lâm nghiệp", "RSX"),
    ("làm muối", "LMU"),
    ("nông nghiệp", "CLN"),
]


def clean(s: str) -> str:
    return re.sub(r"\s+", " ", htmlmod.unescape(re.sub(r"<[^>]+>", " ", s or ""))).strip()


def parse_vnd(s: str) -> int:
    d = re.sub(r"[^\d]", "", s or "")
    return int(d) if d else 0


def map_land_type(raw: str) -> str:
    t = (raw or "").lower()
    for k, code in LT_MAP:
        if k in t:
            return code
    return "KHAC"


def fetch_html(url: str, retries: int = 3) -> str:
    last_err = None
    for attempt in range(retries):
        try:
            req = urllib.request.Request(url, headers=UA)
            with urllib.request.urlopen(req, timeout=25) as r:
                return r.read().decode("utf-8", errors="replace")
        except Exception as e:
            last_err = e
            time.sleep(0.8 * (attempt + 1))
    raise RuntimeError(f"Fetch failed {url}: {last_err}")


def crawl_camau_2026() -> int:
    """Cào Tỉnh Cà Mau 2026 (sau sáp nhập Bạc Liêu) từ LuatVietnam landPriceYearRangeId=3."""
    out_file = OUT_DIR / "ca-mau-2026.jsonl"
    done_marker = OUT_DIR / "ca-mau-2026.done"
    if done_marker.exists() and out_file.exists():
        n = sum(1 for _ in open(out_file, encoding="utf-8"))
        print(f"[SKIP] ca-mau-2026 (already {n:,} rows)", flush=True)
        return n

    base = "https://luatvietnam.vn/bang-gia-dat.html?landPriceYearRangeId=3&provinceId=34&pageSize=100"
    h1 = fetch_html(f"{base}&pageIndex=1")
    pages = [int(x) for x in re.findall(r"pageIndex=(\d+)", h1)]
    max_pg = max(pages) if pages else 1
    print(f"[LVN-2026] Tỉnh Cà Mau: {max_pg} pages (~{max_pg * 100:,} rows)", flush=True)

    def parse_lvn(h: str, url: str) -> list[dict]:
        rows = []
        for tr in re.findall(r"<tr\b[^>]*>(.*?)</tr>", h, re.S | re.I):
            cells = [clean(c) for c in re.findall(r"<td\b[^>]*>(.*?)</td>", tr, re.S | re.I)]
            if len(cells) < 11:
                continue
            vt1 = parse_vnd(cells[3])
            if vt1 <= 0:
                continue
            area = cells[1].replace("Tỉnh Cà Mau", "").strip()
            road_full = cells[2]
            lt_raw = cells[10]
            vt_notes = []
            for idx, lbl in ((4, "VT2"), (5, "VT3"), (6, "VT4"), (7, "VT5")):
                v = parse_vnd(cells[idx])
                if v > 0:
                    vt_notes.append(f"{lbl}: {v:,}".replace(",", "."))
            rows.append({
                "province": "Tỉnh Cà Mau",
                "province_old": "Tỉnh Cà Mau / Bạc Liêu",
                "district_old": "",
                "ward": area[:120],
                "road": road_full[:180],
                "segment": "",
                "land_type": map_land_type(lt_raw),
                "price_per_m2": vt1,
                "decision_no": "16/2025/NQ-HĐND",
                "effective_date": "2026-01-01",
                "source_url": url,
                "note": "Nguồn: LuatVietnam (Bảng giá đất 2026 sau sáp nhập) · " + " · ".join(vt_notes),
            })
        return rows

    all_rows = parse_lvn(h1, f"{base}&pageIndex=1")

    def fetch_pg(pg: int) -> list[dict]:
        u = f"{base}&pageIndex={pg}"
        try:
            return parse_lvn(fetch_html(u), u)
        except Exception:
            return []

    if max_pg > 1:
        with concurrent.futures.ThreadPoolExecutor(max_workers=8) as ex:
            for chunk in ex.map(fetch_pg, range(2, max_pg + 1)):
                all_rows.extend(chunk)

    with open(out_file, "w", encoding="utf-8") as f:
        for r in all_rows:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")
    done_marker.write_text(str(len(all_rows)), encoding="utf-8")
    print(f"  [DONE] ca-mau-2026: {len(all_rows):,} rows", flush=True)
    return len(all_rows)


def extract_decision(h: str) -> str:
    m = re.search(r"((?:Quyết định|Nghị quyết)\s+(?:số\s+)?\d+/\d{4}/[A-ZĐa-zđ-]+)", h)
    return clean(m.group(1))[:60] if m else ""


def parse_tvnd_page(h: str, url: str, prov_new: str, prov_old: str, dec_no: str) -> list[dict]:
    rows = []
    for tr in re.findall(r"<tr\b[^>]*>(.*?)</tr>", h, re.S | re.I):
        cells = [clean(c) for c in re.findall(r"<td\b[^>]*>(.*?)</td>", tr, re.S | re.I)]
        if len(cells) < 10:
            continue
        vt1 = parse_vnd(cells[4])
        if vt1 <= 0:
            continue
        dist = cells[1][:100]
        road_raw = cells[2]
        seg = cells[3][:180]
        lt_raw = cells[9]
        # Tách phường/xã nếu nằm cuối tên đường ("Nguyễn Trãi - Phường Mỹ Long")
        ward = ""
        m_w = re.search(r"((?:Phường|Xã|Thị trấn)\s+[^,-]+)$", road_raw, re.I)
        if m_w:
            ward = m_w.group(1).strip()[:100]
        vt_notes = []
        for idx, lbl in ((5, "VT2"), (6, "VT3"), (7, "VT4"), (8, "VT5")):
            v = parse_vnd(cells[idx])
            if v > 0:
                vt_notes.append(f"{lbl}: {v:,}".replace(",", "."))
        rows.append({
            "province": prov_new,
            "province_old": prov_old,
            "district_old": dist,
            "ward": ward,
            "road": road_raw[:180],
            "segment": "" if seg.lower() in ("suốt đường", "-", "") else seg,
            "land_type": map_land_type(lt_raw),
            "price_per_m2": vt1,
            "decision_no": dec_no,
            "effective_date": "2020-2025",
            "source_url": url,
            "note": f"Nguồn: ThuVienNhaDat (Bảng giá đất nhà nước {prov_old}, giai đoạn 2020–2025)" + (" · " + " · ".join(vt_notes) if vt_notes else ""),
        })
    return rows


def crawl_tvnd_province(slug: str, prov_new: str, prov_old: str, cap: int) -> int:
    out_file = OUT_DIR / f"{slug}.jsonl"
    done_marker = OUT_DIR / f"{slug}.done"
    if done_marker.exists() and out_file.exists():
        n = sum(1 for _ in open(out_file, encoding="utf-8"))
        print(f"[SKIP] {slug:<18} ({n:,} rows)", flush=True)
        return n

    base = f"https://thuviennhadat.vn/bang-gia-dat/{slug}"
    t0 = time.perf_counter()
    h1 = fetch_html(f"{base}?trang=1")
    pages = [int(x) for x in re.findall(r"trang=(\d+)", h1)]
    max_pg = max(pages) if pages else 1
    if cap > 0:
        max_pg = min(max_pg, cap)
    dec_no = extract_decision(h1)

    all_rows = parse_tvnd_page(h1, f"{base}?trang=1", prov_new, prov_old, dec_no)

    def fetch_pg(pg: int) -> list[dict]:
        u = f"{base}?trang={pg}"
        try:
            return parse_tvnd_page(fetch_html(u), u, prov_new, prov_old, dec_no)
        except Exception:
            return []

    if max_pg > 1:
        with concurrent.futures.ThreadPoolExecutor(max_workers=10) as ex:
            for chunk in ex.map(fetch_pg, range(2, max_pg + 1)):
                all_rows.extend(chunk)

    # Dedupe nhẹ ngay trong tỉnh
    seen = set()
    uniq = []
    for r in all_rows:
        k = (r["district_old"], r["road"], r["segment"], r["land_type"], r["price_per_m2"])
        if k in seen:
            continue
        seen.add(k)
        uniq.append(r)

    with open(out_file, "w", encoding="utf-8") as f:
        for r in uniq:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")
    done_marker.write_text(str(len(uniq)), encoding="utf-8")
    dt = time.perf_counter() - t0
    print(f"[DONE] {slug:<18} -> {prov_new:<22} pages={max_pg:<4} rows={len(uniq):>6,} ({dt:.1f}s) qd={dec_no or '-'}", flush=True)
    return len(uniq)


def main() -> int:
    t_start = time.perf_counter()
    grand_total = 0

    # 1) Cà Mau 2026 từ LuatVietnam
    grand_total += crawl_camau_2026()

    # 2) 47 tỉnh cũ còn lại (phủ đủ 25 tỉnh mới còn lại) từ ThuVienNhaDat
    for idx, (slug, pnew, pold, cap) in enumerate(TVND_TARGETS, 1):
        try:
            n = crawl_tvnd_province(slug, pnew, pold, cap)
            grand_total += n
        except Exception as e:
            print(f"[ERR] {slug}: {e}", flush=True)
        if idx == 16:
            print(f"=== XONG ĐỢT 1 (8 TỈNH NÓNG): cộng dồn {grand_total:,} dòng trong {time.perf_counter()-t_start:.0f}s ===", flush=True)

    print(f"=== HOÀN TẤT CÀO 26 TỈNH: {grand_total:,} dòng unique trong {time.perf_counter()-t_start:.0f}s ===", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
