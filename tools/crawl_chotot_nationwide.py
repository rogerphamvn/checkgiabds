#!/usr/bin/env python3
"""
Smart Nationwide Deep Market Crawler v2 — Chợ Tốt / Nhà Tốt Public JSON API.
- Bước 1: Quét tổng quan 63 tỉnh × 3 nhóm (1040 Đất, 1020 Nhà ở, 1010 Căn hộ) = 189 request.
  - Nếu total <= 50: lấy đủ 100% ngay lượt đầu.
  - Nếu 50 < total <= 450: phân trang trực tiếp theo tỉnh (nhanh gấp 5 lần, không tốn request quận rỗng).
  - Nếu total > 450 (các tỉnh/TP lớn): tự động tách sâu từng quận/huyện (area_v2) để vượt trần phân trang!
- Giữ nhịp lịch sự (concurrency=5 + backoff 429 tự động) -> 0 lỗi chặn.
- Có đầy đủ GPS (lat/lng), phường/xã, quận/huyện, diện tích, giá, loại đất.
- Hỗ trợ resume checkpoint an toàn.
"""
from __future__ import annotations

import argparse
import asyncio
import json
import sys
import time
from pathlib import Path
from typing import Any

import aiohttp

ROOT = Path(r"d:\antigravity\app 27 - check giá đất")
OUT_DIR = ROOT / "data" / "deep_crawl_chotot"
REGIONS_URL = "https://gateway.chotot.com/v1/public/web-proxy-api/loadRegions"
LISTING_URL = "https://gateway.chotot.com/v1/public/ad-listing"
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"

CATEGORIES = [1040, 1020, 1010]  # Đất, Nhà ở, Căn hộ


async def fetch_json(session: aiohttp.ClientSession, url: str, params: dict[str, Any] | None = None, retries: int = 5) -> dict[str, Any] | None:
    for attempt in range(retries):
        try:
            async with session.get(url, params=params, timeout=aiohttp.ClientTimeout(total=20)) as resp:
                if resp.status == 200:
                    return await resp.json(content_type=None)
                if resp.status == 429:
                    wait = min(20.0, 2.5 * (attempt + 1))
                    await asyncio.sleep(wait)
                    continue
                if resp.status in (500, 502, 503, 504):
                    await asyncio.sleep(2.0 * (attempt + 1))
                    continue
                return None
        except Exception:
            await asyncio.sleep(1.5 * (attempt + 1))
    return None


def extract_ad(ad: dict[str, Any], cg: int, rid: str, rname: str, aid: str = "", aname: str = "") -> dict[str, Any] | None:
    list_id = ad.get("list_id") or ad.get("ad_id")
    if not list_id:
        return None
    price = ad.get("price")
    size = ad.get("size")
    if not price or not size:
        return None
    try:
        price_f = float(price)
        size_f = float(size)
    except (TypeError, ValueError):
        return None
    if price_f < 50_000_000 or size_f < 10 or size_f > 500_000:
        return None
    ppm2 = price_f / size_f
    if ppm2 < 100_000 or ppm2 > 2_000_000_000:
        return None

    return {
        "list_id": str(list_id),
        "cg": cg,
        "region_v2": rid,
        "region_name": ad.get("region_name") or rname,
        "area_v2": str(ad.get("area_v2") or aid or ""),
        "area_name": ad.get("area_name") or aname,
        "ward_name": ad.get("ward_name") or "",
        "street_name": ad.get("street_name") or "",
        "address": ad.get("address") or "",
        "subject": (ad.get("subject") or "")[:180],
        "body": (ad.get("body") or "")[:240],
        "price": price_f,
        "size": size_f,
        "price_per_m2": round(ppm2),
        "land_type": ad.get("land_type"),
        "house_type": ad.get("house_type"),
        "apartment_type": ad.get("apartment_type"),
        "legal": ad.get("property_legal_document"),
        "lat": ad.get("latitude"),
        "lng": ad.get("longitude"),
        "list_time": ad.get("list_time"),
        "date": ad.get("date") or "",
        "image": ad.get("image") or "",
    }


async def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--concurrency", type=int, default=5)
    ap.add_argument("--max-per-unit", type=int, default=500, help="Max listings per province or district slice")
    ap.add_argument("--reset", action="store_true")
    args = ap.parse_args()

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    jsonl_path = OUT_DIR / "listings_chotot_deep.jsonl"
    done_path = OUT_DIR / "done_keys_v2.txt"
    regions_cache = OUT_DIR / "regions_cache.json"

    if args.reset:
        for p in (jsonl_path, done_path):
            if p.exists():
                p.unlink()

    done_keys: set[str] = set()
    if done_path.exists():
        done_keys = {l.strip() for l in done_path.read_text(encoding="utf-8").splitlines() if l.strip()}

    seen_ids: set[str] = set()
    if jsonl_path.exists():
        with open(jsonl_path, encoding="utf-8") as fr:
            for line in fr:
                try:
                    lid = json.loads(line).get("list_id")
                    if lid:
                        seen_ids.add(str(lid))
                except Exception:
                    pass

    conn = aiohttp.TCPConnector(limit=args.concurrency * 2, ssl=False)
    headers = {"User-Agent": UA, "Accept": "application/json"}

    async with aiohttp.ClientSession(connector=conn, headers=headers) as session:
        if regions_cache.exists():
            reg_data = json.loads(regions_cache.read_text(encoding="utf-8"))
        else:
            reg_data = await fetch_json(session, REGIONS_URL)
            if not reg_data:
                print("ERR: Failed to load regions", file=sys.stderr)
                return 1
            regions_cache.write_text(json.dumps(reg_data, ensure_ascii=False), encoding="utf-8")

        regions = (reg_data.get("regionFollowId") or {}).get("entities", {}).get("regions", {})
        f_out = open(jsonl_path, "a", encoding="utf-8")
        f_done = open(done_path, "a", encoding="utf-8")
        lock = asyncio.Lock()
        stat = {"pages": 0, "new_ads": 0, "errors": 0, "provs_done": 0, "districts_queued": 0}
        t0 = time.time()

        async def save_ads(rows: list[dict[str, Any]], key: str) -> int:
            added = 0
            async with lock:
                for rec in rows:
                    lid = rec["list_id"]
                    if lid in seen_ids:
                        continue
                    seen_ids.add(lid)
                    f_out.write(json.dumps(rec, ensure_ascii=False) + "\n")
                    added += 1
                f_done.write(key + "\n")
                stat["new_ads"] += added
            return added

        # Queue of (rid, rname, aid, aname, cg, start_offset, max_limit)
        # Step 1: Probe all 63 regions x 3 categories
        prov_queue: asyncio.Queue[tuple[str, str, int]] = asyncio.Queue()
        for rid, rinfo in regions.items():
            rname = str(rinfo.get("name") or "").strip()
            for cg in CATEGORIES:
                if f"P:{rid}:{cg}" not in done_keys:
                    prov_queue.put_nowait((rid, rname, cg))

        dist_queue: asyncio.Queue[tuple[str, str, str, str, int]] = asyncio.Queue()
        print(f"Phase 1: Probing {prov_queue.qsize()} province x category slices across 63 provinces...", flush=True)

        async def phase1_worker() -> None:
            while True:
                try:
                    rid, rname, cg = prov_queue.get_nowait()
                except asyncio.QueueEmpty:
                    return
                params = {"cg": cg, "region_v2": rid, "st": "s,k", "limit": 50, "o": 0}
                data = await fetch_json(session, LISTING_URL, params=params)
                async with lock:
                    stat["pages"] += 1
                if data is None:
                    async with lock:
                        stat["errors"] += 1
                    continue
                total = int(data.get("total") or 0)
                ads = data.get("ads") or []
                batch = [x for a in ads if (x := extract_ad(a, cg, rid, rname))]
                if total <= 50 or not ads:
                    await save_ads(batch, f"P:{rid}:{cg}")
                elif total <= args.max_per_unit:
                    # Paginate directly on province
                    offset = len(ads)
                    while offset < min(total, args.max_per_unit):
                        await asyncio.sleep(0.14)
                        d2 = await fetch_json(session, LISTING_URL, params={"cg": cg, "region_v2": rid, "st": "s,k", "limit": 50, "o": offset})
                        async with lock:
                            stat["pages"] += 1
                        if not d2 or not (d2.get("ads") or []):
                            break
                        ads2 = d2["ads"]
                        batch.extend(x for a in ads2 if (x := extract_ad(a, cg, rid, rname)))
                        offset += len(ads2)
                        if len(ads2) < 40:
                            break
                    await save_ads(batch, f"P:{rid}:{cg}")
                else:
                    # Big province (total > max_per_unit): save first 50 AND queue every district!
                    await save_ads(batch, f"P0:{rid}:{cg}")
                    areas = (regions[rid].get("area") or {})
                    queued_here = 0
                    for aid, ainfo in areas.items():
                        aname = str(ainfo.get("name") or "").strip()
                        if f"D:{rid}:{aid}:{cg}" not in done_keys:
                            dist_queue.put_nowait((rid, rname, aid, aname, cg))
                            queued_here += 1
                    async with lock:
                        stat["districts_queued"] += queued_here
                        f_done.write(f"P:{rid}:{cg}\n")

                async with lock:
                    stat["provs_done"] += 1
                    if stat["provs_done"] % 20 == 0 or prov_queue.empty():
                        f_out.flush(); f_done.flush()
                        el = max(1.0, time.time() - t0)
                        print(
                            f"  [Phase 1: {stat['provs_done']}/189] pages={stat['pages']:,} "
                            f"unique={len(seen_ids):,} districts_queued={stat['districts_queued']:,} "
                            f"err={stat['errors']} ({int(el)}s)",
                            flush=True,
                        )
                await asyncio.sleep(0.14)

        await asyncio.gather(*(phase1_worker() for _ in range(args.concurrency)))

        # Phase 2: Also queue any unfinished district tasks from big provinces if resuming
        total_dist = dist_queue.qsize()
        print(f"Phase 2: Deep-crawling {total_dist:,} district x category slices in large provinces...", flush=True)
        dist_done = 0

        async def phase2_worker() -> None:
            nonlocal dist_done
            while True:
                try:
                    rid, rname, aid, aname, cg = dist_queue.get_nowait()
                except asyncio.QueueEmpty:
                    return
                offset = 0
                batch: list[dict[str, Any]] = []
                ok = True
                while offset < args.max_per_unit:
                    params = {"cg": cg, "region_v2": rid, "area_v2": aid, "st": "s,k", "limit": 50, "o": offset}
                    data = await fetch_json(session, LISTING_URL, params=params)
                    async with lock:
                        stat["pages"] += 1
                    if data is None:
                        ok = False
                        break
                    ads = data.get("ads") or []
                    if not ads:
                        break
                    batch.extend(x for a in ads if (x := extract_ad(a, cg, rid, rname, aid, aname)))
                    total = int(data.get("total") or 0)
                    offset += len(ads)
                    if len(ads) < 40 or (total and offset >= total):
                        break
                    await asyncio.sleep(0.14)
                if ok:
                    await save_ads(batch, f"D:{rid}:{aid}:{cg}")
                else:
                    async with lock:
                        stat["errors"] += 1
                async with lock:
                    dist_done += 1
                    if dist_done % 25 == 0 or dist_queue.empty():
                        f_out.flush(); f_done.flush()
                        el = max(1.0, time.time() - t0)
                        print(
                            f"  [Phase 2: {dist_done}/{total_dist}] pages={stat['pages']:,} "
                            f"unique={len(seen_ids):,} err={stat['errors']} ({int(el)}s)",
                            flush=True,
                        )
                await asyncio.sleep(0.14)

        if total_dist > 0:
            await asyncio.gather(*(phase2_worker() for _ in range(args.concurrency)))

        f_out.close(); f_done.close()
        el = max(1.0, time.time() - t0)
        print(
            f"CHOTOT_DEEP_V2_DONE: unique_ads={len(seen_ids):,}, new_this_run={stat['new_ads']:,}, "
            f"pages={stat['pages']:,}, errors={stat['errors']}, elapsed={int(el)}s",
            flush=True,
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
