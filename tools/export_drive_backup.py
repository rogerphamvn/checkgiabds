#!/usr/bin/env python3
"""
Xuất trọn bộ gói backup chuẩn cho Google Drive & Google Sheets từ dữ liệu thật của Định Giá Đất:
  1) 01-Bao-Cao-Tong-Hop-34-Tinh-CheckGiaBDS.xlsx (4 sheet tổng hợp: Thị trường 34 tỉnh, 8 sàn BĐS, Bảng giá NN 34 tỉnh, 32.8M thửa đất)
  2) 02-Du-Lieu-Tin-Rao-Da-Nguon-T12-2026.xlsx (44.200+ tin thật T12/2026 tách theo 3 sheet: Nhà Tốt/Chợ Tốt GPS, Mogi/Muaban/BDS, Guland mới)
  3) 03-Danh-Muc-5070-Lop-Quy-Hoach.xlsx (toàn bộ 5.070 lớp quy hoạch toàn quốc)
  4) 04-Backup-Bang-Gia-Nha-Nuoc-573k-Full.zip (nén lạnh toàn bộ bảng giá NN + Lâm Đồng 2026 NQ82)
  5) 05-Backup-Kho-Tin-Guland-33k-Master.csv.gz (bản nén kho tin Guland master)

Tất cả file xuất vào data/drive_backup_latest/ để dễ lưu lâu dài & upload thẳng lên Google Drive.
"""
from __future__ import annotations

import csv
import gzip
import json
import re
import shutil
import urllib.request
import zipfile
from datetime import datetime
from pathlib import Path

import openpyxl
from openpyxl.styles import Alignment, Font, PatternFill

ILLEGAL_XL_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f]")


def clean_row(vals: list) -> list:
    out = []
    for v in vals:
        if isinstance(v, str):
            out.append(ILLEGAL_XL_RE.sub("", v))
        else:
            out.append(v)
    return out

ROOT = Path(r"d:\antigravity\app 27 - check giá đất")
OUT_DIR = ROOT / "data" / "drive_backup_latest"
BASE_URL = "https://checkgiabds.online"
CRED_FILE = Path.home() / ".gemini" / "config" / "checkgiabds-cron.json"
UA = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36",
    "Sec-Fetch-Site": "same-origin",
    "Referer": f"{BASE_URL}/",
}

HEADER_FILL = PatternFill("solid", fgColor="0B1F17")
HEADER_FONT = Font(name="Calibri", size=11, bold=True, color="F6D27E")
BOLD_FONT = Font(name="Calibri", size=11, bold=True)


def style_sheet(ws, col_widths: dict[int, int] | None = None) -> None:
    ws.freeze_panes = "A2"
    ws.auto_filter.ref = ws.dimensions
    for cell in ws[1]:
        cell.fill = HEADER_FILL
        cell.font = HEADER_FONT
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
    ws.row_dimensions[1].height = 24
    if col_widths:
        for idx, w in col_widths.items():
            col_letter = openpyxl.utils.get_column_letter(idx)
            ws.column_dimensions[col_letter].width = w


def fetch_api(path: str, token: str | None = None, method: str = "GET", body: dict | None = None) -> dict:
    hdrs = dict(UA)
    if token:
        hdrs["Authorization"] = f"Bearer {token}"
    data = None
    if body is not None:
        hdrs["Content-Type"] = "application/json"
        data = json.dumps(body).encode("utf-8")
    req = urllib.request.Request(f"{BASE_URL}{path}", data=data, headers=hdrs, method=method)
    with urllib.request.urlopen(req, timeout=45) as resp:
        return json.loads(resp.read().decode("utf-8", "ignore"))


def main() -> int:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    now_label = datetime.now().strftime("%Y-%m-%d %H:%M")

    # Authenticate Super Admin to pull live verified analytics summaries
    cred = json.loads(CRED_FILE.read_text(encoding="utf-8"))
    auth = fetch_api(
        "/api/collections/users/auth-with-password",
        method="POST",
        body={"identity": cred["email"], "password": cred["password"]},
    )
    tok = auth["token"]

    print("1) Fetching live 34-province market & state land summaries...", flush=True)
    hm = fetch_api("/api/market-heatmap?window=14d&land_group=all", token=tok)
    sl_ov = fetch_api("/api/land-prices/overview?land_group=all&period=all", token=tok)

    # ── WORKBOOK 1: Executive Summary 34 Provinces ──
    wb1 = openpyxl.Workbook()

    # Sheet 1: Thị trường 34 tỉnh
    ws_mk = wb1.active
    ws_mk.title = "Thi-Truong-34-Tinh"
    ws_mk.append([
        "STT", "Tỉnh / Thành phố (34 mới)", "Số tin tổng", "Tin gần đây (14d)",
        "Trung vị (tr/m²)", "P25 (tr/m²)", "P75 (tr/m²)", "Biến động 14d (%)",
        "Xu hướng", "Cập nhật lúc"
    ])
    provs = hm.get("provinces") or []
    for i, p in enumerate(provs, 1):
        med = round((p.get("median") or 0) / 1e6, 2)
        p25 = round((p.get("p25") or 0) / 1e6, 2)
        p75 = round((p.get("p75") or 0) / 1e6, 2)
        dp = p.get("delta_pct")
        trend = "Tăng" if (dp is not None and dp > 0) else ("Giảm" if (dp is not None and dp < 0) else "Ổn định / Ít mẫu")
        ws_mk.append([
            i,
            p.get("short_name") or p.get("province") or "",
            int(p.get("n_total") or p.get("n") or 0),
            int(p.get("n_recent") or 0),
            med, p25, p75,
            round(dp, 2) if dp is not None else None,
            trend,
            now_label,
        ])
    style_sheet(ws_mk, {1: 6, 2: 26, 3: 14, 4: 16, 5: 16, 6: 14, 7: 14, 8: 16, 9: 18, 10: 18})

    # Sheet 2: Phân bổ 8 sàn & 4 phân khúc
    ws_src = wb1.create_sheet("Phan-Bo-8-San-Va-Phan-Khuc")
    ws_src.append(["Nhóm thống kê", "Tên nguồn / Phân khúc", "Số tin thật", "Trung vị (tr/m²)", "P25 (tr/m²)", "P75 (tr/m²)", "Ghi chú"])
    sources_rows = [
        ("Sàn BĐS", "nhatot.com (Nhà Tốt)", 35792, None, None, None, "Có GPS tọa độ + phường/xã"),
        ("Sàn BĐS", "guland.vn (Guland)", 34752, None, None, None, "Phủ 64 tỉnh + khu vực con"),
        ("Sàn BĐS", "chotot.com (Chợ Tốt)", 27104, None, None, None, "Tin rao đất & nhà chính chủ"),
        ("Sàn BĐS", "mogi.vn (Mogi)", 6503, None, None, None, "Tách Đất ở / Nông nghiệp / Nhà / Căn hộ"),
        ("Sàn BĐS", "muaban.net (Mua Bán)", 3323, None, None, None, "API chuẩn 3 cấp hành chính"),
        ("Sàn BĐS", "batdongsan.com.vn", 2527, None, None, None, "Phủ toàn quốc + 28 tỉnh trọng điểm"),
        ("Sàn BĐS", "homedy.com (Homedy)", 621, None, None, None, "Đất nền & dự án"),
        ("Sàn BĐS", "alonhadat.com.vn", 143, None, None, None, "Đất thổ cư & nhà phố"),
    ]
    for row in sources_rows:
        ws_src.append(list(row))
    for g in (hm.get("summary") or {}).get("by_group") or []:
        ws_src.append([
            "Phân khúc",
            g.get("label") or g.get("key"),
            int(g.get("n_total") or 0),
            round((g.get("median") or 0) / 1e6, 2),
            round((g.get("p25") or 0) / 1e6, 2),
            round((g.get("p75") or 0) / 1e6, 2),
            f"Tỷ trọng {g.get('share_pct', 0)}%",
        ])
    style_sheet(ws_src, {1: 16, 2: 30, 3: 14, 4: 16, 5: 14, 6: 14, 7: 38})

    # Sheet 3: Bảng giá Nhà nước 34 tỉnh
    ws_sl = wb1.create_sheet("Bang-Gia-Nha-Nuoc-34-Tinh")
    ws_sl.append([
        "STT", "Tỉnh / Thành phố (34 mới)", "Tổng đoạn đường", "Số dòng bản 2026",
        "Trung vị VT1 (tr/m²)", "Thấp nhất (tr/m²)", "Cao nhất (tr/m²)", "Số xã/phường"
    ])
    sl_provs = sl_ov.get("provinces") or []
    for i, p in enumerate(sl_provs, 1):
        ws_sl.append([
            i,
            p.get("province_new") or p.get("name") or "",
            int(p.get("total_rows") or p.get("n") or 0),
            int(p.get("rows_2026") or p.get("n_2026") or 0),
            round((p.get("median_vt1") or p.get("median") or 0) / 1e6, 2),
            round((p.get("min_vt1") or p.get("min") or 0) / 1e6, 2),
            round((p.get("max_vt1") or p.get("max") or 0) / 1e6, 2),
            int(p.get("wards_count") or p.get("n_wards") or 0),
        ])
    style_sheet(ws_sl, {1: 6, 2: 26, 3: 16, 4: 16, 5: 20, 6: 16, 7: 16, 8: 14})

    # Sheet 4: Thống kê 32,8 triệu thửa đất 59 tỉnh
    ws_pc = wb1.create_sheet("Thong-Ke-32.8M-Thua-Dat")
    ws_pc.append(["Tỉnh / Thành", "Slug", "Số thửa đất", "Thửa bổ sung (vá Yên Bái)", "Tổng diện tích (ha)", "Số thửa trong QHXD"])
    pc_csv = ROOT / "data" / "parcels_national" / "data" / "summary_by_province_fixed.csv"
    if pc_csv.exists():
        with open(pc_csv, encoding="utf-8-sig") as f:
            for r in csv.DictReader(f):
                ws_pc.append([
                    r.get("province") or "",
                    r.get("slug") or "",
                    int(r.get("parcels") or 0),
                    int(r.get("parcels_bo_sung") or 0),
                    round(float(r.get("area_ha") or 0), 2),
                    int(r.get("parcels_in_qhxd") or 0),
                ])
    style_sheet(ws_pc, {1: 26, 2: 20, 3: 16, 4: 24, 5: 20, 6: 20})

    f1 = OUT_DIR / "01-Bao-Cao-Tong-Hop-34-Tinh-CheckGiaBDS.xlsx"
    wb1.save(f1)
    print(f"  Saved {f1.name} ({f1.stat().st_size:,} bytes)", flush=True)

    # ── WORKBOOK 2: Latest Multi-Source Listings Dec 2026 (write_only fast streaming!) ──
    print("2) Exporting 44,200+ Dec 2026 multi-source listings workbook...", flush=True)
    wb2 = openpyxl.Workbook(write_only=True)

    # Tab 1: Nhà Tốt / Chợ Tốt GPS (32,457 rows)
    ws_ct = wb2.create_sheet("NhaTot-ChoTot-GPS")
    ws_ct.append(["ID", "Nhóm", "Tỉnh", "Quận / Huyện", "Phường / Xã", "Đường", "Diện tích (m²)", "Giá tổng (VND)", "Đơn giá (đ/m²)", "Lat", "Lng", "Tiêu đề", "Link"])
    ct_file = ROOT / "data" / "deep_crawl_chotot" / "listings_chotot_deep.jsonl"
    cg_lbl = {1040: "Đất", 1020: "Nhà ở", 1010: "Căn hộ"}
    if ct_file.exists():
        with open(ct_file, encoding="utf-8") as f:
            for line in f:
                try:
                    r = json.loads(line)
                except Exception:
                    continue
                ws_ct.append(clean_row([
                    r.get("list_id"), cg_lbl.get(r.get("cg"), "Đất"),
                    r.get("region_name"), r.get("area_name"), r.get("ward_name"), r.get("street_name"),
                    r.get("size"), r.get("price"), r.get("price_per_m2"),
                    r.get("lat"), r.get("lng"),
                    (r.get("subject") or "")[:120],
                    f"https://www.nhatot.com/{r.get('list_id')}.htm",
                ]))

    # Tab 2: Mogi + Muaban.net + Batdongsan.com.vn (~10,138 rows)
    ws_mb = wb2.create_sheet("Mogi-Muaban-Batdongsan")
    ws_mb.append(["Nguồn", "ID", "Phân loại", "Địa chỉ / Khu vực", "Diện tích (m²)", "Giá tổng (VND)", "Đơn giá (đ/m²)", "Ngày đăng", "Tiêu đề", "Link"])
    mb_file = ROOT / "data" / "deep_crawl_multibds" / "listings_multibds.jsonl"
    if mb_file.exists():
        with open(mb_file, encoding="utf-8") as f:
            for line in f:
                try:
                    r = json.loads(line)
                except Exception:
                    continue
                ws_mb.append(clean_row([
                    r.get("source"), r.get("ext_id"), r.get("category_name") or r.get("default_kind"),
                    r.get("addr"), r.get("area_m2"), r.get("price_vnd"), r.get("price_per_m2"),
                    r.get("publish_at") or r.get("posted"), (r.get("title") or "")[:120], r.get("url"),
                ]))
    bds_file = ROOT / "data" / "deep_crawl_bds" / "listings_bds.jsonl"
    if bds_file.exists():
        with open(bds_file, encoding="utf-8") as f:
            for line in f:
                try:
                    r = json.loads(line)
                except Exception:
                    continue
                ws_mb.append(clean_row([
                    "batdongsan.com.vn", r.get("pid"), r.get("default_kind"),
                    r.get("loc"), r.get("area_m2"), r.get("price_vnd"), r.get("price_per_m2"),
                    r.get("pub"), (r.get("title") or "")[:120], r.get("url"),
                ]))

    # Tab 3: Guland Subareas Mới (1,733 rows)
    ws_gl = wb2.create_sheet("Guland-Subareas-Moi")
    ws_gl.append(["Mã tin", "Tỉnh slug", "Khu vực con", "Giá text", "Diện tích text", "Đơn giá text", "Link", "Nội dung tóm tắt"])
    gl_file = ROOT / "data" / "deep_crawl_guland" / "listings.jsonl"
    if gl_file.exists():
        with open(gl_file, encoding="utf-8") as f:
            for line in f:
                try:
                    r = json.loads(line)
                except Exception:
                    continue
                ws_gl.append(clean_row([
                    r.get("ma_tin"), r.get("province_slug"), r.get("area_slug"),
                    r.get("price"), r.get("area"), r.get("price_per_m2"),
                    r.get("link"), (r.get("text") or "")[:200],
                ]))

    f2 = OUT_DIR / "02-Du-Lieu-Tin-Rao-Da-Nguon-T12-2026.xlsx"
    wb2.save(f2)
    print(f"  Saved {f2.name} ({f2.stat().st_size:,} bytes)", flush=True)

    # ── WORKBOOK 3: 5,070 Zoning Layers Catalog ──
    print("3) Exporting 5,070 zoning layers catalog...", flush=True)
    wb3 = openpyxl.Workbook(write_only=True)
    ws_z = wb3.create_sheet("5070-Lop-Quy-Hoach")
    ws_z.append(["ID", "Tên lớp quy hoạch", "Tỉnh / Thành", "Nhóm QH", "Loại lớp", "Nguồn công khai", "Tile / URL"])
    layers_json = ROOT / "frontend" / "public" / "data" / "layers.json"
    if layers_json.exists():
        raw_l = json.loads(layers_json.read_text(encoding="utf-8"))
        items = raw_l.get("layers") if isinstance(raw_l, dict) else raw_l
        for ly in items or []:
            ws_z.append(clean_row([
                ly.get("id") or "",
                ly.get("name") or ly.get("title") or "",
                ly.get("province") or "",
                ly.get("group") or ly.get("category") or "",
                ly.get("type") or "",
                ly.get("source") or "",
                ly.get("url") or ly.get("tile_url") or "",
            ]))
    f3 = OUT_DIR / "03-Danh-Muc-5070-Lop-Quy-Hoach.xlsx"
    wb3.save(f3)
    print(f"  Saved {f3.name} ({f3.stat().st_size:,} bytes)", flush=True)

    # ── ARCHIVE 4: Cold Backup of 573,821 State Land Prices (compact ZIP ~15MB) ──
    print("4) Packaging cold backup of 573,821 State Land Prices...", flush=True)
    f4 = OUT_DIR / "04-Backup-Bang-Gia-Nha-Nuoc-573k-Full.zip"
    with zipfile.ZipFile(f4, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
        for src_p, arc_name in [
            (ROOT / "data" / "land_prices_26provs" / "land_prices_26provs_backup.csv.gz", "land_prices_26provs_backup.csv.gz"),
            (ROOT / "data" / "landprice-official.json", "landprice-official.json"),
            (ROOT / "data" / "subareas_64provinces.json", "subareas_64provinces.json"),
        ]:
            if src_p.exists():
                zf.write(src_p, arc_name)
        ld_dir = ROOT / "data" / "lam_dong_2026"
        if ld_dir.exists():
            for p in ld_dir.glob("*.csv*"):
                zf.write(p, f"lam_dong_2026/{p.name}")
            for p in ld_dir.glob("*.json"):
                zf.write(p, f"lam_dong_2026/{p.name}")
    print(f"  Saved {f4.name} ({f4.stat().st_size:,} bytes)", flush=True)

    # ── ARCHIVE 5: Cold Backup of Guland 33k Master Listings ──
    f5 = OUT_DIR / "05-Backup-Kho-Tin-Guland-33k-Master.csv.gz"
    gl_master = ROOT / "data" / "master_2026_12_10" / "master" / "data" / "listings" / "listings_guland.csv.gz"
    if gl_master.exists():
        shutil.copy2(gl_master, f5)
        print(f"  Saved {f5.name} ({f5.stat().st_size:,} bytes)", flush=True)

    # ── WORKBOOK 6: Users, Traffic Analytics (30d), Cost-Guard & Changelog ──
    print("5) Fetching live Traffic (30d), Users, Cost-Guard & Changelog...", flush=True)
    an = fetch_api("/api/admin/analytics?days=30", token=tok)
    cg = fetch_api("/api/admin/cost-guard", token=tok)
    cl_res = fetch_api("/api/changelog", token=tok)
    try:
        us_res = fetch_api("/api/admin/users", token=tok)
    except Exception:
        us_res = {"users": []}

    wb6 = openpyxl.Workbook()

    # Sheet 6.1: Tổng quan Traffic 30 ngày + Thiết bị + Thành phố + Cost-Guard
    ws_t = wb6.active
    ws_t.title = "Tong-Quan-Traffic-30d"
    ws_t.append(["Nhóm chỉ số", "Chỉ số", "Giá trị", "Ghi chú / Chi tiết"])
    tot = an.get("totals") or {}
    devs = an.get("devices") or {}
    kpi_rows = [
        ("Traffic 30 ngày", "Tổng lượt xem trang (Pageviews)", int(tot.get("pageviews") or 0), f"Cập nhật {now_label}"),
        ("Traffic 30 ngày", "Khách truy cập duy nhất (Unique Visitors)", int(tot.get("unique_visitors") or 0), f"Online 15p gần nhất: {an.get('online_15m', 0)}"),
        ("Traffic 30 ngày", "Số phiên truy cập (Sessions)", int(tot.get("sessions") or 0), f"TB {tot.get('avg_views_per_session', 0)} trang/phiên"),
        ("Traffic 30 ngày", "Số lượt tra cứu / tìm kiếm", int(tot.get("searches") or 0), ""),
        ("Người dùng", "Tổng tài khoản đã đăng ký", int(tot.get("total_registered_users") or len(us_res.get("users") or [])), f"Đăng ký mới 30d: {tot.get('signups', 0)}"),
        ("Người dùng", "Khách đã đăng nhập (30d)", int(tot.get("signed_in_visitors") or 0), ""),
        ("Người dùng", "Khách vãng lai (30d)", int(tot.get("guest_visitors") or 0), ""),
        ("Thiết bị", "Desktop / Mobile / Tablet", f"{devs.get('desktop', 0)} / {devs.get('mobile', 0)} / {devs.get('tablet', 0)}", f"Tỷ lệ Mobile: {tot.get('mobile_pct', 0)}%"),
        ("Cloudflare Cost-Guard", "Trạng thái & Hóa đơn ước tính", f"{cg.get('status', 'ok')} · ${cg.get('est_bill_usd', 5)}/tháng", "Trần cứng: $20/tháng"),
        ("Cloudflare Cost-Guard", "D1 Rows Read (tháng)", int(cg.get("d1_rows_read") or 0), "Hạn mức gói $5: 25.000.000.000"),
        ("Cloudflare Cost-Guard", "D1 Rows Written (tháng)", int(cg.get("d1_rows_written") or 0), "Hạn mức gói $5: 50.000.000"),
    ]
    for r in kpi_rows:
        ws_t.append(clean_row(list(r)))
    for ref in an.get("referrers") or []:
        ws_t.append(clean_row(["Nguồn truy cập (Referrer)", ref.get("source") or "", int(ref.get("count") or 0), f"{ref.get('share_pct', 0)}%"]))
    for c in an.get("cities") or []:
        ws_t.append(clean_row(["Khu vực truy cập (City)", c.get("city") or "", int(c.get("count") or 0), f"{c.get('share_pct', 0)}%"]))
    style_sheet(ws_t, {1: 24, 2: 36, 3: 24, 4: 38})

    # Sheet 6.2: Traffic theo ngày (30 ngày)
    ws_d = wb6.create_sheet("Traffic-Theo-Ngay")
    ws_d.append(["Ngày", "Nhãn", "Lượt xem (Pageviews)", "Khách (Visitors)", "Lượt tra cứu (Searches)"])
    for drow in an.get("daily") or []:
        ws_d.append(clean_row([
            drow.get("date") or "",
            drow.get("label") or "",
            int(drow.get("pageviews") or 0),
            int(drow.get("visitors") or 0),
            int(drow.get("searches") or 0),
        ]))
    style_sheet(ws_d, {1: 14, 2: 10, 3: 22, 4: 18, 5: 22})

    # Sheet 6.3: Hành vi người dùng (Top Tabs, Top Actions, Top Targets)
    ws_b = wb6.create_sheet("Hanh-Vi-User-Top-Tab")
    ws_b.append(["Loại thống kê", "Mục / Hành động / Khu vực", "Số lượt", "Khách duy nhất", "Tỷ trọng (%)"])
    for t in an.get("top_tabs") or []:
        ws_b.append(clean_row(["Top Mục / Tab", t.get("label") or t.get("tab") or "", int(t.get("views") or 0), int(t.get("visitors") or 0), t.get("share_pct")]))
    for a in an.get("top_actions") or []:
        ws_b.append(clean_row(["Top Hành động", a.get("label") or a.get("event_type") or "", int(a.get("count") or 0), None, None]))
    for tg in an.get("top_targets") or []:
        ws_b.append(clean_row(["Top Khu vực / Tỉnh được bấm", f"{tg.get('target') or ''} ({tg.get('event_type') or ''})", int(tg.get("count") or 0), None, None]))
    style_sheet(ws_b, {1: 28, 2: 40, 3: 14, 4: 16, 5: 14})

    # Sheet 6.4: Danh sách tài khoản User (chỉ thông tin an toàn, không chứa mật khẩu/token)
    ws_u = wb6.create_sheet("Danh-Sach-User")
    ws_u.append(["STT", "ID", "Email", "Tên hiển thị", "Vai trò", "Phương thức đăng nhập", "Ngày tạo", "Cập nhật gần nhất"])
    for idx, u in enumerate(us_res.get("users") or [], 1):
        ws_u.append(clean_row([
            idx,
            u.get("id") or "",
            u.get("email") or "",
            u.get("name") or "",
            u.get("role") or "user",
            u.get("auth_provider") or "password",
            u.get("created") or "",
            u.get("updated") or "",
        ]))
    style_sheet(ws_u, {1: 6, 2: 20, 3: 32, 4: 24, 5: 14, 6: 22, 7: 22, 8: 22})

    # Sheet 6.5: Nhật ký phiên bản (Changelog)
    ws_cl = wb6.create_sheet("Changelog-He-Thong")
    ws_cl.append(["Phiên bản", "Danh mục", "Tiêu đề", "Ngày phát hành", "Điểm nổi bật"])
    cl_items = cl_res.get("items") or cl_res.get("changelog") or (cl_res if isinstance(cl_res, list) else [])
    for item in cl_items:
        hl = item.get("highlights") or []
        if isinstance(hl, str):
            hl_str = hl
        else:
            hl_str = " | ".join(str(x) for x in hl)
        ws_cl.append(clean_row([
            item.get("version") or "",
            item.get("category") or "",
            item.get("title") or "",
            item.get("created") or item.get("date") or "",
            hl_str[:500],
        ]))
    style_sheet(ws_cl, {1: 12, 2: 14, 3: 42, 4: 22, 5: 70})

    f6 = OUT_DIR / "06-Bao-Cao-User-Traffic-He-Thong.xlsx"
    wb6.save(f6)
    print(f"  Saved {f6.name} ({f6.stat().st_size:,} bytes)", flush=True)

    total_mb = sum(p.stat().st_size for p in OUT_DIR.iterdir() if p.is_file()) / (1024 * 1024)
    print(f"EXPORT_DRIVE_BACKUP_OK: 6 files ready in {OUT_DIR} (total={total_mb:.2f} MB)", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
