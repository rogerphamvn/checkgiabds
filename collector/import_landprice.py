#!/usr/bin/env python3
"""
Chuyển bảng giá đất của tỉnh (CSV/Excel xuất ra) sang JSON đúng schema của app.

Ví dụ:
  python3 import_landprice.py --in bang_gia_dat_lam_dong.csv \
      --province "Tỉnh Lâm Đồng" --province-old "Tỉnh Bình Thuận" \
      --decision "23/2025/QĐ-UBND" --effective 2025-04-10 \
      --source "https://..." --out ../data/bang-gia-dat.json

Nhận diện cột theo tên tiếng Việt (không phân biệt hoa thường, có/không dấu):
  đường / tên đường / tuyến đường        -> road
  đoạn / đoạn đường / từ - đến          -> segment
  phường / xã / đơn vị hành chính        -> ward
  quận / huyện / tp / thành phố (cũ)     -> district_old
  loại đất / mục đích sử dụng            -> land_type
  giá / giá đất / đơn giá / giá 1m2      -> price_per_m2
Nếu file không có cột giá riêng mà có nhiều cột giá theo vị trí (VT1, VT2...),
script lấy cột giá đầu tiên tìm được và ghi chú lại tên cột gốc.
"""
import argparse
import csv
import json
import re
import sys
import unicodedata


def norm(s: str) -> str:
    s = unicodedata.normalize("NFD", (s or "").lower())
    s = "".join(c for c in s if unicodedata.category(c) != "Mn")
    return s.replace("đ", "d").strip()


ALIASES = {
    "road": ["duong", "ten duong", "tuyen duong", "đường", "tên đường"],
    "segment": ["doan", "doan duong", "tu den", "vi tri", "đoạn"],
    "ward": ["phuong", "xa", "don vi hanh chinh", "phuong xa"],
    "district_old": ["quan", "huyen", "tp", "thanh pho", "quan huyen"],
    "land_type": ["loai dat", "muc dich su dung", "loai"],
    "price_per_m2": ["gia", "gia dat", "don gia", "gia 1m2", "gia/m2", "gia dat 1m2"],
}


def pick(headers, keys):
    for h in headers:
        nh = norm(h)
        for k in keys:
            if nh == norm(k) or nh.startswith(norm(k)):
                return h
    return None


def to_number(v: str) -> float:
    s = (v or "").strip()
    if not s:
        return 0.0
    s = re.sub(r"[^\d.,-]", "", s)
    if s.count(",") == 1 and s.count(".") == 0:
        s = s.replace(",", ".")
    else:
        s = s.replace(".", "").replace(",", ".")
    try:
        return float(s)
    except ValueError:
        return 0.0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--in", dest="inp", required=True)
    ap.add_argument("--out", default="../data/bang-gia-dat.json")
    ap.add_argument("--province", required=True, help="tỉnh/thành MỚI, ví dụ 'Tỉnh Lâm Đồng'")
    ap.add_argument("--province-old", default="", help="tỉnh cũ nếu khác, ví dụ 'Tỉnh Bình Thuận'")
    ap.add_argument("--decision", default="", help="số quyết định")
    ap.add_argument("--effective", default="", help="ngày hiệu lực YYYY-MM-DD")
    ap.add_argument("--source", default="", help="link công bố")
    ap.add_argument("--delimiter", default=",")
    args = ap.parse_args()

    with open(args.inp, encoding="utf-8-sig", newline="") as f:
        sample = f.read(4096)
        f.seek(0)
        delim = ";" if sample.count(";") > sample.count(args.delimiter) else args.delimiter
        reader = csv.DictReader(f, delimiter=delim)
        headers = reader.fieldnames or []
        if not headers:
            print("File không có dòng tiêu đề.", file=sys.stderr)
            sys.exit(1)

        cols = {k: pick(headers, v) for k, v in ALIASES.items()}
        if not cols["price_per_m2"]:
            price_like = [h for h in headers if norm(h).startswith(("gia", "don gia", "vt"))]
            if price_like:
                cols["price_per_m2"] = price_like[0]
        if not cols["price_per_m2"]:
            print("Không tìm thấy cột giá. Các cột đang có:", headers, file=sys.stderr)
            sys.exit(1)

        rows, skipped = [], 0
        for r in reader:
            price = to_number(r.get(cols["price_per_m2"]) or "")
            if price <= 0:
                skipped += 1
                continue
            if price < 100_000:      # bảng giá thường ghi đơn vị 1.000 đ/m²
                price *= 1000
            rec = {
                "province": args.province,
                "province_old": args.province_old,
                "ward": (r.get(cols["ward"]) or "").strip() if cols["ward"] else "",
                "district_old": (r.get(cols["district_old"]) or "").strip() if cols["district_old"] else "",
                "road": (r.get(cols["road"]) or "").strip() if cols["road"] else "",
                "segment": (r.get(cols["segment"]) or "").strip() if cols["segment"] else "",
                "land_type": (r.get(cols["land_type"]) or "Đất ở").strip() if cols["land_type"] else "Đất ở",
                "price_per_m2": int(price),
                "decision_no": args.decision,
                "effective_date": args.effective,
                "source_url": args.source,
                "note": f"cột giá gốc: {cols['price_per_m2']}",
                "is_sample": False,
            }
            rows.append(rec)

    json.dump(rows, open(args.out, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(f"OK: {len(rows)} dòng hợp lệ, bỏ qua {skipped} dòng không có giá -> {args.out}")


if __name__ == "__main__":
    main()
