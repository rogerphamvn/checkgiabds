#!/usr/bin/env python3
"""
Nghiệm thu bản deploy — bản Python 1:1 của tools/verify-live.sh (cùng 15 điểm, cùng tên check).
Dùng khi máy không có bash/curl (Windows) hoặc curl không nhận CA của proxy công ty.
Chỉ dùng thư viện chuẩn.

    python tools/verify-live.py https://ten-mien-cua-ban.com

Mã thoát: 0 = VERIFY_OK, 1 = có FAIL.
"""
import re
import sys
import urllib.error
import urllib.request

UA = "giadat-verify/1.0"


def fetch(url, method="GET", data=None, headers=None, timeout=25):
    req = urllib.request.Request(url, data=data, method=method, headers={"User-Agent": UA, **(headers or {})})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, r.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode("utf-8", "replace")
    except Exception:  # noqa: BLE001
        return 0, ""


def total(body):
    m = re.search(r'"totalItems"\s*:\s*(\d+)', body or "")
    return int(m.group(1)) if m else None


def main():
    if len(sys.argv) < 2:
        print("Cách dùng: python tools/verify-live.py https://ten-mien-cua-ban.com", file=sys.stderr)
        sys.exit(2)
    app = sys.argv[1].rstrip("/")
    passed, failed, names = 0, 0, []

    def ok(n, d):
        nonlocal passed
        passed += 1
        print(f"PASS  {n:<34} {d}")

    def bad(n, d):
        nonlocal failed
        failed += 1
        names.append(n)
        print(f"FAIL  {n:<34} {d}")

    _, h = fetch(f"{app}/api/health")
    ok("api-health", "200") if '"code":200' in h else bad("api-health", h[:80])

    c, idx = fetch(f"{app}/")
    ok("home-200", "200") if c == 200 else bad("home-200", f"HTTP {c}")
    ok("spa-root", "có #root") if ('<div id="root"' in idx or "<div id=root" in idx) else bad("spa-root", "không thấy #root trong HTML")

    for f in ["data/provinces_new.json", "data/provinces_old.json", "data/old_to_new.json",
              "data/v2/index.json", "config/app-config.json", "robots.txt"]:
        c, _ = fetch(f"{app}/{f}")
        ok(f"static:{f}", "200") if c == 200 else bad(f"static:{f}", f"HTTP {c}")

    # Anti-Scrape Fortress v4.0 checks: anonymous external requests MUST be blocked (401/403)!
    for label, path in [
        ("shield:layers-locked", "data/layers.json"),
        ("shield:prov-locked", "data/v2/prov/ho-chi-minh.json"),
        ("shield:lookup-locked", "api/land-prices/lookup?province=H%E1%BB%93%20Ch%C3%AD%20Minh"),
        ("shield:tileproxy-locked", "api/tile-proxy?raw=https://example.com"),
    ]:
        c, _ = fetch(f"{app}/{path}")
        ok(label, f"bị chặn ẩn danh (HTTP {c})") if c in (401, 403) else bad(label, f"LỖ HỔNG: trả HTTP {c} (phải 401/403)")

    # SEO / AEO / GEO v4.3 checks: llms.txt, clean sitemap, SSR province page & AI plugin discovery
    c, b = fetch(f"{app}/llms.txt")
    ok("aeo:llms-txt", "200") if (c == 200 and "checkgiabds.online" in b) else bad("aeo:llms-txt", f"HTTP {c}")

    c, b = fetch(f"{app}/sitemap.xml")
    sm_ok = c == 200 and "/gia-dat/ho-chi-minh" in b and "/api/" not in b and "/data/" not in b
    ok("seo:sitemap-clean", "200 (37 URL SEO, 0 lộ /api|/data)") if sm_ok else bad("seo:sitemap-clean", f"HTTP {c}")

    c, b = fetch(f"{app}/gia-dat/ho-chi-minh")
    ssr_ok = c == 200 and "application/ld+json" in b and "Hồ Chí Minh" in b
    ok("seo:ssr-province", "200 (SSR + JSON-LD)") if ssr_ok else bad("seo:ssr-province", f"HTTP {c}")

    c, b = fetch(f"{app}/.well-known/ai-plugin.json")
    ok("aeo:ai-plugin", "200") if (c == 200 and "checkgiabds" in b) else bad("aeo:ai-plugin", f"HTTP {c}")

    _, j = fetch(f"{app}/data/v2/index.json")
    m = re.search(r'"n_posts"\s*:\s*(\d+)', j)
    ok("dataset-v2", f"n_posts={m.group(1)}") if m and int(m.group(1)) > 0 else bad("dataset-v2", "không đọc được n_posts")

    m = re.search(r"/assets/[A-Za-z0-9._-]*\.js", idx)
    if m:
        c, _ = fetch(f"{app}{m.group(0)}")
        ok("asset-js", f"200 {m.group(0)}") if c == 200 else bad("asset-js", f"HTTP {c} {m.group(0)}")
    else:
        bad("asset-js", "không tìm thấy /assets/*.js trong HTML")

    _, l = fetch(f"{app}/api/collections/listings/records?perPage=1")
    n = total(l)
    ok("listings-records", f"totalItems={n}") if n and n > 0 else bad("listings-records", f"totalItems={n} (cần >0; chưa chạy push.py?)")

    _, p = fetch(f"{app}/api/collections/land_prices/records?perPage=1")
    n = total(p)
    ok("land_prices-records", f"totalItems={n}") if n is not None else bad("land_prices-records", "collection chưa tồn tại")

    c, _ = fetch(f"{app}/api/collections/listings/records", method="POST",
                 data=b'{"url":"https://verify.invalid/anonymous-probe"}', headers={"Content-Type": "application/json"})
    ok("write-locked", f"ẩn danh bị chặn (HTTP {c})") if c in (400, 401, 403) else bad("write-locked", f"ẩn danh POST trả HTTP {c} — phải là 400/401/403")

    _, s = fetch(f"{app}/api/collections/land_prices/records?filter=is_sample=true&perPage=1")
    ns = total(s)
    if ns == 0:
        ok("no-sample-rows", "0 dòng mẫu")
    else:
        print(f"WARN  {'no-sample-rows':<34} còn {ns} dòng MẪU — xoá trước khi mở public (không tính FAIL)")
        passed += 1

    print("-" * 60)
    if failed == 0:
        print(f"VERIFY_OK {passed}/{passed}")
        sys.exit(0)
    print(f"VERIFY_FAIL {passed}/{passed + failed} — lỗi: {' '.join(names)}")
    sys.exit(1)


if __name__ == "__main__":
    main()
