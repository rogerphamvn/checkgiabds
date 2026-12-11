#!/usr/bin/env python3
"""Cào lớp quy hoạch cấp phường/xã của guland (async, N tab song song).

Mỗi trang phường: danh sách lớp riêng (phần tử [data-url] chứa tile {z}/{x}/{y})
chỉ có sau khi JS gọi AJAX → phải đọc DOM, không đọc HTML tĩnh.
Resume: out/wards.jsonl (1 dòng / phường đã xong).
"""
import argparse, asyncio, json, os, time
from pathlib import Path

UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")
CHAL = ("Just a moment", "Chờ một chút", "Đang kiểm tra", "Attention Required")
JS = """()=>{const out=[];const seen=new Set();
  document.querySelectorAll('[data-url]').forEach(el=>{
    const u=el.getAttribute('data-url')||'';
    if(!u.includes('{z}')) return; const k=u.split('?')[0]; if(seen.has(k)) return; seen.add(k);
    out.push({tile:u, name:(el.innerText||'').trim().slice(0,120),
              t2030:el.getAttribute('data-url-2030')||null, minz:el.getAttribute('data-min-zoom'),
              maxz:el.getAttribute('data-max-native-zoom')||el.getAttribute('data-max-zoom'),
              lat:el.getAttribute('data-fly-lat'), lng:el.getAttribute('data-fly-lng')});
  });
  return out;}"""

STAT = {"ok": 0, "fail": 0, "layers": 0, "empty": 0}
LOCK = asyncio.Lock()
WARD_PATH = None
FLAT_PATH = None


async def one(ctx, url, sem, wait):
    async with sem:
        pg = None
        try:
            pg = await ctx.new_page()
            r = await pg.goto(url, wait_until="domcontentloaded", timeout=60000)
            code = r.status if r else 0
            try:
                title = await pg.title()
            except Exception:
                title = ""
            if code != 200 or any(c in title for c in CHAL):
                STAT["fail"] += 1
                return
            layers, last = [], -1
            deadline = time.time() + wait
            while time.time() < deadline:
                layers = await pg.evaluate(JS) or []
                if layers and len(layers) == last:
                    break
                last = len(layers)
                await asyncio.sleep(0.7)
            seg = url.rstrip("/").split("/")
            meta = {"url": url, "title": title[:160],
                    "province": seg[-3] if len(seg) >= 3 else None,
                    "district": seg[-2] if len(seg) >= 2 else None,
                    "ward": seg[-1], "n_layers": len(layers),
                    "layers": layers, "ts": int(time.time())}
            async with LOCK:
                with open(WARD_PATH, "a", encoding="utf8") as f:
                    f.write(json.dumps(meta, ensure_ascii=False) + "\n")
                with open(FLAT_PATH, "a", encoding="utf8") as fl:
                    for L in layers:
                        fl.write(json.dumps({**L, "province": meta["province"],
                                             "district": meta["district"],
                                             "ward": meta["ward"], "source_page": url},
                                            ensure_ascii=False) + "\n")
                STAT["ok"] += 1
                STAT["layers"] += len(layers)
                if not layers:
                    STAT["empty"] += 1
                n = STAT["ok"]
                if n % 25 == 0:
                    print(f"wards {n} | layers {STAT['layers']} | empty {STAT['empty']} "
                          f"| fail {STAT['fail']}", flush=True)
        except Exception:
            STAT["fail"] += 1
        finally:
            if pg:
                try:
                    await pg.close()
                except Exception:
                    pass


async def main():
    global WARD_PATH, FLAT_PATH
    ap = argparse.ArgumentParser()
    ap.add_argument("--urls", required=True)
    ap.add_argument("--out-dir", default="data3")
    ap.add_argument("--workers", type=int, default=3)
    ap.add_argument("--wait", type=float, default=6.0)
    ap.add_argument("--limit", type=int, default=0)
    a = ap.parse_args()

    od = Path(a.out_dir); od.mkdir(parents=True, exist_ok=True)
    WARD_PATH = od / "wards.jsonl"
    FLAT_PATH = od / "layers_flat.jsonl"
    done = set()
    if WARD_PATH.exists():
        for line in WARD_PATH.read_text(encoding="utf8").splitlines():
            try:
                done.add(json.loads(line)["url"])
            except Exception:
                pass
    urls = [l.strip() for l in Path(a.urls).read_text(encoding="utf8").splitlines() if l.strip()]
    todo = [u for u in urls if u not in done]
    if a.limit:
        todo = todo[:a.limit]
    print(f"tong {len(urls)} | xong {len(done)} | lan nay {len(todo)}", flush=True)

    from playwright.async_api import async_playwright
    async with async_playwright() as p:
        b = await p.chromium.launch(headless=True, executable_path="/usr/local/bin/chromium",
                                    args=["--no-sandbox", "--disable-dev-shm-usage",
                                          "--no-proxy-server", "--disable-gpu",
                                          "--disable-blink-features=AutomationControlled"])
        ctx = await b.new_context(locale="vi-VN", viewport={"width": 1366, "height": 900},
                                  user_agent=UA)
        await ctx.add_init_script("Object.defineProperty(navigator,'webdriver',{get:()=>undefined});")
        warm = await ctx.new_page()
        for _ in range(4):
            try:
                await warm.goto("https://guland.vn/", wait_until="domcontentloaded", timeout=60000)
                await asyncio.sleep(2)
                if not any(c in await warm.title() for c in CHAL):
                    break
            except Exception:
                pass
            await asyncio.sleep(3)
        try:
            await warm.goto("https://guland.vn/signin", wait_until="domcontentloaded", timeout=60000)
            await asyncio.sleep(1.5)
            await warm.fill('form.login-form input[name="phone"]', "0523018018")
            await warm.fill('form.login-form input[name="password"]', "HDrm!t18")
            await warm.click('form.login-form button.btn')
            await asyncio.sleep(4)
            print("login:", (await warm.title())[:60], flush=True)
        except Exception as e:
            print("login skip", str(e)[:80], flush=True)
        await warm.close()

        sem = asyncio.Semaphore(a.workers)
        t0 = time.time()
        await asyncio.gather(*[one(ctx, u, sem, a.wait) for u in todo])
        print(f"xong {STAT['ok']} phuong trong {round(time.time()-t0)}s", flush=True)
        await b.close()
    print("DONE", json.dumps(STAT, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    asyncio.run(main())
