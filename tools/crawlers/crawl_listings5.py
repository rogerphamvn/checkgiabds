#!/usr/bin/env python3
"""Cào tin đăng guland — bản 5: nhịp chậm có jitter, backoff khi bị Cloudflare,
tự tạo context mới sau khi bị chặn, dừng area khi gặp trang rỗng, resume theo pages.jsonl."""
import argparse, asyncio, json, time, math, re, random
from pathlib import Path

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

FETCH = """async(us)=>{
  const out=[];
  const B=2;
  for(let i=0;i<us.length;i+=B){
    const chunk=us.slice(i,i+B);
    const r=await Promise.all(chunk.map(async u=>{
      try{const res=await fetch(u,{credentials:'include'});return [res.status, await res.text()];}
      catch(e){return [0,''];}
    }));
    out.push(...r);
  }
  return out;
}"""


def clean(s):
    if not isinstance(s, str):
        return s
    return s.encode("utf-8", "ignore").decode("utf-8")


def norm(html_rows, url):
    rows = []
    for x in html_rows:
        t = x["t"]
        href = x["href"]
        if href.startswith("/"):
            href = "https://guland.vn" + href
        ma = re.search(r"-(\d{6,})$", href)
        price = re.search(r"([\d.,]+)\s*(tỷ|triệu|tr)\b", t, re.I)
        area = re.search(r"([\d.,]+)\s*m²", t, re.I)
        ppm2 = re.search(r"([\d.,]+)\s*(nghìn|triệu|tr)?\s*/\s*m²", t, re.I)
        rows.append({"ma_tin": ma.group(1) if ma else None,
                     "link": href,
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
    await pg.goto("https://guland.vn/", wait_until="domcontentloaded", timeout=90000)
    for _ in range(30):
        if "Just a moment" not in (await pg.title()):
            break
        await asyncio.sleep(2)
    return b, ctx, pg


def area_of(url):
    return url.split("?")[0].rstrip("/").split("/")[-1]


async def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--plan", default="plan.json")
    ap.add_argument("--out-dir", default="data_listings")
    ap.add_argument("--lanes", type=int, default=3)
    ap.add_argument("--pause", type=float, default=0.85)
    ap.add_argument("--minutes", type=float, default=240)
    a = ap.parse_args()

    od = Path(a.out_dir); od.mkdir(parents=True, exist_ok=True)
    done = set()
    pp = od / "pages.jsonl"
    if pp.exists():
        for line in pp.read_text(encoding="utf8").splitlines():
            try:
                done.add(json.loads(line)["url"])
            except Exception:
                pass

    plan = json.loads(Path(a.plan).read_text())
    area_done = set()
    queue = asyncio.Queue()
    for base, n in plan.items():
        base = base.rstrip("/")
        for p in range(1, n + 1):
            u = base if p == 1 else f"{base}?page={p}"
            if u not in done:
                queue.put_nowait(u)

    from playwright.async_api import async_playwright
    stat = {"pages": 0, "rows": 0, "fail": 0, "empty": 0, "t0": time.time()}
    lock = asyncio.Lock()
    f_l = open(od / "listings.jsonl", "a", encoding="utf8")
    f_p = open(pp, "a", encoding="utf8")

    async with async_playwright() as pw:
        lanes = [await new_ctx(pw) for _ in range(a.lanes)]
        print(f"lanes ready {len(lanes)} | da co {len(done)} trang | queue {queue.qsize()}", flush=True)

        async def relogin(li):
            b, ctx, pg = lanes[li]
            try:
                await b.close()
            except Exception:
                pass
            lanes[li] = await new_ctx(pw)
            print(f"!! lane {li} context moi", flush=True)

        async def lane(li):
            backoff = 0
            pg = lanes[li][2]
            while True:
                if time.time() - stat["t0"] > a.minutes * 60:
                    return
                batch = []
                try:
                    while len(batch) < 2:
                        u = queue.get_nowait()
                        if area_of(u) in area_done or u in done:
                            continue
                        batch.append(u)
                except asyncio.QueueEmpty:
                    pass
                if not batch:
                    return
                try:
                    res = await pg.evaluate(FETCH, batch)
                except Exception:
                    stat["fail"] += len(batch)
                    for u in batch:
                        queue.put_nowait(u)
                    await asyncio.sleep(5)
                    continue

                bad = sum(1 for _, (st, h) in zip(batch, res) if st != 200)
                if bad:
                    backoff += 1
                    wait = min(180, 15 * (2 ** min(backoff - 1, 3)))
                    print(f"!! lane{li} block {bad}/{len(batch)} -> nghi {wait}s", flush=True)
                    for u in batch:
                        queue.put_nowait(u)
                    await asyncio.sleep(wait)
                    if backoff >= 2:
                        await relogin(li)
                        pg = lanes[li][2]
                        backoff = 0
                    continue
                backoff = 0

                for url, (st, h) in zip(batch, res):
                    rows = []
                    if st == 200 and h:
                        r = await pg.evaluate(PARSE, h)
                        rows = norm(r["rows"], url)
                    if st == 200 and not rows and "page=" in url:
                        # trang rỗng -> area hết tin
                        area_done.add(area_of(url))
                        stat["empty"] += 1
                    seg = [s for s in url.split("/") if s and "guland.vn" not in s and not s.startswith("?")]
                    for x in rows:
                        try:
                            f_l.write(json.dumps({**x, "area_slug": seg[-1] if seg else None,
                                                  "page_url": url, "ts": int(time.time())},
                                                 ensure_ascii=False) + "\n")
                        except Exception:
                            pass
                    f_p.write(json.dumps({"url": url, "n": len(rows), "st": st,
                                          "ts": int(time.time())}, ensure_ascii=False) + "\n")
                    done.add(url)
                    stat["pages"] += 1; stat["rows"] += len(rows)
                f_l.flush(); f_p.flush()
                if stat["pages"] % 100 < 2:
                    el = int(time.time() - stat["t0"])
                    print(f"pages {stat['pages']} | rows {stat['rows']} | block {stat['fail']} "
                          f"| empty {stat['empty']} | con {queue.qsize()} | {el}s "
                          f"| {stat['pages']/max(1,el)*60:.0f} tr/phut", flush=True)
                await asyncio.sleep(a.pause + random.uniform(0, 0.35))

        await asyncio.gather(*[lane(i) for i in range(a.lanes)])
        print("DONE", json.dumps({k: v for k, v in stat.items() if k != "t0"}, ensure_ascii=False), flush=True)
        f_l.close(); f_p.close()
        for b, ctx, pg in lanes:
            try:
                await b.close()
            except Exception:
                pass


if __name__ == "__main__":
    asyncio.run(main())
