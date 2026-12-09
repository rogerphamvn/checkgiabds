#!/usr/bin/env python3
"""
Tạo tài khoản quản trị app + khoá quyền ghi về đúng tài khoản đó.
Chạy 1 lần sau khi đã có superuser PocketBase. Idempotent: chạy lại được.

  python3 scripts/make-admin.py \
      --app http://127.0.0.1:18090 \
      --su-email admin@example.com --su-password 'mat-khau-superuser' \
      --admin-email quantri@example.com --admin-password 'MatKhauQuanTri123'

Việc script làm:
  1. Đăng nhập superuser (collection _superusers)
  2. Đảm bảo collection auth `users` tồn tại (tạo nếu chưa có)
  3. Tạo / cập nhật mật khẩu tài khoản quản trị trong `users`
  4. Khoá create/update/delete của listings, land_prices, agent_runs, saved_points
     về `@request.auth.email = "<admin-email>"` (đọc vẫn mở)

Chỉ dùng thư viện chuẩn.
"""
import argparse
import json
import sys
import urllib.error
import urllib.parse
import urllib.request

UA = "giadat-make-admin/1.0"


def call(method, url, body=None, token=None, expect=(200, 201, 204)):
    data = json.dumps(body).encode() if body is not None else None
    headers = {"User-Agent": UA}
    if body is not None:
        headers["Content-Type"] = "application/json"
    if token:
        headers["Authorization"] = token
    req = urllib.request.Request(url, data=data, method=method, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            raw = r.read().decode() or "{}"
            return r.status, (json.loads(raw) if raw.strip().startswith(("{", "[")) else {})
    except urllib.error.HTTPError as e:
        raw = e.read().decode() or "{}"
        try:
            parsed = json.loads(raw)
        except json.JSONDecodeError:
            parsed = {"raw": raw}
        return e.code, parsed


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--app", required=True)
    ap.add_argument("--su-email", required=True)
    ap.add_argument("--su-password", required=True)
    ap.add_argument("--admin-email", required=True)
    ap.add_argument("--admin-password", required=True)
    ap.add_argument("--no-lock", action="store_true", help="chỉ tạo tài khoản, không đổi rules")
    args = ap.parse_args()

    app = args.app.rstrip("/")

    st, r = call("POST", f"{app}/api/collections/_superusers/auth-with-password",
                 {"identity": args.su_email, "password": args.su_password})
    if st != 200:
        print(f"[LỖI] đăng nhập superuser thất bại ({st}): {r}", file=sys.stderr)
        return 1
    token = r.get("token")
    print(f"[ok] superuser: {args.su_email}")

    st, r = call("GET", f"{app}/api/collections/users", token=token, expect=(200, 404))
    if st == 404:
        st2, r2 = call("POST", f"{app}/api/collections", {
            "name": "users",
            "type": "auth",
            "fields": [
                {"name": "name", "type": "text", "max": 120},
            ],
            # đóng tự đăng ký: chỉ superuser tạo được tài khoản
            "createRule": None,
            "updateRule": '@request.auth.id != ""',
            "deleteRule": None,
            "listRule": None,
            "viewRule": None,
        }, token=token)
        if st2 not in (200, 201):
            print(f"[LỖI] không tạo được collection users ({st2}): {r2}", file=sys.stderr)
            return 1
        print("[ok] đã tạo collection auth `users`")
    else:
        print("[ok] collection `users` đã có")

    # tìm user theo email
    st, r = call("GET", f"{app}/api/collections/users/records?perPage=1&filter="
                 + urllib.parse.quote(f'email="{args.admin_email}"'), token=token)
    found = (r.get("items") or []) if st == 200 else []

    if found:
        uid = found[0]["id"]
        st, r = call("PATCH", f"{app}/api/collections/users/records/{uid}", {
            "password": args.admin_password,
            "passwordConfirm": args.admin_password,
        }, token=token)
        if st not in (200, 204):
            print(f"[LỖI] không đổi được mật khẩu ({st}): {r}", file=sys.stderr)
            return 1
        print(f"[ok] đã đặt lại mật khẩu cho {args.admin_email}")
    else:
        st, r = call("POST", f"{app}/api/collections/users/records", {
            "email": args.admin_email,
            "password": args.admin_password,
            "passwordConfirm": args.admin_password,
            "name": "Quản trị",
        }, token=token)
        if st not in (200, 201):
            print(f"[LỖI] không tạo được tài khoản ({st}): {r}", file=sys.stderr)
            return 1
        print(f"[ok] đã tạo tài khoản quản trị {args.admin_email}")

    # kiểm tra đăng nhập bằng tài khoản quản trị
    st, r = call("POST", f"{app}/api/collections/users/auth-with-password",
                 {"identity": args.admin_email, "password": args.admin_password})
    if st != 200:
        print(f"[LỖI] tài khoản vừa tạo không đăng nhập được ({st}): {r}", file=sys.stderr)
        return 1
    print("[ok] đăng nhập quản trị OK (đã kiểm tra)")

    if args.no_lock:
        print("[bỏ qua] không đổi rules (--no-lock)")
        return 0

    rule = f'@request.auth.email = "{args.admin_email}"'
    locked = []
    for name in ("listings", "land_prices", "agent_runs", "saved_points"):
        st, col = call("GET", f"{app}/api/collections/{name}", token=token)
        if st != 200:
            print(f"[bỏ qua] {name}: chưa tồn tại")
            continue
        st, r2 = call("PATCH", f"{app}/api/collections/{name}", {
            "listRule": "",
            "viewRule": "",
            "createRule": rule,
            "updateRule": rule,
            "deleteRule": rule,
        }, token=token)
        if st not in (200, 204):
            print(f"[LỖI] khoá ghi {name} thất bại ({st}): {r2}", file=sys.stderr)
            return 1
        locked.append(name)
    print(f"[ok] đã khoá ghi: {', '.join(locked)} → chỉ {args.admin_email}")

    # kiểm chứng: POST ẩn danh phải bị chặn
    st, _ = call("POST", f"{app}/api/collections/listings/records",
                 {"url": "https://verify.invalid/anonymous-probe"})
    if st in (400, 401, 403):
        print(f"[ok] POST ẩn danh bị chặn (HTTP {st}) — đúng")
    else:
        print(f"[CẢNH BÁO] POST ẩn danh trả HTTP {st} — rules chưa chặn, kiểm tra lại", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
