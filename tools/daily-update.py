#!/usr/bin/env python3
"""
Daily Update & Health Check cho Định Giá Đất (Cloudflare Workers + D1).

Chạy hằng ngày bởi Antigravity Scheduled Automation (hoặc chạy tay bất cứ lúc nào):
1. Đăng nhập Super Admin lấy JWT (đọc từ biến môi trường hoặc file cấu hình cục bộ không commit).
2. Kích hoạt POST /api/radar/run (quét 20 vùng trọng điểm + 10 vùng xoay vòng, nạp tin mới, lưu price_snapshots hôm nay).
3. Kích hoạt POST /api/news/refresh (cào tin nóng BĐS từ 5 báo lớn VN).
4. Kiểm tra /api/market-heatmap (34 tỉnh) + chạy verify-live.py (15 cổng nghiệm thu).
5. In báo cáo tóm tắt tiếng Việt ngắn gọn, rõ số liệu thật.
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
import urllib.error
import urllib.request
from datetime import datetime
from pathlib import Path

BASE_URL = os.environ.get("CHECKGIABDS_URL", "https://checkgiabds.checkgiabds-worker.workers.dev").rstrip("/")
CRED_FILE = Path.home() / ".gemini" / "config" / "checkgiabds-cron.json"
HEADERS = {"User-Agent": "DinhGiaDat-DailyAgent/2.0", "Content-Type": "application/json"}


def load_credentials() -> tuple[str, str]:
    email = os.environ.get("CHECKGIABDS_ADMIN_EMAIL", "").strip()
    pw = os.environ.get("CHECKGIABDS_ADMIN_PASSWORD", "").strip()
    if email and pw:
        return email, pw
    if CRED_FILE.exists():
        data = json.loads(CRED_FILE.read_text(encoding="utf-8"))
        return str(data.get("email", "")).strip(), str(data.get("password", "")).strip()
    raise RuntimeError(f"Thiếu thông tin đăng nhập Super Admin tại {CRED_FILE}")


def api_req(path: str, method: str = "GET", body: dict | None = None, token: str | None = None, timeout: int = 90) -> dict:
    hdrs = dict(HEADERS)
    if token:
        hdrs["Authorization"] = token
    payload = json.dumps(body).encode("utf-8") if body is not None else None
    req = urllib.request.Request(f"{BASE_URL}{path}", data=payload, headers=hdrs, method=method)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def main() -> int:
    now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    print(f"=== CẬP NHẬT DỮ LIỆU ĐỊNH GIÁ ĐẤT ({now_str}) ===")
    print(f"Endpoint: {BASE_URL}")

    # 1. Đăng nhập Super Admin
    email, password = load_credentials()
    auth = api_req(
        "/api/collections/users/auth-with-password",
        method="POST",
        body={"identity": email, "password": password},
        timeout=30,
    )
    token = auth.get("token")
    if not token:
        print("ERR: Không lấy được token đăng nhập Super Admin.")
        return 1
    print(f"[1/4] Đăng nhập Super Admin thành công ({email})")

    # 2. Quét Rada tin rao bán mới & ghi mốc giá (price_snapshots)
    radar = api_req("/api/radar/run", method="POST", body={}, token=token, timeout=120)
    print(f"[2/4] Rada giá đất: {radar.get('summary') or radar}")

    # 3. Cào tin nóng BĐS từ 5 báo lớn
    news = api_req("/api/news/refresh", method="POST", body={}, token=token, timeout=90)
    print(f"[3/4] Tin nóng BĐS: +{news.get('inserted', 0)} bài mới (tổng {news.get('total', '?')} bài, {news.get('sources_ok', '?')} báo)")

    # 4. Kiểm tra Heatmap 34 tỉnh & tổng hợp top biến động
    hm = api_req(f"/api/market-heatmap?window=14d&land_group=all&_t={int(datetime.now().timestamp())}", timeout=45)
    provs = hm.get("provinces") or []
    summ = hm.get("summary") or {}
    print(
        f"[4/4] Heatmap: {len(provs)}/34 tỉnh | Tổng {summ.get('total_listings', 0):,} tin | "
        f"Trung vị TQ: {round((summ.get('national_median') or 0)/1e6, 1)} tr/m² | "
        f"Tăng: {summ.get('up_count', 0)} · Giảm: {summ.get('down_count', 0)}"
    )

    with_delta = [p for p in provs if p.get("delta_pct") is not None]
    top_up = sorted(with_delta, key=lambda x: x["delta_pct"], reverse=True)[:3]
    top_down = sorted(with_delta, key=lambda x: x["delta_pct"])[:3]
    if top_up:
        print("  Top tăng giá (14d): " + " | ".join(f"{p['short_name']} ({p['delta_pct']:+.1f}%, {p['median']/1e6:.1f} tr/m²)" for p in top_up))
    if top_down:
        print("  Top giảm giá (14d): " + " | ".join(f"{p['short_name']} ({p['delta_pct']:+.1f}%, {p['median']/1e6:.1f} tr/m²)" for p in top_down))

    # 5. Chạy cổng verify-live.py (15 điểm)
    verify_script = Path(__file__).resolve().parent / "verify-live.py"
    if verify_script.exists():
        res = subprocess.run([sys.executable, str(verify_script), BASE_URL], capture_output=True, text=True)
        last_line = (res.stdout.strip().splitlines() or [""])[-1]
        print(f"Cổng nghiệm thu: {last_line}")
        if res.returncode != 0:
            print(res.stdout)
            print(res.stderr)
            return res.returncode

    print("DAILY_UPDATE_OK")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except urllib.error.HTTPError as e:
        print(f"HTTP ERROR {e.code}: {e.read().decode('utf-8', 'ignore')[:300]}")
        raise SystemExit(1)
    except Exception as exc:
        print(f"ERROR: {exc}")
        raise SystemExit(1)
