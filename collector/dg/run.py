"""CLI thu thập tin đăng đất: nhiều nguồn (mogi, nhatot, alonhadat, homedy),
có resume/merge, giới hạn tốc độ lịch sự, có thống kê chất lượng.

Ví dụ:
  python -m dg.run --provinces lam-dong,dong-nai --pages 3 --out ../data/listings.json
  python -m dg.run --sources nhatot,alonhadat,homedy --provinces dong-nai,lam-dong --pages 2 --merge --out ../data/listings-v2.json
  python -m dg.run --sources nhatot,homedy --provinces dong-nai --areas dong-nai:huyen-xuan-loc --queries "dong-nai:Xuân Hòa" --pages 2 --merge --out ../data/listings-v2.json
"""
import argparse
import json
import os
import sys
import time
from collections import Counter
from concurrent.futures import ThreadPoolExecutor

from . import http
from .sources import alonhadat, homedy, mogi, nhatot

SOURCES_MAP = {
    "mogi": mogi,
    "nhatot": nhatot,
    "alonhadat": alonhadat,
    "homedy": homedy,
}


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


def _load_existing_json(path: str) -> dict[str, dict]:
    recs: dict[str, dict] = {}
    if os.path.exists(path):
        try:
            with open(path, encoding="utf-8") as f:
                data = json.load(f)
            if isinstance(data, list):
                for r in data:
                    if isinstance(r, dict) and r.get("url"):
                        recs[r["url"]] = r
        except (ValueError, OSError):
            pass
    return recs


def _mogi_list_pages(slugs, categories, pages, workers, areas=None):
    tasks = [(s, c, p) for s in slugs for c in categories for p in range(1, pages + 1)]
    for prov_sl, area_sl in (areas or []):
        for c in ("mua-dat", "mua-dat-nong-nghiep"):
            for p in range(1, pages + 1):
                tasks.append((f"{prov_sl}/{area_sl}", c, p))
    rows = []
    with ThreadPoolExecutor(max_workers=workers) as ex:
        futs = [ex.submit(mogi.list_page, s, c, p) for s, c, p in tasks]
        for i, fu in enumerate(futs, 1):
            try:
                got = fu.result()
            except Exception as e:
                _log(f"  ! mogi list page loi: {e}")
                got = []
            # sửa province_slug khi cào theo huyện (dong-nai/huyen-xuan-loc -> dong-nai)
            for g in got:
                if "/" in (g.get("province_slug") or ""):
                    g["province_slug"] = g["province_slug"].split("/", 1)[0]
            rows.extend(got)
            if i % 20 == 0:
                _log(f"  ... mogi {i}/{len(tasks)} trang, {len(rows)} tin tho")
    return rows, len(tasks)


def _enrich_mogi(rows, workers, done_urls, out_jsonl, max_details=None):
    todo = [r for r in rows if r["url"] not in done_urls]
    if max_details:
        todo = todo[:max_details]
    _log(f"  mogi chi tiet: {len(todo)} tin can lay (da co {len(rows) - len(todo)})")
    written = 0
    recs = []
    with open(out_jsonl, "a", encoding="utf-8") as lock_out:
        def work(row):
            det = {}
            try:
                u = row["url"] if row["url"].startswith("http") else mogi.BASE + row["url"]
                det = mogi.detail(u)
            except Exception:
                det = {}
            rec = mogi.build(row, det)
            if rec:
                rec["collected_at"] = time.strftime("%Y-%m-%dT%H:%M:%S")
            return rec

        with ThreadPoolExecutor(max_workers=workers) as ex:
            for i, rec in enumerate(ex.map(work, todo), 1):
                if not rec:
                    continue
                lock_out.write(json.dumps(rec, ensure_ascii=False) + "\n")
                recs.append(rec)
                written += 1
                if i % 25 == 0:
                    lock_out.flush()
                    _log(f"  ... mogi chi tiet {i}/{len(todo)}")
    return recs


def _collect_source(src_name: str, slugs: list[str], categories_override: list[str] | None,
                    pages: int, workers: int, min_interval: float,
                    areas: list[tuple[str, str]], queries: list[tuple[str, str]],
                    done_urls: set, out_jsonl: str, no_detail: bool,
                    detail_workers: int, max_details: int):
    mod = SOURCES_MAP[src_name]
    t0 = time.time()
    http.reset_stats()

    if src_name == "mogi":
        cats = categories_override or list(mogi.CATEGORIES)
        _log(f"[mogi] {len(slugs)} tinh x {len(cats)} chuyen muc x {pages} trang (+ {len(areas)} huyen)")
        raw_rows, n_pages = _mogi_list_pages(slugs, cats, pages, workers, areas=areas)
        seen, uniq = set(), []
        for r in raw_rows:
            u = r["url"] if r["url"].startswith("http") else mogi.BASE + r["url"]
            r["url"] = u
            if u not in seen:
                seen.add(u)
                uniq.append(r)
        if no_detail:
            built = []
            with open(out_jsonl, "a", encoding="utf-8") as f:
                for r in uniq:
                    if r["url"] in done_urls:
                        continue
                    rec = mogi.build(r, {})
                    if rec:
                        rec["collected_at"] = time.strftime("%Y-%m-%dT%H:%M:%S")
                        f.write(json.dumps(rec, ensure_ascii=False) + "\n")
                        built.append(rec)
        else:
            built = _enrich_mogi(uniq, detail_workers, done_urls, out_jsonl, max_details or None)
        elapsed = round(time.time() - t0, 1)
        return built, {"source": mod.SOURCE, "pages": n_pages, "http": http.get_stats(), "elapsed_s": elapsed}

    # Các nguồn mới không cần trang chi tiết (nhatot, alonhadat, homedy)
    if src_name == "nhatot":
        cats = categories_override or ["all", "nong-nghiep"]
        tasks = []
        for s in slugs:
            for c in cats:
                for p in range(1, pages + 1):
                    tasks.append(("prov", s, c, p, None, None))
        for prov_sl, area_sl in areas:
            for c in ("all", "nong-nghiep"):
                for p in range(1, pages + 1):
                    tasks.append(("area", prov_sl, c, p, area_sl, None))
        for prov_sl, kw in queries:
            for p in range(1, min(pages, 2) + 1):
                tasks.append(("query", prov_sl, "all", p, None, kw))
    elif src_name == "homedy":
        cats = categories_override or ["ban-dat", "ban-dat-nong-lam-nghiep"]
        tasks = []
        for s in slugs:
            for c in cats:
                for p in range(1, pages + 1):
                    tasks.append(("prov", s, c, p, None, None))
        for prov_sl, area_sl in areas:
            for p in range(1, pages + 1):
                tasks.append(("area", prov_sl, "ban-dat", p, area_sl, None))
    elif src_name == "alonhadat":
        cats = categories_override or ["can-ban-dat-tho-cu-dat-o", "can-ban-dat-nong-lam-nghiep"]
        tasks = [("prov", s, c, p, None, None) for s in slugs for c in cats for p in range(1, pages + 1)]
    else:
        return [], {"source": src_name, "pages": 0, "http": http.get_stats(), "elapsed_s": 0}

    _log(f"[{src_name}] {len(tasks)} yeu cau (min_interval={min_interval}s)")
    raw_rows = []

    def run_task(t):
        _, s, c, p, area_sl, kw = t
        if src_name == "nhatot":
            return nhatot.list_page(s, c, p, area_slug=area_sl, query=kw, min_interval=min_interval)
        if src_name == "homedy":
            return homedy.list_page(s, c, p, area_slug=area_sl, min_interval=min_interval)
        if src_name == "alonhadat":
            return alonhadat.list_page(s, c, p, min_interval=min_interval)
        return []

    # Chạy tuần tự hoặc giới hạn workers<=2; http.py tự khoá tốc độ theo host
    safe_workers = max(1, min(workers, 2))
    with ThreadPoolExecutor(max_workers=safe_workers) as ex:
        for i, got in enumerate(ex.map(run_task, tasks), 1):
            if got:
                raw_rows.extend(got)
            if i % 15 == 0 or i == len(tasks):
                _log(f"  ... {src_name} {i}/{len(tasks)} trang, {len(raw_rows)} tin tho")

    seen = set()
    built = []
    now_iso = time.strftime("%Y-%m-%dT%H:%M:%S")
    with open(out_jsonl, "a", encoding="utf-8") as f:
        for r in raw_rows:
            rec = mod.build(r)
            if not rec or not rec.get("url"):
                continue
            u = rec["url"]
            if u in seen or u in done_urls:
                continue
            seen.add(u)
            rec["collected_at"] = now_iso
            f.write(json.dumps(rec, ensure_ascii=False) + "\n")
            built.append(rec)

    elapsed = round(time.time() - t0, 1)
    return built, {"source": mod.SOURCE, "pages": len(tasks), "http": http.get_stats(), "elapsed_s": elapsed}


def _parse_pairs(arg: str) -> list[tuple[str, str]]:
    out = []
    for item in (arg or "").split(","):
        item = item.strip()
        if ":" in item:
            a, b = item.split(":", 1)
            a, b = a.strip(), b.strip()
            if a and b:
                out.append((a, b))
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--sources", default="mogi",
                    help="danh sach nguon: mogi,nhatot,alonhadat,homedy hoac all")
    ap.add_argument("--provinces", default="lam-dong,dong-nai")
    ap.add_argument("--categories", default="",
                    help="ghi de chuyen muc (de trong = mac dinh cua tung nguon)")
    ap.add_argument("--areas", default="",
                    help="uu tien huyen/quan dang 'dong-nai:huyen-xuan-loc,dong-nai:thanh-pho-long-khanh'")
    ap.add_argument("--queries", default="",
                    help="tu khoa uu tien dang 'dong-nai:Xuân Hòa,dong-nai:Xuân Lộc'")
    ap.add_argument("--pages", type=int, default=3)
    ap.add_argument("--workers", type=int, default=2)
    ap.add_argument("--detail-workers", type=int, default=4)
    ap.add_argument("--min-interval", type=float, default=2.1,
                    help="gian cach toi thieu (giay) giua 2 request cung host (<=30 req/phut)")
    ap.add_argument("--out", default="../data/listings.json")
    ap.add_argument("--no-detail", action="store_true")
    ap.add_argument("--max-details", type=int, default=0)
    ap.add_argument("--fresh", action="store_true", help="bo qua resume, cao lai tu dau")
    ap.add_argument("--merge", action="store_true", help="gop vao file --out hien co, dedupe theo url")
    args = ap.parse_args()

    if args.sources.strip().lower() == "all":
        source_list = list(SOURCES_MAP.keys())
    else:
        source_list = [s.strip().lower() for s in args.sources.split(",") if s.strip().lower() in SOURCES_MAP]
    if not source_list:
        _log("Khong co nguon hop le. Chon trong: " + ",".join(SOURCES_MAP.keys()))
        sys.exit(1)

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

    cats_override = [c.strip() for c in args.categories.split(",") if c.strip()] or None
    areas = _parse_pairs(args.areas)
    queries = _parse_pairs(args.queries)

    out_jsonl = args.out + ".jsonl"
    if args.fresh and os.path.exists(out_jsonl):
        os.remove(out_jsonl)

    recs = _load_existing_json(args.out) if args.merge else {}
    done = _load_done(out_jsonl) | set(recs.keys())

    summaries = []
    for src_name in source_list:
        built, info = _collect_source(
            src_name, slugs, cats_override, args.pages, args.workers, args.min_interval,
            areas, queries, done, out_jsonl, args.no_detail, args.detail_workers, args.max_details,
        )
        for r in built:
            if r.get("url"):
                done.add(r["url"])
                recs[r["url"]] = r
        n_nn = sum(1 for r in built if r.get("land_group") == "nn")
        info["new_count"] = len(built)
        info["nn_count"] = n_nn
        summaries.append(info)
        _log(f"  => [{info['source']}] pages={info['pages']} new={len(built)} nn={n_nn} "
             f"http={info['http']} time={info['elapsed_s']}s")

    # Đọc bổ sung từ jsonl (nếu chạy resume không --merge)
    if not args.merge and os.path.exists(out_jsonl):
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
    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    with open(args.out, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False)

    total = len(out)
    with_ward = sum(1 for r in out if r.get("ward"))
    with_price = sum(1 for r in out if r.get("price_per_m2"))
    with_posted = sum(1 for r in out if r.get("posted_at"))
    with_geo = sum(1 for r in out if r.get("lat") and r.get("lng"))
    _log(f"TOTAL {total} tin -> {args.out}")
    _log(f"  co xa/phuong: {with_ward} ({with_ward*100//max(total,1)}%) | "
         f"co gia/m2: {with_price} ({with_price*100//max(total,1)}%) | "
         f"co ngay dang: {with_posted} | co GPS: {with_geo}")
    _log("  theo nguon: " + ", ".join(f"{k}={v}" for k, v in Counter(r.get("source") for r in out).most_common()))
    _log("  theo tinh: " + ", ".join(f"{k}={v}" for k, v in Counter(r.get("province") for r in out).most_common(12)))
    _log("  theo loai dat: " + ", ".join(f"{k}={v}" for k, v in Counter(r.get("land_type") for r in out).most_common(12)))
    print(json.dumps({"total": total, "summaries": summaries}, ensure_ascii=False))


if __name__ == "__main__":
    main()
