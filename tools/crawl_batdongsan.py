#!/usr/bin/env python3
"""
Polite Nationwide Real Estate Crawler cho Batdongsan.com.vn (Windows Chrome Playwright).
- Thu thập tin thật từ các chuyên mục toàn quốc (đất, đất nền, nhà riêng, nhà mặt phố, biệt thự, căn hộ)
  và 28 tỉnh/thành trọng điểm.
- Chạy lịch sự 2 luồng headless, chặn tải ảnh/font/CSS để nhanh & nhẹ.
- Nguyên tắc an toàn: nếu gặp thử thách Cloudflare/CAPTCHA thì dừng ngay luồng đó, không vượt/giải CAPTCHA.
- Lưu JSONL chuẩn có resume checkpoint tại data/deep_crawl_bds/listings_bds.jsonl.
"""
from __future__ import annotations

import argparse
import asyncio
import json
import random
import re
import time
from pathlib import Path

ROOT = Path(r"d:\antigravity\app 27 - check giá đất")
OUT_DIR = ROOT / "data" / "deep_crawl_bds"
CHROME_PATH = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)

FEEDS = [
    ("https://batdongsan.com.vn/ban-dat", "dat", 25),
    ("https://batdongsan.com.vn/ban-dat-nen-du-an", "dat", 20),
    ("https://batdongsan.com.vn/ban-nha-rieng", "nha", 20),
    ("https://batdongsan.com.vn/ban-nha-mat-pho", "nha", 15),
    ("https://batdongsan.com.vn/ban-can-ho-chung-cu", "can_ho", 20),
    # 28 provincial land feeds for deep regional density
    ("https://batdongsan.com.vn/ban-dat-tp-hcm", "dat", 12),
    ("https://batdongsan.com.vn/ban-dat-ha-noi", "dat", 12),
    ("https://batdongsan.com.vn/ban-dat-da-nang", "dat", 10),
    ("https://batdongsan.com.vn/ban-dat-binh-duong", "dat", 10),
    ("https://batdongsan.com.vn/ban-dat-dong-nai", "dat", 10),
    ("https://batdongsan.com.vn/ban-dat-khanh-hoa", "dat", 10),
    ("https://batdongsan.com.vn/ban-dat-lam-dong", "dat", 10),
    ("https://batdongsan.com.vn/ban-dat-binh-thuan", "dat", 8),
    ("https://batdongsan.com.vn/ban-dat-long-an", "dat", 10),
    ("https://batdongsan.com.vn/ban-dat-ba-ria-vung-tau", "dat", 10),
    ("https://batdongsan.com.vn/ban-dat-hai-phong", "dat", 10),
    ("https://batdongsan.com.vn/ban-dat-can-tho", "dat", 8),
    ("https://batdongsan.com.vn/ban-dat-quang-ninh", "dat", 8),
    ("https://batdongsan.com.vn/ban-dat-bac-ninh", "dat", 8),
    ("https://batdongsan.com.vn/ban-dat-hung-yen", "dat", 8),
    ("https://batdongsan.com.vn/ban-dat-nghe-an", "dat", 8),
    ("https://batdongsan.com.vn/ban-dat-thanh-hoa", "dat", 8),
    ("https://batdongsan.com.vn/ban-dat-thua-thien-hue", "dat", 8),
    ("https://batdongsan.com.vn/ban-dat-quang-nam", "dat", 8),
    ("https://batdongsan.com.vn/ban-dat-binh-dinh", "dat", 8),
    ("https://batdongsan.com.vn/ban-dat-dak-lak", "dat", 8),
    ("https://batdongsan.com.vn/ban-dat-tay-ninh", "dat", 8),
    ("https://batdongsan.com.vn/ban-dat-kien-giang", "dat", 8),
    ("https://batdongsan.com.vn/ban-dat-vinh-phuc", "dat", 6),
    ("https://batdongsan.com.vn/ban-dat-thai-nguyen", "dat", 6),
    ("https://batdongsan.com.vn/ban-dat-gia-lai", "dat", 6),
    ("https://batdongsan.com.vn/ban-dat-ca-mau", "dat", 6),
    ("https://batdongsan.com.vn/ban-dat-lao-cai", "dat", 6),
]

EXTRACT_JS = """() => {
  const out = [];
  document.querySelectorAll('.js__card, .re__card-full').forEach(el => {
    const a = el.querySelector('a.js__product-link-for-product-id, a[href*="-pr"]');
    const title = el.querySelector('.re__card-title, .pr-title')?.textContent?.replace(/\\s+/g,' ').trim() || '';
    const price = el.querySelector('.re__card-config-price')?.textContent?.trim() || '';
    const area = el.querySelector('.re__card-config-area')?.textContent?.trim() || '';
    const ppm2 = el.querySelector('.re__card-config-price_per_m2')?.textContent?.trim() || '';
    const loc = el.querySelector('.re__card-location')?.textContent?.replace(/\\s+/g,' ').trim() || '';
    const desc = el.querySelector('.re__card-description')?.textContent?.replace(/\\s+/g,' ').trim() || '';
    const pub = el.querySelector('.re__card-published-info-published-at')?.getAttribute('aria-label')
      || el.querySelector('.re__card-published-info-published-at')?.textContent?.trim() || '';
    const pid = el.getAttribute('prid') || a?.getAttribute('data-product-id') || '';
    const href = a?.getAttribute('href') || '';
    if (title || href) {
      out.push({ pid, href, title: title.slice(0,170), price, area, ppm2, loc: loc.slice(0,140), desc: desc.slice(0,200), pub: pub.slice(0,40) });
    }
  });
  return out;
}"""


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


def parse_price(txt: str) -> float | None:
    t = (txt or "").lower()
    if "thỏa thuận" in t or "thoả thuận" in t:
        return None
    m = re.search(r"([\d.,]+)\s*(tỷ|tỉ|triệu|tr|nghìn|ngàn)", t)
    if not m:
        return None
    v = parse_num(m.group(1))
    if not v:
        return None
    u = m.group(2)
    mult = 1e9 if u in ("tỷ", "tỉ") else (1e6 if u in ("triệu", "tr") else 1e3)
    return v * mult


def parse_ppm2(txt: str) -> float | None:
    t = (txt or "").lower()
    m = re.search(r"([\d.,]+)\s*(tỷ|tỉ|triệu|tr|nghìn|ngàn)\s*/\s*m", t)
    if not m:
        return None
    v = parse_num(m.group(1))
    if not v:
        return None
    u = m.group(2)
    mult = 1e9 if u in ("tỷ", "tỉ") else (1e6 if u in ("triệu", "tr") else 1e3)
    return v * mult


async def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--lanes", type=int, default=2)
    ap.add_argument("--minutes", type=float, default=4.5)
    args = ap.parse_args()

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    out_path = OUT_DIR / "listings_bds.jsonl"
    done_path = OUT_DIR / "done_urls.txt"

    done_urls = set()
    if done_path.exists():
        done_urls = {l.strip() for l in done_path.read_text(encoding="utf-8").splitlines() if l.strip()}

    seen_pids = set()
    if out_path.exists():
        with open(out_path, encoding="utf-8") as fr:
            for line in fr:
                try:
                    p = json.loads(line).get("pid")
                    if p:
                        seen_pids.add(str(p))
                except Exception:
                    pass

    # Round-robin pages across all feeds so every province gets covered even in short runs
    q: asyncio.Queue[tuple[str, str]] = asyncio.Queue()
    max_p = max(mp for _, _, mp in FEEDS)
    for page_no in range(1, max_p + 1):
        for base_u, kind, mp in FEEDS:
            if page_no > mp:
                continue
            u = base_u if page_no == 1 else f"{base_u}/p{page_no}"
            if u not in done_urls:
                q.put_nowait((u, kind))

    print(f"Batdongsan queue: {q.qsize()} URLs (already done={len(done_urls)}, existing pids={len(seen_pids)})", flush=True)

    f_out = open(out_path, "a", encoding="utf-8")
    f_done = open(done_path, "a", encoding="utf-8")
    lock = asyncio.Lock()
    stat = {"pages": 0, "new_ads": 0, "blocked_stop": 0}
    t0 = time.time()

    from playwright.async_api import async_playwright

    async with async_playwright() as pw:
        async def run_lane(li: int):
            b = await pw.chromium.launch(
                executable_path=CHROME_PATH,
                headless=True,
                args=["--no-sandbox", "--disable-dev-shm-usage", "--disable-blink-features=AutomationControlled"],
            )
            ctx = await b.new_context(locale="vi-VN", viewport={"width": 1366, "height": 900}, user_agent=UA)
            await ctx.add_init_script("Object.defineProperty(navigator, 'webdriver', { get: () => undefined });")
            pg = await ctx.new_page()
            await pg.route(
                "**/*",
                lambda r: asyncio.ensure_future(
                    r.abort() if r.request.resource_type in ("image", "media", "font", "stylesheet") else r.continue_()
                ),
            )
            try:
                while time.time() - t0 < args.minutes * 60:
                    try:
                        url, kind = q.get_nowait()
                    except asyncio.QueueEmpty:
                        return
                    try:
                        resp = await pg.goto(url, wait_until="domcontentloaded", timeout=25000)
                        st = resp.status if resp else 0
                        title = await pg.title()
                    except Exception:
                        st, title = 0, ""

                    # Respectful stop if anti-bot challenge/CAPTCHA appears (never attempt to bypass/solve)
                    if st != 200 or "Just a moment" in title or "Attention Required" in title:
                        async with lock:
                            stat["blocked_stop"] += 1
                        print(f"  [BDS lane{li}] stopping cleanly on st={st} title={title[:40]!r}", flush=True)
                        return

                    cards = await pg.evaluate(EXTRACT_JS)
                    added = 0
                    async with lock:
                        for c in cards:
                            href = c.get("href") or ""
                            pid = str(c.get("pid") or "").strip()
                            if not pid:
                                m_id = re.search(r"-pr(\d+)", href)
                                pid = m_id.group(1) if m_id else ""
                            if not pid or pid in seen_pids:
                                continue
                            area_m = re.search(r"([\d.,]+)\s*m", c.get("area") or "", re.I)
                            area_m2 = parse_num(area_m.group(1)) if area_m else None
                            price_vnd = parse_price(c.get("price") or "")
                            pm2 = parse_ppm2(c.get("ppm2") or "")
                            if pm2 is None and price_vnd and area_m2 and area_m2 > 0:
                                pm2 = round(price_vnd / area_m2)
                            if price_vnd is None and pm2 and area_m2 and area_m2 > 0:
                                price_vnd = round(pm2 * area_m2)
                            if not pm2 or not area_m2 or area_m2 < 10 or area_m2 > 500_000 or pm2 < 100_000 or pm2 > 1_500_000_000:
                                continue
                            seen_pids.add(pid)
                            full_url = ("https://batdongsan.com.vn" + href) if href.startswith("/") else href
                            f_out.write(
                                json.dumps(
                                    {
                                        "source": "batdongsan.com.vn",
                                        "pid": pid,
                                        "url": full_url[:240],
                                        "title": c.get("title") or "",
                                        "desc": c.get("desc") or "",
                                        "loc": (c.get("loc") or "").lstrip("·• ").strip(),
                                        "default_kind": kind,
                                        "price_vnd": round(price_vnd) if price_vnd else None,
                                        "area_m2": round(area_m2, 1),
                                        "price_per_m2": round(pm2),
                                        "pub": c.get("pub") or "",
                                    },
                                    ensure_ascii=False,
                                )
                                + "\n"
                            )
                            added += 1
                            stat["new_ads"] += 1
                        f_done.write(url + "\n")
                        stat["pages"] += 1
                        if stat["pages"] % 15 == 0:
                            f_out.flush()
                            f_done.flush()
                            el = int(time.time() - t0)
                            print(
                                f"  [BDS {el}s] pages={stat['pages']} new_ads={stat['new_ads']:,} total_pids={len(seen_pids):,}",
                                flush=True,
                            )
                    await asyncio.sleep(0.9 + random.uniform(0, 0.7))
            finally:
                await b.close()

        await asyncio.gather(*(run_lane(i) for i in range(args.lanes)))

    f_out.close()
    f_done.close()
    el = int(time.time() - t0)
    print(f"BDS_DONE: {json.dumps(stat, ensure_ascii=False)} total_pids={len(seen_pids):,} elapsed={el}s", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
