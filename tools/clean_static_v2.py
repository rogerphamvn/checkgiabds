#!/usr/bin/env python3
"""Chuẩn hóa lại phân loại (can_ho/CHCC, nha/NHA, o/ODT-ONT, nn) và sửa lỗi area_m2=108 trong frontend/public/data/v2/prov/*.json."""
from __future__ import annotations

import json
import pathlib
import re

PROV_DIR = pathlib.Path(r"d:\antigravity\app 27 - check giá đất\frontend\public\data\v2\prov")
INDEX_FILE = pathlib.Path(r"d:\antigravity\app 27 - check giá đất\frontend\public\data\v2\index.json")

APT_RE = re.compile(
    r"căn hộ|can ho|chung cư|chung cu|chcc|\b[123]pn\b|[123]\s*phòng ngủ|studio|penthouse|duplex|officetel|akari|ehome|masteri|vinhomes\s+(?:grand|central|smart|ocean)|block\s+[a-z0-9]|tháp\s+[a-z0-9]|tầng\s+\d",
    re.I,
)
LAND_ONLY_RE = re.compile(r"đất nền|bán đất|đất thổ cư", re.I)
HOUSE_RE = re.compile(
    r"bán nhà|nhà phố|nhà riêng|nhà mặt tiền|nhà hẻm|biệt thự|shophouse|1 trệt|[2345]\s*(?:lầu|tầng)",
    re.I,
)


def classify(item: dict) -> tuple[str, str]:
    t = item.get("t") or ""
    g = (item.get("g") or "").lower()
    lt = item.get("lt") or "KHAC"
    if APT_RE.search(t) and not LAND_ONLY_RE.search(t):
        return "can_ho", "CHCC"
    if g == "nha" or (g in ("o", "khac", "") and HOUSE_RE.search(t) and not LAND_ONLY_RE.search(t)):
        return "nha", "NHA"
    if g == "dat":
        return "o", "ODT"
    return g or "o", lt


def main() -> None:
    fixed_ar = 0
    fixed_cls = 0
    for fp in sorted(PROV_DIR.glob("*.json")):
        d = json.loads(fp.read_text(encoding="utf-8"))
        changed = False
        for it in d.get("listings", []):
            p = float(it.get("p") or 0)
            pm = float(it.get("pm") or 0)
            ar = float(it.get("ar") or 0)
            if p > 0 and pm > 0 and ar > 0:
                real_ar = p / pm
                if 15 <= real_ar <= 500000 and abs(ar - real_ar) / real_ar > 0.15:
                    it["ar"] = round(real_ar, 1)
                    fixed_ar += 1
                    changed = True
            ng, nlt = classify(it)
            if ng != it.get("g") or nlt != it.get("lt"):
                it["g"] = ng
                it["lt"] = nlt
                fixed_cls += 1
                changed = True
        if changed:
            fp.write_text(json.dumps(d, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    # Update index.json groups metadata so UI includes Căn hộ & Nhà phố cleanly
    idx = json.loads(INDEX_FILE.read_text(encoding="utf-8"))
    idx["groups"] = [
        {"code": "o", "label": "Đất ở (ODT / ONT)"},
        {"code": "nn", "label": "Đất nông nghiệp (CLN / LUC)"},
        {"code": "nha", "label": "Nhà phố / Biệt thự"},
        {"code": "can_ho", "label": "Căn hộ chung cư"},
        {"code": "pnn", "label": "Phi nông nghiệp (TMD / SKC)"},
    ]
    INDEX_FILE.write_text(json.dumps(idx, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"CLEAN_STATIC_V2_OK: fixed_ar={fixed_ar:,}, fixed_cls={fixed_cls:,}")


if __name__ == "__main__":
    main()
