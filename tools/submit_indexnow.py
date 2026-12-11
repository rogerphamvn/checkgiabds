#!/usr/bin/env python3
"""
Submit all public SEO/AEO URLs from https://checkgiabds.online/sitemap.xml
to IndexNow (Bing, ChatGPT Search, Copilot, Yandex, Seznam, Naver).
Zero login required — verified via static key file at /<KEY>.txt.
"""
import json
import re
import sys
import urllib.request
import urllib.error

HOST = "checkgiabds.online"
BASE_URL = f"https://{HOST}"
INDEXNOW_KEY = "c8b4e91f2a7d60349e5c1f8a3b6d2e47"
KEY_LOCATION = f"{BASE_URL}/{INDEXNOW_KEY}.txt"

ENDPOINTS = [
    ("IndexNow Global", "https://api.indexnow.org/indexnow"),
    ("Bing IndexNow", "https://www.bing.com/indexnow"),
]


def fetch_text(url: str) -> str:
    req = urllib.request.Request(
        url,
        headers={"User-Agent": "CheckGiaBDS-IndexNow/1.0 (+https://checkgiabds.online)"},
    )
    with urllib.request.urlopen(req, timeout=20) as resp:
        return resp.read().decode("utf-8", errors="replace")


def main() -> int:
    # 1. Verify key file is live
    try:
        key_body = fetch_text(KEY_LOCATION).strip()
        if key_body != INDEXNOW_KEY:
            print(f"[FAIL] Key file mismatch at {KEY_LOCATION}: got {key_body!r}")
            return 1
        print(f"[OK] Verified key file live at {KEY_LOCATION}")
    except Exception as e:
        print(f"[FAIL] Cannot fetch key file {KEY_LOCATION}: {e}")
        return 1

    # 2. Fetch sitemap URLs
    sitemap_xml = fetch_text(f"{BASE_URL}/sitemap.xml")
    urls = re.findall(r"<loc>(https://[^<]+)</loc>", sitemap_xml)
    # Add AEO discovery files
    for extra in (f"{BASE_URL}/llms.txt", f"{BASE_URL}/llms-full.txt"):
        if extra not in urls:
            urls.append(extra)

    print(f"[OK] Collected {len(urls)} public URLs from sitemap.xml + AEO files")

    payload = json.dumps({
        "host": HOST,
        "key": INDEXNOW_KEY,
        "keyLocation": KEY_LOCATION,
        "urlList": urls,
    }).encode("utf-8")

    ok_count = 0
    for name, ep in ENDPOINTS:
        req = urllib.request.Request(
            ep,
            data=payload,
            method="POST",
            headers={
                "Content-Type": "application/json; charset=utf-8",
                "User-Agent": "CheckGiaBDS-IndexNow/1.0",
            },
        )
        try:
            with urllib.request.urlopen(req, timeout=20) as resp:
                status = resp.status
                body = resp.read().decode("utf-8", errors="replace")[:200]
                print(f"[OK] {name} -> HTTP {status} {body}")
                if status in (200, 202):
                    ok_count += 1
        except urllib.error.HTTPError as e:
            body = e.read().decode("utf-8", errors="replace")[:200]
            print(f"[WARN] {name} -> HTTP {e.code}: {body}")
        except Exception as e:
            print(f"[WARN] {name} -> ERROR: {e}")

    if ok_count == 0:
        print("[FAIL] No IndexNow endpoint accepted the batch")
        return 2
    print(f"INDEXNOW_OK submitted={len(urls)} endpoints={ok_count}/{len(ENDPOINTS)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
