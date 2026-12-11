#!/usr/bin/env python3
"""
Windows Playwright Deep Crawler cho 114.960 khu vực con trên Guland (data/subareas_64provinces.json).
- Dùng Chrome có sẵn trên Windows (không phụ thuộc /usr/local/bin/chromium Linux).
- Tự động bỏ qua các URL đã cào trong checkpoint (pages.jsonl) -> resume vô hạn.
- Ưu tiên các tỉnh ít tin + cấp quận/huyện/phường/xã trước, đường sau.
- Chặn tải ảnh/font/CSS/media để chạy cực nhanh (~100-150 trang/phút) và nhẹ băng thông.
"""
from __future__ import annotations

import argparse
import asyncio
import json
import random
import re
import sys
import time
from pathlib import Path

ROOT = Path(r"d:\antigravity\app 27 - check giá đất")
SUBS_FILE = ROOT / "data" / "subareas_64provinces.json"
OUT_DIR = ROOT / "data" / "deep_crawl_guland"
CHROME_CANDIDATES = [
    r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
]
UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)

PARSE_JS = """(html) => {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const out = [];
  doc.querySelectorAll('a[href*="/post/"]').forEach(a => {
    const href = a.getAttribute('href') || '';
    let box = a;
    for (let i = 0; i < 5; i++) { if (box.parentElement) box = box.parentElement; }
    const t = (box.textContent || '').replace(/\\s+/g, ' ').trim();
    out.push({ href, t: t.slice(0, 440) });
  });
  const seen = new Set();
  const rows = out.filter(o => !seen.has(o.href) && seen.add(o.href));
  return { rows };
}"""


def find_chrome() -> str | None:
    for p in CHROME_CANDIDATES:
        if Path(p).exists():
            return p
    return None


def norm_rows(html_rows: list[dict], prov_slug: str, area_slug: str, page_url: str) -> list[dict]:
    rows = []
    ts = int(time.time())
    for x in html_rows:
        t = (x.get("t") or "").encode("utf-8", "ignore").decode("utf-8")
        href = x.get("href") or ""
        if href.startswith("/"):
            href = "https://guland.vn" + href
        ma = re.search(r"-(\d{6,})$", href)
        price = re.search(r"([\d.,]+)\s*(tỷ|triệu|tr)\b", t, re.I)
        area = re.search(r"([\d.,]+)\s*m²", t, re.I)
        ppm2 = re.search(r"([\d.,]+)\s*(nghìn|triệu|tr|ngàn)?\s*/\s*m²", t, re.I)
        rows.append({
            "ma_tin": ma.group(1) if ma else None,
            "province_slug": prov_slug,
            "area_slug": area_slug,
            "link": href,
            "page_url": page_url,
            "price": price.group(0) if price else None,
            "area": area.group(0) if area else None,
            "price_per_m2": ppm2.group(0) if ppm2 else None,
            "text": t,
            "ts": ts,
        })
    return rows


async def open_lane(pw, chrome_path: str | None, headless: bool):
    launch_kwargs = {
        "headless": headless,
        "args": [
            "--no-sandbox",
            "--disable-dev-shm-usage",
            "--disable-blink-features=AutomationControlled",
        ],
    }
    if chrome_path:
        launch_kwargs["executable_path"] = chrome_path
    browser = await pw.chromium.launch(**launch_kwargs)
    ctx = await browser.new_context(
        locale="vi-VN",
        viewport={"width": 1366, "height": 900},
        user_agent=UA,
    )
    await ctx.add_init_script("Object.defineProperty(navigator, 'webdriver', { get: () => undefined });")
    pg = await ctx.new_page()
    await pg.route(
        "**/*",
        lambda route: asyncio.ensure_future(
            route.abort()
            if route.request.resource_type in ("image", "media", "font", "stylesheet")
            else route.continue_()
        ),
    )
    # Warm up Cloudflare clearance on homepage
    await pg.goto("https://guland.vn/", wait_until="domcontentloaded", timeout=45000)
    for _ in range(15):
        title = await pg.title()
        if "Just a moment" not in title:
            break
        await asyncio.sleep(1.5)
    return browser, ctx, pg


async def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--lanes", type=int, default=2)
    ap.add_argument("--max-pages", type=int, default=5, help="Max pages per subarea in this batch (resume later up to 30)")
    ap.add_argument("--minutes", type=float, default=6.0, help="Time budget in minutes for this batch")
    ap.add_argument("--headless", action="store_true", default=True)
    ap.add_argument("--headed", action="store_true")
    ap.add_argument("--test", action="store_true")
    args = ap.parse_args()

    use_headless = False if args.headed else args.headless
    chrome_path = find_chrome()
    print(f"Chrome: {chrome_path} | headless={use_headless}", flush=True)

    from playwright.async_api import async_playwright

    if args.test:
        async with async_playwright() as pw:
            b, c, pg = await open_lane(pw, chrome_path, use_headless)
            test_url = "https://guland.vn/mua-ban-dat-tho-cu-huyen-nha-be-tp-ho-chi-minh"
            r = await pg.goto(test_url, wait_until="domcontentloaded", timeout=35000)
            st = r.status if r else 0
            title = await pg.title()
            html = await pg.content() if st == 200 else ""
            res = await pg.evaluate(PARSE_JS, html) if html else {"rows": []}
            print(f"TEST_RESULT status={st} title={title[:50]!r} rows={len(res['rows'])}", flush=True)
            if res["rows"]:
                print("  sample:", res["rows"][0], flush=True)
            await b.close()
        return 0

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    pp = OUT_DIR / "pages.jsonl"
    lp = OUT_DIR / "listings.jsonl"

    done_urls: set[str] = set()
    if pp.exists():
        for line in pp.read_text(encoding="utf-8").splitlines():
            try:
                done_urls.add(json.loads(line)["url"])
            except Exception:
                pass

    subs_map: dict[str, list[str]] = json.loads(SUBS_FILE.read_text(encoding="utf-8"))
    # Round-robin across all 64 provinces so every province gets fresh coverage in every batch!
    queue: asyncio.Queue[tuple[str, str]] = asyncio.Queue()
    max_sub_len = max(len(v) for v in subs_map.values())
    provs_sorted = sorted(subs_map.keys())
    for p in range(1, args.max_pages + 1):
        for idx in range(max_sub_len):
            for prov in provs_sorted:
                subs = subs_map[prov]
                if idx >= len(subs):
                    continue
                base = subs[idx]
                u = base if p == 1 else f"{base}?page={p}"
                if u not in done_urls:
                    queue.put_nowait((prov, u))

    print(
        f"Guland subareas queue: {queue.qsize():,} URLs (max_pages={args.max_pages}, already done={len(done_urls):,}, budget={args.minutes}m)",
        flush=True,
    )

    stat = {"pages": 0, "rows": 0, "unique_ids": 0, "empty": 0, "blocks": 0}
    seen_ma: set[str] = set()
    # Pre-seed already-synced Guland ma_tin so every saved listing is genuinely NEW
    master_gz = ROOT / "data" / "master_2026_12_10" / "master" / "data" / "listings" / "listings_guland.csv.gz"
    if master_gz.exists():
        import csv as _csv, gzip as _gzip
        with _gzip.open(master_gz, "rt", encoding="utf-8-sig") as fg:
            for r in _csv.DictReader(fg):
                m = (r.get("ma_tin") or "").strip()
                if m:
                    seen_ma.add(m)
        print(f"Pre-loaded {len(seen_ma):,} existing Guland ma_tin (only saving brand-new listings).", flush=True)
    if lp.exists():
        with open(lp, encoding="utf-8") as fr:
            for line in fr:
                try:
                    m = json.loads(line).get("ma_tin")
                    if m:
                        seen_ma.add(str(m))
                except Exception:
                    pass
    stat["unique_ids"] = len(seen_ma)

    area_done: set[str] = set()
    lock = asyncio.Lock()
    t0 = time.time()
    f_l = open(lp, "a", encoding="utf-8")
    f_p = open(pp, "a", encoding="utf-8")

    async with async_playwright() as pw:
        lanes = [await open_lane(pw, chrome_path, use_headless) for _ in range(args.lanes)]

        async def restart_lane(li: int):
            b, c, pg = lanes[li]
            try:
                await b.close()
            except Exception:
                pass
            lanes[li] = await open_lane(pw, chrome_path, use_headless)

        async def worker(li: int):
            backoff = 0
            while time.time() - t0 < args.minutes * 60:
                try:
                    prov, url = queue.get_nowait()
                except asyncio.QueueEmpty:
                    return
                base = url.split("?")[0]
                if url in done_urls or base in area_done:
                    continue
                pg = lanes[li][2]
                try:
                    r = await pg.goto(url, wait_until="domcontentloaded", timeout=35000)
                    st = r.status if r else 0
                    html = await pg.content() if st == 200 else ""
                except Exception:
                    st, html = 0, ""

                if st != 200 or "Just a moment" in html[:2500]:
                    backoff += 1
                    stat["blocks"] += 1
                    wait = min(30, 5 * backoff)
                    print(f"  !! lane{li} st={st} backoff={wait}s", flush=True)
                    queue.put_nowait((prov, url))
                    await asyncio.sleep(wait)
                    if backoff >= 2:
                        await restart_lane(li)
                        backoff = 0
                    continue

                backoff = 0
                res = await pg.evaluate(PARSE_JS, html)
                seg = base.rstrip("/").split("/")[-1]
                rows = norm_rows(res["rows"], prov, seg, url)
                if not rows and "page=" in url:
                    area_done.add(base)
                    stat["empty"] += 1

                async with lock:
                    for row in rows:
                        ma = row.get("ma_tin")
                        if ma:
                            if ma in seen_ma:
                                continue
                            seen_ma.add(ma)
                        f_l.write(json.dumps(row, ensure_ascii=False) + "\n")
                        stat["rows"] += 1
                    f_p.write(json.dumps({"url": url, "n": len(rows), "st": st, "ts": int(time.time())}, ensure_ascii=False) + "\n")
                    done_urls.add(url)
                    stat["pages"] += 1
                    stat["unique_ids"] = len(seen_ma)
                    if stat["pages"] % 25 == 0:
                        f_l.flush()
                        f_p.flush()
                        el = max(1, int(time.time() - t0))
                        print(
                            f"  [Guland] pages={stat['pages']} new_rows={stat['rows']:,} "
                            f"unique={stat['unique_ids']:,} empty={stat['empty']} blocks={stat['blocks']} "
                            f"({stat['pages']/el*60:.0f} pg/min, {el}s)",
                            flush=True,
                        )
                await asyncio.sleep(0.25 + random.uniform(0, 0.25))

        await asyncio.gather(*(worker(i) for i in range(len(lanes))))
        f_l.close()
        f_p.close()
        for b, c, pg in lanes:
            try:
                await b.close()
            except Exception:
                pass

    el = max(1, int(time.time() - t0))
    print(f"GULAND_BATCH_DONE: {json.dumps(stat, ensure_ascii=False)} elapsed={el}s", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
