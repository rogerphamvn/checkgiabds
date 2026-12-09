#!/usr/bin/env python3
"""
Rada cập nhật tin rao bán đất định kỳ 5 ngày cho dự án Định Giá Đất.

Nguyên tắc vận hành (tuân thủ PRD §14):
- Chỉ dùng thư viện chuẩn Python (bất biến I5), không cần pip install.
- Không hardcode domain, email, mật khẩu hay token (bất biến I1).
- Chỉ truy cập trang/API công khai đã kiểm chứng (nhatot, homedy, alonhadat, mogi).
  Tuyệt đối KHÔNG vượt đăng nhập, CAPTCHA, Cloudflare hay giải mã token.
- Tốc độ lịch sự <= 30 request/phút/host (mặc định giãn cách >= 2.1s/host) và
  DỪNG NGAY nguồn tương ứng nếu gặp HTTP 429 hoặc 403.
- Đẩy dữ liệu lên D1 qua push.py (idempotent — bất biến I6), sau đó gọi
  POST {app}/api/radar/snapshot để ghi mốc price_snapshots và tính % biến động giá.

Ví dụ:
  python collector/radar.py --app https://checkgiabds.checkgiabds-worker.workers.dev \\
      --email admin@example.com --password 'mat-khau' --provinces key --pages 2

  python collector/radar.py --sources nhatot,homedy --provinces dong-nai,lam-dong \\
      --pages 1 --dry-run
"""
from __future__ import annotations

import argparse
import datetime
import gzip
import json
import os
import pathlib
import random
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import deque

COLLECTOR_DIR = pathlib.Path(__file__).resolve().parent
REPO_DIR = COLLECTOR_DIR.parent
DEFAULT_OUT = REPO_DIR / "data" / "listings-v2.json"
BUILD_DATASET_PY = COLLECTOR_DIR / "build_dataset.py"
PUSH_PY = COLLECTOR_DIR / "push.py"

if str(COLLECTOR_DIR) not in sys.path:
    sys.path.insert(0, str(COLLECTOR_DIR))

from dg import http as dg_http  # noqa: E402
from dg.sources import alonhadat, homedy, mogi, nhatot  # noqa: E402

SOURCES_MAP = {
    "nhatot": nhatot,
    "homedy": homedy,
    "alonhadat": alonhadat,
    "mogi": mogi,
}

SOURCE_HOSTS = {
    "nhatot": ("gateway.chotot.com", "www.nhatot.com"),
    "homedy": ("homedy.com",),
    "alonhadat": ("alonhadat.com.vn",),
    "mogi": ("mogi.vn",),
}

# Các tỉnh/thành trọng điểm giao dịch mạnh, phủ Bắc - Trung - Nam - Tây Nguyên
KEY_PROVINCES = [
    "ha-noi",
    "tphcm",
    "da-nang",
    "hai-phong",
    "can-tho",
    "dong-nai",
    "lam-dong",
    "binh-thuan",
    "khanh-hoa",
    "ba-ria-vung-tau",
    "binh-duong",
    "long-an",
    "tay-ninh",
    "binh-phuoc",
    "dak-lak",
    "gia-lai",
]

MAX_REQ_PER_MIN_PER_HOST = 30
MIN_POLITE_INTERVAL_S = 2.0

UA_LIST = [
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:132.0) Gecko/20100101 Firefox/132.0",
]


def _log(msg: str) -> None:
    ts = datetime.datetime.now().strftime("%H:%M:%S")
    print(f"[{ts}] {msg}", file=sys.stderr, flush=True)


def _utc_iso() -> str:
    return datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


class PoliteHttpGuard:
    """Bộ kiểm soát HTTP công khai: <= 30 req/phút/host và dừng ngay host khi 429/403."""

    def __init__(self, min_interval: float = 2.1, max_per_min: int = MAX_REQ_PER_MIN_PER_HOST):
        self.min_interval = max(MIN_POLITE_INTERVAL_S, float(min_interval))
        self.max_per_min = min(MAX_REQ_PER_MIN_PER_HOST, max(1, int(max_per_min)))
        self._lock = threading.Lock()
        self._last_by_host: dict[str, float] = {}
        self._window_by_host: dict[str, deque[float]] = {}
        self._blocked_hosts: dict[str, str] = {}
        self._stats_by_host: dict[str, dict] = {}
        handlers = []
        proxy = os.environ.get("DG_PROXY", "").strip()
        if proxy:
            handlers.append(urllib.request.ProxyHandler({"http": proxy, "https": proxy}))
        self._opener = urllib.request.build_opener(*handlers)

    def _host_stats(self, host: str) -> dict:
        st = self._stats_by_host.get(host)
        if st is None:
            st = {"requests": 0, "ok": 0, "errors": {}}
            self._stats_by_host[host] = st
        return st

    def _record(self, host: str, code: str) -> None:
        with self._lock:
            st = self._host_stats(host)
            st["requests"] += 1
            if code == "200":
                st["ok"] += 1
            else:
                st["errors"][code] = st["errors"].get(code, 0) + 1

    def is_host_blocked(self, host: str) -> bool:
        with self._lock:
            return host in self._blocked_hosts

    def block_reason_for_source(self, src_name: str) -> str | None:
        with self._lock:
            for host in SOURCE_HOSTS.get(src_name, ()):
                if host in self._blocked_hosts:
                    return f"{host}: {self._blocked_hosts[host]}"
        return None

    def get_source_stats(self, src_name: str) -> dict:
        out = {"requests": 0, "ok": 0, "errors": {}}
        with self._lock:
            for host in SOURCE_HOSTS.get(src_name, ()):
                st = self._stats_by_host.get(host)
                if not st:
                    continue
                out["requests"] += st["requests"]
                out["ok"] += st["ok"]
                for k, v in st["errors"].items():
                    out["errors"][k] = out["errors"].get(k, 0) + v
        return out

    def blocked_summary(self) -> dict[str, str]:
        with self._lock:
            return dict(self._blocked_hosts)

    def _throttle(self, host: str, requested_interval: float) -> None:
        interval = max(self.min_interval, float(requested_interval or 0.0))
        while True:
            with self._lock:
                if host in self._blocked_hosts:
                    return
                now = time.monotonic()
                win = self._window_by_host.setdefault(host, deque())
                while win and now - win[0] >= 60.0:
                    win.popleft()
                wait_interval = (self._last_by_host.get(host, 0.0) + interval) - now
                wait_window = 0.0
                if len(win) >= self.max_per_min:
                    wait_window = (win[0] + 60.05) - now
                wait = max(wait_interval, wait_window)
                if wait <= 0:
                    ts = time.monotonic()
                    self._last_by_host[host] = ts
                    win.append(ts)
                    return
            time.sleep(min(wait, 5.0))

    def fetch(
        self,
        url: str,
        tries: int = 2,
        min_interval: float = 2.1,
        encoding: str = "utf-8",
        extra_headers: dict | None = None,
    ) -> str:
        host = urllib.parse.urlparse(url).netloc or "default"
        if self.is_host_blocked(host):
            return ""

        headers = {
            "User-Agent": random.choice(UA_LIST),
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            "Accept-Language": "vi-VN,vi;q=0.9,en;q=0.6",
            "Accept-Encoding": "gzip, deflate",
            "Connection": "keep-alive",
        }
        if extra_headers:
            headers.update(extra_headers)

        max_tries = max(1, min(int(tries), 2))
        for attempt in range(max_tries):
            if self.is_host_blocked(host):
                return ""
            self._throttle(host, max(self.min_interval, min_interval) + random.random() * 0.3)
            if self.is_host_blocked(host):
                return ""
            try:
                req = urllib.request.Request(url, headers=headers)
                with self._opener.open(req, timeout=25) as r:
                    raw = r.read()
                    if r.headers.get("Content-Encoding") == "gzip":
                        raw = gzip.decompress(raw)
                    self._record(host, "200")
                    return raw.decode(encoding, "ignore")
            except urllib.error.HTTPError as e:
                code_s = f"HTTP_{e.code}"
                self._record(host, code_s)
                if e.code in (429, 403):
                    with self._lock:
                        if host not in self._blocked_hosts:
                            self._blocked_hosts[host] = f"HTTP {e.code} ({e.reason}) — dừng ngay theo chế độ lịch sự"
                            _log(f"  ! DỪNG NGAY host {host}: nhận HTTP {e.code} ({e.reason})")
                    return ""
                if e.code in (404, 410):
                    return ""
                if attempt + 1 < max_tries:
                    time.sleep(2.0)
            except (urllib.error.URLError, TimeoutError, OSError) as e:
                self._record(host, type(e).__name__)
                if attempt + 1 < max_tries:
                    time.sleep(2.0)
        return ""


def _install_http_guard(guard: PoliteHttpGuard) -> None:
    """Gắn PoliteHttpGuard vào dg.http và tất cả module nguồn đã import fetch."""
    dg_http.fetch = guard.fetch
    for mod in SOURCES_MAP.values():
        if hasattr(mod, "fetch"):
            setattr(mod, "fetch", guard.fetch)


def _resolve_provinces(provinces_arg: str) -> list[str]:
    val = (provinces_arg or "key").strip().lower()
    if val == "key":
        return list(KEY_PROVINCES)
    if val == "all":
        slugs = list(mogi.PROVINCES.keys()) + ["binh-thuan"]
        slugs = [
            s for s in slugs
            if not s.endswith("2")
            and s not in ("lam-dong-cu", "quang-ngai-cu", "ba-ria", "thua-thien-hue")
        ]
        seen_name, keep = set(), []
        for sl in slugs:
            nm = mogi.PROVINCES.get(sl, sl)
            if nm in seen_name:
                continue
            seen_name.add(nm)
            keep.append(sl)
        return keep
    return [s.strip().lower() for s in provinces_arg.split(",") if s.strip()]


def _resolve_sources(sources_arg: str) -> list[str]:
    val = (sources_arg or "nhatot,homedy,alonhadat,mogi").strip().lower()
    if val == "all":
        return list(SOURCES_MAP.keys())
    out = []
    for s in val.split(","):
        s = s.strip()
        if s in SOURCES_MAP and s not in out:
            out.append(s)
    return out


def _load_existing_listings(path: pathlib.Path) -> dict[str, dict]:
    recs: dict[str, dict] = {}
    if not path.exists():
        return recs
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        if isinstance(data, dict):
            data = data.get("listings", [])
        if isinstance(data, list):
            for r in data:
                if isinstance(r, dict) and r.get("url"):
                    recs[r["url"]] = r
    except (ValueError, OSError) as e:
        _log(f"  ! Cảnh báo: không đọc được {path}: {e}")
    return recs


def _save_listings_atomic(path: pathlib.Path, recs: dict[str, dict]) -> list[dict]:
    out = list(recs.values())
    out.sort(key=lambda r: (r.get("province") or "", r.get("ward") or "", -(r.get("price_per_m2") or 0)))
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(out, ensure_ascii=False), encoding="utf-8")
    os.replace(tmp, path)
    return out


def _crawl_source(
    src_name: str,
    provinces: list[str],
    pages: int,
    min_interval: float,
    known_urls: set[str],
    guard: PoliteHttpGuard,
    mogi_details: int = 0,
) -> tuple[list[dict], dict]:
    mod = SOURCES_MAP[src_name]
    t0 = time.time()
    new_recs: list[dict] = []
    seen_local: set[str] = set()
    pages_fetched = 0
    errors: list[str] = []

    if src_name == "nhatot":
        tasks = [(p_sl, cat, pg) for p_sl in provinces for cat in ("all", "nong-nghiep") for pg in range(1, pages + 1)]
    elif src_name == "homedy":
        tasks = [(p_sl, cat, pg) for p_sl in provinces for cat in ("ban-dat", "ban-dat-nong-lam-nghiep") for pg in range(1, pages + 1)]
    elif src_name == "alonhadat":
        tasks = [(p_sl, cat, pg) for p_sl in provinces for cat in ("can-ban-dat-tho-cu-dat-o", "can-ban-dat-nong-lam-nghiep") for pg in range(1, pages + 1)]
    elif src_name == "mogi":
        tasks = [(p_sl, cat, pg) for p_sl in provinces for cat in ("mua-dat", "mua-dat-nong-nghiep") for pg in range(1, pages + 1)]
    else:
        tasks = []

    _log(f"[{src_name}] bắt đầu cào {len(tasks)} trang ({len(provinces)} tỉnh × {pages} trang/chuyên mục, >= {min_interval:.1f}s/req)")
    now_iso = time.strftime("%Y-%m-%dT%H:%M:%S")
    mogi_detail_used = 0

    for idx, (prov_sl, cat, pg) in enumerate(tasks, 1):
        blocked = guard.block_reason_for_source(src_name)
        if blocked:
            errors.append(blocked)
            _log(f"[{src_name}] dừng sớm tại trang {idx}/{len(tasks)} do {blocked}")
            break

        try:
            if src_name == "nhatot":
                rows = nhatot.list_page(prov_sl, cat, pg, min_interval=min_interval)
            elif src_name == "homedy":
                rows = homedy.list_page(prov_sl, cat, pg, min_interval=min_interval)
            elif src_name == "alonhadat":
                rows = alonhadat.list_page(prov_sl, cat, pg, min_interval=min_interval)
            elif src_name == "mogi":
                rows = mogi.list_page(prov_sl, cat, pg)
            else:
                rows = []
            pages_fetched += 1
        except Exception as e:  # noqa: BLE001
            errors.append(f"{prov_sl}/{cat}/p{pg}: {type(e).__name__}: {e}")
            rows = []

        if guard.block_reason_for_source(src_name):
            blocked = guard.block_reason_for_source(src_name)
            if blocked and blocked not in errors:
                errors.append(blocked)
            _log(f"[{src_name}] dừng ngay sau trang {idx}/{len(tasks)} do {blocked}")
            break

        for r in rows:
            if src_name == "mogi":
                u = r.get("url") or ""
                if u.startswith("/"):
                    u = mogi.BASE + u
                r["url"] = u
                if not u or u in known_urls or u in seen_local:
                    continue
                det = {}
                if mogi_details > 0 and mogi_detail_used < mogi_details and not guard.block_reason_for_source("mogi"):
                    try:
                        det = mogi.detail(u)
                    except Exception:  # noqa: BLE001
                        det = {}
                    mogi_detail_used += 1
                rec = mogi.build(r, det)
            else:
                rec = mod.build(r)

            if not rec or not rec.get("url"):
                continue
            u = rec["url"]
            if u in known_urls or u in seen_local:
                continue
            seen_local.add(u)
            rec["collected_at"] = now_iso
            new_recs.append(rec)

        if idx % 20 == 0 or idx == len(tasks):
            _log(f"  ... [{src_name}] {idx}/{len(tasks)} trang · {len(new_recs)} tin mới")

    elapsed = round(time.time() - t0, 1)
    info = {
        "source": mod.SOURCE,
        "key": src_name,
        "pages_planned": len(tasks),
        "pages_fetched": pages_fetched,
        "new_listings": len(new_recs),
        "http": guard.get_source_stats(src_name),
        "stopped_early": bool(guard.block_reason_for_source(src_name)),
        "errors": errors,
        "elapsed_s": elapsed,
    }
    _log(f"  => [{mod.SOURCE}] mới={len(new_recs)} · trang={pages_fetched}/{len(tasks)} · {elapsed}s")
    return new_recs, info


def _http_json(url: str, method: str = "GET", body: dict | None = None, token: str | None = None, timeout: int = 60) -> tuple[int, dict]:
    headers = {
        "User-Agent": UA_LIST[0],
        "Accept": "application/json",
    }
    if token:
        headers["Authorization"] = f"Bearer {token}" if not token.lower().startswith("bearer ") else token
    data = None
    if body is not None:
        headers["Content-Type"] = "application/json"
        data = json.dumps(body, ensure_ascii=False).encode("utf-8")
    req = urllib.request.Request(url, data=data, method=method, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            raw = r.read().decode("utf-8", "ignore")
            try:
                parsed = json.loads(raw) if raw.strip() else {}
            except ValueError:
                parsed = {"raw": raw[:300]}
            return r.status, parsed
    except urllib.error.HTTPError as e:
        raw = ""
        try:
            raw = e.read().decode("utf-8", "ignore")
        except Exception:  # noqa: BLE001
            pass
        try:
            parsed = json.loads(raw) if raw.strip() else {"message": str(e)}
        except ValueError:
            parsed = {"message": raw[:300] or str(e)}
        return e.code, parsed


def _login_super_admin(app: str, email: str, password: str) -> str:
    status, data = _http_json(
        f"{app}/api/collections/users/auth-with-password",
        method="POST",
        body={"identity": email, "password": password},
    )
    if status in (200, 201) and data.get("token"):
        return str(data["token"])
    msg = data.get("message") or f"HTTP {status}"
    raise RuntimeError(f"Đăng nhập thất bại ({status}): {msg}")


def _run_build_dataset(listings_path: pathlib.Path) -> tuple[bool, str]:
    if not BUILD_DATASET_PY.exists():
        return False, f"Không tìm thấy {BUILD_DATASET_PY}"
    proc = subprocess.run(
        [sys.executable, str(BUILD_DATASET_PY), str(listings_path)],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        cwd=str(COLLECTOR_DIR),
    )
    if proc.returncode != 0:
        return False, (proc.stderr or proc.stdout or f"exit {proc.returncode}").strip()[:400]
    return True, (proc.stdout or "OK").strip()[:400]


def _run_push_py(app: str, listings_path: pathlib.Path, token: str, dry_run: bool = False) -> tuple[bool, str]:
    if not PUSH_PY.exists():
        return False, f"Không tìm thấy {PUSH_PY}"
    cmd = [sys.executable, str(PUSH_PY), "--app", app, "--listings", str(listings_path)]
    if dry_run:
        cmd.append("--dry-run")
    env = os.environ.copy()
    # Truyền token qua env (không qua argv để không lộ trong danh sách tiến trình)
    env["PB_TOKEN"] = token
    proc = subprocess.run(
        cmd,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        cwd=str(COLLECTOR_DIR),
        env=env,
    )
    combined = "\n".join(x for x in ((proc.stdout or "").strip(), (proc.stderr or "").strip()) if x)
    return proc.returncode == 0, combined


def _trigger_radar_snapshot(
    app: str,
    token: str,
    sources: list[str],
    new_listings: int,
    total_listings: int,
    summary_text: str,
) -> tuple[bool, int, dict]:
    payload = {
        "trigger_type": "local_radar",
        "sources": ",".join(sources),
        "new_listings": new_listings,
        "total_listings": total_listings,
        "summary": summary_text,
    }
    status, data = _http_json(
        f"{app}/api/radar/snapshot",
        method="POST",
        body=payload,
        token=token,
        timeout=90,
    )
    return (200 <= status < 300), status, data


def _format_report(report: dict) -> str:
    lines = [
        "================ BÁO CÁO RADA GIÁ ĐẤT (CHU KỲ 5 NGÀY) ================",
        f"Thời gian      : {report['started_at']} -> {report['finished_at']} ({report['elapsed_s']}s)",
        f"Chế độ         : {'DRY-RUN (không ghi D1/file)' if report['dry_run'] else 'LIVE'}",
        f"Tỉnh/thành     : {report['provinces_arg']} ({report['province_count']} tỉnh) · {report['pages']} trang/chuyên mục",
        f"Dataset local  : {report['existing_before']} -> {report['total_after']} tin (+{report['new_listings_total']} tin mới)",
        "",
        "Tin mới theo nguồn:",
    ]
    for s in report["sources"]:
        flag = " [DỪNG SỚM 429/403]" if s["stopped_early"] else ""
        lines.append(
            f"  - {s['source']:<18}: +{s['new_listings']:>4} tin mới "
            f"(trang {s['pages_fetched']}/{s['pages_planned']}, req={s['http']['requests']}, ok={s['http']['ok']}, {s['elapsed_s']}s){flag}"
        )

    if report.get("build_dataset"):
        bd = report["build_dataset"]
        lines.append(f"\nbuild_dataset  : {'OK' if bd['ok'] else 'LỖI'} — {bd['detail'][:160]}")

    if report.get("push"):
        ps = report["push"]
        lines.append(f"push.py -> D1  : {'OK' if ps['ok'] else 'LỖI'}")
        for ln in (ps.get("output") or "").splitlines():
            if ln.strip():
                lines.append(f"  {ln.strip()}")

    if report.get("snapshot"):
        sn = report["snapshot"]
        if sn.get("skipped"):
            lines.append(f"Snapshot D1    : BỎ QUA ({sn.get('reason', '')})")
        elif sn.get("ok"):
            d = sn.get("response") or {}
            written = d.get("snapshots_written", d.get("written", d.get("count", "?")))
            changes = d.get("changes_detected", d.get("changes_count", len(d.get("changes", [])) if isinstance(d.get("changes"), list) else "?"))
            snap_date = d.get("snapshot_date", d.get("date", ""))
            lines.append(
                f"Snapshot D1    : OK (HTTP {sn['status']}) · mốc={snap_date or 'hôm nay'} · "
                f"snapshots_written={written} · khu vực biến động={changes}"
            )
            top = d.get("top_changes") or d.get("changes") or []
            if isinstance(top, list) and top:
                lines.append("  Biến động nổi bật so với chu kỳ 5 ngày trước:")
                for item in top[:8]:
                    if isinstance(item, dict):
                        area = " / ".join(x for x in (item.get("province"), item.get("district"), item.get("ward")) if x)
                        pct = item.get("change_pct", item.get("pct_change", item.get("delta_pct")))
                        pct_s = f"{pct:+.1f}%" if isinstance(pct, (int, float)) else str(pct)
                        lines.append(f"    * {area or item}: {pct_s}")
        else:
            lines.append(f"Snapshot D1    : LỖI (HTTP {sn.get('status')}) — {sn.get('response')}")

    errs = report.get("errors") or []
    lines.append(f"\nLỗi gặp phải   : {len(errs)}")
    for e in errs[:15]:
        lines.append(f"  ! {e}")
    lines.append("======================================================================")
    return "\n".join(lines)


def build_arg_parser() -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser(
        description="Rada cào tin rao bán đất công khai định kỳ 5 ngày, đồng bộ D1 và ghi mốc price_snapshots.",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog=(
            "Ví dụ:\n"
            "  python collector/radar.py --app https://checkgiabds.checkgiabds-worker.workers.dev "
            "--email admin@example.com --password '***' --provinces key --pages 2\n"
            "  python collector/radar.py --sources nhatot,homedy --provinces dong-nai --pages 1 --dry-run\n\n"
            "Biến môi trường hỗ trợ (tránh truyền mật khẩu qua dòng lệnh):\n"
            "  DG_APP_URL, PB_ADMIN_EMAIL, PB_ADMIN_PASSWORD, PB_TOKEN, DG_PROXY"
        ),
    )
    ap.add_argument(
        "--app",
        default=os.environ.get("DG_APP_URL", ""),
        help="URL ứng dụng Định Giá Đất (vd: https://checkgiabds.checkgiabds-worker.workers.dev; mặc định đọc $DG_APP_URL)",
    )
    ap.add_argument(
        "--email",
        default=os.environ.get("PB_ADMIN_EMAIL", ""),
        help="Email tài khoản Super Admin (mặc định đọc $PB_ADMIN_EMAIL)",
    )
    ap.add_argument(
        "--password",
        default=os.environ.get("PB_ADMIN_PASSWORD", ""),
        help="Mật khẩu tài khoản Super Admin (mặc định đọc $PB_ADMIN_PASSWORD)",
    )
    ap.add_argument(
        "--token",
        default=os.environ.get("PB_TOKEN", ""),
        help="Token Super Admin lấy sẵn (tuỳ chọn; mặc định đọc $PB_TOKEN)",
    )
    ap.add_argument(
        "--sources",
        default="nhatot,homedy,alonhadat,mogi",
        help="Danh sách nguồn công khai: nhatot,homedy,alonhadat,mogi hoặc all (mặc định: cả 4 nguồn)",
    )
    ap.add_argument(
        "--provinces",
        default="key",
        help="Phạm vi tỉnh: 'key' (16 tỉnh trọng điểm), 'all' (toàn quốc), hoặc danh sách slug cách nhau bằng dấu phẩy",
    )
    ap.add_argument(
        "--pages",
        type=int,
        default=2,
        help="Số trang mới nhất cần quét mỗi tỉnh × chuyên mục (mặc định: 2)",
    )
    ap.add_argument(
        "--min-interval",
        type=float,
        default=2.1,
        help="Giãn cách tối thiểu (giây) giữa 2 request cùng host, tối thiểu 2.0s để giữ <= 30 req/phút/host",
    )
    ap.add_argument(
        "--mogi-details",
        type=int,
        default=0,
        help="Số tin mogi mới tối đa lấy thêm trang chi tiết mỗi lượt (mặc định: 0 để chạy nhanh & lịch sự)",
    )
    ap.add_argument(
        "--out",
        default=str(DEFAULT_OUT),
        help=f"File JSON lưu dataset gộp (mặc định: {DEFAULT_OUT})",
    )
    ap.add_argument(
        "--skip-crawl",
        action="store_true",
        help="Bỏ qua bước cào mới, chỉ đồng bộ file --out hiện có lên D1 và gọi /api/radar/snapshot",
    )
    ap.add_argument(
        "--dry-run",
        action="store_true",
        help="Chạy thử an toàn: không ghi đè listings-v2.json, không đẩy D1, không ghi price_snapshots",
    )
    ap.add_argument(
        "--json",
        action="store_true",
        dest="as_json",
        help="Xuất thêm báo cáo JSON gọn ra stdout",
    )
    ap.add_argument(
        "--report-file",
        default="",
        help="Đường dẫn tuỳ chọn để lưu báo cáo JSON của lần chạy",
    )
    return ap


def main() -> int:
    ap = build_arg_parser()
    args = ap.parse_args()

    sources = _resolve_sources(args.sources)
    if not sources:
        _log("Lỗi: không có nguồn hợp lệ. Chọn trong: nhatot, homedy, alonhadat, mogi, all.")
        return 2

    provinces = _resolve_provinces(args.provinces)
    if not provinces:
        _log("Lỗi: danh sách --provinces rỗng.")
        return 2

    pages = max(1, int(args.pages))
    min_interval = max(MIN_POLITE_INTERVAL_S, float(args.min_interval))
    app = (args.app or "").strip().rstrip("/")
    out_path = pathlib.Path(args.out).resolve()

    if not args.dry_run and app:
        if not args.token and not (args.email and args.password):
            _log("Lỗi: cần cung cấp --email và --password (hoặc --token / biến môi trường) để đẩy lên --app.")
            return 2

    t0 = time.time()
    started_at = _utc_iso()
    errors: list[str] = []

    recs = _load_existing_listings(out_path)
    existing_before = len(recs)
    known_urls = set(recs.keys())

    guard = PoliteHttpGuard(min_interval=min_interval, max_per_min=MAX_REQ_PER_MIN_PER_HOST)
    _install_http_guard(guard)

    source_reports: list[dict] = []
    all_new: list[dict] = []

    if not args.skip_crawl:
        for src_name in sources:
            new_recs, info = _crawl_source(
                src_name=src_name,
                provinces=provinces,
                pages=pages,
                min_interval=min_interval,
                known_urls=known_urls,
                guard=guard,
                mogi_details=max(0, int(args.mogi_details)),
            )
            source_reports.append(info)
            for err_msg in info.get("errors") or []:
                errors.append(f"[{src_name}] {err_msg}")
            for rec in new_recs:
                u = rec.get("url")
                if u and u not in known_urls:
                    known_urls.add(u)
                    recs[u] = rec
                    all_new.append(rec)
    else:
        _log("Bỏ qua bước cào mới (--skip-crawl).")

    total_after = len(recs)
    build_info = None

    if all_new:
        if args.dry_run:
            _log(f"[DRY-RUN] Sẽ gộp +{len(all_new)} tin mới vào {out_path} (tổng {total_after}) và chạy build_dataset.py.")
            build_info = {"ok": True, "detail": "DRY-RUN (bỏ qua ghi file & build_dataset.py)"}
        else:
            _log(f"Gộp +{len(all_new)} tin mới -> {out_path} (tổng {total_after} tin)...")
            _save_listings_atomic(out_path, recs)
            ok_bd, detail_bd = _run_build_dataset(out_path)
            build_info = {"ok": ok_bd, "detail": detail_bd}
            if not ok_bd:
                errors.append(f"build_dataset.py lỗi: {detail_bd}")
    else:
        _log("Không có tin mới cần gộp; giữ nguyên dataset hiện tại.")

    push_info = None
    snapshot_info = None

    if app:
        if args.dry_run:
            push_info = {"ok": True, "output": "DRY-RUN (bỏ qua push.py lên D1)"}
            snapshot_info = {"skipped": True, "reason": "DRY-RUN"}
        else:
            token = (args.token or "").strip()
            if not token:
                try:
                    _log(f"Đăng nhập Super Admin vào {app} ...")
                    token = _login_super_admin(app, args.email, args.password)
                except Exception as e:  # noqa: BLE001
                    errors.append(str(e))
                    token = ""

            if token:
                _log("Đẩy tin mới lên D1 qua push.py (idempotent)...")
                ok_push, out_push = _run_push_py(app, out_path, token, dry_run=False)
                push_info = {"ok": ok_push, "output": out_push}
                if not ok_push:
                    errors.append(f"push.py thất bại: {out_push[:200]}")

                per_src_str = ", ".join(f"{s['key']}:+{s['new_listings']}" for s in source_reports) or "skip-crawl"
                summary_text = f"local_radar ({per_src_str}); total={total_after}"
                _log(f"Gọi POST {app}/api/radar/snapshot để ghi mốc giá & tính % biến động...")
                ok_snap, snap_status, snap_data = _trigger_radar_snapshot(
                    app=app,
                    token=token,
                    sources=sources,
                    new_listings=len(all_new),
                    total_listings=total_after,
                    summary_text=summary_text,
                )
                snapshot_info = {
                    "ok": ok_snap,
                    "status": snap_status,
                    "response": snap_data,
                }
                if not ok_snap:
                    errors.append(f"POST /api/radar/snapshot lỗi HTTP {snap_status}: {snap_data}")
            else:
                push_info = {"ok": False, "output": "Bỏ qua do chưa lấy được token."}
                snapshot_info = {"skipped": True, "reason": "chưa đăng nhập được"}
    else:
        snapshot_info = {"skipped": True, "reason": "không truyền --app"}

    finished_at = _utc_iso()
    report = {
        "started_at": started_at,
        "finished_at": finished_at,
        "elapsed_s": round(time.time() - t0, 1),
        "dry_run": bool(args.dry_run),
        "app": app,
        "provinces_arg": args.provinces,
        "province_count": len(provinces),
        "pages": pages,
        "min_interval": min_interval,
        "existing_before": existing_before,
        "new_listings_total": len(all_new),
        "total_after": total_after,
        "sources": source_reports,
        "blocked_hosts": guard.blocked_summary(),
        "build_dataset": build_info,
        "push": push_info,
        "snapshot": snapshot_info,
        "errors": errors,
    }

    if args.report_file:
        rp = pathlib.Path(args.report_file)
        rp.parent.mkdir(parents=True, exist_ok=True)
        rp.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")

    text_report = _format_report(report)
    if args.as_json:
        print(text_report, file=sys.stderr)
        print(json.dumps(report, ensure_ascii=False, indent=2))
    else:
        print(text_report)

    return 0 if not errors else 1


if __name__ == "__main__":
    raise SystemExit(main())
