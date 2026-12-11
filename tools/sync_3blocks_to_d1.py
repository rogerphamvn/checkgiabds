#!/usr/bin/env python3
"""
Đồng bộ Khối 1 (14.440 phường quy hoạch), Khối 2 (33.072 tin Guland đủ 64 tỉnh + benchmark trung vị/P25-P75),
và Khối 3 (thống kê 32.816.287 thửa đất 59 tỉnh đã vá Yên Bái) lên Cloudflare D1 (checkgiabds).

An toàn chạy lại (idempotent: INSERT OR REPLACE / INSERT OR IGNORE).
"""
from __future__ import annotations

import csv
import gzip
import hashlib
import json
import os
import pathlib
import re
import shutil
import subprocess
import sys
import tempfile
import unicodedata
from datetime import datetime, timezone

ROOT = pathlib.Path(r"d:\antigravity\app 27 - check giá đất")
MASTER = ROOT / "data" / "master_2026_12_10" / "master"
PARCELS = ROOT / "data" / "parcels_national"
WORKER = ROOT / "worker"
OLD_TO_NEW_JSON = ROOT / "frontend" / "public" / "data" / "old_to_new.json"
WRANGLER = WORKER / "node_modules" / ".bin" / "wrangler.cmd"


def slugify(s: str) -> str:
    s = (s or "").replace("đ", "d").replace("Đ", "D")
    s = unicodedata.normalize("NFD", s)
    s = "".join(ch for ch in s if unicodedata.category(ch) != "Mn")
    return re.sub(r"[^a-zA-Z0-9]+", "-", s).strip("-").lower()


def short_prov(name: str) -> str:
    n = (name or "").strip()
    if n.startswith("Thành phố "):
        return "TP. " + n[len("Thành phố "):]
    if n.startswith("Tỉnh "):
        return n[len("Tỉnh "):]
    return n


def build_prov_map() -> dict[str, tuple[str, str]]:
    raw = json.loads(OLD_TO_NEW_JSON.read_text(encoding="utf-8"))
    mp: dict[str, tuple[str, str]] = {}
    for old_full, info in raw.items():
        os_ = short_prov(old_full)
        ns_ = short_prov(info["new"])
        for a in (slugify(old_full), slugify(os_), slugify(os_.replace("TP. ", ""))):
            mp[a] = (os_, ns_)
    mp.update({
        "tp-ho-chi-minh": ("TP. Hồ Chí Minh", "TP. Hồ Chí Minh"),
        "ho-chi-minh": ("TP. Hồ Chí Minh", "TP. Hồ Chí Minh"),
        "ha-noi": ("TP. Hà Nội", "TP. Hà Nội"),
        "tp-ha-noi": ("TP. Hà Nội", "TP. Hà Nội"),
        "da-nang": ("TP. Đà Nẵng", "TP. Đà Nẵng"),
        "hai-phong": ("TP. Hải Phòng", "TP. Hải Phòng"),
        "can-tho": ("TP. Cần Thơ", "TP. Cần Thơ"),
        "hue": ("TP. Huế", "TP. Huế"),
        "thua-thien-hue": ("TP. Huế", "TP. Huế"),
        "ba-ria-vung-tau": ("Bà Rịa - Vũng Tàu", "TP. Hồ Chí Minh"),
        "hoa-binh": ("Hòa Bình", "Phú Thọ"),
        "dak-lak": ("Đắk Lắk", "Đắk Lắk"),
        "dak-nong": ("Đắk Nông", "Lâm Đồng"),
        "bac-kan": ("Bắc Kạn", "Thái Nguyên"),
    })
    return mp


def sql_str(v: str | None) -> str:
    if v is None:
        return "NULL"
    return "'" + str(v).replace("'", "''") + "'"


def sql_num(v: float | int | None) -> str:
    if v is None:
        return "NULL"
    return str(v)


def run_d1_file(sql_path: pathlib.Path, label: str) -> None:
    cmd = [str(WRANGLER), "d1", "execute", "checkgiabds", "--remote", "--yes", "--file", str(sql_path)]
    res = subprocess.run(cmd, cwd=str(WORKER), capture_output=True, text=True, encoding="utf-8", errors="replace")
    if res.returncode != 0:
        print(f"D1_FAIL [{label}]:\n{res.stdout}\n{res.stderr}", file=sys.stderr)
        raise RuntimeError(f"D1 execute failed for {label}")


def chunk_and_exec(stmts: list[str], prefix: str, batch_size: int = 800) -> None:
    with tempfile.TemporaryDirectory() as td:
        tdir = pathlib.Path(td)
        total_batches = (len(stmts) + batch_size - 1) // batch_size
        for i in range(0, len(stmts), batch_size):
            bidx = i // batch_size + 1
            batch = stmts[i : i + batch_size]
            fpath = tdir / f"{prefix}_{bidx:03d}.sql"
            fpath.write_text("\n".join(batch), encoding="utf-8")
            run_d1_file(fpath, f"{prefix} {bidx}/{total_batches}")
            if bidx % 5 == 0 or bidx == total_batches:
                print(f"  [{prefix}] batch {bidx}/{total_batches} OK ({min(i + batch_size, len(stmts)):,}/{len(stmts):,} rows)", flush=True)


def main() -> int:
    resume_only = "--resume" in sys.argv
    prov_map = build_prov_map()
    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")

    if not resume_only:
        # 0) Apply migration 0008
        print("0) Applying D1 migration 0008_national_3blocks.sql...", flush=True)
        run_d1_file(WORKER / "migrations" / "0008_national_3blocks.sql", "migration_0008")

        # 1) Parcel province stats (59 provinces + __total__ + __outside__, yen-bai = 0)
        print("1) Syncing parcel_province_stats (59 provinces + totals)...", flush=True)
        p_stmts: list[str] = ["DELETE FROM parcel_province_stats;"]
        with open(PARCELS / "data" / "summary_by_province_fixed.csv", encoding="utf-8-sig") as f:
            for row in csv.DictReader(f):
                prov = (row.get("province") or "").strip()
                slug = (row.get("slug") or "").strip()
                parcels = int(row.get("parcels") or 0)
                bo_sung = int(row.get("parcels_bo_sung") or 0)
                area_ha = float(row.get("area_ha") or 0)
                in_qh = int(row.get("parcels_in_qhxd") or 0)
                if prov == "TỔNG":
                    slug_key = "__total__"
                    pnew = "Toàn quốc"
                elif prov == "NGOÀI RANH GIỚI" or not slug:
                    slug_key = "__outside__"
                    pnew = "Ngoài ranh giới (biển/đảo)"
                else:
                    slug_key = slug
                    pnew = prov_map.get(slug, (prov, prov))[1]
                p_stmts.append(
                    f"INSERT OR REPLACE INTO parcel_province_stats(slug,province,province_new,parcels,parcels_bo_sung,area_ha,parcels_in_qhxd,updated) "
                    f"VALUES({sql_str(slug_key)},{sql_str(prov)},{sql_str(pnew)},{parcels},{bo_sung},{round(area_ha,2)},{in_qh},{sql_str(now_iso)});"
                )
        chunk_and_exec(p_stmts, "parcel_stats", batch_size=100)

        # 2) Market price benchmarks (64 provinces × all / dat / nha — MEDIAN + P25–P75 only!)
        print("2) Syncing market_price_benchmarks (64 provinces median/P25-P75)...", flush=True)
        b_stmts: list[str] = ["DELETE FROM market_price_benchmarks;"]
        with open(MASTER / "data" / "listings" / "price_stats_by_province.csv", encoding="utf-8-sig") as f:
            for row in csv.DictReader(f):
                ps = (row.get("province_slug") or "").strip()
                if not ps:
                    continue
                pnew = prov_map.get(ps, (ps, ps))[1]
                n_cnt = int(row.get("n_with_price") or row.get("n_listings") or row.get("n") or 0)
                b_stmts.append(
                    f"INSERT OR REPLACE INTO market_price_benchmarks(province_slug,kind,province_new,n,median_vnd_per_m2,p25,p75,updated) "
                    f"VALUES({sql_str(ps)},'all',{sql_str(pnew)},{n_cnt},{float(row['median_vnd_per_m2'])},{float(row['p25'])},{float(row['p75'])},{sql_str(now_iso)});"
                )
        with open(MASTER / "data" / "listings" / "price_stats_by_province_kind.csv", encoding="utf-8-sig") as f:
            for row in csv.DictReader(f):
                ps = (row.get("province_slug") or "").strip()
                kd = (row.get("kind") or "dat").strip()
                if not ps:
                    continue
                pnew = prov_map.get(ps, (ps, ps))[1]
                b_stmts.append(
                    f"INSERT OR REPLACE INTO market_price_benchmarks(province_slug,kind,province_new,n,median_vnd_per_m2,p25,p75,updated) "
                    f"VALUES({sql_str(ps)},{sql_str(kd)},{sql_str(pnew)},{int(row['n'])},{float(row['median_vnd_per_m2'])},{float(row['p25'])},{float(row['p75'])},{sql_str(now_iso)});"
                )
        chunk_and_exec(b_stmts, "benchmarks", batch_size=300)
    else:
        p_stmts = ["skip"]
        b_stmts = ["skip"]
        print("RESUME MODE: Skipping already-synced migration 0008, parcel_province_stats (61), and market_price_benchmarks (129).", flush=True)

    # 3) Ward zoning index (14,440 wards — resume from offset 12,000 if --resume!)
    print("3) Syncing ward_zoning_index (14,440 wards)...", flush=True)
    w_stmts: list[str] = []
    with open(MASTER / "data" / "admin" / "wards.jsonl", encoding="utf-8") as f:
        for idx, line in enumerate(f):
            if resume_only and idx < 11900:
                continue
            line = line.strip()
            if not line:
                continue
            o = json.loads(line)
            ps = (o.get("province") or "").strip()
            ds = (o.get("district") or "").strip()
            ws = (o.get("ward") or "").strip()
            wid = f"{ps}/{ds}/{ws}"
            pnew = prov_map.get(ps, (ps, ps))[1]
            title = (o.get("title") or ws).replace("Bản đồ quy hoạch ", "").split(". Tra cứu")[0].strip()
            layers_compact = []
            for ly in (o.get("layers") or [])[:12]:
                if isinstance(ly, dict):
                    layers_compact.append({
                        "name": str(ly.get("name") or ly.get("title") or "")[:90],
                        "tile": str(ly.get("tile") or ly.get("url") or ""),
                    })
                elif isinstance(ly, str):
                    layers_compact.append({"name": ly[:90], "tile": ""})
            w_stmts.append(
                f"INSERT OR IGNORE INTO ward_zoning_index(id,province_slug,province_new,district_slug,ward_slug,title,n_layers,layers_json,source_url) "
                f"VALUES({sql_str(wid)},{sql_str(ps)},{sql_str(pnew)},{sql_str(ds)},{sql_str(ws)},{sql_str(title)},{int(o.get('n_layers') or len(layers_compact))},{sql_str(json.dumps(layers_compact, ensure_ascii=False))},{sql_str(o.get('url') or '')});"
            )
    chunk_and_exec(w_stmts, "wards", batch_size=850)

    # 4) Guland listings (33,072 rows across 64 provinces — deduplicated & mapped to exact analytics land_group: 'o' | 'nn' | 'nha'!)
    print("4) Syncing Guland listings (33,059 unique / 64 provinces) into D1 listings...", flush=True)
    l_stmts: list[str] = []
    seen_ids: set[str] = set()
    nn_re = re.compile(r"cây lâu năm|cln|nông nghiệp|đất vườn|đất rẫy|đất ruộng|đất rừng|đất trồng lúa|luc\b|rsx\b", re.I)
    with gzip.open(MASTER / "data" / "listings" / "listings_guland.csv.gz", "rt", encoding="utf-8-sig") as f:
        for row in csv.DictReader(f):
            ma = (row.get("ma_tin") or "").strip()
            link = (row.get("link") or "").strip()
            ps = (row.get("province_slug") or "").strip()
            if not ma and not link:
                continue
            rec_id = f"gl_{ma}" if ma else "gl_" + hashlib.md5(link.encode()).hexdigest()[:12]
            if rec_id in seen_ids:
                continue
            seen_ids.add(rec_id)

            prov_old, prov_new = prov_map.get(ps, (ps, ps))
            # Strip "TP. " so province_new matches existing analytics.ts short names cleanly
            prov_new_clean = prov_new.replace("TP. ", "").strip()
            kind_raw = (row.get("kind") or "dat").strip().lower()
            addr = (row.get("address_new") or "").strip()[:220]
            raw_txt = (row.get("text") or "").strip()
            combined = f"{addr} {raw_txt[:140]}"
            if kind_raw == "nha":
                land_group = "nha"
                land_type = "Nhà ở"
            elif nn_re.search(combined):
                land_group = "nn"
                land_type = "CLN"
            else:
                land_group = "o"
                land_type = "ODT" if prov_new.startswith("TP.") else "ONT"

            # Extract ward / district from comma-separated address_new when clean
            ward_val, dist_val = "", ""
            parts = [p.strip() for p in addr.split(",") if p.strip()]
            for seg in parts:
                sl = seg.lower()
                if not ward_val and (sl.startswith("phường ") or sl.startswith("xã ") or sl.startswith("thị trấn ")):
                    ward_val = seg[:80]
                elif not dist_val and (sl.startswith("quận ") or sl.startswith("huyện ") or sl.startswith("thị xã ") or sl.startswith("thành phố ")):
                    if slugify(seg) != slugify(prov_new_clean):
                        dist_val = seg[:80]

            def pf(k: str) -> float | None:
                v = (row.get(k) or "").strip()
                if not v:
                    return None
                try:
                    x = float(v)
                    return x if x > 0 else None
                except ValueError:
                    return None

            price_vnd = pf("price_vnd")
            area_m2 = pf("area_m2")
            pm2 = pf("price_per_m2")
            if pm2 is None and price_vnd and area_m2 and area_m2 > 0:
                pm2 = round(price_vnd / area_m2)
            if pm2 is not None and (pm2 < 100_000 or pm2 > 2_000_000_000):
                pm2 = None

            title = addr if len(addr) >= 12 else (raw_txt[:140] or f"BĐS {prov_new}")
            ts_raw = row.get("ts") or ""
            collected_at = "2026-12-10"
            try:
                if ts_raw:
                    dt = datetime.fromtimestamp(int(float(ts_raw)), tz=timezone.utc)
                    collected_at = dt.strftime("%Y-%m-%d")
            except Exception:
                pass

            l_stmts.append(
                f"INSERT OR IGNORE INTO listings(id,source,url,title,addr,district,province,province_new,ward,land_type,land_group,area_m2,price_vnd,price_per_m2,price_kind,posted_text,image,kind,collected_at,lat,lng,created,updated) "
                f"VALUES({sql_str(rec_id)},'guland.vn',{sql_str(link or row.get('page_url') or '')},{sql_str(title)},{sql_str(addr)},{sql_str(dist_val)},{sql_str(prov_old)},{sql_str(prov_new_clean)},{sql_str(ward_val)},{sql_str(land_type)},{sql_str(land_group)},{sql_num(area_m2)},{sql_num(price_vnd)},{sql_num(pm2)},'total','2026-12-10','',{sql_str(kind_raw)},{sql_str(collected_at)},NULL,NULL,{sql_str(now_iso)},{sql_str(now_iso)});"
            )
    chunk_and_exec(l_stmts, "listings_guland", batch_size=1100)

    # 5) Copy crawler tools + subareas.json (114,960 subareas / 112,023 URLs) into tools/crawlers/
    cdir = ROOT / "tools" / "crawlers"
    cdir.mkdir(parents=True, exist_ok=True)
    for f in (MASTER / "tools").glob("*.py"):
        shutil.copy2(f, cdir / f.name)
    for f in (PARCELS / "tools").glob("*.py"):
        shutil.copy2(f, cdir / f.name)
    sub_dst = ROOT / "data" / "subareas_64provinces.json"
    shutil.copy2(MASTER / "data" / "admin" / "subareas.json", sub_dst)

    print(f"SYNC_3BLOCKS_D1_COMPLETE: parcel_stats={len(p_stmts)-1}, benchmarks={len(b_stmts)-1}, wards={len(w_stmts):,}, guland_listings={len(l_stmts):,}", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
