#!/usr/bin/env python3
"""
Fast 3-Day Multi-Source Delta Market Crawler & Incremental D1 Sync — Định Giá Đất.

Quét nhanh các tin rao BĐS MỚI NHẤT toàn quốc 63->34 tỉnh từ 3 nguồn công khai tốc độ cao:
  1) Chợ Tốt / Nhà Tốt Public JSON API (63 tỉnh × Đất 1040 + Nhà 1020 + Căn hộ 1010)
  2) Muaban.net Public JSON API (63 tỉnh/TP, category 33 BĐS bán)
  3) Mogi.vn SSR HTML (20 chuyên mục toàn quốc & tỉnh trọng điểm)

Đặc biệt tối ưu Cost-Guard Cloudflare D1 (< $20/tháng):
  - Chỉ ghi nhận các ID CHƯA TỪNG CÓ trong kho JSONL cục bộ (true delta).
  - Chỉ đẩy batch SQL INSERT OR IGNORE cho đúng tập tin mới phát sinh (vài nghìn dòng thay vì 100k+ dòng).
  - Tự động nối các tin mới vào kho lưu trữ JSONL cục bộ để các kỳ sau không trùng lặp.
"""
from __future__ import annotations

import argparse
import asyncio
import html as html_lib
import json
import os
import pathlib
import re
import subprocess
import sys
import tempfile
import time
from datetime import datetime, timezone
from typing import Any

import aiohttp

ROOT = pathlib.Path(r"d:\antigravity\app 27 - check giá đất")
sys.path.insert(0, str(ROOT / "tools"))

from sync_deep_market_to_d1 import (  # noqa: E402
    CANHO_RE,
    NHA_RE,
    NN_RE,
    URBAN_BLOCK_NN_RE,
    build_prov_map,
    clean_admin_name,
    clean_prov_short,
    parse_num,
    slugify,
    sql_num,
    sql_str,
)
from crawl_muaban_mogi import (  # noqa: E402
    MOGI_FEEDS,
    MUABAN_URL,
    parse_mogi_html,
)

CHOTOT_DIR = ROOT / "data" / "deep_crawl_chotot"
CHOTOT_FILE = CHOTOT_DIR / "listings_chotot_deep.jsonl"
REGIONS_CACHE = CHOTOT_DIR / "regions_cache.json"
MULTIBDS_DIR = ROOT / "data" / "deep_crawl_multibds"
MULTIBDS_FILE = MULTIBDS_DIR / "listings_multibds.jsonl"
DELTA_OUT = ROOT / "data" / "delta_latest.jsonl"

WORKER = ROOT / "worker"
WRANGLER = WORKER / "node_modules" / ".bin" / "wrangler.cmd"
CF_ENV_PS1 = pathlib.Path(
    r"C:\Users\admin\.gemini\antigravity\brain\9bb7e597-1e3e-4b9c-b655-06c5c83c2e42\scratch\cfenv.ps1"
)

UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
CHOTOT_REGIONS_URL = "https://gateway.chotot.com/v1/public/web-proxy-api/loadRegions"
CHOTOT_LISTING_URL = "https://gateway.chotot.com/v1/public/ad-listing"
TP_TW = {"Hồ Chí Minh", "Hà Nội", "Đà Nẵng", "Hải Phòng", "Cần Thơ", "Huế"}


def load_cf_env() -> dict[str, str]:
    env = os.environ.copy()
    if CF_ENV_PS1.exists() and not env.get("CLOUDFLARE_API_TOKEN"):
        txt = CF_ENV_PS1.read_text(encoding="utf-8", errors="ignore")
        for m in re.finditer(r'\$env:([A-Z0-9_]+)\s*=\s*["\']([^"\']+)["\']', txt):
            env[m.group(1)] = m.group(2)
    return env


async def fetch_json(session: aiohttp.ClientSession, url: str, params: dict[str, Any] | None = None) -> dict[str, Any] | None:
    for attempt in range(3):
        try:
            async with session.get(url, params=params, timeout=aiohttp.ClientTimeout(total=16)) as resp:
                if resp.status == 200:
                    return await resp.json(content_type=None)
                if resp.status in (429, 500, 502, 503, 504):
                    await asyncio.sleep(1.5 * (attempt + 1))
                    continue
                return None
        except Exception:
            await asyncio.sleep(1.0 * (attempt + 1))
    return None


async def fetch_text(session: aiohttp.ClientSession, url: str) -> str | None:
    for attempt in range(3):
        try:
            async with session.get(url, timeout=aiohttp.ClientTimeout(total=16)) as resp:
                if resp.status == 200:
                    return await resp.text(errors="ignore")
                if resp.status in (429, 500, 502, 503, 504):
                    await asyncio.sleep(1.5 * (attempt + 1))
                    continue
                return None
        except Exception:
            await asyncio.sleep(1.0 * (attempt + 1))
    return None


def load_seen_ids() -> tuple[set[str], set[str]]:
    seen_ct: set[str] = set()
    if CHOTOT_FILE.exists():
        with open(CHOTOT_FILE, encoding="utf-8") as f:
            for line in f:
                try:
                    lid = str(json.loads(line).get("list_id") or "").strip()
                    if lid:
                        seen_ct.add(lid)
                except Exception:
                    pass

    seen_mb: set[str] = set()
    if MULTIBDS_FILE.exists():
        with open(MULTIBDS_FILE, encoding="utf-8") as f:
            for line in f:
                try:
                    o = json.loads(line)
                    src = o.get("source")
                    eid = o.get("ext_id")
                    if src and eid:
                        seen_mb.add(f"{src}:{eid}")
                except Exception:
                    pass
    return seen_ct, seen_mb


async def crawl_all_delta(
    seen_ct: set[str],
    seen_mb: set[str],
    ct_pages_dat: int = 2,
    ct_pages_other: int = 1,
    mb_pages: int = 3,
    mogi_pages: int = 4,
    concurrency: int = 8,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    new_ct: list[dict[str, Any]] = []
    new_mb: list[dict[str, Any]] = []
    lock = asyncio.Lock()

    conn = aiohttp.TCPConnector(limit=concurrency * 2, ssl=False)
    headers = {"User-Agent": UA, "Accept-Language": "vi-VN,vi;q=0.9"}

    async with aiohttp.ClientSession(connector=conn, headers=headers) as session:
        # Load Chợ Tốt regions
        if REGIONS_CACHE.exists():
            reg_data = json.loads(REGIONS_CACHE.read_text(encoding="utf-8"))
        else:
            reg_data = await fetch_json(session, CHOTOT_REGIONS_URL) or {}
            CHOTOT_DIR.mkdir(parents=True, exist_ok=True)
            REGIONS_CACHE.write_text(json.dumps(reg_data, ensure_ascii=False), encoding="utf-8")

        regions_dict = ((reg_data.get("regionFollowId") or {}).get("entities", {}).get("regions", {}))
        ct_tasks: asyncio.Queue[tuple[str, str, int, int]] = asyncio.Queue()
        for rid, rinfo in regions_dict.items():
            rname = str(rinfo.get("name") or "").strip()
            if not rname:
                continue
            for cg, max_p in ((1040, ct_pages_dat), (1020, ct_pages_other), (1010, ct_pages_other)):
                ct_tasks.put_nowait((str(rid), rname, cg, max_p))

        async def ct_worker() -> None:
            while True:
                try:
                    rid, rname, cg, max_p = ct_tasks.get_nowait()
                except asyncio.QueueEmpty:
                    return
                for page in range(max_p):
                    data = await fetch_json(
                        session,
                        CHOTOT_LISTING_URL,
                        {"cg": cg, "region_v2": rid, "st": "s,k", "limit": 50, "o": page * 50},
                    )
                    if not data:
                        break
                    ads = data.get("ads") or []
                    if not ads:
                        break
                    fresh_batch = []
                    for ad in ads:
                        lid = str(ad.get("list_id") or ad.get("ad_id") or "").strip()
                        if not lid:
                            continue
                        price = ad.get("price")
                        size = ad.get("size")
                        if not price or not size:
                            continue
                        try:
                            price_f = float(price)
                            size_f = float(size)
                        except (TypeError, ValueError):
                            continue
                        if price_f < 50_000_000 or size_f < 10 or size_f > 500_000:
                            continue
                        ppm2 = price_f / size_f
                        if ppm2 < 100_000 or ppm2 > 1_500_000_000:
                            continue
                        fresh_batch.append({
                            "list_id": lid,
                            "cg": cg,
                            "region_v2": rid,
                            "region_name": ad.get("region_name") or rname,
                            "area_v2": str(ad.get("area_v2") or ""),
                            "area_name": ad.get("area_name") or "",
                            "ward_name": ad.get("ward_name") or "",
                            "street_name": ad.get("street_name") or "",
                            "address": ad.get("address") or "",
                            "subject": (ad.get("subject") or "")[:180],
                            "body": (ad.get("body") or "")[:240],
                            "price": price_f,
                            "size": size_f,
                            "price_per_m2": round(ppm2),
                            "land_type": ad.get("land_type"),
                            "lat": ad.get("latitude"),
                            "lng": ad.get("longitude"),
                            "list_time": ad.get("list_time"),
                            "date": ad.get("date") or "",
                            "image": ad.get("image") or "",
                        })
                    new_here = 0
                    async with lock:
                        for row in fresh_batch:
                            if row["list_id"] in seen_ct:
                                continue
                            seen_ct.add(row["list_id"])
                            new_ct.append(row)
                            new_here += 1
                    if len(ads) < 40 or (page > 0 and new_here == 0):
                        break
                    await asyncio.sleep(0.08)

        # Muaban.net queue (63 cities)
        mb_q: asyncio.Queue[int] = asyncio.Queue()
        for cid in range(1, 67):
            mb_q.put_nowait(cid)

        async def mb_worker() -> None:
            while True:
                try:
                    cid = mb_q.get_nowait()
                except asyncio.QueueEmpty:
                    return
                for page in range(mb_pages):
                    data = await fetch_json(
                        session,
                        MUABAN_URL,
                        {"category_id": 33, "city_id": cid, "limit": 20, "offset": page * 20},
                    )
                    if not data:
                        break
                    items = data.get("items") or []
                    if not items:
                        break
                    batch = []
                    for it in items:
                        mid = str(it.get("id") or "").strip()
                        price = it.get("price")
                        if not mid or not price:
                            continue
                        try:
                            price_f = float(price)
                        except (TypeError, ValueError):
                            continue
                        if price_f < 50_000_000 or price_f > 500_000_000_000:
                            continue
                        area_f = None
                        for attr in it.get("attributes") or []:
                            val = str(attr.get("value") or "")
                            m_a = re.search(r"([\d.,]+)\s*m²", val, re.I)
                            if m_a:
                                area_f = parse_num(m_a.group(1))
                                break
                        if not area_f:
                            m_a = re.search(
                                r"([\d.,]+)\s*(?:m²|m2)\b",
                                (it.get("title") or "") + " " + (it.get("summary") or ""),
                                re.I,
                            )
                            if m_a:
                                area_f = parse_num(m_a.group(1))
                        if not area_f or area_f < 10 or area_f > 500_000:
                            continue
                        pm2 = price_f / area_f
                        if pm2 < 100_000 or pm2 > 1_500_000_000:
                            continue
                        locs = [str(x.get("name") or "").strip() for x in (it.get("locations_display") or []) if x.get("name")]
                        u_rel = str(it.get("url") or "")
                        full_u = ("https://muaban.net" + u_rel) if u_rel.startswith("/") else u_rel
                        batch.append({
                            "source": "muaban.net",
                            "ext_id": mid,
                            "url": full_u,
                            "title": str(it.get("title") or "")[:160],
                            "summary": str(it.get("summary") or "")[:200],
                            "category_name": str(it.get("category_name") or ""),
                            "addr": str(it.get("location") or "")[:180],
                            "locs": locs,
                            "price_vnd": round(price_f),
                            "area_m2": round(area_f, 1),
                            "price_per_m2": round(pm2),
                            "publish_at": str(it.get("publish_at") or "")[:19],
                            "posted": str(it.get("publish_display") or "")[:40],
                        })
                    new_here = 0
                    async with lock:
                        for row in batch:
                            k = f"muaban.net:{row['ext_id']}"
                            if k in seen_mb:
                                continue
                            seen_mb.add(k)
                            new_mb.append(row)
                            new_here += 1
                    if len(items) < 15 or (page > 0 and new_here == 0):
                        break
                    await asyncio.sleep(0.08)

        # Mogi.vn queue (20 feeds)
        mogi_q: asyncio.Queue[tuple[str, str, int]] = asyncio.Queue()
        for base_u, kind, _max_p in MOGI_FEEDS:
            mogi_q.put_nowait((base_u, kind, mogi_pages))

        async def mogi_worker() -> None:
            while True:
                try:
                    base_u, kind, max_p = mogi_q.get_nowait()
                except asyncio.QueueEmpty:
                    return
                for p in range(1, max_p + 1):
                    url = base_u if p == 1 else f"{base_u}?cp={p}"
                    html = await fetch_text(session, url)
                    if not html:
                        break
                    rows = parse_mogi_html(html, kind)
                    if not rows:
                        break
                    new_here = 0
                    async with lock:
                        for row in rows:
                            k = f"mogi.vn:{row['ext_id']}"
                            if k in seen_mb:
                                continue
                            seen_mb.add(k)
                            new_mb.append(row)
                            new_here += 1
                    if p > 1 and new_here == 0:
                        break
                    await asyncio.sleep(0.1)

        await asyncio.gather(
            *(ct_worker() for _ in range(concurrency)),
            *(mb_worker() for _ in range(max(4, concurrency // 2))),
            *(mogi_worker() for _ in range(4)),
        )

    return new_ct, new_mb


def build_delta_sql(new_ct: list[dict[str, Any]], new_mb: list[dict[str, Any]]) -> tuple[list[str], dict[str, int]]:
    prov_map = build_prov_map()
    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    stmts: list[str] = []
    seen_ids: set[str] = set()
    counts = {"nhatot": 0, "muaban": 0, "mogi": 0, "o": 0, "nn": 0, "nha": 0, "can_ho": 0, "skipped": 0}

    for r in new_ct:
        lid = str(r.get("list_id") or "").strip()
        rec_id = f"ct_{lid}"
        if not lid or rec_id in seen_ids:
            continue
        pslug = slugify(str(r.get("region_name") or "").strip())
        if pslug not in prov_map:
            counts["skipped"] += 1
            continue
        prov_old, prov_new = prov_map[pslug]
        price_vnd = r.get("price")
        area_m2 = r.get("size")
        pm2 = r.get("price_per_m2")
        if not price_vnd or not area_m2 or not pm2:
            counts["skipped"] += 1
            continue
        cg = int(r.get("cg") or 1040)
        subj = str(r.get("subject") or "").strip()[:160]
        body = str(r.get("body") or "").strip()[:200]
        combined = f"{subj} {body}"
        lt_code = r.get("land_type")
        if cg == 1010 or CANHO_RE.search(subj):
            land_group, land_type, kind = "can_ho", "Căn hộ", "can_ho"
        elif cg == 1020 or (NHA_RE.search(subj) and cg != 1040):
            land_group, land_type, kind = "nha", "Nhà ở", "nha"
        else:
            is_nn = (lt_code == 3 or bool(NN_RE.search(combined))) and not URBAN_BLOCK_NN_RE.search(combined)
            if is_nn and pm2 <= 50_000_000:
                land_group, land_type, kind = "nn", "CLN", "dat"
            elif lt_code == 4:
                land_group, land_type, kind = "o", "SKC", "dat"
            else:
                land_group = "o"
                land_type = "ODT" if prov_new in TP_TW else "ONT"
                kind = "dat"

        dist = clean_admin_name(r.get("area_name") or "")
        ward = clean_admin_name(r.get("ward_name") or "")
        street = clean_admin_name(r.get("street_name") or "")
        addr = ", ".join([x for x in (street, ward, dist, prov_old) if x])[:180] or f"{dist}, {prov_old}"
        title = subj or addr
        url = f"https://www.nhatot.com/{lid}.htm"
        lat, lng = r.get("lat"), r.get("lng")
        if lat is not None and not (8.0 <= float(lat) <= 23.6):
            lat, lng = None, None
        if lng is not None and not (102.0 <= float(lng) <= 110.0):
            lat, lng = None, None

        collected_at = today
        lt_ms = r.get("list_time")
        if lt_ms:
            try:
                ts_s = float(lt_ms) / 1000.0 if float(lt_ms) > 1e12 else float(lt_ms)
                dt = datetime.fromtimestamp(ts_s, tz=timezone.utc)
                if 2025 <= dt.year <= 2027:
                    collected_at = dt.strftime("%Y-%m-%d")
            except Exception:
                pass

        seen_ids.add(rec_id)
        counts["nhatot"] += 1
        counts[land_group] += 1
        stmts.append(
            f"INSERT OR IGNORE INTO listings(id,source,url,title,addr,district,province,province_new,ward,land_type,land_group,area_m2,price_vnd,price_per_m2,price_kind,posted_text,image,kind,collected_at,lat,lng,created,updated) "
            f"VALUES({sql_str(rec_id)},'nhatot.com',{sql_str(url)},{sql_str(title)},{sql_str(addr)},{sql_str(dist)},{sql_str(prov_old)},{sql_str(prov_new)},{sql_str(ward)},{sql_str(land_type)},{sql_str(land_group)},{sql_num(round(area_m2, 1))},{sql_num(round(price_vnd))},{sql_num(round(pm2))},'total',{sql_str(str(r.get('date') or today)[:40])},{sql_str(str(r.get('image') or '')[:220])},{sql_str(kind)},{sql_str(collected_at)},{sql_num(lat)},{sql_num(lng)},{sql_str(now_iso)},{sql_str(now_iso)});"
        )

    for r in new_mb:
        src = str(r.get("source") or "").strip()
        ext_id = str(r.get("ext_id") or "").strip()
        prefix = "mb_" if src == "muaban.net" else "mg_"
        rec_id = f"{prefix}{ext_id}"
        if not src or not ext_id or rec_id in seen_ids:
            continue
        price_vnd = r.get("price_vnd")
        area_m2 = r.get("area_m2")
        pm2 = r.get("price_per_m2")
        if not pm2 or not area_m2:
            counts["skipped"] += 1
            continue
        addr = str(r.get("addr") or "").strip()
        locs = r.get("locs") or []
        prov_raw, dist, ward = "", "", ""
        if locs:
            prov_raw = locs[-1]
            if len(locs) >= 2:
                dist = clean_admin_name(locs[-2])
            if len(locs) >= 3:
                ward = clean_admin_name(locs[-3])
        else:
            parts = [p.strip() for p in addr.split(",") if p.strip()]
            if parts:
                prov_raw = parts[-1]
            if len(parts) >= 2:
                dist = clean_admin_name(parts[-2])
            if len(parts) >= 3:
                ward = clean_admin_name(parts[-3])

        pslug = slugify(clean_prov_short(prov_raw))
        alias_fix = {"tphcm": "ho-chi-minh", "tp-hcm": "ho-chi-minh", "hcm": "ho-chi-minh", "hn": "ha-noi", "br-vt": "ba-ria-vung-tau"}
        pslug = alias_fix.get(pslug, pslug)
        if pslug not in prov_map:
            counts["skipped"] += 1
            continue
        prov_old, prov_new = prov_map[pslug]
        if slugify(clean_prov_short(dist)) == slugify(prov_new):
            dist = ""

        title = str(r.get("title") or addr)[:160]
        cat_name = str(r.get("category_name") or "").lower()
        def_kind = str(r.get("default_kind") or "").lower()
        combined = f"{cat_name} {title} {str(r.get('summary') or '')[:140]}"
        if def_kind == "can_ho" or "căn hộ" in cat_name or "chung cư" in cat_name or CANHO_RE.search(title):
            land_group, land_type, kind = "can_ho", "Căn hộ", "can_ho"
        elif def_kind == "nha" or "nhà " in cat_name or "biệt thự" in cat_name or (src == "muaban.net" and "đất" not in cat_name and NHA_RE.search(combined)):
            land_group, land_type, kind = "nha", "Nhà ở", "nha"
        elif def_kind == "dat_nn" or (("nông nghiệp" in cat_name or NN_RE.search(combined)) and not URBAN_BLOCK_NN_RE.search(combined) and pm2 <= 50_000_000):
            land_group, land_type, kind = "nn", "CLN", "dat"
        else:
            land_group = "o"
            land_type = "ODT" if prov_new in TP_TW else "ONT"
            kind = "dat"

        pub = str(r.get("publish_at") or "")
        collected_at = pub[:10] if len(pub) >= 10 and pub[:4].isdigit() else today

        seen_ids.add(rec_id)
        counts["muaban" if src == "muaban.net" else "mogi"] += 1
        counts[land_group] += 1
        stmts.append(
            f"INSERT OR IGNORE INTO listings(id,source,url,title,addr,district,province,province_new,ward,land_type,land_group,area_m2,price_vnd,price_per_m2,price_kind,posted_text,image,kind,collected_at,lat,lng,created,updated) "
            f"VALUES({sql_str(rec_id)},{sql_str(src)},{sql_str(str(r.get('url') or '')[:240])},{sql_str(title)},{sql_str(addr[:180])},{sql_str(dist)},{sql_str(prov_old)},{sql_str(prov_new)},{sql_str(ward)},{sql_str(land_type)},{sql_str(land_group)},{sql_num(round(area_m2, 1))},{sql_num(round(price_vnd) if price_vnd else None)},{sql_num(round(pm2))},'total',{sql_str(str(r.get('posted') or today)[:40])},'',{sql_str(kind)},{sql_str(collected_at)},NULL,NULL,{sql_str(now_iso)},{sql_str(now_iso)});"
        )

    return stmts, counts


def push_sql_to_d1(stmts: list[str], batch_size: int = 800) -> int:
    if not stmts:
        return 0
    env = load_cf_env()
    total_batches = (len(stmts) + batch_size - 1) // batch_size
    with tempfile.TemporaryDirectory() as td:
        tdir = pathlib.Path(td)
        for i in range(0, len(stmts), batch_size):
            bidx = i // batch_size + 1
            fpath = tdir / f"delta_{bidx:03d}.sql"
            fpath.write_text("\n".join(stmts[i : i + batch_size]), encoding="utf-8")
            cmd = [str(WRANGLER), "d1", "execute", "checkgiabds", "--remote", "--yes", "--file", str(fpath)]
            res = subprocess.run(cmd, cwd=str(WORKER), env=env, capture_output=True, text=True, encoding="utf-8", errors="replace")
            if res.returncode != 0:
                print(f"D1_FAIL [delta {bidx}/{total_batches}]: {res.stderr[-400:]}", file=sys.stderr)
                raise RuntimeError(f"D1 execute failed on batch {bidx}")
            print(f"  [D1 delta] batch {bidx}/{total_batches} OK ({min(i + batch_size, len(stmts)):,}/{len(stmts):,})", flush=True)
    return len(stmts)


def main() -> int:
    ap = argparse.ArgumentParser(description="Fast 3-Day Multi-Source Delta Crawler + Incremental D1 Sync")
    ap.add_argument("--ct-pages-dat", type=int, default=2)
    ap.add_argument("--ct-pages-other", type=int, default=1)
    ap.add_argument("--mb-pages", type=int, default=3)
    ap.add_argument("--mogi-pages", type=int, default=4)
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()

    t0 = time.time()
    seen_ct, seen_mb = load_seen_ids()
    print(f"Loaded local archive: chotot={len(seen_ct):,}, muaban+mogi={len(seen_mb):,}", flush=True)

    new_ct, new_mb = asyncio.run(
        crawl_all_delta(
            seen_ct,
            seen_mb,
            ct_pages_dat=args.ct_pages_dat,
            ct_pages_other=args.ct_pages_other,
            mb_pages=args.mb_pages,
            mogi_pages=args.mogi_pages,
        )
    )
    print(f"Crawled raw delta in {time.time() - t0:.1f}s: chotot=+{len(new_ct):,}, muaban+mogi=+{len(new_mb):,}", flush=True)

    stmts, counts = build_delta_sql(new_ct, new_mb)
    print(
        f"Prepared clean delta: total={len(stmts):,} | nhatot=+{counts['nhatot']:,}, muaban=+{counts['muaban']:,}, mogi=+{counts['mogi']:,} | "
        f"o={counts['o']:,}, nn={counts['nn']:,}, nha={counts['nha']:,}, can_ho={counts['can_ho']:,} | skipped={counts['skipped']:,}",
        flush=True,
    )

    if args.dry_run:
        return 0

    if stmts:
        push_sql_to_d1(stmts)

        # Persist newly crawled rows to local JSONL archives ONLY after D1 push succeeds
        CHOTOT_DIR.mkdir(parents=True, exist_ok=True)
        if new_ct:
            with open(CHOTOT_FILE, "a", encoding="utf-8") as f:
                for r in new_ct:
                    f.write(json.dumps(r, ensure_ascii=False) + "\n")
        MULTIBDS_DIR.mkdir(parents=True, exist_ok=True)
        if new_mb:
            with open(MULTIBDS_FILE, "a", encoding="utf-8") as f:
                for r in new_mb:
                    f.write(json.dumps(r, ensure_ascii=False) + "\n")
        DELTA_OUT.write_text(
            "\n".join(json.dumps(r, ensure_ascii=False) for r in (new_ct + new_mb)),
            encoding="utf-8",
        )

    print(f"DELTA_SYNC_OK +{len(stmts):,} rows in {time.time() - t0:.1f}s", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
