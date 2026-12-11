#!/usr/bin/env python3
"""Cổng nghiệm thu khối dữ liệu THỬA ĐẤT toàn quốc.

Kiểm những gì có thể kiểm mà KHÔNG cần DB:
  1. Đủ file, đúng tổng số dòng (32.816.287)
  2. Số từng tỉnh khớp summary_by_province_fixed.csv
  3. Chặn lỗi cũ: yen-bai.csv.gz không được coi là Yên Bái
  4. File vá có đúng 55.552 dòng, 28.537 dòng gán được tỉnh

Dùng:
  python3 verify-parcels.py --dir /opt/bds/parcels
  python3 verify-parcels.py --dir . --sha256          # kiểm thêm sha256 các zip nếu có
  python3 verify-parcels.py --dir . --skip-sha256
"""
import argparse, csv, gzip, hashlib, json, os, sys
from pathlib import Path

EXPECT_TOTAL = 32_816_287
EXPECT_QHXD_BASE = 14_219_498
EXPECT_QHXD = 14_227_505  # sau khi cộng phần vá
EXPECT_FIX_ROWS = 55_552
EXPECT_FIX_ASSIGNED = 28_537
EXPECT_PROVINCES = 59

SHA = {
    "01-tong-hop-thua-dat.zip": "2e293bf76171a2bd6e8b3caae5788df8d05cf33b35b86f599e086c7f960a9b60",
    "02-thua-theo-tinh-01.zip": "b30d08aa3b609b2f8644f396e6d2fa7f014cbb54f6e1dd2abe714bcd9e4c375a",
    "02-thua-theo-tinh-02.zip": "c7d870c55de35aa53245eeb2ed1669b415fcaa9eb5ddb119ba1ca59976b340e1",
    "02-thua-theo-tinh-03.zip": "ced7990d2a8f8560b77260f5dff77033a34494e4365260a0401f9f75303ce2d5",
}

fails, warns, notes = [], [], []


def sha256(p, buf=1 << 20):
    h = hashlib.sha256()
    with open(p, "rb") as f:
        while True:
            b = f.read(buf)
            if not b:
                break
            h.update(b)
    return h.hexdigest()


def count_rows(path):
    n = 0
    with gzip.open(path, "rt", errors="replace") as f:
        for _ in f:
            n += 1
    return n - 1 if n else 0  # trừ header


def check_sha256(root):
    found = 0
    for name, want in SHA.items():
        for cand in (root / name, root.parent / name, Path.cwd() / name):
            if cand.is_file():
                got = sha256(cand)
                found += 1
                if got == want:
                    notes.append(f"sha256 OK  {name}")
                else:
                    fails.append(f"sha256 SAI {name}: {got} != {want}")
                break
    if found == 0:
        warns.append("không thấy file zip nào để kiểm sha256 (bỏ qua)")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dir", default=".")
    ap.add_argument("--sha256", action="store_true")
    ap.add_argument("--skip-sha256", action="store_true")
    a = ap.parse_args()
    root = Path(a.dir).resolve()

    if a.sha256 and not a.skip_sha256:
        check_sha256(root)

    prow = root / "data" / "thua_theo_tinh"
    if not prow.is_dir():
        # cho phép trường hợp chỉ có data/ nằm ngay trong root
        if (root / "thua_theo_tinh").is_dir():
            prow = root / "thua_theo_tinh"
        else:
            print(f"VERIFY_FAIL: không thấy thư mục thua_theo_tinh trong {root}")
            sys.exit(2)

    files = sorted(prow.glob("*.csv.gz"))
    if not files:
        print(f"VERIFY_FAIL: không có file csv.gz nào trong {prow}")
        sys.exit(2)

    per, total, qh = {}, 0, 0
    yb_min, yb_max = 90.0, -90.0
    for f in files:
        slug = f.name.replace(".csv.gz", "")
        n = 0
        with gzip.open(f, "rt", errors="replace") as fh:
            r = csv.reader(fh)
            header = next(r, None)
            if not header or "lat" not in header[0].lower():
                fails.append(f"{f.name}: header lạ ({header})")
            la_i = header.index("lat") if header and "lat" in header else 0
            qh_i = header.index("in_qhxd") if header and "in_qhxd" in header else 3
            for row in r:
                if len(row) < 4:
                    continue
                n += 1
                try:
                    la = float(row[la_i])
                except ValueError:
                    continue
                if row[qh_i].strip() == "1" and slug != "yen-bai":
                    qh += 1
                if slug == "yen-bai":
                    yb_min = min(yb_min, la)
                    yb_max = max(yb_max, la)
        per[slug] = n
        total += n

    # 1) tổng
    if total == EXPECT_TOTAL:
        notes.append(f"tổng dòng = {total:,} (đúng)")
    else:
        fails.append(f"tổng dòng = {total:,} (kỳ vọng {EXPECT_TOTAL:,})")

    # 2) chặn lỗi yen-bai
    fix_path = None
    for cand in (root / "data" / "parcels_chua_gan_fixed.csv.gz",
                 root / "parcels_chua_gan_fixed.csv.gz"):
        if cand.is_file():
            fix_path = cand
            break

    yb = per.get("yen-bai", 0)
    if yb:
        if yb_max - yb_min > 8:
            msg = (f"yen-bai.csv.gz có {yb:,} dòng trải lat {yb_min:.2f}–{yb_max:.2f} "
                   "→ ĐÂY LÀ BUCKET 'không gán được tỉnh', KHÔNG được nạp như Yên Bái (SETUP §4)")
            if fix_path:
                warns.append(msg + " — đã có file vá nên đi tiếp được, chỉ cần BỎ file này khi nạp")
            else:
                fails.append(msg)
        else:
            warns.append(f"yen-bai.csv.gz có {yb:,} dòng — kiểm tra lại nguồn")

    # 3) so với summary đã sửa
    summ = None
    for cand in (root / "data" / "summary_by_province_fixed.csv",
                 root / "summary_by_province_fixed.csv"):
        if cand.is_file():
            summ = cand
            break
    if summ:
        want = {}
        with open(summ, encoding="utf-8-sig") as f:
            for row in csv.DictReader(f):
                sl = (row.get("slug") or "").strip()
                if not sl or row.get("province", "").strip() in ("TỔNG",):
                    continue
                try:
                    want[sl] = int(row["parcels"])
                except (KeyError, ValueError):
                    pass
        # số mong đợi = file gốc (trừ yen-bai) + phần vá
        fix = None
        for cand in (root / "data" / "parcels_chua_gan_fixed.csv.gz",
                     root / "parcels_chua_gan_fixed.csv.gz"):
            if cand.is_file():
                fix = cand
                break
        add = {}
        if fix:
            with gzip.open(fix, "rt", errors="replace") as fh:
                r = csv.DictReader(fh)
                k = 0
                for row in r:
                    k += 1
                    sl = (row.get("province_slug") or "").strip()
                    if sl:
                        add[sl] = add.get(sl, 0) + 1
                if k != EXPECT_FIX_ROWS:
                    fails.append(f"file vá có {k:,} dòng (kỳ vọng {EXPECT_FIX_ROWS:,})")
                else:
                    notes.append(f"file vá: {k:,} dòng")
                assigned = sum(add.values())
                if assigned != EXPECT_FIX_ASSIGNED:
                    fails.append(f"file vá gán được {assigned:,} thửa (kỳ vọng {EXPECT_FIX_ASSIGNED:,})")
                else:
                    notes.append(f"file vá gán đúng tỉnh: {assigned:,} thửa / {len(add)} tỉnh")
        else:
            warns.append("không thấy parcels_chua_gan_fixed.csv.gz → không đối chiếu được số sau vá")

        bad = 0
        for sl, exp in want.items():
            got = per.get(sl, 0) + add.get(sl, 0)
            if got != exp:
                bad += 1
                if bad <= 8:
                    fails.append(f"{sl}: đếm được {got:,} vs bảng {exp:,}")
        if bad == 0:
            notes.append(f"khớp bảng thống kê cho {len(want)} tỉnh")
        else:
            fails.append(f"{bad} tỉnh lệch so với summary_by_province_fixed.csv")
    else:
        warns.append("không thấy summary_by_province_fixed.csv → bỏ qua đối chiếu theo tỉnh")

    # 4) số tỉnh
    nprov = len([k for k in per if k != "yen-bai"])
    if nprov == EXPECT_PROVINCES:
        notes.append(f"số tỉnh có file = {nprov} (đúng)")
    else:
        warns.append(f"số tỉnh có file = {nprov} (kỳ vọng {EXPECT_PROVINCES})")

    if qh and qh != EXPECT_QHXD_BASE:
        fails.append(f"in_qhxd=1 (59 file tỉnh) = {qh:,} (kỳ vọng {EXPECT_QHXD_BASE:,})")
    elif qh:
        notes.append(f"in_qhxd=1 (59 file tỉnh) = {qh:,} (đúng)")

    print("=== KẾT QUẢ ===")
    for n in notes:
        print("  OK   ", n)
    for w in warns:
        print("  WARN ", w)
    for f in fails:
        print("  FAIL ", f)
    print()
    if fails:
        print(f"VERIFY_FAIL ({len(fails)} lỗi)")
        sys.exit(1)
    print(f"VERIFY_OK  — {total:,} thửa / {nprov} tỉnh")
    sys.exit(0)


if __name__ == "__main__":
    main()
