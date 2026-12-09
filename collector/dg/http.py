"""HTTP client: retry, UA, cache, rate limit, proxy tuỳ chọn (DG_PROXY)."""
import gzip
import os
import random
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from email.utils import parsedate_to_datetime

UA_LIST = [
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:132.0) Gecko/20100101 Firefox/132.0",
]

_lock = threading.Lock()
_last_by_host: dict[str, float] = {}
_stats_lock = threading.Lock()
STATS = {"requests": 0, "ok": 0, "errors": {}}


def reset_stats():
    with _stats_lock:
        STATS["requests"] = 0
        STATS["ok"] = 0
        STATS["errors"] = {}


def get_stats() -> dict:
    with _stats_lock:
        return {
            "requests": STATS["requests"],
            "ok": STATS["ok"],
            "errors": dict(STATS["errors"]),
        }


def _record(code: str):
    with _stats_lock:
        STATS["requests"] += 1
        if code == "200":
            STATS["ok"] += 1
        else:
            STATS["errors"][code] = STATS["errors"].get(code, 0) + 1


def _throttle(host: str, min_interval: float):
    with _lock:
        now = time.time()
        last = _last_by_host.get(host, 0.0)
        wait = last + min_interval - now
        if wait > 0:
            time.sleep(wait)
        _last_by_host[host] = time.time()


def _opener():
    handlers = []
    proxy = os.environ.get("DG_PROXY", "").strip()
    if proxy:
        handlers.append(urllib.request.ProxyHandler({"http": proxy, "https": proxy}))
    return urllib.request.build_opener(*handlers)


_OPENER = None


def fetch(url: str, tries: int = 3, min_interval: float = 0.35, encoding: str = "utf-8",
          extra_headers: dict | None = None) -> str:
    global _OPENER
    if _OPENER is None:
        _OPENER = _opener()
    host = urllib.parse.urlparse(url).netloc or "default"
    headers = {
        "User-Agent": random.choice(UA_LIST),
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "vi-VN,vi;q=0.9,en;q=0.6",
        "Accept-Encoding": "gzip, deflate",
        "Connection": "keep-alive",
    }
    if extra_headers:
        headers.update(extra_headers)
    for i in range(tries):
        _throttle(host, min_interval + random.random() * 0.45)
        try:
            req = urllib.request.Request(url, headers=headers)
            with _OPENER.open(req, timeout=30) as r:
                raw = r.read()
                if r.headers.get("Content-Encoding") == "gzip":
                    raw = gzip.decompress(raw)
                _record("200")
                return raw.decode(encoding, "ignore")
        except urllib.error.HTTPError as e:
            _record(f"HTTP_{e.code}")
            if e.code in (404, 410):
                return ""
            if e.code == 429:
                # Lịch sự với nguồn bị giới hạn tốc độ: nghỉ ngắn 1 lần, tránh treo lặp
                if i >= 1:
                    return ""
                time.sleep(5 + random.random() * 2)
                continue
            if e.code in (403, 502, 503):
                if i == tries - 1:
                    return ""
                time.sleep(2.5 * (i + 1))
                continue
            time.sleep(1.5 * (i + 1))
        except (urllib.error.URLError, TimeoutError, OSError) as e:
            _record(type(e).__name__)
            time.sleep(1.5 * (i + 1))
    return ""
