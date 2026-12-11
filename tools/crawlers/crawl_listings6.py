#!/usr/bin/env python3
"""Cào tin đăng guland — bản 6: vượt giới hạn 30 trang/khách bằng cách chia theo
phường/xã/quận/huyện (mỗi đơn vị là một "khu vực" riêng, lại có 30 trang riêng).

- Lấy danh sách khu vực con (phường/xã/quận/huyện/đường) từ trang listing tỉnh
- Với mỗi khu vực con: mở trang 1..N (N=30 max, dừng khi rỗng)
- Dùng goto thật (fetch bị Cloudflare 403)
- Resume theo pages.jsonl, ghi listings.jsonl cùng schema cũ
"""
import argparse, asyncio, json, re, time, random, sys
from pathlib import Path
from urllib.parse import urlparse

UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")

PARSE = """(html)=>{
  const doc=new DOMParser().parseFromString(html,'text/html');
  const out=[];
  doc.querySelectorAll('a[href*="/post/"]').forEach(a=>{
     const href=a.getAttribute('href')||'';
     let box=a; for(let i=0;i<5;i++){ if(box.parentElement) box=box.parentElement; }
     const t=(box.textContent||'').replace(/\\s+/g,' ').trim();
     out.push({href, t:t.slice(0,300)});
  });
  const seen=new Set();
  const rows=out.filter(o=>!seen.has(o.href)&&seen.add(o.href));
  const tot=doc.querySelector('#total');
  return {rows, total: tot?parseInt(tot.textContent.replace(/\\D/g,'')):null};
}"""

LINKS = """()=>Array.from(document.querySelectorAll('a[href]')).map(a=>a.getAttribute('href')).filter(Boolean)"""


def clean(s):
    return s.encode("utf-8", "ignore").decode("utf-8") if isinstance(s, str) else s


def norm(html_rows, url):
    rows = []
    for x in html_rows:
        t, href = x["t"], x["href"]
        if href.startswith("/"):
            href = "https://guland.vn" + href
        ma = re.search(r"-(\d{6,})$", href)
        price = re.search(r"([\d.,]+)\s*(tỷ|triệu|tr)\b", t, re.I)
        area = re.search(r"([\d.,]+)\s*m²", t, re.I)
        ppm2 = re.search(r"([\d.,]+)\s*(nghìn|triệu|tr)?\s*/\s*m²", t, re.I)
        rows.append({"ma_tin": ma.group(1) if ma else None, "link": href,
                     "price": price.group(0) if price else None,
                     "area": area.group(0) if area else None,
                     "price_per_m2": ppm2.group(0) if ppm2 else None,
                     "text": clean(t)})
    return rows


async def new_ctx(pw):
    b = await pw.chromium.launch(headless=False, executable_path="/usr/local/bin/chromium",
                                 args=["--no-sandbox", "--disable-dev-shm-usage",
                                       "--no-proxy-server", "--disable-gpu",
                                       "--disable-blink-features=AutomationControlled"])
    ctx = await b.new_context(locale="vi-VN", viewport={"width": 1366, "height": 900},
                              user_agent=UA)
    await ctx.add_init_script("Object.defineProperty(navigator,'webdriver',{get:()=>undefined});")
    pg = await ctx.new_page()
    try:
        await pg.route(re.compile(r"\.(png|jpg|jpeg|webp|gif|svg|woff2?|ttf|mp4)$"), lambda r: asyncio.ensure_future(r.abort()))
        await pg.route("**/*", lambda r: asyncio.ensure_future(
            r.abort() if r.request.resource_type in ("image", "media", "font", "stylesheet", "script")
            else r.continue_()))
    except Exception:
        pass
    await pg.goto("https://guland.vn/", wait_until="domcontentloaded", timeout=90000)
    for _ in range(25):
        if "Just a moment" not in (await pg.title()):
            break
        await asyncio.sleep(2)
    return b, ctx, pg


SUB_RE = re.compile(r"^https://guland\.vn/mua-ban-(?:dat-tho-cu|nha-dat)-"
                    r"(?:phuong|xa|quan|huyen|thi-tran|thi-xa|duong)-[a-z0-9-]+-(?:ha-noi|tp-ho-chi-minh|[a-z-]+)$")


async def collect_subareas(pg, province_slugs, out_path):
    """mở trang listing tỉnh, thu link phường/xã/quận/huyện/đường"""
    found = {}
    if Path(out_path).exists():
        found = json.loads(Path(out_path).read_text())
    for prov in province_slugs:
        if prov in found and found[prov]:
            continue
        subs = set()
        for p in (1, 2):
            u = f"https://guland.vn/mua-ban-dat-tho-cu-{prov}" + ("" if p == 1 else f"?page={p}")
            try:
                r = await pg.goto(u, wait_until="domcontentloaded", timeout=60000)
                if not r or r.status != 200:
                    break
                await asyncio.sleep(1.2)
                hrefs = await pg.evaluate(LINKS)
            except Exception:
                break
            for h in hrefs:
                if h.startswith("/"):
                    h = "https://guland.vn" + h
                h = h.split("?")[0]
                if SUB_RE.match(h):
                    subs.add(h)
        # ưu tiên phường/xã/quận/huyện trước, đường sau; cắt bớt cho gọn
        srt = sorted(subs, key=lambda u: (1 if "-duong-" in u else 0, u))
        found[prov] = srt[:70]
        print(f"  {prov}: {len(subs)} khu vuc con", flush=True)
        Path(out_path).write_text(json.dumps(found, ensure_ascii=False, indent=0))
    return found


async def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out-dir", default="data_listings2")
    ap.add_argument("--areas", default="areas_all.txt")
    ap.add_argument("--subs", default="subareas.json")
    ap.add_argument("--lanes", type=int, default=2)
    ap.add_argument("--max-pages", type=int, default=30)
    ap.add_argument("--minutes", type=float, default=60)
    ap.add_argument("--only-collect", action="store_true")
    a = ap.parse_args()

    od = Path(a.out_dir); od.mkdir(parents=True, exist_ok=True)
    pp = od / "pages.jsonl"
    done = set()
    if pp.exists():
        for line in pp.read_text(encoding="utf8").splitlines():
            try:
                done.add(json.loads(line)["url"])
            except Exception:
                pass

    provs = []
    for l in Path(a.areas).read_text().splitlines():
        l = l.strip()
        if not l:
            continue
        s = l.rstrip("/").split("/")[-1]
        for pre in ("mua-ban-dat-tho-cu-", "mua-ban-nha-dat-"):
            if s.startswith(pre):
                s = s[len(pre):]
                break
        if s not in provs:
            provs.append(s)

    from playwright.async_api import async_playwright
    t0 = time.time()
    async with async_playwright() as pw:
        lanes = [await new_ctx(pw) for _ in range(a.lanes)]
        print(f"lanes {len(lanes)} | da co {len(done)} trang", flush=True)

        await collect_subareas(lanes[0][2], provs, a.subs)
        if a.only_collect:
            for b, c, p in lanes: await b.close()
            return

        subs_map = json.loads(Path(a.subs).read_text())
        queue = asyncio.Queue()
        for prov, subs in subs_map.items():
            for base in subs:
                for p in range(1, a.max_pages + 1):
                    u = base if p == 1 else f"{base}?page={p}"
                    if u not in done:
                        queue.put_nowait(u)
        print(f"tong URL trong queue: {queue.qsize()}", flush=True)

        stat = {"pages": 0, "rows": 0, "block": 0, "empty": 0}
        lock = asyncio.Lock()
        f_l = open(od / "listings.jsonl", "a", encoding="utf8")
        f_p = open(pp, "a", encoding="utf8")
        area_done = set()

        async def relogin(li):
            b, c, p = lanes[li]
            try: await b.close()
            except Exception: pass
            lanes[li] = await new_ctx(pw)

        def area_of(u):
            return u.split("?")[0]

        async def lane(li):
            backoff = 0
            while True:
                if time.time() - t0 > a.minutes * 60:
                    return
                try:
                    url = queue.get_nowait()
                except asyncio.QueueEmpty:
                    return
                if url in done or area_of(url) in area_done:
                    continue
                pg = lanes[li][2]
                try:
                    r = await pg.goto(url, wait_until="domcontentloaded", timeout=45000)
                    st = r.status if r else 0
                    html = await pg.content() if st == 200 else ""
                except Exception:
                    st, html = 0, ""
                if st != 200:
                    backoff += 1
                    wait = min(120, 12 * (2 ** min(backoff - 1, 3)))
                    print(f"!! lane{li} {st} -> nghi {wait}s", flush=True)
                    queue.put_nowait(url)
                    await asyncio.sleep(wait)
                    if backoff >= 2:
                        await relogin(li); backoff = 0
                    continue
                backoff = 0
                res = await pg.evaluate(PARSE, html)
                rows = norm(res["rows"], url)
                if not rows and "page=" in url:
                    area_done.add(area_of(url))
                    stat["empty"] += 1
                seg = area_of(url).rstrip("/").split("/")[-1]
                async with lock:
                    for x in rows:
                        f_l.write(json.dumps({**x, "area_slug": seg, "page_url": url,
                                              "ts": int(time.time())}, ensure_ascii=False) + "\n")
                    f_p.write(json.dumps({"url": url, "n": len(rows), "st": st,
                                          "ts": int(time.time())}, ensure_ascii=False) + "\n")
                    done.add(url)
                    stat["pages"] += 1; stat["rows"] += len(rows)
                    f_l.flush(); f_p.flush()
                    if stat["pages"] % 50 < 1:
                        el = max(1, int(time.time() - t0))
                        print(f"pages {stat['pages']} rows {stat['rows']} empty {stat['empty']} "
                              f"con {queue.qsize()} {el}s {stat['pages']/el*60:.0f} tr/phut", flush=True)
                await asyncio.sleep(0.25 + random.uniform(0, 0.3))

        await asyncio.gather(*[lane(i) for i in range(len(lanes))])
        print("DONE", json.dumps(stat, ensure_ascii=False), flush=True)
        f_l.close(); f_p.close()
        for b, c, p in lanes:
            try: await b.close()
            except Exception: pass


if __name__ == "__main__":
    asyncio.run(main())
