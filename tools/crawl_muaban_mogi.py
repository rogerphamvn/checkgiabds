#!/usr/bin/env python3
"""
Multi-Source Nationwide Real Estate Crawler:
  1) Muaban.net Public JSON API (category_id=33 BĐS bán, quét đủ 63 tỉnh city_id=1..65)
     -> Có sẵn location chuẩn 3 cấp (Phường/Xã, Quận/Huyện, Tỉnh/TP), giá VND, diện tích m², category_name, publish_at.
  2) Mogi.vn Clean SSR HTML (Đất thổ cư, Đất nông nghiệp, Đất nền dự án, Nhà ở, Căn hộ)
     -> Quét đa danh mục & đa tỉnh trực tiếp qua aiohttp HTTP 200.
  3) Chợ Tốt / Nhà Tốt bổ sung nhóm 1030 (Mặt bằng kinh doanh / Văn phòng / TMD).

Lưu JSONL chuẩn tại data/deep_crawl_multibds/listings_multibds.jsonl (hỗ trợ resume).
"""
from __future__ import annotations

import argparse
import asyncio
import html as html_lib
import json
import re
import time
from pathlib import Path
from typing import Any

import aiohttp

ROOT = Path(r"d:\antigravity\app 27 - check giá đất")
OUT_DIR = ROOT / "data" / "deep_crawl_multibds"
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"

MUABAN_URL = "https://muaban.net/listing/v1/classifieds/listing"
UNIT = {"tỷ": 1e9, "ty": 1e9, "triệu": 1e6, "trieu": 1e6, "tr": 1e6, "nghìn": 1e3, "ngàn": 1e3}

MOGI_FEEDS = [
    ("https://mogi.vn/mua-dat-tho-cu", "dat_o", 80),
    ("https://mogi.vn/mua-dat-nong-nghiep", "dat_nn", 60),
    ("https://mogi.vn/mua-dat-nen-du-an", "dat_o", 50),
    ("https://mogi.vn/mua-nha-mat-tien-pho", "nha", 60),
    ("https://mogi.vn/mua-nha-hem-ngo", "nha", 60),
    ("https://mogi.vn/mua-can-ho-chung-cu", "can_ho", 50),
    # Regional Mogi feeds for high density outside HCM/HN
    ("https://mogi.vn/da-nang/mua-dat", "dat_o", 35),
    ("https://mogi.vn/binh-duong/mua-dat", "dat_o", 35),
    ("https://mogi.vn/dong-nai/mua-dat", "dat_o", 35),
    ("https://mogi.vn/khanh-hoa/mua-dat", "dat_o", 30),
    ("https://mogi.vn/lam-dong/mua-dat", "dat_o", 30),
    ("https://mogi.vn/binh-thuan/mua-dat", "dat_o", 25),
    ("https://mogi.vn/long-an/mua-dat", "dat_o", 30),
    ("https://mogi.vn/ba-ria-vung-tau/mua-dat", "dat_o", 30),
    ("https://mogi.vn/hai-phong/mua-dat", "dat_o", 30),
    ("https://mogi.vn/can-tho/mua-dat", "dat_o", 30),
    ("https://mogi.vn/quang-ninh/mua-dat", "dat_o", 25),
    ("https://mogi.vn/bac-ninh/mua-dat", "dat_o", 25),
    ("https://mogi.vn/nghe-an/mua-dat", "dat_o", 25),
    ("https://mogi.vn/thanh-hoa/mua-dat", "dat_o", 25),
]


def parse_num(s: str | None) -> float | None:
    if not s:
        return None
    s = s.strip().replace(" ", "")
    if "," in s and "." in s:
        s = s.replace(".", "").replace(",", ".") if s.rfind(",") > s.rfind(".") else s.replace(",", "")
    elif "," in s:
        s = s.replace(",", ".")
    try:
        v = float(s)
        return v if v > 0 else None
    except ValueError:
        return None


def parse_vn_price(txt: str) -> float | None:
    txt = (txt or "").strip().lower()
    # Handle "3 tỷ 500 triệu" or "80 tỷ" or "950 triệu"
    m_ty = re.search(r"([\d.,]+)\s*t[ỷy]", txt)
    m_tr = re.search(r"([\d.,]+)\s*(?:triệu|trieu|tr)\b", txt)
    total = 0.0
    if m_ty:
        v = parse_num(m_ty.group(1))
        if v:
            total += v * 1e9
    if m_tr:
        v = parse_num(m_tr.group(1))
        if v:
            total += v * 1e6
    return total if total > 0 else None


def parse_mogi_html(html: str, default_kind: str) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    # Each listing has a link-overlay with idXXXXX and prop-title, prop-addr, prop-attr, price
    blocks = re.split(r'<div class="prop-info"', html)[1:]
    for blk in blocks:
        chunk = blk[:1500]
        m_link = re.search(r'href="(https?://mogi\.vn/[^"]+-id(\d+))"', chunk)
        if not m_link:
            continue
        url, mid = m_link.group(1), m_link.group(2)
        m_title = re.search(r'class="prop-title"[^>]*>(.*?)</h2>', chunk, re.S)
        m_addr = re.search(r'class="prop-addr"[^>]*>(.*?)</div>', chunk, re.S)
        m_price = re.search(r'class="price"[^>]*>(.*?)</div>', chunk, re.S)
        m_area = re.search(r'<li>\s*([\d.,]+)\s*m<sup>2</sup>', chunk, re.I)
        if not m_price or not m_area:
            continue
        price_vnd = parse_vn_price(html_lib.unescape(m_price.group(1)))
        area_m2 = parse_num(m_area.group(1))
        if not price_vnd or not area_m2 or area_m2 < 10 or area_m2 > 500_000:
            continue
        pm2 = price_vnd / area_m2
        if pm2 < 100_000 or pm2 > 1_500_000_000:
            continue
        title = html_lib.unescape(re.sub(r"<[^>]+>", "", m_title.group(1)).strip()) if m_title else ""
        addr = html_lib.unescape(re.sub(r"<[^>]+>", "", m_addr.group(1)).strip()) if m_addr else ""
        m_date = re.search(r'class="prop-created"[^>]*>(.*?)</div>', chunk, re.S)
        posted = html_lib.unescape(m_date.group(1).strip()) if m_date else ""
        rows.append({
            "source": "mogi.vn",
            "ext_id": mid,
            "url": url,
            "title": title[:160],
            "addr": addr[:180],
            "default_kind": default_kind,
            "price_vnd": round(price_vnd),
            "area_m2": round(area_m2, 1),
            "price_per_m2": round(pm2),
            "posted": posted[:40],
        })
    return rows


async def fetch_json(session: aiohttp.ClientSession, url: str, params: dict[str, Any]) -> dict[str, Any] | None:
    for attempt in range(4):
        try:
            async with session.get(url, params=params, timeout=aiohttp.ClientTimeout(total=18)) as resp:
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
            async with session.get(url, timeout=aiohttp.ClientTimeout(total=18)) as resp:
                if resp.status == 200:
                    return await resp.text(errors="ignore")
                if resp.status in (429, 500, 502, 503, 504):
                    await asyncio.sleep(1.5 * (attempt + 1))
                    continue
                return None
        except Exception:
            await asyncio.sleep(1.0 * (attempt + 1))
    return None


async def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--concurrency", type=int, default=6)
    ap.add_argument("--muaban-max-per-city", type=int, default=600)
    args = ap.parse_args()

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    out_path = OUT_DIR / "listings_multibds.jsonl"
    seen: set[str] = set()
    if out_path.exists():
        with open(out_path, encoding="utf-8") as fr:
            for line in fr:
                try:
                    o = json.loads(line)
                    seen.add(f"{o.get('source')}:{o.get('ext_id')}")
                except Exception:
                    pass

    f_out = open(out_path, "a", encoding="utf-8")
    lock = asyncio.Lock()
    stat = {"muaban": 0, "mogi": 0, "pages": 0, "err": 0}
    t0 = time.time()

    conn = aiohttp.TCPConnector(limit=args.concurrency * 2, ssl=False)
    headers = {"User-Agent": UA, "Accept-Language": "vi-VN,vi;q=0.9"}

    async with aiohttp.ClientSession(connector=conn, headers=headers) as session:
        # 1) Muaban.net across all city_id 1..66
        mb_q: asyncio.Queue[int] = asyncio.Queue()
        for cid in range(1, 67):
            mb_q.put_nowait(cid)

        async def mb_worker() -> None:
            while True:
                try:
                    cid = mb_q.get_nowait()
                except asyncio.QueueEmpty:
                    return
                offset = 0
                while offset < args.muaban_max_per_city:
                    data = await fetch_json(
                        session,
                        MUABAN_URL,
                        {"category_id": 33, "city_id": cid, "limit": 20, "offset": offset},
                    )
                    async with lock:
                        stat["pages"] += 1
                    if not data:
                        break
                    items = data.get("items") or []
                    if not items:
                        break
                    total = int(data.get("total") or 0)
                    batch_out = []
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
                            m_a = re.search(r"([\d.,]+)\s*(?:m²|m2)\b", (it.get("title") or "") + " " + (it.get("summary") or ""), re.I)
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
                        batch_out.append({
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
                    async with lock:
                        for row in batch_out:
                            k = f"muaban.net:{row['ext_id']}"
                            if k in seen:
                                continue
                            seen.add(k)
                            f_out.write(json.dumps(row, ensure_ascii=False) + "\n")
                            stat["muaban"] += 1
                    offset += len(items)
                    if len(items) < 15 or (total and offset >= total):
                        break
                    await asyncio.sleep(0.1)

        # 2) Mogi.vn across 20 nationwide + provincial feeds
        mogi_q: asyncio.Queue[tuple[str, str, int]] = asyncio.Queue()
        for base_u, kind, max_p in MOGI_FEEDS:
            mogi_q.put_nowait((base_u, kind, max_p))

        async def mogi_worker() -> None:
            while True:
                try:
                    base_u, kind, max_p = mogi_q.get_nowait()
                except asyncio.QueueEmpty:
                    return
                empty_streak = 0
                for p in range(1, max_p + 1):
                    url = base_u if p == 1 else f"{base_u}?cp={p}"
                    html = await fetch_text(session, url)
                    async with lock:
                        stat["pages"] += 1
                    if not html:
                        empty_streak += 1
                        if empty_streak >= 2:
                            break
                        continue
                    rows = parse_mogi_html(html, kind)
                    if not rows:
                        empty_streak += 1
                        if empty_streak >= 2:
                            break
                        continue
                    empty_streak = 0
                    async with lock:
                        for row in rows:
                            k = f"mogi.vn:{row['ext_id']}"
                            if k in seen:
                                continue
                            seen.add(k)
                            f_out.write(json.dumps(row, ensure_ascii=False) + "\n")
                            stat["mogi"] += 1
                    await asyncio.sleep(0.15)

        async def progress_printer() -> None:
            while not (mb_q.empty() and mogi_q.empty()):
                await asyncio.sleep(15)
                f_out.flush()
                el = int(time.time() - t0)
                print(
                    f"  [MultiBDS {el}s] pages={stat['pages']:,} muaban={stat['muaban']:,} mogi={stat['mogi']:,} total={len(seen):,}",
                    flush=True,
                )

        print("Starting Muaban.net (63 provinces JSON API) + Mogi.vn (20 nationwide/provincial feeds)...", flush=True)
        printer = asyncio.create_task(progress_printer())
        await asyncio.gather(
            *(mb_worker() for _ in range(args.concurrency)),
            *(mogi_worker() for _ in range(max(3, args.concurrency // 2))),
        )
        printer.cancel()
        f_out.close()

    el = int(time.time() - t0)
    print(
        f"MULTIBDS_DONE: muaban={stat['muaban']:,}, mogi={stat['mogi']:,}, total_unique={len(seen):,}, pages={stat['pages']:,}, elapsed={el}s",
        flush=True,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
