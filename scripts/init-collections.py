#!/usr/bin/env python3
"""
Tạo / cập nhật collection PocketBase từ schema/pb_collections.json.

Cách dùng:
  python3 scripts/init-collections.py --app http://127.0.0.1:8090 \
      --email admin@example.com --password 'mat-khau'

Idempotent: chạy nhiều lần được. Collection đã có -> giữ nguyên rules hiện tại
(không ghi đè rule bạn đã khoá), chỉ bổ sung field còn thiếu.
Thêm --force-rules nếu muốn ghi đè rules theo file schema.

Chỉ dùng thư viện chuẩn.
"""
import argparse
import json
import os
import sys
import urllib.error
import urllib.request

UA = "giadat-handover/1.0"
SYSTEM_FIELDS = {"created", "updated", "collectionId", "collectionName", "expand"}
TOKEN = None


def _h(extra=None):
    h = {"User-Agent": UA}
    if TOKEN:
        h["Authorization"] = TOKEN
    if extra:
        h.update(extra)
    return h


def call(method, url, body=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, method=method, headers=_h({"Content-Type": "application/json"}))
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            raw = r.read().decode() or "{}"
            return r.status, json.loads(raw)
    except urllib.error.HTTPError as e:
        raw = e.read().decode() or "{}"
        try:
            return e.code, json.loads(raw)
        except json.JSONDecodeError:
            return e.code, {"message": raw[:300]}


def login(app, email, password):
    attempts = [
        ("/api/collections/_superusers/auth-with-password", {"identity": email, "password": password}),
        ("/api/admins/auth-with-password", {"email": email, "password": password}),
    ]
    for path, body in attempts:
        st, data = call("POST", f"{app}{path}", body)
        if st == 200 and data.get("token"):
            return data["token"]
    raise SystemExit("Đăng nhập superuser thất bại. Kiểm tra --email/--password.")


def clean_fields(fields):
    out = []
    for f in fields:
        if f.get("name") in SYSTEM_FIELDS or f.get("system"):
            continue
        item = {k: v for k, v in f.items() if k not in ("id", "system", "collectionId")}
        out.append(item)
    return out


def main():
    global TOKEN
    ap = argparse.ArgumentParser()
    ap.add_argument("--app", required=True)
    ap.add_argument("--schema", default=os.path.join(os.path.dirname(__file__), "..", "schema", "pb_collections.json"))
    ap.add_argument("--email", required=True)
    ap.add_argument("--password", required=True)
    ap.add_argument("--force-rules", action="store_true")
    args = ap.parse_args()
    app = args.app.rstrip("/")

    TOKEN = login(app, args.email, args.password)
    schema = json.load(open(args.schema, encoding="utf-8"))
    print(f"Schema: {len(schema)} collection · {args.schema}")

    for col in schema:
        name = col["name"]
        fields = clean_fields(col.get("fields", []))
        rules = {
            "listRule": col.get("listRule", ""),
            "viewRule": col.get("viewRule", ""),
            "createRule": col.get("createRule", ""),
            "updateRule": col.get("updateRule", ""),
            "deleteRule": col.get("deleteRule", ""),
        }
        st, existing = call("GET", f"{app}/api/collections/{name}")

        if st == 404:
            payload = {"name": name, "type": col.get("type", "base"), "fields": fields, **rules}
            st2, res = call("POST", f"{app}/api/collections", payload)
            if st2 not in (200, 201):
                # PocketBase cũ dùng khoá "schema" thay cho "fields"
                payload.pop("fields")
                payload["schema"] = fields
                st2, res = call("POST", f"{app}/api/collections", payload)
            if st2 not in (200, 201):
                print(f"  [FAIL] {name}: {st2} {res.get('message')} {json.dumps(res.get('data'))[:300]}")
                sys.exit(1)
            print(f"  [tạo mới] {name} · {len(fields)} field")
            continue

        if st != 200:
            print(f"  [FAIL] {name}: đọc collection lỗi {st} {existing}")
            sys.exit(1)

        have = {f.get("name") for f in existing.get("fields", existing.get("schema", []))}
        missing = [f for f in fields if f["name"] not in have]
        payload = {}
        if missing:
            merged = existing.get("fields", existing.get("schema", [])) + missing
            payload["fields"] = merged
            payload["schema"] = merged
        if args.force_rules:
            payload.update(rules)
        if not payload:
            print(f"  [bỏ qua] {name} · đã đủ field")
            continue

        st2, res = call("PATCH", f"{app}/api/collections/{name}", payload)
        if st2 != 200:
            print(f"  [FAIL] {name}: {st2} {res.get('message')}")
            sys.exit(1)
        print(f"  [cập nhật] {name} · thêm {len(missing)} field" + (" · ghi đè rules" if args.force_rules else ""))

    print("Xong. Mở /_/ để vào admin UI kiểm tra.")


if __name__ == "__main__":
    main()
