#!/usr/bin/env python3
"""
Đẩy dữ liệu đã thu thập lên app Định Giá Đất (PocketBase).

Cách dùng cơ bản:
  python3 push.py --app https://dinhgia.example.com --listings ../data/listings.json
  python3 push.py --app https://dinhgia.example.com --prices ../data/bang-gia-dat.json

Nếu đã khoá quyền ghi (khuyến nghị, xem CHECKLIST.md), thêm tài khoản quản trị của app:
  python3 push.py --app ... --listings ../data/listings.json \
                  --email quantri@example.com --password 'mat-khau-quan-tri'
(hoặc đặt biến môi trường PB_ADMIN_EMAIL / PB_ADMIN_PASSWORD)
hoặc dùng token lấy sẵn:
  python3 push.py --app ... --token eyJhbGci...

Nguyên tắc:
- Bỏ qua bản ghi đã có (tin: so theo `url`; bảng giá: so theo bộ khoá
  province+ward+road+segment+land_type+effective_date) -> chạy nhiều lần không trùng.
- Chỉ dùng thư viện chuẩn, không cần pip install.
"""
import argparse
import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
TOKEN = None


def _headers(extra=None):
    h = {"User-Agent": UA}
    if TOKEN:
        h["Authorization"] = TOKEN
    if extra:
        h.update(extra)
    return h


def get_json(url: str):
    req = urllib.request.Request(url, headers=_headers())
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.loads(r.read().decode())


def post_json(url: str, body: dict):
    data = json.dumps(body).encode()
    req = urllib.request.Request(
        url, data=data, method="POST",
        headers=_headers({"Content-Type": "application/json"}),
    )
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.status, json.loads(r.read().decode() or "{}")


def post(url: str, body: dict, tries: int = 3):
    data = json.dumps(body).encode()
    for i in range(tries):
        try:
            req = urllib.request.Request(
                url, data=data, method="POST",
                headers=_headers({"Content-Type": "application/json"}),
            )
            with urllib.request.urlopen(req, timeout=60) as r:
                return r.status
        except urllib.error.HTTPError as e:
            if e.code in (400, 403, 404):
                return e.code
            time.sleep(1 + i)
        except Exception:
            time.sleep(1 + i)
    return 0


def login(app: str, email: str, password: str) -> str:
    """Đăng nhập để lấy token ghi dữ liệu.

    Ưu tiên tài khoản quản trị của app (collection `users`) — sau khi khoá quyền ghi,
    đây là tài khoản duy nhất đẩy được dữ liệu. Vẫn thử superuser PocketBase
    (>= 0.23 dùng `_superusers`, bản cũ dùng `admins`) cho trường hợp chạy nội bộ.
    """
    attempts = [
        ("/api/collections/users/auth-with-password", {"identity": email, "password": password}),
        ("/api/collections/_superusers/auth-with-password", {"identity": email, "password": password}),
        ("/api/admins/auth-with-password", {"email": email, "password": password}),
    ]
    last = None
    for path, body in attempts:
        try:
            _, data = post_json(f"{app}{path}", body)
            if data.get("token"):
                return data["token"]
        except Exception as e:  # noqa: BLE001
            last = e
    raise SystemExit(f"Đăng nhập thất bại: {last}")


def paged_urls(app: str, collection: str, fields: str, page_size: int = 500):
    page = 1
    while True:
        qs = urllib.parse.urlencode({"perPage": page_size, "page": page, "fields": fields})
        try:
            d = get_json(f"{app}/api/collections/{collection}/records?{qs}")
        except Exception as e:  # noqa: BLE001
            print(f"  ! không đọc được dữ liệu cũ của {collection}: {e}", file=sys.stderr)
            return
        items = d.get("items", [])
        if not items:
            return
        yield from items
        if page >= d.get("totalPages", 1):
            return
        page += 1


def existing_urls(app: str) -> set:
    return {it["url"] for it in paged_urls(app, "listings", "url") if it.get("url")}


def price_key(r: dict) -> tuple:
    return (
        (r.get("province") or "").strip().lower(),
        (r.get("province_old") or "").strip().lower(),
        (r.get("ward") or "").strip().lower(),
        (r.get("district_old") or "").strip().lower(),
        (r.get("road") or "").strip().lower(),
        (r.get("segment") or "").strip().lower(),
        (r.get("land_type") or "").strip().lower(),
        (r.get("effective_date") or "").strip(),
    )


def existing_price_keys(app: str) -> set:
    fields = "province,province_old,ward,district_old,road,segment,land_type,effective_date"
    return {price_key(it) for it in paged_urls(app, "land_prices", fields)}


def load_rows(path, key):
    """Nhận cả file list thuần lẫn file snapshot nhiều khoá ({"listings": [...], ...})."""
    d = json.load(open(path, encoding="utf-8"))
    if isinstance(d, dict):
        d = d.get(key, [])
    return d


def push_listings(app, path, dry_run=False):
    rows = load_rows(path, "listings")
    have = existing_urls(app)
    todo = [r for r in rows if r.get("url") not in have]
    print(f"Tin trong file: {len(rows)} · đã có trên app: {len(rows) - len(todo)} · sẽ đẩy: {len(todo)}")
    ok = 0
    for i, r in enumerate(todo, 1):
        body = {k: v for k, v in r.items() if v is not None and k != "id"}
        if dry_run:
            ok += 1
            continue
        st = post(f"{app}/api/collections/listings/records", body)
        if st in (200, 201):
            ok += 1
        else:
            print(f"  ! lỗi {st} ở dòng {i}: {str(r.get('title', ''))[:60]}", file=sys.stderr)
        if i % 50 == 0:
            print(f"  ... {i}/{len(todo)}")
            time.sleep(1)
    print(f"Đã đẩy {ok}/{len(todo)} tin.")


def push_prices(app, path, dry_run=False):
    rows = load_rows(path, "land_prices")
    have = existing_price_keys(app)
    todo = [r for r in rows if price_key(r) not in have]
    print(f"Bảng giá trong file: {len(rows)} · đã có: {len(rows) - len(todo)} · sẽ đẩy: {len(todo)}")
    ok = 0
    for i, r in enumerate(todo, 1):
        body = {k: v for k, v in r.items() if v is not None and k != "id"}
        if dry_run:
            ok += 1
            continue
        st = post(f"{app}/api/collections/land_prices/records", body)
        if st in (200, 201):
            ok += 1
        else:
            print(f"  ! lỗi {st} ở dòng {i}: {r.get('road', '')[:40]}", file=sys.stderr)
        if i % 50 == 0:
            time.sleep(1)
    print(f"Đã đẩy {ok}/{len(todo)} dòng bảng giá.")


def main():
    global TOKEN
    ap = argparse.ArgumentParser()
    ap.add_argument("--app", required=True, help="ví dụ https://dinhgia.example.com")
    ap.add_argument("--listings", help="file JSON tin đăng (từ collect_mogi.py)")
    ap.add_argument("--prices", help="file JSON bảng giá đất nhà nước")
    ap.add_argument("--email", default=os.environ.get("PB_ADMIN_EMAIL"))
    ap.add_argument("--password", default=os.environ.get("PB_ADMIN_PASSWORD"))
    ap.add_argument("--token", default=os.environ.get("PB_TOKEN"))
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()
    app = args.app.rstrip("/")

    if not (args.listings or args.prices):
        raise SystemExit("Cần ít nhất một trong --listings / --prices")

    TOKEN = args.token or None
    if not TOKEN and args.email and args.password:
        TOKEN = login(app, args.email, args.password)
        print("Đã đăng nhập, có quyền ghi dữ liệu.")

    if args.listings:
        push_listings(app, args.listings, args.dry_run)
    if args.prices:
        push_prices(app, args.prices, args.dry_run)


if __name__ == "__main__":
    main()
