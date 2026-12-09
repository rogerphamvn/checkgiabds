"""CLI thu thập tin đăng đất: nhiều nguồn, có resume, có thống kê chất lượng.

Ví dụ:
  python3 -m dg.run --provinces lam-dong,dong-nai --pages 3 --out ../data/listings.json
  python3 -m dg.run --provinces all --pages 2 --detail --workers 6
"""
import argparse
import json
import os
import sys
import time
from collections import Counter
from concurrent.futures import ThreadPoolExecutor

from . import admin
from .sources import mogi


def _log(msg: str):
    print(msg, file=sys.stderr, flush=True)


def _load_done(path: str) -> set:
    done = set()
    if os.path.exists(path):
        with open(path, encoding="utf-8") as f:
            for line in f:
                try:
                    rec = json.loads(line)
                except json.JSONDecodeError:
                    continue
                if rec.get("url"):
                    done.add(rec["url"])
    return done


def collect_listing_pages(slugs, categories, pages, workers):
    tasks = [(s, c, p) for s in slugs for c in categories for p in range(1, pages + 1)]
    rows = []
    with ThreadPoolExecutor(max_workers=workers) as ex:
        futs = [ex.submit(mogi.list_page, s, c, p) for s, c, p in tasks]
        for i, fu in enumerate(futs, 1):
            try:
                got = fu.result()
            except Exception as e:  # pragma: no cover
                _log(f"  ! list page loi: {e}")
                got = []
            rows.extend(got)
            if i % 20 == 0:
                _log(f"  ... {i}/{len(tasks)} trang, {len(rows)} tin tho")
    # dedupe so bộ
    seen, uniq = set(), []
    for r in rows:
        if r["url"] in seen:
            continue
        seen.add(r["url"])
        uniq.append(r)
    return uniq


def enrich(rows, workers, done_urls, out_jsonl, max_details=None):
    todo = [r for r in rows if r["url"] not in done_urls]
    if max_details:
        todo = todo[:max_details]
    _log(f"  chi tiết: {len(todo)} tin cần lấy (đã có {len(rows) - len(todo)})")
    written = 0
    lock_out = open(out_jsonl, "a", encoding="utf-8")

    def work(row):
        det = {}
        try:
            det = mogi.detail(row["url"] if row["url"].startswith("http") else mogi.BASE + row["url"])
        except Exception:
            det = {}
        rec = mogi.build(row, det)
        rec["collected_at"] = time.strftime("%Y-%m-%dT%H:%M:%S")
        return rec

    with ThreadPoolExecutor(max_workers=workers) as ex:
        for i, rec in enumerate(ex.map(work, todo), 1):
            if not rec:
                continue
            lock_out.write(json.dumps(rec, ensure_ascii=False) + "\n")
            written += 1
            if i % 25 == 0:
                lock_out.flush()
                _log(f"  ... chi tiết {i}/{len(todo)}")
    lock_out.close()
    return written


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--provinces", default="lam-dong,dong-nai")
    ap.add_argument("--categories", default=",".join(mogi.CATEGORIES))
    ap.add_argument("--pages", type=int, default=3)
    ap.add_argument("--workers", type=int, default=5)
    ap.add_argument("--detail-workers", type=int, default=6)
    ap.add_argument("--out", default="../data/listings.json")
    ap.add_argument("--no-detail", action="store_true")
    ap.add_argument("--max-details", type=int, default=0)
    ap.add_argument("--fresh", action="store_true", help="bỏ qua resume, cào lại từ đầu")
    args = ap.parse_args()

    if args.provinces == "all":
        slugs = list(mogi.PROVINCES.keys())
        slugs = [s for s in slugs if not s.endswith("2") and s not in
                 ("lam-dong-cu", "quang-ngai-cu", "ba-ria", "thua-thien-hue")]
        seen_name, keep = set(), []
        for sl in slugs:
            nm = mogi.PROVINCES.get(sl, sl)
            if nm in seen_name:
                continue
            seen_name.add(nm)
            keep.append(sl)
        slugs = keep
    else:
        slugs = [s.strip() for s in args.provinces.split(",") if s.strip()]
    cats = [c.strip() for c in args.categories.split(",") if c.strip()]

    out_jsonl = args.out + ".jsonl"
    if args.fresh and os.path.exists(out_jsonl):
        os.remove(out_jsonl)
    done = _load_done(out_jsonl)

    _log(f"nguồn mogi.vn | {len(slugs)} tỉnh x {len(cats)} chuyên mục x {args.pages} trang")
    rows = collect_listing_pages(slugs, cats, args.pages, args.workers)
    _log(f"  list: {len(rows)} tin duy nhất")

    if not args.no_detail:
        wrote = enrich(rows, args.detail_workers, done, out_jsonl, args.max_details or None)
        _log(f"  ghi thêm {wrote} bản ghi chi tiết")

    recs = {}
    if os.path.exists(out_jsonl):
        with open(out_jsonl, encoding="utf-8") as f:
            for line in f:
                try:
                    r = json.loads(line)
                except json.JSONDecodeError:
                    continue
                if r.get("url"):
                    recs[r["url"]] = r
    out = list(recs.values())
    out.sort(key=lambda r: (r.get("province") or "", r.get("ward") or "", -(r.get("price_per_m2") or 0)))
    with open(args.out, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False)

    total = len(out)
    with_ward = sum(1 for r in out if r.get("ward"))
    with_price = sum(1 for r in out if r.get("price_per_m2"))
    with_posted = sum(1 for r in out if r.get("posted_at"))
    _log(f"TOTAL {total} tin -> {args.out}")
    _log(f"  có xã/phường: {with_ward} ({with_ward*100//max(total,1)}%) | "
         f"có giá/m2: {with_price} ({with_price*100//max(total,1)}%) | "
         f"có ngày đăng: {with_posted}")
    _log("  theo tỉnh: " + ", ".join(f"{k}={v}" for k, v in Counter(r.get("province") for r in out).most_common(12)))
    _log("  theo loại đất: " + ", ".join(f"{k}={v}" for k, v in Counter(r.get("land_type") for r in out).most_common(12)))


if __name__ == "__main__":
    main()
