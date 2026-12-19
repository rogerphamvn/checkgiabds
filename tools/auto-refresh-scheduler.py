#!/usr/bin/env python3
"""
Bộ điều phối tự động cập nhật dữ liệu Định Giá Đất (chạy ngầm mỗi khi mở máy Windows).

Chu kỳ chuẩn hoá theo yêu cầu BGĐ:
- Bảng giá thị trường & Toàn cảnh thị trường: mỗi 3 ngày (MARKET_INTERVAL_DAYS = 3)
  -> Kiểm tra Cost-Guard (< $20), chạy Rada quét tin mới, chuẩn hoá phân khúc, cập nhật snapshot & verify-live.
- Tin nóng BĐS: hằng ngày (NEWS_INTERVAL_DAYS = 1)
  -> Bổ sung cho Cloudflare Cron 09:00 sáng VN nếu máy bật sau giờ cron.
- Bảng giá đất Nhà nước & Quy hoạch: kiểm tra rà soát định kỳ mỗi 30 ngày (STATE_INTERVAL_DAYS = 30)
  -> Ghi nhật ký lịch rà soát vào log cục bộ để không bao giờ bị outdated.

Trạng thái lưu tại: ~/.gemini/config/checkgiabds-refresh-state.json
Nhật ký lưu tại:    ~/.gemini/config/checkgiabds-refresh.log
"""

from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

BASE_URL = os.environ.get("CHECKGIABDS_URL", "https://checkgiabds.online").rstrip("/")
CONFIG_DIR = Path.home() / ".gemini" / "config"
CRED_FILE = CONFIG_DIR / "checkgiabds-cron.json"
STATE_FILE = CONFIG_DIR / "checkgiabds-refresh-state.json"
LOG_FILE = CONFIG_DIR / "checkgiabds-refresh.log"

MARKET_INTERVAL_DAYS = 3
NEWS_INTERVAL_DAYS = 1
STATE_INTERVAL_DAYS = 30
ZONING_INTERVAL_DAYS = 30

HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0",
    "Content-Type": "application/json",
}


def log(msg: str) -> None:
    ts = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    line = f"[{ts}] {msg}"
    print(line, flush=True)
    try:
        CONFIG_DIR.mkdir(parents=True, exist_ok=True)
        with LOG_FILE.open("a", encoding="utf-8") as f:
            f.write(line + "\n")
    except Exception:
        pass


def load_state() -> dict:
    if STATE_FILE.exists():
        try:
            return json.loads(STATE_FILE.read_text(encoding="utf-8"))
        except Exception:
            pass
    return {}


def save_state(st: dict) -> None:
    CONFIG_DIR.mkdir(parents=True, exist_ok=True)
    STATE_FILE.write_text(json.dumps(st, ensure_ascii=False, indent=2), encoding="utf-8")


def is_due(last_iso: str | None, interval_days: int, force: bool = False) -> bool:
    if force or not last_iso:
        return True
    try:
        last_dt = datetime.fromisoformat(last_iso)
        if last_dt.tzinfo is None:
            last_dt = last_dt.replace(tzinfo=timezone.utc)
        # Grace window 4 giờ cho lịch đa ngày (tránh lịch 10:00 AM bỏ lỡ do lần trước chạy lúc 11:30 AM)
        grace_hours = 4 if interval_days >= 3 else 1
        return datetime.now(timezone.utc) - last_dt >= timedelta(hours=interval_days * 24 - grace_hours)
    except Exception:
        return True


def load_credentials() -> tuple[str, str]:
    email = os.environ.get("CHECKGIABDS_ADMIN_EMAIL", "").strip()
    pw = os.environ.get("CHECKGIABDS_ADMIN_PASSWORD", "").strip()
    if email and pw:
        return email, pw
    if CRED_FILE.exists():
        d = json.loads(CRED_FILE.read_text(encoding="utf-8"))
        return str(d.get("email", "")).strip(), str(d.get("password", "")).strip()
    raise RuntimeError(f"Thiếu thông tin Super Admin tại {CRED_FILE}")


def api_req(path: str, method: str = "GET", body: dict | None = None, token: str | None = None, timeout: int = 120) -> dict:
    hdrs = dict(HEADERS)
    if token:
        hdrs["Authorization"] = token
    hdrs["Sec-Fetch-Site"] = "same-origin"
    hdrs["Referer"] = f"{BASE_URL}/"
    data = json.dumps(body).encode("utf-8") if body is not None else None
    req = urllib.request.Request(f"{BASE_URL}{path}", data=data, headers=hdrs, method=method)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8", "ignore"))


def main() -> int:
    ap = argparse.ArgumentParser(description="Auto-refresh scheduler cho Định Giá Đất (3 ngày / 1 ngày / 30 ngày)")
    ap.add_argument("--force-market", action="store_true", help="Ép chạy làm mới Bảng giá thị trường ngay")
    ap.add_argument("--force-all", action="store_true", help="Ép kiểm tra và làm mới tất cả khối")
    ap.add_argument("--skip-delta", action="store_true", help="Bỏ qua bước cào delta cục bộ (nếu vừa chạy)")
    ap.add_argument("--dry-run", action="store_true", help="Chỉ kiểm tra lịch đến hạn, không gọi API ghi")
    args = ap.parse_args()

    state = load_state()
    now_iso = datetime.now(timezone.utc).isoformat()

    due_market = is_due(state.get("last_market_refresh"), MARKET_INTERVAL_DAYS, args.force_market or args.force_all)
    due_news = is_due(state.get("last_news_refresh"), NEWS_INTERVAL_DAYS, args.force_all)
    due_state_audit = is_due(state.get("last_state_land_audit"), STATE_INTERVAL_DAYS, args.force_all)
    due_zoning_audit = is_due(state.get("last_zoning_audit"), ZONING_INTERVAL_DAYS, args.force_all)

    log(
        f"CHECK SCHEDULE | market(3d)={due_market} | news(1d)={due_news} | "
        f"state_land(30d)={due_state_audit} | zoning(30d)={due_zoning_audit}"
    )

    if not any([due_market, due_news, due_state_audit, due_zoning_audit]):
        log("Tất cả khối dữ liệu đều còn hạn mới, không cần chạy thêm.")
        return 0

    if args.dry_run:
        log("DRY-RUN: dừng trước khi gọi API.")
        return 0

    # 1. Đăng nhập Super Admin & kiểm tra Cost-Guard (< $20/tháng)
    email, pw = load_credentials()
    auth = api_req("/api/collections/users/auth-with-password", "POST", {"identity": email, "password": pw}, timeout=30)
    token = auth.get("token")
    if not token:
        log("ERR: Không đăng nhập được Super Admin.")
        return 1

    cg = api_req("/api/admin/cost-guard/refresh", "POST", {}, token=token, timeout=30)
    est_bill = float(cg.get("est_bill_usd") or 0)
    if cg.get("killed") or est_bill >= 10.0:
        log(f"SKIP: Cost-Guard đang cảnh báo/ngắt (status={cg.get('status')}, est_bill=${est_bill:.2f}). Dừng để bảo vệ trần $20.")
        return 0
    log(f"Cost-Guard OK (est_bill=${est_bill:.2f}, reads={cg.get('d1_rows_read', 0):,}, writes={cg.get('d1_rows_written', 0):,})")

    # 2. Bảng giá thị trường & Toàn cảnh thị trường (mỗi 3 ngày)
    if due_market:
        try:
            # 2a. Cào delta đa nguồn (Chợ Tốt/Nhà Tốt + Muaban.net + Mogi.vn) -> nạp D1 gia tăng (an toàn Cost-Guard)
            delta_py = Path(__file__).resolve().parent / "crawl_market_delta.py"
            if not args.skip_delta and delta_py.exists():
                dr = subprocess.run([sys.executable, str(delta_py)], capture_output=True, text=True, timeout=240)
                tail_d = (dr.stdout.strip().splitlines() or [dr.stderr.strip()])[-1]
                log(f"[MARKET 3d] Multi-source delta crawl: {tail_d}")
            radar = api_req("/api/radar/run", "POST", {}, token=token, timeout=150)
            log(f"[MARKET 3d] Rada chạy xong: {radar.get('summary') or radar}")
            snap = api_req("/api/radar/snapshot", "POST", {}, token=token, timeout=90)
            log(f"[MARKET 3d] Snapshot cập nhật: {snap}")
            # Xuất gói 6 file Excel/Backup (Thị trường + Bảng giá công bố + Quy hoạch + Traffic + User + Cost-Guard) sẵn sàng đẩy lên Google Drive
            exp_py = Path(__file__).resolve().parent / "export_drive_backup.py"
            if exp_py.exists():
                er = subprocess.run([sys.executable, str(exp_py)], capture_output=True, text=True, timeout=180)
                tail_e = (er.stdout.strip().splitlines() or [er.stderr.strip()])[-1]
                log(f"[DRIVE BACKUP 3d] export_drive_backup: {tail_e}")
            state["last_market_refresh"] = now_iso
            state["last_market_result"] = str(radar.get("summary") or "ok")[:200]
        except Exception as e:
            log(f"[MARKET 3d] Lỗi: {e}")

    # 3. Tin nóng BĐS (mỗi ngày)
    if due_news:
        try:
            news = api_req("/api/news/refresh", "POST", {}, token=token, timeout=90)
            log(f"[NEWS 1d] Tin nóng: +{news.get('inserted', 0)} bài mới (tổng {news.get('total', '?')})")
            state["last_news_refresh"] = now_iso
        except Exception as e:
            log(f"[NEWS 1d] Lỗi: {e}")

    # 4. Rà soát Bảng giá đất Nhà nước (mỗi 30 ngày)
    if due_state_audit:
        try:
            ov = api_req("/api/land-prices/overview?land_group=all&period=all", "GET", token=token, timeout=30)
            s = ov.get("summary") or {}
            log(
                f"[STATE LAND 30d] Rà soát kho NN: {s.get('total_rows', 0):,} đoạn đường | "
                f"2026: {s.get('total_2026', 0):,} ({s.get('pct_2026', 0)}%) | "
                f"{s.get('provinces_count', 0)}/34 tỉnh ({s.get('provinces_with_full_2026', 0)} tỉnh đủ bộ 2026)"
            )
            state["last_state_land_audit"] = now_iso
        except Exception as e:
            log(f"[STATE LAND 30d] Lỗi: {e}")

    # 5. Rà soát lớp quy hoạch & cổng sống (mỗi 30 ngày)
    if due_zoning_audit:
        try:
            verify_py = Path(__file__).resolve().parent / "verify-live.py"
            if verify_py.exists():
                res = subprocess.run([sys.executable, str(verify_py), BASE_URL], capture_output=True, text=True, timeout=60)
                tail = (res.stdout.strip().splitlines() or [""])[-1]
                log(f"[ZONING/HEALTH 30d] verify-live: {tail}")
            state["last_zoning_audit"] = now_iso
        except Exception as e:
            log(f"[ZONING/HEALTH 30d] Lỗi: {e}")

    state["last_check"] = now_iso
    save_state(state)
    log("AUTO_REFRESH_DONE")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except urllib.error.HTTPError as e:
        log(f"HTTP ERROR {e.code}: {e.read().decode('utf-8', 'ignore')[:250]}")
        raise SystemExit(1)
    except Exception as exc:
        log(f"ERROR: {exc}")
        raise SystemExit(1)
