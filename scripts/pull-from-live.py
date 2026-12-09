#!/usr/bin/env python3
"""
Lấy toàn bộ dữ liệu đang có trên một instance đang chạy -> file JSON (để chuyển nhà).

Cách dùng:
  python3 scripts/pull-from-live.py \
      --app https://dinhgia-m6q2.web.zaka.live \
      --out data/snapshot-export.json

Kết quả: {"listings": [...], "land_prices": [...], "agent_runs": [...], "saved_points": [...]}
Sau đó nạp sang instance mới:
  python3 collector/push.py --app http://127.0.0.1:8090 \
      --listings data/snapshot-export.json --prices data/snapshot-export.json \
      --email admin@... --password ...
(push.py đọc được cả file có nhiều khoá: nó tự bỏ qua nếu thiếu trường của loại kia)

Chỉ dùng thư viện chuẩn.
"""
import argparse
import json
import os
import urllib.parse
import urllib.request

UA = "giadat-handover/1.0"
COLLECTIONS = ["listings", "land_prices", "agent_runs", "saved_points"]


def fetch_all(app, col, token=None):
    out, page = [], 1
    while True:
        qs = urllib.parse.urlencode({"perPage": 500, "page": page})
        req = urllib.request.Request(f"{app}/api/collections/{col}/records?{qs}", headers={"User-Agent": UA})
        if token:
            req.add_header("Authorization", token)
        with urllib.request.urlopen(req, timeout=60) as r:
            d = json.loads(r.read().decode())
        items = d.get("items", [])
        out.extend(items)
        if page >= d.get("totalPages", 1) or not items:
            return out
        page += 1


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--app", required=True)
    ap.add_argument("--out", required=True)
    args = ap.parse_args()
    app = args.app.rstrip("/")

    data, total = {}, 0
    for col in COLLECTIONS:
        try:
            rows = fetch_all(app, col)
        except Exception as e:  # noqa: BLE001
            print(f"[skip] {col}: {e}")
            rows = []
        for r in rows:
            r.pop("collectionId", None)
            r.pop("collectionName", None)
        data[col] = rows
        total += len(rows)
        print(f"{col}: {len(rows)}")

    os.makedirs(os.path.dirname(os.path.abspath(args.out)) or ".", exist_ok=True)
    json.dump(data, open(args.out, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(f"Đã ghi {args.out} · tổng {total} bản ghi")


if __name__ == "__main__":
    main()
