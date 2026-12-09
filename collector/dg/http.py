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
_last = [0.0]


def _throttle(min_interval: float):
    with _lock:
        now = time.time()
        wait = _last[0] + min_interval - now
        if wait > 0:
            time.sleep(wait)
        _last[0] = time.time()


def _opener():
    handlers = []
    proxy = os.environ.get("DG_PROXY", "").strip()
    if proxy:
        handlers.append(urllib.request.ProxyHandler({"http": proxy, "https": proxy}))
    return urllib.request.build_opener(*handlers)


_OPENER = None


def fetch(url: str, tries: int = 3, min_interval: float = 0.35, encoding: str = "utf-8") -> str:
    global _OPENER
    if _OPENER is None:
        _OPENER = _opener()
    headers = {
        "User-Agent": random.choice(UA_LIST),
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "vi-VN,vi;q=0.9,en;q=0.6",
        "Accept-Encoding": "gzip, deflate",
        "Connection": "keep-alive",
    }
    for i in range(tries):
        _throttle(min_interval + random.random() * 0.25)
        try:
            req = urllib.request.Request(url, headers=headers)
            with _OPENER.open(req, timeout=30) as r:
                raw = r.read()
                if r.headers.get("Content-Encoding") == "gzip":
                    raw = gzip.decompress(raw)
                return raw.decode(encoding, "ignore")
        except urllib.error.HTTPError as e:
            if e.code in (404, 410):
                return ""
            if e.code == 429:
                time.sleep(5 * (i + 1))
                continue
            if e.code in (403, 503) and i == tries - 1:
                return ""
            time.sleep(1.2 * (i + 1))
        except (urllib.error.URLError, TimeoutError, OSError):
            time.sleep(1.2 * (i + 1))
    return ""
