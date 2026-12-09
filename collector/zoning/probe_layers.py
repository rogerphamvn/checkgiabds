#!/usr/bin/env python3
"""
Dò lớp quy hoạch thật của một trang bản đồ (qhviet / guland / GIS tỉnh / ArcGIS).

Mở trang bằng trình duyệt thật (đăng nhập được nếu cần), ghi lại mọi request
trang tự gọi, lọc ra tile / WMS / WFS / GeoJSON / ArcGIS FeatureServer.
Đó là nguồn lớp thật, dán thẳng vào tab "Bản đồ quy hoạch" của app.

Phải chạy trên IP Việt Nam (VPS VN hoặc máy bạn) — IP datacenter bị chặn.

    pip install playwright
    python -m playwright install chromium
    python probe_layers.py --url https://qhviet.com --wait 25 --out layers-found.json

    # cần đăng nhập:
    python probe_layers.py --url https://qhviet.com/dang-nhap \
        --email ban@example.com --password '...' \
        --after-login https://qhviet.com/ban-do --wait 30
"""
import argparse
import json
import re
import sys
import time

RULES = [
    ("wms", re.compile(r"(service=wms|request=getmap|mapserver|geoserver)", re.I)),
    ("wfs", re.compile(r"(service=wfs|request=getfeature)", re.I)),
    ("arcgis", re.compile(r"(arcgis|featureserver|mapserver)/\d+", re.I)),
    ("xyz", re.compile(r"/\d+/\d+/\d+\.(png|jpg|jpeg|webp|pbf)(\?|$)", re.I)),
    ("geojson", re.compile(r"\.(geojson|json)(\?|$)", re.I)),
]
SKIP = ("google", "gstatic", "googleapis", "facebook", "sentry", "cloudflare",
        "googletagmanager", "doubleclick", "fonts.", "jsdelivr", "unpkg")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--url", required=True)
    ap.add_argument("--out", default="layers-found.json")
    ap.add_argument("--wait", type=int, default=25)
    ap.add_argument("--email", default="")
    ap.add_argument("--password", default="")
    ap.add_argument("--after-login", default="")
    args = ap.parse_args()

    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        print("Thiếu playwright: pip install playwright && python -m playwright install chromium", file=sys.stderr)
        return 2

    found: dict[str, dict] = {}

    def on_request(req):
        url = req.url
        if any(h in url for h in SKIP):
            return
        kind = next((k for k, rx in RULES if rx.search(url)), None)
        if not kind:
            return
        key = re.sub(r"\?.*$", "", url)
        if key in found:
            found[key]["hits"] += 1
            return
        found[key] = {"kind": kind, "url": url, "host": url.split("/")[2], "hits": 1}

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        ctx = browser.new_context(
            locale="vi-VN",
            user_agent=("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
                        "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"),
            viewport={"width": 1440, "height": 900},
        )
        page = ctx.new_page()
        page.on("request", on_request)

        print(f"[1/3] mở {args.url}")
        page.goto(args.url, wait_until="domcontentloaded", timeout=60000)

        if args.email and args.password:
            print("[2/3] đăng nhập")
            try:
                page.fill("input[type=email], input[name=email], input[name=username]", args.email, timeout=15000)
                page.fill("input[type=password]", args.password, timeout=15000)
                page.keyboard.press("Enter")
                time.sleep(6)
                if args.after_login:
                    page.goto(args.after_login, wait_until="domcontentloaded", timeout=60000)
            except Exception as e:  # noqa: BLE001
                print(f"      không đăng nhập tự động được: {e}")
        else:
            print("[2/3] không đăng nhập (nếu trang đòi, chạy lại kèm --email/--password)")

        print(f"[3/3] chờ {args.wait}s + cuộn trang để lớp tải hết")
        for _ in range(6):
            page.mouse.wheel(0, 600)
            time.sleep(max(1, args.wait // 8))
        time.sleep(max(1, args.wait - 6))
        browser.close()

    layers = [
        {
            "id": f"probe-{i+1}",
            "name": f"{info['kind'].upper()} · {info['host']} #{i+1}",
            "group": "khac",
            "kind": info["kind"] if info["kind"] in ("xyz", "wms", "geojson") else "xyz",
            "url": info["url"],
            "hits": info["hits"],
        }
        for i, info in enumerate(sorted(found.values(), key=lambda v: -v["hits"]))
    ]
    with open(args.out, "w", encoding="utf-8") as f:
        json.dump({"probed_url": args.url, "at": time.strftime("%Y-%m-%d %H:%M:%S"), "layers": layers},
                  f, ensure_ascii=False, indent=2)

    print(f"\nBắt được {len(layers)} nguồn lớp -> {args.out}")
    for l in layers[:15]:
        print(f"  [{l['kind']:7}] x{l['hits']:<3} {l['url'][:110]}")
    if not layers:
        print("\nKhông thấy request tile/WMS/GeoJSON. Kiểm tra: (1) đã đăng nhập chưa,")
        print("(2) lớp có phải canvas/WebGL tự vẽ, (3) cần bấm nút bật lớp thủ công.")
        print("Cách chắc ăn: DevTools -> Network -> lọc Img/Fetch -> bật lớp -> copy URL.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
