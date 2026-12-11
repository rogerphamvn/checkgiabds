#!/usr/bin/env python3
"""
Hợp nhất toàn bộ 5.024 lớp quy hoạch từ zoning_layers_national.csv (Khối 1, 2026-12-10)
vào frontend/public/data/layers.json mà VẪN GIỮ NGUYÊN toàn bộ lớp .gov.vn WMS/ArcGIS chính thức.

Quy tắc:
- Trình duyệt tải tile trực tiếp (needs_proxy=false cho Guland/qhviet/S3/vCDN — SETUP-AGENT §5.1).
- Chuẩn hóa đủ 34 tỉnh mới (2025) & 63 tỉnh cũ (province_new / province_old).
- Khử trùng theo URL tile chuẩn hóa để không bị lặp lớp.
"""
from __future__ import annotations

import csv
import json
import pathlib
import re
import unicodedata

ROOT = pathlib.Path(r"d:\antigravity\app 27 - check giá đất")
LAYERS_JSON = ROOT / "frontend" / "public" / "data" / "layers.json"
OLD_TO_NEW_JSON = ROOT / "frontend" / "public" / "data" / "old_to_new.json"
ZONING_CSV = ROOT / "data" / "master_2026_12_10" / "master" / "data" / "zoning" / "zoning_layers_national.csv"

KIND_TO_GROUP = {
    "sud_2030": "sud",
    "kh_nam": "sud",
    "phankhu": "phankhu",
    "detail_1_500": "phankhu",
    "chung": "xaydung",
    "xd": "xaydung",
    "khac": "khac",
}


def slugify(s: str) -> str:
    s = (s or "").replace("đ", "d").replace("Đ", "D")
    s = unicodedata.normalize("NFD", s)
    s = "".join(ch for ch in s if unicodedata.category(ch) != "Mn")
    s = re.sub(r"[^a-zA-Z0-9]+", "-", s).strip("-").lower()
    return s


def short_prov_name(name: str) -> str:
    n = (name or "").strip()
    if n.startswith("Thành phố "):
        return "TP. " + n[len("Thành phố "):]
    if n.startswith("Tỉnh "):
        return n[len("Tỉnh "):]
    return n


def build_prov_maps() -> tuple[dict[str, tuple[str, str]], dict[str, str]]:
    old_to_new_raw = json.loads(OLD_TO_NEW_JSON.read_text(encoding="utf-8"))
    # slug -> (old_short, new_short)
    by_slug: dict[str, tuple[str, str]] = {}
    for old_full, info in old_to_new_raw.items():
        old_s = short_prov_name(old_full)
        new_s = short_prov_name(info["new"])
        for alias in (
            slugify(old_full),
            slugify(old_s),
            slugify(old_s.replace("TP. ", "")),
        ):
            by_slug[alias] = (old_s, new_s)
    # Extra common aliases
    extra = {
        "tp-ho-chi-minh": ("TP. Hồ Chí Minh", "TP. Hồ Chí Minh"),
        "ho-chi-minh": ("TP. Hồ Chí Minh", "TP. Hồ Chí Minh"),
        "hcm": ("TP. Hồ Chí Minh", "TP. Hồ Chí Minh"),
        "tp-ha-noi": ("TP. Hà Nội", "TP. Hà Nội"),
        "ha-noi": ("TP. Hà Nội", "TP. Hà Nội"),
        "tp-da-nang": ("TP. Đà Nẵng", "TP. Đà Nẵng"),
        "da-nang": ("TP. Đà Nẵng", "TP. Đà Nẵng"),
        "tp-hai-phong": ("TP. Hải Phòng", "TP. Hải Phòng"),
        "hai-phong": ("TP. Hải Phòng", "TP. Hải Phòng"),
        "tp-can-tho": ("TP. Cần Thơ", "TP. Cần Thơ"),
        "can-tho": ("TP. Cần Thơ", "TP. Cần Thơ"),
        "thua-thien-hue": ("TP. Huế", "TP. Huế"),
        "hue": ("TP. Huế", "TP. Huế"),
        "tp-hue": ("TP. Huế", "TP. Huế"),
        "ba-ria-vung-tau": ("Bà Rịa - Vũng Tàu", "TP. Hồ Chí Minh"),
        "hoa-binh": ("Hòa Bình", "Phú Thọ"),
        "dac-lac": ("Đắk Lắk", "Đắk Lắk"),
        "dak-lak": ("Đắk Lắk", "Đắk Lắk"),
        "dak-nong": ("Đắk Nông", "Lâm Đồng"),
        "bac-kan": ("Bắc Kạn", "Thái Nguyên"),
        "bac-can": ("Bắc Kạn", "Thái Nguyên"),
    }
    by_slug.update(extra)
    return by_slug, {}


def main() -> None:
    existing = json.loads(LAYERS_JSON.read_text(encoding="utf-8"))
    by_slug, _ = build_prov_maps()

    # Keep all existing official .gov.vn / WMS / ArcGIS layers first (high priority!)
    kept_layers = []
    seen_urls: set[str] = set()
    seen_ids: set[str] = set()

    for l in existing.get("layers", []):
        src = (l.get("source") or "").lower()
        kind = (l.get("kind") or "xyz").lower()
        u = (l.get("url") or "").strip()
        is_official = (kind in ("wms", "arcgis")) or (".gov.vn" in u) or ("hcmgis" in u.lower()) or ("vietpalm" in u.lower()) or ("dn-sdd-2030" == l.get("id")) or ("dn-xuanloc" in str(l.get("id")))
        if is_official:
            kept_layers.append(l)
            if u:
                seen_urls.add(u.lower().rstrip("/"))
            seen_ids.add(l["id"])

    official_count = len(kept_layers)

    # Now load ALL 5,024 layers from zoning_layers_national.csv
    csv_added = 0
    csv_rows = list(csv.DictReader(open(ZONING_CSV, encoding="utf-8-sig")))
    for row in csv_rows:
        tile = (row.get("tile") or "").strip()
        if not tile or "{z}" not in tile:
            tile = (row.get("tile_2030") or "").strip()
        if not tile:
            continue
        norm_u = tile.lower().rstrip("/")
        if norm_u in seen_urls:
            continue
        seen_urls.add(norm_u)

        raw_id = (row.get("id") or f"z-{csv_added}").strip().replace(":", "-")
        lid = raw_id
        if lid in seen_ids:
            lid = f"{raw_id}-{csv_added}"
        seen_ids.add(lid)

        pslug = slugify(row.get("province_slug") or row.get("province") or "")
        mapped = by_slug.get(pslug)
        if not mapped and row.get("province"):
            mapped = by_slug.get(slugify(row["province"]))
        if mapped:
            prov_old, prov_new = mapped
            prov_display = f"{prov_new} ({prov_old} cũ)" if prov_old != prov_new else prov_new
        else:
            prov_old = (row.get("province") or "Khác / chưa xác định").strip()
            prov_new = prov_old
            prov_display = prov_old

        kind_code = (row.get("kind") or "khac").strip().lower()
        group = KIND_TO_GROUP.get(kind_code, "khac")

        def parse_int(v: str, default: int) -> int:
            try:
                return int(float(v)) if v and v.strip() else default
            except ValueError:
                return default

        def parse_float(v: str) -> float | None:
            try:
                return float(v) if v and v.strip() else None
            except ValueError:
                return None

        fl = parse_float(row.get("fly_lat") or "")
        fg = parse_float(row.get("fly_lng") or "")
        min_z = parse_int(row.get("min_zoom") or "", 10)
        max_z = parse_int(row.get("max_zoom") or "", 18)
        src_name = "Guland.vn (5.024 lớp QH quốc gia)" if (row.get("source") == "guland") else f"{row.get('source', 'qhviet')} (QH quốc gia)"

        layer_obj = {
            "id": lid,
            "name": (row.get("name") or "").strip() or f"{prov_display} · {row.get('kind_label') or 'Quy hoạch'}",
            "group": group,
            "kind": "xyz",
            "url": tile,
            "minZoom": min_z,
            "maxZoom": max_z,
            "province": prov_display,
            "province_new": prov_new,
            "province_old": prov_old,
            "province_slug": pslug,
            "district": (row.get("district") or "").strip(),
            "ward": (row.get("ward") or "").strip(),
            "source": src_name,
            "source_url": (row.get("page") or "").strip() or "https://guland.vn",
            "status": "live",
            "updated": "2026-12-10",
            "needs_proxy": False,
        }
        if fl is not None and fg is not None and 8.0 <= fl <= 24.0 and 102.0 <= fg <= 110.5:
            layer_obj["test_point"] = {"lat": round(fl, 6), "lng": round(fg, 6), "zoom": max(min_z, 14)}
        kept_layers.append(layer_obj)
        csv_added += 1

    # Also keep any older Guland/other layers from existing layers.json that weren't in CSV (no loss!)
    legacy_kept = 0
    for l in existing.get("layers", []):
        u = (l.get("url") or "").strip().lower().rstrip("/")
        if l.get("id") in seen_ids or (u and u in seen_urls):
            continue
        kept_layers.append(l)
        if u:
            seen_urls.add(u)
        seen_ids.add(l["id"])
        legacy_kept += 1

    # Recompute groups, provinces, provinces_new
    groups = {"sud": 0, "xaydung": 0, "phankhu": 0, "khac": 0}
    prov_counts: dict[str, dict] = {}
    prov_new_counts: dict[str, int] = {}
    for l in kept_layers:
        g = l.get("group") or "khac"
        groups[g] = groups.get(g, 0) + 1
        pname = l.get("province") or "Khác / chưa xác định"
        pnew = l.get("province_new") or pname
        pold = l.get("province_old") or pname
        if pname not in prov_counts:
            prov_counts[pname] = {"name": pname, "province_new": pnew, "province_old": pold, "count": 0}
        prov_counts[pname]["count"] += 1
        prov_new_counts[pnew] = prov_new_counts.get(pnew, 0) + 1

    out = {
        "version": 5,
        "updated": "2026-12-10",
        "layers_total": len(kept_layers),
        "wards_indexed": 14440,
        "parcels_national": 32816287,
        "groups": groups,
        "provinces": sorted(prov_counts.values(), key=lambda x: -x["count"]),
        "provinces_new": [{"name": k, "count": v} for k, v in sorted(prov_new_counts.items(), key=lambda kv: -kv[1])],
        "layers": kept_layers,
        "sources": existing.get("sources", []),
    }
    LAYERS_JSON.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"MERGED_LAYERS_OK: total={len(kept_layers)} (official={official_count}, csv_5024_added={csv_added}, legacy_kept={legacy_kept}) size={LAYERS_JSON.stat().st_size / 1e6:.2f} MB")
    print("GROUPS:", groups)


if __name__ == "__main__":
    main()
